// ⚠️ 03a v1.2.17 L-1–L-9 (owner 2026-12-05, desk QA10 R10-13 / QA11 R11-10): "Running late" against the group's promise P
// + slip_threshold_ms (never the kitchen target T); minutes_late against P; no P (held, never promised) → never late;
// EQ1-1 exclusions stand. Tests 196–200, 202, 203 (§10.3i).
// ⚠️ 03a v1.2.18 LN-3 (QA2 D2-1): the projection is no longer read — the alert is due the first instant NOW passes
// P + slip_threshold_ms while a line is in flight; the item's estimate is the raise instant. Expectations updated.
import { parseEvent, type EngineConfig, type ItemAddedPayload, type PosEvent } from '@pos/events';
import { aFireDispatched, anEngineConfigApplied, anItemAdded, anItemStarted, anOrderBatch } from '@pos/events/testing';
import { lateMinutes } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { applyEvent, getAlertIntents, initialEngineState, planOrder, type AlertIntents, type EngineState, type ProposedOrder } from '../src/index';
import { priorityDueOf, slipDueOf, slipGroupsAt } from '../src/slip';

const M = 60_000;
// PKT = UTC+5: 3:36 PM PKT on the QA day = 10:36 UTC
const pkt = (h: number, m: number, s = 0): number => Date.UTC(2026, 11, 5, h - 5, m, s);
const PAD = 180_000;
const TH = 120_000;

function deepFreeze<V>(value: V): V {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const BASE = parseEvent(anEngineConfigApplied()).payload as unknown as EngineConfig;
type Settings = EngineConfig['settings'];
let seq = 1;
const nextSeq = (n = 0): number => {
  const s = seq;
  seq += n + 1;
  return s;
};
const stamp = (e: PosEvent, t: number): PosEvent => {
  const s = nextSeq();
  return { ...e, recorded_at: t, occurred_at: t, seq: s, event_id: `01L${String(s).padStart(23, '0')}` };
};
const orderEv = (event_type: string, order_id: string, payload: Record<string, unknown>, t: number): PosEvent => stamp({ ...anItemStarted(), event_type, stream_id: order_id, payload }, t);
const fireEv = (id: string, t: number): PosEvent =>
  stamp(aFireDispatched({ stream_id: 'S1', payload: { station_id: 'S1', order_item_ids: [id], load_id: null, due_at: t, reason: 'scheduled' } }), t);
const startEv = (o: string, id: string, t: number): PosEvent => orderEv('ItemStarted', o, { order_item_id: id, started_at: t, source: 'tap' }, t);
const doneEv = (o: string, id: string, t: number): PosEvent => orderEv('ItemDone', o, { order_item_id: id, done_at: t, source: 'tap' }, t);
const servedEv = (o: string, id: string, t: number): PosEvent => orderEv('ItemServed', o, { order_item_ids: [id], source: 'tap' }, t);

type Item = { id: string; cook: number; weigh?: boolean; maxDelay?: number };
type Opts = { type?: 'takeaway' | 'dine_in'; held?: boolean; pickup?: number };
const keyOf = (order_id: string, o: Opts): string => (o.type === 'dine_in' ? 'dine_in:SEAT8' : `takeaway:${order_id}`);

function itemFields(i: Item): Record<string, unknown> {
  const base = { station_id: 'S1', cook_time_ms: i.cook, prep_buffer_ms: 0, serve_mode: 'sync', ...(i.maxDelay === undefined ? {} : { max_delay_ms: i.maxDelay }) };
  return i.weigh === true ? { ...base, quantity: null, sale_unit: 'g' } : { ...base, quantity: 1 };
}

class Kitchen {
  state: EngineState;
  constructor(settings: Partial<Settings> = {}) {
    const cfg = anEngineConfigApplied({
      recorded_at: pkt(9, 0),
      occurred_at: pkt(9, 0),
      seq: nextSeq(),
      payload: { stations: [{ ...BASE.stations[0]!, station_id: 'S1', name: 'S1', capacity: 2, policy: 'waada_guard' }], settings: { ...BASE.settings, slip_threshold_ms: TH, ...settings } },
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
  submit(order_id: string, items: Item[], now: number, o: Opts = {}): void {
    const order = { order_type: o.type ?? 'takeaway', table_id: o.type === 'dine_in' ? 'T8' : null, table_key: keyOf(order_id, o), follow_up: false, pickup_at_ms: o.pickup ?? null } as const;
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
    this.apply(o.held === true ? [events[0]!, orderEv('OrderHeld', order_id, { order_id }, now), ...events.slice(1)] : events);
  }
}

const slips = (s: EngineState, t: number): AlertIntents['slips'] => getAlertIntents(s, t).slips;

// One QA token: sent at `sent`, one sync dish of `cook` on a free station, fired at once (nobody taps Start).
function token(order_id: string, sent: number, cook: number, o: Opts = {}): { k: Kitchen; T: number; P: number } {
  const k = new Kitchen();
  k.submit(order_id, [{ id: `${order_id}-A`, cook }], sent, o);
  const fire = k.state.lines[`${order_id}-A`]!.fire_ms!;
  expect(fire).toBe(sent); // a free station: the dish is due at once
  k.apply([fireEv(`${order_id}-A`, sent)]);
  const g = k.state.orders[order_id]!.groups[`${order_id}:0`]!;
  return { k, T: g.target_land_ms, P: g.promise_ms! };
}

describe('[03a v1.2.17 test 196] QA10 R10-13 / QA11 R11-10: the two tokens', () => {
  it('Token 11 (sent 3:36, ready-by 3:59): no "Running late" at 3:38; due only once 3:59 + threshold is at risk', () => {
    const { k, T, P } = token('TOKEN11', pkt(15, 36), 20 * M);
    expect(T).toBe(pkt(15, 56));
    expect(P).toBe(pkt(15, 59)); // the token's ready-by (T + padding)
    expect(P - T).toBe(PAD);
    // was: past T + 2 min at 3:38:00.001 → "Running late" 21 min before the ready-by
    expect(slips(k.state, pkt(15, 38))).toEqual([]);
    expect(slips(k.state, pkt(15, 38) + 1)).toEqual([]);
    expect(slips(k.state, pkt(15, 41))).toEqual([]);
    // ⚠️ 03a v1.2.18 LN-3: due once NOW passes P + 2 min = 4:01 (v1.2.17: the projection t + 20 min, at 3:41:00.001)
    expect(slips(k.state, pkt(15, 41) + 1)).toEqual([]);
    expect(k.state.slip_due['takeaway:TOKEN11']).toBe(pkt(16, 1) + 1);
    expect(k.state.next_alert_due_at).toBe(pkt(16, 1) + 1);
    expect(slips(k.state, pkt(16, 1))).toEqual([]);
    expect(slips(k.state, pkt(16, 1) + 1).map((x) => x.order_ids)).toEqual([['TOKEN11']]);
  });

  it('Token 12 (sent 3:37, ready-by 4:02): no alert at 3:39; due 4:04:00.001 (03a v1.2.18 LN-3)', () => {
    const { k, P } = token('TOKEN12', pkt(15, 37), 22 * M);
    expect(P).toBe(pkt(16, 2));
    expect(slips(k.state, pkt(15, 39))).toEqual([]);
    expect(k.state.slip_due['takeaway:TOKEN12']).toBe(pkt(16, 4) + 1);
  });

  it('a token Started at its fire and Done by its ready-by: never late', () => {
    const { k } = token('TOKEN11', pkt(15, 36), 20 * M);
    k.apply([startEv('TOKEN11', 'TOKEN11-A', pkt(15, 36)), doneEv('TOKEN11', 'TOKEN11-A', pkt(15, 56))]);
    expect(k.state.slip_due['takeaway:TOKEN11']).toBeUndefined();
    for (const t of [pkt(15, 38), pkt(15, 59), pkt(16, 10)]) expect(slips(k.state, t)).toEqual([]);
  });
});

describe('[03a v1.2.17 test 197] a dine-in table: against its "Food together at"', () => {
  it('fired at once, never started: nothing at T + threshold; due once P + threshold is passed', () => {
    const { k, T, P } = token('T8R1', pkt(20, 0), 20 * M, { type: 'dine_in' });
    expect(P).toBe(T + PAD);
    expect(slips(k.state, T - 20 * M + TH + 1)).toEqual([]); // was: late here
    // ⚠️ 03a v1.2.18 LN-3: not at the v1.2.17 projected crossing either; due at P + threshold + 1
    expect(slips(k.state, P + TH - 20 * M + 1)).toEqual([]);
    expect(k.state.slip_due['dine_in:SEAT8']).toBe(P + TH + 1);
    expect(slips(k.state, P + TH + 1).map((x) => x.table_key)).toEqual(['dine_in:SEAT8']);
  });
});

describe('[03a v1.2.18 LN-2, test 198] a real miss: minutes_late = now − P at the raise', () => {
  it('Token 11 Started at 3:45 (lands 4:05): nothing at 3:45; raised at 4:01:00.001 with P = 3:59, estimate = the raise, minutes_late 3', () => {
    const { k, T, P } = token('TOKEN11', pkt(15, 36), 20 * M);
    k.apply([startEv('TOKEN11', 'TOKEN11-A', pkt(15, 45))]);
    expect(slips(k.state, pkt(15, 45))).toEqual([]); // v1.2.17: raised here (its projection 4:05 past 4:01)
    const raise = P + TH + 1;
    const [slip] = slips(k.state, raise);
    expect(slip).toMatchObject({ table_key: 'takeaway:TOKEN11', order_ids: ['TOKEN11'], estimate: raise, target: T, promise: P });
    expect(lateMinutes(slip!.estimate, slip!.promise)).toBe(3);
  });
});

describe('[03a v1.2.17 test 199] target missed, promise safe: no alert (L-3)', () => {
  it('a COOKING line Done at 3:58:30 (past T + 2 min, within P + 2 min) raises nothing; priority still reads T', () => {
    const k = new Kitchen();
    k.submit('TOKEN11', [{ id: 'A', cook: 20 * M, maxDelay: 60_000 }], pkt(15, 36));
    k.apply([fireEv('A', pkt(15, 36)), startEv('TOKEN11', 'A', pkt(15, 38, 30))]);
    const T = k.state.orders.TOKEN11!.groups['TOKEN11:0']!.target_land_ms;
    expect(pkt(15, 58, 30)).toBeGreaterThan(T + TH);
    // ⚠️ 03a v1.2.18 LN-3: in flight, the key waits for P + threshold (now), never for T
    for (const t of [pkt(15, 50), pkt(15, 58, 30), pkt(16, 1)]) expect(slips(k.state, t)).toEqual([]);
    k.apply([doneEv('TOKEN11', 'A', pkt(15, 58, 30))]);
    expect(k.state.slip_due['takeaway:TOKEN11']).toBeUndefined();
    expect(slips(k.state, pkt(16, 5))).toEqual([]);
  });
});

describe('[03a v1.2.17 test 200] EQ1-1 still holds past P + threshold (L-4)', () => {
  it('unfired, held, served and weight-pending lines never raise "Running late"; the fired line does', () => {
    const k = new Kitchen();
    k.submit('O-UNFIRED', [{ id: 'U', cook: 10 * M }], pkt(15, 0));
    k.submit('O-HELD', [{ id: 'H', cook: 10 * M }], pkt(15, 0), { held: true });
    k.submit('O-WEIGH', [{ id: 'W', cook: 10 * M, weigh: true }], pkt(15, 0));
    k.submit('O-SERVED', [{ id: 'SV', cook: 10 * M }], pkt(15, 0));
    k.apply([fireEv('SV', pkt(15, 0)), doneEv('O-SERVED', 'SV', pkt(15, 40)), servedEv('O-SERVED', 'SV', pkt(15, 41))]);
    expect(slips(k.state, pkt(17, 0))).toEqual([]);
    k.submit('O-FIRED', [{ id: 'F', cook: 10 * M }], pkt(15, 0));
    k.apply([fireEv('F', k.state.lines.F!.fire_ms!)]);
    expect(slips(k.state, pkt(17, 0)).map((x) => x.order_ids)).toEqual([['O-FIRED']]);
  });
});

describe('[03a v1.2.17 test 202] no promise → never running late (L-8)', () => {
  it('a held round has no P: sent, fired and never started for 60 min → no slip, no slip_due; priority still works from T', () => {
    const k = new Kitchen();
    k.submit('O-H', [{ id: 'H', cook: 10 * M, maxDelay: 60_000 }], pkt(19, 0), { held: true });
    expect(k.state.orders['O-H']!.groups['O-H:0']!.promise_ms).toBeNull();
    k.apply([orderEv('HeldOrderSent', 'O-H', { order_id: 'O-H' }, pkt(19, 20))]);
    expect(k.state.orders['O-H']!.groups['O-H:0']!.promise_ms).toBeNull();
    expect(k.state.priority_due['O-H:0']).toBeDefined(); // L-3: the kitchen's priority still reads T + max delay
    k.apply([fireEv('H', pkt(19, 20))]);
    expect(k.state.slip_due[`takeaway:O-H`]).toBeUndefined();
    expect(slips(k.state, pkt(20, 20))).toEqual([]);
  });

  it('a group with no stored promise (a v1.2.16 snapshot) keeps the R6 reading: T + the order padding', () => {
    const { k, T } = token('OLD', pkt(15, 36), 20 * M);
    const order = k.state.orders.OLD!;
    const g = { ...order.groups['OLD:0']! };
    delete g.promise_ms;
    const old = { ...k.state, orders: { ...k.state.orders, OLD: { ...order, groups: { 'OLD:0': g } } } } as EngineState;
    expect(slipDueOf(old)['takeaway:OLD']).toBe(T + PAD + TH + 1); // ⚠️ 03a v1.2.18 LN-3
  });
});

describe('[03a v1.2.17 test 203] past P, then Served: the alert closes', () => {
  it('the slip resolves when the line is done and served; no new slip follows', () => {
    const { k, P } = token('TOKEN11', pkt(15, 36), 20 * M);
    k.apply([startEv('TOKEN11', 'TOKEN11-A', pkt(15, 45))]);
    const raise = P + TH + 1; // ⚠️ 03a v1.2.18 LN-3
    const [slip] = slips(k.state, raise);
    k.apply([
      orderEv('SlipWarned', 'TOKEN11', { table_key: slip!.table_key, order_ids: slip!.order_ids, alert_id: 'AL1', estimated_land_ms: slip!.estimate, target_land_ms: slip!.target, promise_ms: slip!.promise }, raise),
    ]);
    expect(k.state.slips['takeaway:TOKEN11']!.alert_id).toBe('AL1');
    k.apply([doneEv('TOKEN11', 'TOKEN11-A', pkt(16, 5)), servedEv('TOKEN11', 'TOKEN11-A', pkt(16, 6))]);
    const intents = getAlertIntents(k.state, pkt(16, 6));
    expect(intents.resolved).toEqual([{ table_key: 'takeaway:TOKEN11', alert_id: 'AL1' }]);
    expect(intents.slips).toEqual([]);
  });
});

describe('[03a v1.2.17 review H-1] a key with an older slip record: each group against its own promise', () => {
  it('a later on-time round on the table is not "late" from the old record; a held round (no P) never is', () => {
    const k = new Kitchen();
    k.submit('R1', [{ id: 'A', cook: 20 * M }], pkt(20, 0), { type: 'dine_in' });
    k.apply([fireEv('A', pkt(20, 0))]);
    const due = k.state.slip_due['dine_in:SEAT8']!;
    const [slip] = slips(k.state, due);
    k.apply([
      orderEv('SlipWarned', 'R1', { table_key: slip!.table_key, order_ids: slip!.order_ids, alert_id: 'AL1', estimated_land_ms: slip!.estimate, target_land_ms: slip!.target, promise_ms: slip!.promise }, due),
      orderEv('AlertClosed', 'R1', { alert_id: 'AL1', reason: 'done', by_staff_id: null, note: null }, due + 1),
      startEv('R1', 'A', due + 2), // still cooking: the key stays unresolved, its record (alert closed) is kept
    ]);
    expect(k.state.slips['dine_in:SEAT8']).toMatchObject({ alert_id: null, last_estimate: slip!.estimate });
    // round 2 at 20:30, 10 min dish fired at once: lands 20:40, P 20:43 — the old record's last_estimate + 2 min is far earlier
    k.submit('R2', [{ id: 'B', cook: 10 * M }], pkt(20, 30), { type: 'dine_in' });
    k.apply([fireEv('B', pkt(20, 30))]);
    const P2 = k.state.orders.R2!.groups['R2:0']!.promise_ms!;
    expect(slip!.estimate + TH).toBeLessThan(P2 + TH);
    // ⚠️ 03a v1.2.18 LN-3: R2 is measured against its own P (level P2 + threshold, crossing + 1); R1, still cooking, is
    // re-raised threshold after its raise (D44) — R2 is never on that card.
    const r2 = slipGroupsAt(k.state, 'dine_in:SEAT8', pkt(20, 31)).find((g) => g.order_id === 'R2')!;
    expect(r2.level).toBe(P2 + TH);
    expect(r2.crossing).toBe(P2 + TH + 1);
    expect(k.state.slip_due['dine_in:SEAT8']).toBe(due + TH + 1);
    expect(slips(k.state, pkt(20, 31)).map((x) => x.order_ids)).toEqual([['R1']]);
    // a held round on the same key, sent and fired, never slips (no P), even past every level
    k.submit('R3', [{ id: 'C', cook: 10 * M }], pkt(20, 31), { type: 'dine_in', held: true });
    k.apply([orderEv('HeldOrderSent', 'R3', { order_id: 'R3' }, pkt(20, 32)), fireEv('C', pkt(20, 32)), startEv('R2', 'B', pkt(20, 32)), doneEv('R1', 'A', pkt(20, 40))]);
    expect(slips(k.state, pkt(23, 0)).flatMap((x) => x.order_ids)).not.toContain('R3');
  });
});

describe('[03a v1.2.17 review H-2 (a)] a takeaway pickup the kitchen makes: P is the pickup on the token', () => {
  it('a land inside (pickup − padding, pickup] keeps P = the pickup (RT-1), not land + padding', () => {
    const k = new Kitchen();
    const pickup = pkt(15, 57); // the dish lands 3:56 (3:36 + 20 min): inside (3:54, 3:57]
    k.submit('TOKEN13', [{ id: 'A', cook: 20 * M }], pkt(15, 36), { pickup });
    const g = k.state.orders.TOKEN13!.groups['TOKEN13:0']!;
    expect(g.target_land_ms).toBe(pkt(15, 56));
    expect(k.state.orders.TOKEN13!.promise_ms).toBe(pkt(15, 59)); // OrderPlaced's promise as written
    expect(g.promise_ms).toBe(pickup); // the token's ready-by
    k.apply([fireEv('A', k.state.lines.A!.fire_ms!)]);
    expect(k.state.slip_due['takeaway:TOKEN13']).toBe(pickup + TH + 1); // ⚠️ 03a v1.2.18 LN-3
  });
});
