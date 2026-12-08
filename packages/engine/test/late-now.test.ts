// ⚠️ 03a v1.2.18 LN-1–LN-4, LN-7 (desk lead 2026-12-06, dine-in QA2 §8 "Late"; QA2 D2-1, D2-9, D2-13): "Running late"
// only when NOW passes the round's promise P + slip_threshold_ms while a line is in flight (EQ1-1 / EQ1-8). The
// projection is not read (QA2 5:29: a projection past P while the clock is not); minutes = now − P at the raise; held /
// no P / weight-pending never; a sent held round alerts on HeldOrderSent.promise_ms; one promise per round (lane lead
// H-3: a lime group planned earlier than the karahi never alerts before the round's P).
import { parseEvent, type EngineConfig, type ItemAddedPayload, type PosEvent } from '@pos/events';
import { aFireDispatched, anEngineConfigApplied, anItemAdded, anItemStarted, anOrderBatch } from '@pos/events/testing';
import { lateMinutes } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { applyEvent, getAlertIntents, initialEngineState, planHeldSend, planOrder, type AlertIntents, type EngineState, type ProposedOrder } from '../src/index';
import { priorityDueOf, slipDueOf, slipGroupsAt } from '../src/slip';

const M = 60_000;
const TH = 120_000;
const PAD = 180_000;
const pkt = (h: number, m: number, s = 0): number => Date.UTC(2026, 11, 6, h - 5, m, s);

function deepFreeze<V>(value: V): V {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const BASE = parseEvent(anEngineConfigApplied()).payload as unknown as EngineConfig;
let seq = 1;
const nextSeq = (n = 0): number => {
  const s = seq;
  seq += n + 1;
  return s;
};
const stamp = (e: PosEvent, t: number): PosEvent => {
  const s = nextSeq();
  return { ...e, recorded_at: t, occurred_at: t, seq: s, event_id: `01N${String(s).padStart(23, '0')}` };
};
const orderEv = (event_type: string, order_id: string, payload: Record<string, unknown>, t: number): PosEvent => stamp({ ...anItemStarted(), event_type, stream_id: order_id, payload }, t);
const fireEv = (ids: string[], t: number): PosEvent => stamp(aFireDispatched({ stream_id: 'S1', payload: { station_id: 'S1', order_item_ids: ids, load_id: null, due_at: t, reason: 'scheduled' } }), t);
const startEv = (o: string, id: string, t: number): PosEvent => orderEv('ItemStarted', o, { order_item_id: id, started_at: t, source: 'tap' }, t);
const doneEv = (o: string, id: string, t: number): PosEvent => orderEv('ItemDone', o, { order_item_id: id, done_at: t, source: 'tap' }, t);

type Item = { id: string; cook: number; weigh?: boolean };
const KEY = 'dine_in:SEAT1';

function itemFields(i: Item): Record<string, unknown> {
  const base = { station_id: 'S1', cook_time_ms: i.cook, prep_buffer_ms: 0, serve_mode: 'sync' };
  return i.weigh === true ? { ...base, quantity: null, sale_unit: 'g' } : { ...base, quantity: 1 };
}

class Kitchen {
  state: EngineState;
  constructor() {
    const cfg = anEngineConfigApplied({
      recorded_at: pkt(9, 0),
      occurred_at: pkt(9, 0),
      seq: nextSeq(),
      payload: { stations: [{ ...BASE.stations[0]!, station_id: 'S1', name: 'S1', capacity: 4, policy: 'waada_guard' }], settings: { ...BASE.settings, slip_threshold_ms: TH, promise_padding_dine_in_ms: PAD } },
    });
    this.state = deepFreeze(initialEngineState());
    this.apply([cfg]);
  }
  apply(events: PosEvent[]): EngineState {
    for (const e of events) {
      this.state = deepFreeze(applyEvent(this.state, deepFreeze(e)));
      // test 106: the per-key upkeep equals a full recompute after every fold
      expect(this.state.slip_due).toEqual(slipDueOf(this.state));
      expect(this.state.priority_due).toEqual(priorityDueOf(this.state));
    }
    return this.state;
  }
  submit(order_id: string, items: Item[], now: number, held = false): void {
    const order = { order_type: 'dine_in', table_id: 'T1', table_key: KEY, follow_up: false, pickup_at_ms: null } as const;
    const base = anItemAdded().payload as unknown as ItemAddedPayload;
    const proposed: ProposedOrder = deepFreeze({
      order_id,
      order,
      lines: items.map((i) => ({ ...base, ...(itemFields(i) as Partial<ItemAddedPayload>), order_id, order_item_id: i.id, alternates: [], point_id: null, carry_ms: 0, weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null, cook_ms_override: null, return_of: null })),
    });
    const plan = planOrder(this.state, proposed, now, {});
    const events = anOrderBatch({
      order_id,
      recorded_at: now,
      seq: nextSeq(items.length + 1),
      lines: items.map((i) => ({ order_item_id: i.id, item: itemFields(i), line: { station_id: 'S1', carry_ms: 0, max_early_ms: 60_000 } })),
      order: { ...order, groups: plan.groups },
    }).map((e) => ({ ...e, event_id: `01B${String(nextSeq()).padStart(23, '0')}` }));
    this.apply(held ? [events[0]!, orderEv('OrderHeld', order_id, { order_id }, now), ...events.slice(1)] : events);
  }
}

const slips = (s: EngineState, t: number): AlertIntents['slips'] => getAlertIntents(s, t).slips;

describe('[03a v1.2.18 LN-3] the alert fires at P + slip_threshold_ms, never on the projection', () => {
  it('[03a v1.2.18 LN-3] QA2 5:29: fired, never started, projection past P long before P — nothing until now > P + threshold, then exactly at P + threshold + 1', () => {
    const k = new Kitchen();
    k.submit('R1', [{ id: 'K', cook: 20 * M }], pkt(17, 15));
    k.apply([fireEv(['K'], pkt(17, 15))]);
    const P = k.state.orders.R1!.groups['R1:0']!.promise_ms!;
    expect(P).toBe(pkt(17, 38)); // 5:15 + 20 min + padding 3 min
    // at 5:29 the projection (now + 20 min = 5:49) is past P + threshold (5:40); the clock is not
    expect(slipGroupsAt(k.state, KEY, pkt(17, 29))[0]!.in_flight_estimate).toBeGreaterThan(P + TH);
    expect(slips(k.state, pkt(17, 29))).toEqual([]);
    expect(k.state.slip_due[KEY]).toBe(P + TH + 1);
    expect(slips(k.state, P + TH)).toEqual([]);
    const [slip] = slips(k.state, P + TH + 1);
    expect(slip).toMatchObject({ table_key: KEY, order_ids: ['R1'], estimate: P + TH + 1, promise: P });
  });

  it('[03a v1.2.18 LN-2] the card minutes = now − P at the raise (lateMinutes(raise, P)); the D44 re-raise comes threshold after the raise', () => {
    const k = new Kitchen();
    k.submit('R1', [{ id: 'K', cook: 20 * M }], pkt(17, 15));
    k.apply([fireEv(['K'], pkt(17, 15))]);
    const P = k.state.orders.R1!.promise_ms;
    const raise = P + TH + 1;
    const [slip] = slips(k.state, raise);
    expect(lateMinutes(slip!.estimate, slip!.promise)).toBe(3); // 2 min 0.001 s → 3 (rounded up)
    k.apply([
      orderEv('SlipWarned', 'R1', { table_key: KEY, order_ids: ['R1'], alert_id: 'AL1', estimated_land_ms: slip!.estimate, target_land_ms: slip!.target, promise_ms: slip!.promise }, raise),
      orderEv('AlertClosed', 'R1', { alert_id: 'AL1', reason: 'done', by_staff_id: null, note: null }, raise + M),
    ]);
    expect(k.state.slip_due[KEY]).toBe(raise + TH + 1);
  });

  it('[03a v1.2.18 LN-3] a dish Done before P + threshold never alerts (done and waiting on the Pass is not in flight)', () => {
    const k = new Kitchen();
    k.submit('R1', [{ id: 'K', cook: 20 * M }], pkt(17, 15));
    const P = k.state.orders.R1!.promise_ms;
    k.apply([fireEv(['K'], pkt(17, 15)), startEv('R1', 'K', pkt(17, 20)), doneEv('R1', 'K', P + TH - 1)]);
    expect(k.state.slip_due[KEY]).toBeUndefined();
    expect(slips(k.state, P + 30 * M)).toEqual([]);
  });
});

describe('[03a v1.2.18 LN-5 / EQ1-1 / EQ1-8] never late', () => {
  it('[03a v1.2.18 LN-1] held, unfired and weight-pending lines never alert, however far past P', () => {
    const k = new Kitchen();
    k.submit('H', [{ id: 'H1', cook: 10 * M }], pkt(17, 0), true);
    k.submit('U', [{ id: 'U1', cook: 10 * M }], pkt(17, 0));
    k.submit('W', [{ id: 'W1', cook: 10 * M, weigh: true }], pkt(17, 0));
    k.apply([fireEv(['W1'], pkt(17, 0))]);
    expect(k.state.lines.W1!.weight_pending).toBe(true);
    expect(k.state.slip_due[KEY]).toBeUndefined();
    expect(slips(k.state, pkt(19, 0))).toEqual([]);
  });
});

describe('[03a v1.2.18 LN-7] a sent held round', () => {
  it('[03a v1.2.18 LN-7] HeldOrderSent.promise_ms becomes every group\'s P and the order\'s promise: fired and in flight, it alerts at P + threshold + 1', () => {
    const k = new Kitchen();
    k.submit('H', [{ id: 'H1', cook: 10 * M }], pkt(18, 0), true);
    const P = pkt(18, 33);
    k.apply([orderEv('HeldOrderSent', 'H', { order_id: 'H', promise_ms: P }, pkt(18, 20))]);
    expect(k.state.orders.H!.groups['H:0']!.promise_ms).toBe(P);
    expect(k.state.orders.H!.promise_ms).toBe(P);
    k.apply([fireEv(['H1'], pkt(18, 20))]);
    expect(k.state.slip_due[KEY]).toBe(P + TH + 1);
    expect(slips(k.state, P + TH)).toEqual([]);
    expect(slips(k.state, P + TH + 1)).toMatchObject([{ order_ids: ['H'], promise: P, estimate: P + TH + 1 }]);
  });

  it('[03a v1.2.18 LN-7] without promise_ms (an event written before v1.2.18): no P, never alerts', () => {
    const k = new Kitchen();
    k.submit('H', [{ id: 'H1', cook: 10 * M }], pkt(18, 0), true);
    k.apply([orderEv('HeldOrderSent', 'H', { order_id: 'H' }, pkt(18, 20)), fireEv(['H1'], pkt(18, 20))]);
    expect(k.state.orders.H!.groups['H:0']!.promise_ms).toBeNull();
    expect(k.state.slip_due[KEY]).toBeUndefined();
    expect(slips(k.state, pkt(21, 0))).toEqual([]);
  });
});

describe('[03a v1.2.18 LN-7, lane lead H-13] planHeldSend: the send-time promise is the accept plan\'s calculation', () => {
  it('[03a v1.2.18 LN-7] a held round sent at t gets the promise a round accepted at t would get (planOrder), and the fold lands it by T', () => {
    const items: Item[] = [{ id: 'N1', cook: 8 * M }, { id: 'N2', cook: 12 * M }];
    const held = new Kitchen();
    held.submit('H', items, pkt(18, 0), true);
    const t = pkt(18, 25);
    const groups = planHeldSend(held.state, 'H', t)!;
    expect(groups).toHaveLength(1);
    const fresh = new Kitchen();
    const accept = planOrder(fresh.state, deepFreeze({
      order_id: 'A',
      order: { order_type: 'dine_in', table_id: 'T1', table_key: KEY, follow_up: false, pickup_at_ms: null },
      lines: items.map((i) => ({ ...(anItemAdded().payload as unknown as ItemAddedPayload), ...(itemFields(i) as Partial<ItemAddedPayload>), order_id: 'A', order_item_id: `A-${i.id}`, alternates: [], point_id: null, carry_ms: 0, weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null, cook_ms_override: null, return_of: null })),
    }) as ProposedOrder, t, {});
    expect(groups[0]!.promise_ms).toBe(accept.groups[0]!.promise_ms);
    expect(groups[0]!.promise_ms).toBe(groups[0]!.target_land_ms + PAD);
    expect(groups[0]!.target_land_ms).toBe(t + 12 * M);
    const P = Math.max(...groups.map((g) => g.promise_ms));
    held.apply([orderEv('HeldOrderSent', 'H', { order_id: 'H', promise_ms: P }, t)]);
    for (const id of ['N1', 'N2']) expect(held.state.lines[id]!.booked!.end).toBeLessThanOrEqual(groups[0]!.target_land_ms);
    expect(planHeldSend(held.state, 'H', t)).toBeNull(); // sent: nothing held to plan
  });
});

describe('[03a v1.2.18 LN-3, lane lead H-3] one promise per round', () => {
  it('[03a v1.2.18 LN-3 H-3] karahi + lime in one round: the lime group (earlier own P) never alerts before the round\'s P', () => {
    const k = new Kitchen();
    k.submit('R', [{ id: 'KARAHI', cook: 30 * M }, { id: 'LIME', cook: 2 * M }], pkt(19, 0));
    const order = k.state.orders.R!;
    // two groups of one round: the lime's own promise (its land + padding) is far earlier than the karahi's
    const roundP = order.groups['R:0']!.promise_ms!;
    const limeP = pkt(19, 5);
    const split = deepFreeze({
      ...k.state,
      orders: {
        ...k.state.orders,
        R: {
          ...order,
          groups: {
            'R:0': { ...order.groups['R:0']!, line_ids: ['KARAHI'] },
            'R:1': { ...order.groups['R:0']!, line_ids: ['LIME'], target_land_ms: limeP - PAD, promise_ms: limeP },
          },
        },
      },
    }) as EngineState;
    let s = deepFreeze(applyEvent(split, deepFreeze(fireEv(['KARAHI', 'LIME'], pkt(19, 0)))));
    s = deepFreeze(applyEvent(s, deepFreeze(startEv('R', 'LIME', pkt(19, 1)))));
    expect(roundP).toBeGreaterThan(limeP + TH);
    expect(slipDueOf(s)[KEY]).toBe(roundP + TH + 1);
    expect(slips(s, limeP + TH + 1)).toEqual([]);
    expect(slips(s, roundP + TH)).toEqual([]);
    expect(slips(s, roundP + TH + 1)).toMatchObject([{ order_ids: ['R'], promise: roundP }]);
  });
});
