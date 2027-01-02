// 21 §4 "Engine", R-11, R-12, §8 "the heart" (engine part): OrderLinesMoved gives lines to a new order. What is not
// planned again stays as it is, on the line and on its station; a dish stands in one order and one group; live = replay.
import { parseEvent, type OrderLinesMovedPayload, type PosEvent } from '@pos/events';
import { anItemStarted } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import { applyEvent, applyEvents, buildEngineState, ENGINE_REPLAY_EVENTS, getAlertIntents, getTickIntents, isOrderInEngine, planMove, type EngineState } from '../src/index';
import { InvalidEvent } from '../src/invalid-event';
import { at, batchStation, doneEv, fireEv, fold, G, kitchen, landOf, M, orderEv, prioritizedEv, S, stamp, startEv, submit, type Item } from './priority-kit';

type Payload = OrderLinesMovedPayload;
type Target = Partial<Payload['order']>;

// The event a hub writes: every line of a source group goes to one new group, lines of `replan` to one of their own.
function draft(s: EngineState, from: string, to: string, ids: string[], o: { order?: Target; replan?: string[]; earliest?: number; station?: Record<string, Payload['lines'][number]['station']>; point?: string } = {}): Payload {
  const order = s.orders[from]!;
  const replan = new Set(o.replan ?? []);
  const groups: Payload['groups'] = [];
  const fresh = (again: boolean): boolean => o.earliest !== undefined && (again || replan.size === 0);
  for (const gid of Object.keys(order.groups)) {
    for (const again of [false, true]) {
      const members = order.groups[gid]!.line_ids.filter((id) => ids.includes(id) && replan.has(id) === again);
      if (members.length === 0) continue;
      const g = order.groups[gid]!;
      groups.push({
        group_id: `${to}:${groups.length}`,
        from_group_id: gid,
        target_land_ms: fresh(again) ? o.earliest! : g.target_land_ms,
        promise_ms: fresh(again) ? null : (g.promise_ms ?? null),
        order_item_ids: members,
      });
    }
  }
  return {
    order_id: to,
    from_order_id: from,
    change_id: `C-${to}`,
    order: {
      first_placed_by: order.placed_by, order_type: 'takeaway', table_key: `takeaway:${to}`, bill_key: `takeaway:${to}`, adds_to_order_id: null, token: 12,
      business_date: '2026-01-01', held: order.held === true, pickup_at_ms: null, first_placed_at_ms: order.placed_at, ...o.order,
    },
    lines: ids.map((id) => ({ order_item_id: id, from_units: s.lines[id]?.units ?? 1, units: s.lines[id]?.units ?? 1, stage: s.lines[id]?.stage ?? 'added', point_id: o.point ?? 'P2', ...(o.station?.[id] === undefined ? {} : { station: o.station[id] }) })),
    groups,
    replan: o.replan ?? [],
    pack: [],
    fall_minor: 0,
    ok_alert_id: null,
    guest_has_not: [],
  };
}
const movedEv = (p: Payload, t: number): PosEvent => orderEv('OrderLinesMoved', p.order_id, p as unknown as Record<string, unknown>, t);
// As the hub: the times of R-12's lines come from planMove on the state before the move.
const planned = (s: EngineState, p: Payload, t: number): PosEvent => movedEv({ ...p, groups: planMove(s, p, t) }, t);

const bare = (s: EngineState): Omit<EngineState, 'diagnostics'> => {
  const { diagnostics: _d, ...rest } = s;
  void _d;
  return rest;
};
const TWO = [{ station_id: 'S1', capacity: 2 }, { station_id: 'S2', capacity: 2 }];
const sends = (items: Item[], o: Parameters<typeof submit>[4] = {}): EngineState => submit(kitchen(TWO), 'O1', items, at(0), { key: 'dine_in:T4', ...o }).state;

describe('[21 §4, R-11] OrderLinesMoved: a dish keeps its place', () => {
  it('is on the order replay list', () => {
    expect(ENGINE_REPLAY_EVENTS.order).toContain('OrderLinesMoved');
  });

  it('a whole order: stage, place, times and promise are the same; order, group id and Pass point are new; the station is untouched', () => {
    let s = sends([{ id: 'A', cook: 20 * M }, { id: 'B', cook: 5 * M }, { id: 'C', cook: 4 * M, station: 'S2', mode: 'immediate' }], { follow_up: true });
    s = fold(s, [fireEv('S1', ['A'], at(1)), startEv('O1', 'A', at(1)), fireEv('S2', ['C'], at(1)), startEv('O1', 'C', at(1)), doneEv('O1', 'C', at(5))]);
    const before = s;
    s = fold(s, [movedEv(draft(s, 'O1', 'N1', ['A', 'B', 'C']), at(6))]);

    expect(s.stations).toEqual(before.stations);
    for (const id of ['A', 'B', 'C']) expect(s.lines[id], id).toEqual({ ...before.lines[id], order_id: 'N1', group_id: s.lines[id]!.group_id, point_id: 'P2' });
    const [o, n] = [before.orders.O1!, s.orders.N1!];
    expect(n).toMatchObject({ order_type: 'takeaway', table_key: 'takeaway:N1', table_id: null, placed_at: at(0), placed_by: o.placed_by, follow_up: true, boosted: false, promise_ms: o.promise_ms, target_land_ms: o.target_land_ms, awaiting: 0, last_served_at: null, next_group_index: 2 });
    expect(n.line_ids).toEqual(o.line_ids);
    expect(Object.keys(n.groups).sort()).toEqual(['N1:0', 'N1:1']);
    expect(Object.values(n.groups).map((g) => [g.target_land_ms, g.promise_ms])).toEqual(Object.values(o.groups).map((g) => [g.target_land_ms, g.promise_ms]));
    expect(s.orders.O1).toMatchObject({ line_ids: [], groups: {}, last_served_at: at(6) });
  });

  it('two of five: the others keep their group, times and place', () => {
    const naan = ['N1', 'N2', 'N3', 'N4', 'N5'];
    let s = sends(naan.map((id) => ({ id, cook: 4 * M })));
    const before = s;
    s = fold(s, [movedEv(draft(s, 'O1', 'X', ['N4', 'N5'], { order: { order_type: 'dine_in', table_key: 'dine_in:T9', table_id: 'T9', token: null } }), at(1))]);
    expect(s.stations).toEqual(before.stations);
    for (const id of ['N1', 'N2', 'N3']) expect(s.lines[id]).toEqual(before.lines[id]);
    expect(s.orders.O1!.groups[G('O1')]).toEqual({ ...before.orders.O1!.groups[G('O1')], line_ids: ['N1', 'N2', 'N3'] });
    expect(s.orders.O1!.last_served_at).toBeNull();
    expect(s.orders.X).toMatchObject({ table_id: 'T9', line_ids: ['N4', 'N5'] });
  });

  it('a moved dish still fires, starts, is served and leaves the engine under its new order', () => {
    let s = sends([{ id: 'A', cook: 10 * M }]);
    s = fold(s, [movedEv(draft(s, 'O1', 'X', ['A']), at(0) + S)]);
    const due = s.lines.A!.fire_ms!;
    expect(getTickIntents(s, due).map((d) => d.payload)).toEqual([expect.objectContaining({ order_item_ids: ['A'] })]);
    s = fold(s, [fireEv('S1', ['A'], due), startEv('X', 'A', due), doneEv('X', 'A', due + 10 * M), orderEv('ItemServed', 'X', { order_id: 'X', order_item_ids: ['A'], source: 'tap' }, due + 11 * M)]);
    expect(s.lines.A!.stage).toBe('served');
    expect(s.orders.X!.last_served_at).toBe(due + 11 * M);
  });

  it('an unfired batch load with dishes of two orders stays one load', () => {
    let s = kitchen([batchStation('F')]);
    s = submit(s, 'O1', [{ id: 'P1', station: 'F', cook: 3 * M, batch: true }], at(0)).state;
    s = submit(s, 'O2', [{ id: 'P2', station: 'F', cook: 3 * M, batch: true }], at(0)).state;
    const loads = s.stations.F!.loads;
    s = fold(s, [movedEv(draft(s, 'O1', 'X', ['P1']), at(0) + S)]);
    expect(s.stations.F!.loads).toEqual(loads);
    expect(s.lines.P1!.order_id).toBe('X');
  });

  it('a stock reservation goes along: the release finds the line', () => {
    let s = kitchen(TWO);
    s = fold(s, [stamp({ ...anItemStarted(), stream_type: 'stock', stream_id: 'K1', event_type: 'StockSet', payload: { stock_item_id: 'K1', on_hand: 5, unit: 'piece' } }, at(0))]);
    s = submit(s, 'O1', [{ id: 'A', cook: 10 * M }], at(0)).state;
    s = { ...s, stock: { K1: { ...s.stock.K1!, reserved: 1 } }, lines: { A: { ...s.lines.A!, from_stock: true, reserved_seq: 9, draws: [{ stock_item_id: 'K1', quantity: 1, reserved: 1 }] } } };
    s = applyEvent(s, movedEv(draft(s, 'O1', 'X', ['A']), at(1)));
    expect(s.stock.K1!.reserved).toBe(1);
    expect(s.lines.A).toMatchObject({ order_id: 'X', from_stock: true, reserved_seq: 9 });
    s = applyEvent(s, stamp({ ...anItemStarted(), stream_type: 'stock', stream_id: 'K1', event_type: 'StockReleased', payload: { stock_item_id: 'K1', order_item_id: 'A', quantity: 1, reason: 'voided' } }, at(1)));
    expect(s.stock.K1!.reserved).toBe(0);
    expect(s.lines.A!.from_stock).toBe(false);
  });

  it('the kitchen priority of a group goes with it; its old due time does not stay behind', () => {
    let s = sends([{ id: 'A', cook: 10 * M, maxDelay: 0 }, { id: 'B', cook: 10 * M, maxDelay: 5 * M }]);
    expect(Object.keys(s.priority_due)).toEqual(['O1:0']);
    s = fold(s, [movedEv(draft(s, 'O1', 'X', ['A', 'B']), at(1))]);
    expect(Object.keys(s.priority_due)).toEqual(['X:0']);
    let t = s.priority_due['X:0']!;
    for (; getAlertIntents(s, t).prioritized.length === 0; t += M) if (t > at(60)) throw new Error('never due');
    s = fold(s, getAlertIntents(s, t).prioritized.map((d) => prioritizedEv(d, t)));
    const g = s.orders.X!.groups['X:0']!;
    expect(g.priority_delay_ms).not.toBeNull();
    s = fold(s, [movedEv(draft(s, 'X', 'Y', ['A', 'B']), t + S)]);
    expect(s.orders.Y!.groups['Y:0']).toMatchObject({ priority_land_ms: g.priority_land_ms, priority_delay_ms: g.priority_delay_ms });
  });

  it('running late: the old key is quiet, the new one is due by the same promise', () => {
    let s = sends([{ id: 'A', cook: 10 * M }]);
    s = fold(s, [fireEv('S1', ['A'], at(0))]);
    const due = s.slip_due['dine_in:T4']!;
    expect(due).toEqual(expect.any(Number));
    s = fold(s, [movedEv(draft(s, 'O1', 'X', ['A']), at(1))]);
    expect(s.slip_due).toEqual({ 'takeaway:X': due });
  });

  it('a round on hold stays on hold; sent by the move it is planned now', () => {
    let s = kitchen(TWO);
    // as the hub: OrderHeld right after OrderPlaced, before the ItemAdded
    const log: PosEvent[] = [];
    submit(s, 'O1', [{ id: 'A', cook: 10 * M }], at(0), {}, log);
    s = fold(s, [log[0]!, orderEv('OrderHeld', 'O1', { order_id: 'O1' }, at(0)), ...log.slice(1)]);
    expect(s.lines.A!.fire_ms).toBeNull();
    const stays = fold(s, [movedEv(draft(s, 'O1', 'X', ['A'], { order: { order_type: 'dine_in', table_key: 'dine_in:T9' } }), at(5))]);
    expect(stays.orders.X!.held).toBe(true);
    expect(stays.lines.A!.fire_ms).toBeNull();
    const sent = fold(s, [planned(s, draft(s, 'O1', 'X', ['A'], { order: { held: false }, replan: ['A'], earliest: at(5) }), at(5))]);
    expect(sent.orders.X!.held).toBe(false);
    expect(sent.lines.A!.fire_ms).toBe(at(5));
    expect(sent.orders.X!.promise_ms).toBeGreaterThan(at(15) - 1);
    // the same without `replan`: a round that was never planned has no place to keep
    expect(bare(fold(s, [planned(s, draft(s, 'O1', 'X', ['A'], { order: { held: false }, earliest: at(5) }), at(5))])).orders).toEqual(bare(sent).orders);
  });
});

describe('[21 R-11] the round\'s promise stays with both sides', () => {
  // A's group is promised earlier than C's: the round has C's promise, and keeps it without C.
  it.each([['C leaves', ['C'], 'dine_in:T4'], ['A leaves', ['A'], 'takeaway:X']])('%s: its first dish is late at the same minute as before', (_n, ids, key) => {
    let s = sends([{ id: 'A', cook: 5 * M }, { id: 'C', cook: 30 * M, station: 'S2', mode: 'immediate' }]);
    s = fold(s, [fireEv('S1', ['A'], at(0)), fireEv('S2', ['C'], at(0))]);
    const due = s.slip_due['dine_in:T4'];
    s = fold(s, [movedEv(draft(s, 'O1', 'X', ids), at(1))]);
    expect(due).toEqual(expect.any(Number));
    expect(s.slip_due).toEqual({ [key]: due }); // an immediate dish never slips (03a §3.8 R3)
  });
});

describe('[21 R-12] the two exceptions', () => {
  it('a boosted order with a time of its own at the target is planned for that time; without one the boost goes along', () => {
    let s = sends([{ id: 'A', cook: 10 * M }, { id: 'B', cook: 10 * M }, { id: 'C', cook: 10 * M }]);
    s = fold(s, [orderEv('OrderBoosted', 'O1', { order_id: 'O1' }, at(0))]);
    const p = draft(s, 'O1', 'X', ['A', 'B', 'C'], { order: { pickup_at_ms: at(120) }, replan: ['A', 'B', 'C'], earliest: at(1) });
    const later = fold(s, [planned(s, p, at(1))]);
    expect(later.orders.X!.boosted).toBe(false);
    for (const id of ['A', 'B', 'C']) expect(landOf(later, id), id).toBeGreaterThan(at(100));
    expect(fold(s, [movedEv(draft(s, 'O1', 'X', ['A', 'B', 'C']), at(1))]).orders.X!.boosted).toBe(true);
  });

  it('a dish taken back from a load on the fire never shares that load\'s name again', () => {
    let s = kitchen([batchStation('F')]);
    s = submit(s, 'O1', [{ id: 'P1', station: 'F', cook: 10 * M, batch: true }], at(0)).state;
    s = submit(s, 'O2', [{ id: 'P2', station: 'F', cook: 10 * M, batch: true }], at(0)).state;
    const name = s.lines.P1!.load_id!;
    expect(s.lines.P2!.load_id).toBe(name);
    s = fold(s, [stamp({ ...fireEv('F', ['P1', 'P2'], at(0)), payload: { station_id: 'F', order_item_ids: ['P1', 'P2'], load_id: name, due_at: at(0), reason: 'scheduled' } }, at(0)), startEv('O2', 'P2', at(0))]);
    s = fold(s, [planned(s, draft(s, 'O1', 'X', ['P1'], { order: { pickup_at_ms: at(25) }, replan: ['P1'], earliest: at(1) }), at(1))]);
    expect(s.lines.P2!.load_id).toBe(name);
    expect(s.lines.P1).toMatchObject({ fired_at: null });
    expect(s.lines.P1!.load_id).not.toBeNull();
    expect(s.lines.P1!.load_id).not.toBe(name);
  });

  it('the target has its own time: a not started dish is planned for it, also one already on the screen; the started one stays', () => {
    let s = sends([{ id: 'A', cook: 10 * M }, { id: 'B', cook: 10 * M }, { id: 'C', cook: 10 * M }]);
    s = fold(s, [fireEv('S1', ['A', 'B'], at(0)), startEv('O1', 'A', at(0))]);
    const a = s.lines.A!;
    const pickup = at(120);
    const p = draft(s, 'O1', 'X', ['A', 'B', 'C'], { order: { pickup_at_ms: pickup }, replan: ['B', 'C'], earliest: at(1) });
    s = fold(s, [planned(s, p, at(1))]);
    expect(s.lines.A).toEqual({ ...a, order_id: 'X', group_id: 'X:0', point_id: 'P2' });
    for (const id of ['B', 'C']) {
      expect(s.lines[id], id).toMatchObject({ stage: 'added', fired_at: null, group_id: 'X:1' });
      expect(landOf(s, id), id).toBeLessThanOrEqual(pickup);
      expect(landOf(s, id), id).toBeGreaterThan(at(100));
    }
    expect(s.orders.X!.pickup_at_ms).toBe(pickup);
    expect(s.orders.X!.groups['X:1']!.promise_ms).toBe(pickup);
    expect(s.orders.X!.promise_ms).toBe(pickup);
  });

  it('another station: the dish leaves the old one and lands with its group, not before it', () => {
    let s = sends([{ id: 'A', cook: 30 * M }, { id: 'B', cook: 5 * M }]);
    const T = s.orders.O1!.groups[G('O1')]!.target_land_ms;
    const p = draft(s, 'O1', 'X', ['A', 'B'], { replan: ['B'], station: { B: { station_id: 'S2', carry_ms: 0, alternates: [] } } });
    s = fold(s, [planned(s, p, at(1))]);
    expect(s.stations.S1!.unfired).toEqual(['A']);
    expect(s.stations.S2!.unfired).toEqual(['B']);
    expect(s.lines.B).toMatchObject({ station_id: 'S2', routed_station_id: 'S2' });
    expect(landOf(s, 'B')).toBe(T);
    expect(Object.values(s.orders.X!.groups).map((g) => g.target_land_ms)).toEqual([T, T]);
  });

  it('planMove changes nothing and gives back the draft when there is nothing to plan', () => {
    const s = sends([{ id: 'A', cook: 10 * M }]);
    const p = draft(s, 'O1', 'X', ['A']);
    expect(planMove(s, p, at(1))).toEqual(p.groups);
  });
});

describe('[21 §4] what is no move, and what a writer may not write', () => {
  const s = submit(sends([{ id: 'A', cook: 10 * M }, { id: 'B', cook: 10 * M }]), 'O2', [{ id: 'Z', cook: 5 * M }], at(0)).state;

  it('a source or lines the kitchen does not hold change nothing', () => {
    const p = draft(s, 'O1', 'X', ['A']);
    expect(applyEvent(s, movedEv({ ...p, from_order_id: 'GONE' }, at(1)))).toBe(s);
    expect(applyEvent(s, movedEv({ ...p, lines: [{ ...p.lines[0]!, order_item_id: 'COLA' }], groups: [] }, at(1)))).toBe(s);
  });

  const p = draft(s, 'O1', 'X', ['A']);
  const bad: Array<[string, Payload]> = [
    ['order_exists', { ...p, order_id: 'O2', groups: p.groups.map((g) => ({ ...g, group_id: 'O2:0' })) }],
    ['line_not_in_order', { ...p, lines: [...p.lines, { ...p.lines[0]!, order_item_id: 'Z' }] }],
    ['engine_line_divided', { ...p, lines: [{ ...p.lines[0]!, new_order_item_id: 'A2' }] }],
    ['line_in_no_group', { ...p, groups: [] }],
    ['line_in_two_groups', { ...p, groups: [p.groups[0]!, { ...p.groups[0]!, group_id: 'X:1' }] }],
    ['group_source_invalid', { ...p, groups: [{ ...p.groups[0]!, from_group_id: 'O2:0' }] }],
    ['group_id_invalid', { ...p, groups: [{ ...p.groups[0]!, group_id: 'X:3' }] }],
    ['station_without_replan', { ...p, lines: [{ ...p.lines[0]!, station: { station_id: 'S2', carry_ms: 0, alternates: [] } }] }],
    ['hold_begins_at_move', { ...p, order: { ...p.order, held: true } }],
  ];
  it.each(bad)('%s: strict throws; the hub keeps its state and one diagnostic', (reason, payload) => {
    expect(() => applyEvent(s, movedEv(payload, at(1)))).toThrow(InvalidEvent);
    for (const next of [applyEvent(s, movedEv(payload, at(1)), { strict: false }), applyEvents(s, [movedEv(payload, at(1))], { strict: false })]) {
      expect(bare(next)).toEqual(bare(s));
      expect(next.diagnostics.map((d) => d.detail.reason)).toEqual([reason]);
    }
  });

  it('a bad move in the middle of a batch leaves nothing half done', () => {
    const on = fold(s, [fireEv('S1', ['B'], at(0)), startEv('O1', 'B', at(0))]);
    const touch = startEv('O2', 'Z', at(1));
    const wrong = movedEv(draft(on, 'O1', 'X', ['A', 'B'], { replan: ['B'] }), at(1)); // throws at B, after A was written
    const good = doneEv('O1', 'B', at(2));
    expect(bare(applyEvents(on, [touch, wrong, good], { strict: false }))).toEqual(bare(applyEvents(on, [touch, good], { strict: false })));
  });

  it('a started dish is never planned again; a remake goes only with the dish it remakes', () => {
    const on = fold(s, [fireEv('S1', ['A'], at(0)), startEv('O1', 'A', at(0))]);
    expect(() => applyEvent(on, movedEv(draft(on, 'O1', 'X', ['A'], { replan: ['A'] }), at(1)))).toThrow('replan_line_started');
    const remade: EngineState = { ...s, lines: { ...s.lines, B: { ...s.lines.B!, return_of: { order_item_id: 'A', mode: 'remake' } } } };
    for (const id of ['A', 'B']) expect(() => applyEvent(remade, movedEv(draft(remade, 'O1', 'X', [id]), at(1))), id).toThrow('return_chain_split');
    expect(applyEvent(remade, movedEv(draft(remade, 'O1', 'X', ['A', 'B']), at(1))).orders.X!.line_ids).toEqual(['A', 'B']);
  });
});

// ---- the heart -----------------------------------------------------------------------------------------------------

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// Every line is in the one order and the one group it names, and nowhere else; no booking is lost or doubled.
function wellFormed(s: EngineState, why: string): void {
  const inOrders = Object.values(s.orders).flatMap((o) => o.line_ids.map((id) => `${id}@${o.order_id}`));
  const own = Object.values(s.lines).map((l) => `${l.order_item_id}@${l.order_id}`);
  expect(inOrders.sort(), why).toEqual(own.sort());
  const inGroups = Object.values(s.orders).flatMap((o) => Object.entries(o.groups).flatMap(([gid, g]) => g.line_ids.map((id) => `${id}@${gid}`)));
  expect(inGroups.sort(), why).toEqual(Object.values(s.lines).map((l) => `${l.order_item_id}@${l.group_id}`).sort());
  const onFire = new Set(Object.values(s.lines).filter((l) => l.fired_at !== null && ['added', 'cooking', 'done'].includes(l.stage)).map((l) => l.load_id));
  for (const st of Object.values(s.stations)) {
    for (const id of Object.keys(st.loads)) expect(onFire.has(id), `${why} load ${id}`).toBe(false);
    const bookings = [...Object.values(s.lines).flatMap((l) => (l.station_id === st.station_id && l.booked !== null ? [l.booked] : [])), ...Object.values(st.loads).map((l) => l.booked)];
    const from = Math.min(...bookings.map((b) => b.start));
    st.profile.t.forEach((t, i) => {
      if (bookings.length > 0 && t >= from) expect(st.profile.u[i], `${why} ${st.station_id}`).toBe(bookings.filter((b) => b.start <= t && t < b.end).reduce((n, b) => n + b.units, 0));
    });
    expect([...st.unfired].sort(), `${why} unfired`).toEqual(Object.values(s.lines).filter((l) => l.station_id === st.station_id && l.stage === 'added' && l.fired_at === null && l.fire_ms !== null).map((l) => l.order_item_id).sort());
  }
}
const units = (s: EngineState): Record<string, string> => Object.fromEntries(Object.values(s.lines).map((l) => [l.order_item_id, `${l.units} ${l.stage}`]));
const peak = (s: EngineState, sid: string): number => Math.max(0, ...s.stations[sid]!.profile.u);

describe('[21 §8] property: random days with moves (60 seeds)', () => {
  it('no dish is lost, cooked twice or in two orders; a carried dish and its station do not change; no station goes over its capacity by a move; live = replay', () => {
    let moves = 0;
    let replans = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rnd = prng(seed);
      const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
      const log: PosEvent[] = [];
      let s = kitchen([{ station_id: 'S1', capacity: 2 }, { station_id: 'S2', capacity: 3 }, batchStation('F'), { station_id: 'Q', capacity: 1, policy: 'fifo' }], {}, log);
      let n = 0;
      const step = (events: PosEvent[]): void => {
        s = fold(s, events, log);
      };
      for (let t = at(0); t <= at(70); t += 30 * S) {
        if (t <= at(40) && rnd() < 0.3) {
          const id = `O${n++}`;
          const items: Item[] = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, j) => {
            const station = pick(['S1', 'S2', 'F', 'Q']);
            return { id: `${id}l${j}`, station, cook: station === 'F' ? 3 * M : (2 + Math.floor(rnd() * 12)) * M, batch: station === 'F', mode: rnd() < 0.3 ? 'immediate' as const : 'sync' as const, units: 1 + Math.floor(rnd() * 2), maxDelay: pick([null, 2 * M, 5 * M]) };
          });
          s = submit(s, id, items, t, { key: `dine_in:${id}`, ...(rnd() < 0.15 ? { order_type: 'takeaway' as const, pickup_at_ms: t + 40 * M } : {}) }, log).state;
        }
        step(getTickIntents(s, t).map((d) => stamp({ ...anItemStarted(), ...d, payload: d.payload as unknown as Record<string, unknown>, actor_id: null, device_id: 'hub' }, t)));
        if (rnd() < 0.02 && Object.keys(s.orders).length > 0) {
          const id = pick(Object.keys(s.orders));
          step([orderEv('OrderBoosted', id, { order_id: id }, t)]);
        }
        step(getAlertIntents(s, t).prioritized.map((d) => prioritizedEv(d, t)));
        for (const l of Object.values(s.lines)) {
          if (l.stage === 'added' && l.fired_at !== null && rnd() < 0.4) step([startEv(l.order_id, l.order_item_id, t)]);
          else if (l.stage === 'cooking' && l.started_at! + l.cook_ms <= t) step([doneEv(l.order_id, l.order_item_id, t)]);
          else if (l.stage === 'done' && rnd() < 0.3) step([orderEv('ItemServed', l.order_id, { order_id: l.order_id, order_item_ids: [l.order_item_id], source: 'tap' }, t)]);
          else if (l.stage === 'added' && rnd() < 0.005) step([orderEv('ItemRemoved', l.order_id, { order_item_id: l.order_item_id, reason_code: 'customer_changed_mind' }, t)]);
        }
        const open = Object.values(s.orders).filter((o) => o.line_ids.some((id) => ['added', 'cooking', 'done', 'served'].includes(s.lines[id]!.stage)));
        if (open.length === 0 || rnd() > 0.15) continue;
        const from = pick(open);
        const some = rnd() < 0.5 ? from.line_ids : from.line_ids.filter(() => rnd() < 0.5);
        if (some.length === 0) continue;
        const ownTime = rnd() < 0.3;
        const waiting = some.filter((id) => s.lines[id]!.stage === 'added');
        // or a dish of S1 is cooked on S2 for the target, and the other way round
        const other = !ownTime && rnd() < 0.3 ? waiting.filter((id) => ['S1', 'S2'].includes(s.lines[id]!.station_id)).slice(0, 1) : [];
        const station = Object.fromEntries(other.map((id) => [id, { station_id: s.lines[id]!.station_id === 'S1' ? 'S2' : 'S1', carry_ms: 0, alternates: [] }]));
        const replan = ownTime ? waiting : other;
        const to = `M${n++}`;
        // every handled event first takes out the orders that have left the engine (03a §3.3)
        const inEngine = Object.fromEntries(Object.entries(s.lines).filter(([, l]) => isOrderInEngine(s, l.order_id, t)));
        if (inEngine[some[0]!] === undefined) continue;
        const before = { ...s, lines: inEngine };
        const p = draft(s, from.order_id, to, some, { replan, station, ...(ownTime ? { earliest: t } : {}), order: ownTime ? { pickup_at_ms: t + (20 + Math.floor(rnd() * 40)) * M } : { order_type: pick(['dine_in', 'takeaway', 'delivery', 'parking'] as const), pickup_at_ms: from.pickup_at_ms } });
        step([planned(s, p, t)]);
        moves++;
        replans += replan.length;
        const why = `seed ${seed} ${from.order_id} → ${to}`;
        wellFormed(s, why);
        expect(units(s), why).toEqual(units(before));
        expect(s.diagnostics.slice(before.diagnostics.length).filter((d) => d.kind !== 'over_capacity'), why).toEqual([]); // 2 pieces on a station of 1: AD-4, as at the submit
        for (const id of some) if (!replan.includes(id)) expect(s.lines[id], why).toEqual({ ...before.lines[id], order_id: to, group_id: s.lines[id]!.group_id, point_id: 'P2' });
        if (replan.length === 0) {
          expect(s.stations, why).toEqual(before.stations);
          for (const l of Object.values(before.lines)) if (!some.includes(l.order_item_id)) expect(s.lines[l.order_item_id], why).toBe(l);
        }
        for (const sid of Object.keys(s.stations)) expect(peak(s, sid), `${why} ${sid}`).toBeLessThanOrEqual(Math.max(s.stations[sid]!.capacity, peak(before, sid)));
      }
      const parsed = log.map((e) => parseEvent(e));
      expect(bare(buildEngineState(parsed)), `seed ${seed} replay`).toEqual(bare(s));
      const k = Math.floor(parsed.length / 2);
      const snap = JSON.parse(JSON.stringify(buildEngineState(parsed.slice(0, k)))) as EngineState;
      expect(bare(applyEvents(snap, parsed.slice(k))), `seed ${seed} snapshot`).toEqual(bare(s));
    }
    expect(moves).toBeGreaterThan(300);
    expect(replans).toBeGreaterThan(50);
  }, 240_000);
});
