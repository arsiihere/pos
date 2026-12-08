import { DomainError } from '@pos/domain';
import { parseEvent, type EngineConfig, type ItemAddedPayload, type PosEvent } from '@pos/events';
import { anEngineConfigApplied, anItemAdded, anOrderBatch } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import {
  addInterval,
  applyEvent,
  calculateETA,
  checkOrderable,
  initialEngineState,
  isEngineLine,
  planOrder,
  pullEarly,
  getTickIntents,
  paddingOf,
  type EngineState,
  type PlanResult,
  type ProposedOrder,
} from '../src/index';

const T0 = 1_761_000_000_000;
const COOK = 1_200_000;
const PAD = 180_000;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const S1 = (parseEvent(anEngineConfigApplied()).payload as unknown as EngineConfig).stations[0]!;
type StationCfg = EngineConfig['stations'][number];

function config(stations: Array<Partial<StationCfg>>, settings?: Record<string, unknown>): PosEvent {
  const base = anEngineConfigApplied().payload as unknown as EngineConfig;
  return deepFreeze(
    anEngineConfigApplied({
      recorded_at: T0 - 60_000,
      occurred_at: T0 - 60_000,
      payload: { stations: stations.map((s) => ({ ...S1, ...s })), settings: { ...base.settings, ...settings } },
    }),
  );
}

function fold(events: PosEvent[], state: EngineState = initialEngineState()): EngineState {
  let s = deepFreeze(state);
  for (const e of events) s = deepFreeze(applyEvent(s, deepFreeze(e)));
  return s;
}

// Existing bookings on a station's profile (another order's planned intervals), as plain state.
function withBookings(state: EngineState, station_id: string, bookings: Array<[number, number, number?]>): EngineState {
  const st = state.stations[station_id]!;
  let profile = st.profile;
  for (const [start, end, units] of bookings) profile = addInterval(profile, { start, end }, units ?? 1);
  return deepFreeze({ ...state, stations: { ...state.stations, [station_id]: { ...st, profile } } });
}

type LineSpec = { id: string; item?: Partial<ItemAddedPayload>; engine?: Partial<ProposedOrder['lines'][number]> };

function proposed(lines: LineSpec[], order?: Partial<ProposedOrder['order']>, order_id = 'O1'): ProposedOrder {
  const base = anItemAdded().payload as unknown as ItemAddedPayload;
  return deepFreeze({
    order_id,
    order: { order_type: 'dine_in', table_id: 'T12', table_key: 'dine_in:T12', follow_up: false, pickup_at_ms: null, ...order },
    lines: lines.map((l) => ({
      ...base,
      order_id,
      order_item_id: l.id,
      ...l.item,
      alternates: [],
      point_id: null,
      carry_ms: 0,
      weight_pct: 100,
      max_early_ms: 60_000,
      max_late_ms: null,
      max_carry_ms: null,
      cook_ms_override: null,
      return_of: null,
      ...l.engine,
    })),
  });
}

// The §4.2 batch 02 would append from a plan: OrderPlaced with the plan's groups and lines, then ItemAdded × n.
function batchFrom(p: ProposedOrder, plan: PlanResult, recorded_at: number, seq = 10): PosEvent[] {
  const byId = new Map(plan.lines.map((l) => [l.order_item_id, l]));
  return anOrderBatch({
    order_id: p.order_id,
    recorded_at,
    seq,
    lines: p.lines.map((l) => {
      const { alternates, point_id, carry_ms, weight_pct, max_early_ms, max_late_ms, max_carry_ms, cook_ms_override, return_of, ...item } = l;
      void cook_ms_override;
      void return_of;
      const planned = byId.get(l.order_item_id);
      return {
        order_item_id: l.order_item_id,
        item,
        line: {
          station_id: planned?.station_id ?? l.station_id,
          alternates,
          point_id,
          carry_ms,
          from_stock: planned?.from_stock ?? false,
          weight_pct,
          max_early_ms,
          max_late_ms,
          max_carry_ms,
        },
      };
    }),
    order: { order_type: p.order.order_type, pickup_at_ms: p.order.pickup_at_ms, groups: plan.groups },
  });
}

function group(plan: PlanResult, id: string) {
  return plan.groups.find((g) => g.group_id === id)!;
}
function eta(plan: PlanResult, id: string): number {
  return plan.lines.find((l) => l.order_item_id === id)!.eta_ms;
}

describe('@pos/engine planOrder / calculateETA / checkOrderable: hold-and-fire, target and promise (§3.5.1)', () => {
  it('[03a #17] P = T + padding: branch per order type, station override, max over the group stations; FIFO / EDF padding 0', () => {
    const state = fold([
      config(
        [
          { station_id: 'S1' },
          { station_id: 'S2', promise_padding_ms: 600_000 },
          { station_id: 'S3', policy: 'fifo', promise_padding_ms: 900_000 },
          { station_id: 'S4', policy: 'edf' },
        ],
        { promise_padding_takeaway_ms: 300_000 },
      ),
    ]);

    // Branch padding per order type.
    const dine = planOrder(state, proposed([{ id: 'L1' }]), T0, {});
    expect(dine.groups).toEqual([{ group_id: 'O1:0', target_land_ms: T0 + COOK, promise_ms: T0 + COOK + PAD, order_item_ids: ['L1'] }]);
    const take = planOrder(state, proposed([{ id: 'L1' }], { order_type: 'takeaway', table_key: 'takeaway:O1', table_id: null }), T0, {});
    expect(group(take, 'O1:0').promise_ms).toBe(T0 + COOK + 300_000);

    // The station override wins over the branch value; the group takes the max over its stations.
    const mixed = planOrder(state, proposed([{ id: 'L1' }, { id: 'L2', item: { station_id: 'S2' } }]), T0, {});
    expect(group(mixed, 'O1:0')).toEqual({ group_id: 'O1:0', target_land_ms: T0 + COOK, promise_ms: T0 + COOK + 600_000, order_item_ids: ['L1', 'L2'] });

    // FIFO and EDF lines use padding 0 (their own override is ignored, D3); max with a Waada Guard station.
    for (const s of ['S3', 'S4']) {
      const alone = planOrder(state, proposed([{ id: 'L1', item: { station_id: s } }]), T0, {});
      expect(group(alone, 'O1:0').promise_ms).toBe(group(alone, 'O1:0').target_land_ms);
      const withWg = planOrder(state, proposed([{ id: 'L1', item: { station_id: s } }, { id: 'L2' }]), T0, {});
      expect(group(withWg, 'O1:0').promise_ms).toBe(group(withWg, 'O1:0').target_land_ms + PAD);
    }

    // An immediate line is its own group: target = its land time, promise = target + its station's padding.
    const imm = planOrder(
      state,
      proposed([
        { id: 'L1' },
        { id: 'I1', item: { serve_mode: 'immediate', cook_time_ms: 300_000, station_id: 'S2' } },
        { id: 'I2', item: { serve_mode: 'immediate', cook_time_ms: 300_000, station_id: 'S4' } },
      ]),
      T0,
      {},
    );
    expect(imm.groups).toEqual([
      { group_id: 'O1:0', target_land_ms: T0 + COOK, promise_ms: T0 + COOK + PAD, order_item_ids: ['L1'] },
      { group_id: 'O1:1', target_land_ms: T0 + 300_000, promise_ms: T0 + 300_000 + 600_000, order_item_ids: ['I1'] },
      { group_id: 'O1:2', target_land_ms: T0 + 300_000, promise_ms: T0 + 300_000, order_item_ids: ['I2'] },
    ]);
    expect(eta(imm, 'I1')).toBe(T0 + 300_000);
  });

  it('[03a #31] delivery: T = max(pickup_at_ms, loop result); the lines are held to land at T', () => {
    const state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const pickup = T0 + 3_600_000;
    const p = proposed([{ id: 'L1', engine: { carry_ms: 30_000 }, item: { prep_buffer_ms: 60_000 } }], {
      order_type: 'delivery',
      table_id: null,
      table_key: 'delivery:O1',
      pickup_at_ms: pickup,
    });
    const plan = planOrder(state, p, T0, {});
    expect(group(plan, 'O1:0').target_land_ms).toBe(pickup);
    expect(group(plan, 'O1:0').promise_ms).toBe(pickup + PAD);
    expect(eta(plan, 'L1')).toBe(pickup);

    // The fold of the batch holds the line: its station interval ends at T − carry.
    const s = fold(batchFrom(p, plan, T0), state);
    expect(s.lines.L1!.booked).toEqual({ start: pickup - 30_000 - COOK, end: pickup - 30_000, units: 1 });
    expect(s.lines.L1!.fire_ms).toBe(pickup - 30_000 - COOK - 60_000);
    expect(s.lines.L1!.deadline_ms).toBe(s.lines.L1!.fire_ms);

    // A pickup earlier than the kitchen can make it: the loop result wins.
    const busy = withBookings(state, 'S1', [[T0, T0 + 4_000_000]]);
    const late = planOrder(busy, p, T0, {});
    expect(group(late, 'O1:0').target_land_ms).toBe(T0 + 4_000_000 + COOK + 30_000);
    // No pickup: the loop result (the line's earliest land).
    const now = planOrder(state, proposed([{ id: 'L1' }], { order_type: 'delivery', table_id: null, table_key: 'delivery:O1' }), T0, {});
    expect(group(now, 'O1:0').target_land_ms).toBe(T0 + COOK);
  });

  it('[03a #31, #178] same-station pickup reserves sync first and places the immediate before it', () => {
    const state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const pickup = T0 + 3_600_000;
    const order = proposed([
      { id: 'burger', item: { cook_time_ms: 600_000 } },
      { id: 'fries', item: { serve_mode: 'immediate', cook_time_ms: 300_000 } },
    ], { order_type: 'delivery', pickup_at_ms: pickup });
    const plan = planOrder(state, order, T0, {});
    const live = fold(batchFrom(order, plan, T0), state);
    expect(live.lines.burger!.fire_ms).toBe(pickup - 600_000);
    expect(live.lines.fries!.fire_ms).toBe(pickup - 900_000);
    expect(live.lines.fries!.deadline_ms).toBe(pickup - 300_000);
    expect(eta(plan, 'fries')).toBe(pickup);
    expect(plan.groups.map(g => [g.target_land_ms, g.promise_ms])).toEqual([
      [pickup, pickup + PAD], [pickup, pickup + PAD],
    ]);
  });

  it('[03a #179, #181] pickup uses ready and stock durations and reports an unavoidable late arrival', () => {
    const state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const pickup = T0 + 3_600_000;
    const order = proposed([
      { id: 'ready', engine: { carry_ms: 30_000 }, item: { serve_mode: 'immediate', cook_time_ms: 0 } },
      { id: 'stock', engine: { carry_ms: 30_000 }, item: { serve_mode: 'immediate', cook_time_ms: 600_000, stock_time_ms: 120_000, prep_buffer_ms: 60_000 } },
    ], { pickup_at_ms: pickup });
    const plan = planOrder(state, order, T0, { stock: true });
    expect(plan.lines.map(l => l.eta_ms)).toEqual([pickup, pickup]);
    const live = fold(batchFrom(order, plan, T0), state);
    expect(live.lines.ready!.fire_ms).toBe(pickup - 30_000);
    expect(live.lines.ready!.booked).toMatchObject({ start: pickup - 30_000, end: pickup - 30_000 });
    expect(live.lines.stock!.fire_ms).toBe(pickup - 210_000);
    const busy = withBookings(state, 'S1', [[T0, pickup + 600_000]]);
    const late = planOrder(busy, order, T0, { stock: true });
    expect(eta(late, 'stock')).toBe(pickup + 600_000 + 120_000 + 30_000);
    expect(group(late, 'O1:1').target_land_ms).toBe(eta(late, 'stock'));
  });

  it.each([0, 60_000])('[03a #178] two shakes with %i ms early allowance both land by pickup', (early) => {
    const state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const pickup = T0 + 3_600_000;
    const order = proposed(['first', 'second'].map(id => ({
      id, item: { serve_mode: 'immediate', cook_time_ms: 120_000 }, engine: { max_early_ms: early },
    })), { pickup_at_ms: pickup });
    const plan = planOrder(state, order, T0, {});
    const live = fold(batchFrom(order, plan, T0), state);
    expect(live.lines.first!.fire_ms).toBe(pickup - 120_000);
    expect(live.lines.second!.booked!.end).toBe(live.lines.first!.fire_ms);
    expect(plan.lines.map(l => l.eta_ms)).toEqual([pickup, pickup]);
  });

  it('[03a #185] pass 1 keeps five pickup drinks on time when their windows overlap', () => {
    let state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const pickup = T0 + 3_600_000;
    for (let i = 0; i < 6; i++) {
      const id = String(i);
      const now = T0 + i * 60_000;
      const order = proposed([{ id, item: { serve_mode: 'immediate', cook_time_ms: 120_000 } }],
        { pickup_at_ms: i < 5 ? pickup : null }, 'O' + id);
      const plan = planOrder(state, order, now, {});
      state = fold(batchFrom(order, plan, now), state);
      for (const line of Object.values(state.lines)) {
        expect(line.booked!.end).toBeLessThanOrEqual(pickup);
        expect(line.fire_ms!).toBeGreaterThanOrEqual(now);
      }
      if (i === 0) {
        const earliest = pickup - 180_000;
        expect(pullEarly(state, 'S1', 1, earliest - 1)?.payload.order_item_ids).toEqual([id]); // ⚠️ 03a v1.2.16 EQ1-5: no early window
        expect(getTickIntents(state, earliest - 1).some(d => d.event_type === 'FireDispatched')).toBe(false);
        expect(pullEarly(state, 'S1', 1, earliest)?.payload.order_item_ids).toEqual([id]);
      }
    }
  });

  it('[03a BF-2] planOrder uses the from_stock map (stock_time_ms when true, the full cook when false); calculateETA without it = fresh', () => {
    const state = fold([config([{ station_id: 'S1' }])]);
    const p = proposed([{ id: 'L1', item: { stock_time_ms: 300_000 } }]);

    const stock = planOrder(state, p, T0, { L1: true });
    expect(group(stock, 'O1:0').target_land_ms).toBe(T0 + 300_000);
    expect(stock.lines).toEqual([{ order_item_id: 'L1', station_id: 'S1', alternates: [], point_id: null, carry_ms: 0, from_stock: true, eta_ms: T0 + 300_000 }]);

    const fresh = planOrder(state, p, T0, { L1: false });
    expect(group(fresh, 'O1:0').target_land_ms).toBe(T0 + COOK);
    expect(fresh.lines[0]!.from_stock).toBe(false);

    const preview = calculateETA(state, p, T0);
    expect(preview).toEqual(fresh);
    expect(calculateETA(state, p, T0, { L1: true })).toEqual(stock);
    // Pure: same result twice, state untouched (deep-frozen above), stock claims unchanged.
    expect(planOrder(state, p, T0, { L1: true })).toEqual(stock);
    expect(state.stock).toEqual({});
  });

  it('[03a BF-2] checkOrderable: a line whose only station is paused → STATION_PAUSED { station_id }; an unpaused alternate keeps it orderable', () => {
    const cfg = fold([config([{ station_id: 'S1' }, { station_id: 'S2' }])]);
    const paused = deepFreeze({ ...cfg, stations: { ...cfg.stations, S1: { ...cfg.stations.S1!, paused: true } } });
    const p = proposed([{ id: 'L1' }]);

    expect(() => checkOrderable(cfg, p)).not.toThrow();
    let err: unknown;
    try {
      checkOrderable(paused, p);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe('STATION_PAUSED');
    expect((err as DomainError).details).toEqual({ station_id: 'S1' });
    // planOrder / calculateETA run the check first (§3.5.1 step 1).
    expect(() => planOrder(paused, p, T0, {})).toThrow(DomainError);
    expect(() => calculateETA(paused, p, T0)).toThrow(DomainError);

    // An allowed alternate that is not paused: the line is not routed only to a paused station.
    const alt = proposed([{ id: 'L1', engine: { alternates: [{ station_id: 'S2', carry_ms: 0, home: false }] } }]);
    expect(() => checkOrderable(paused, alt)).not.toThrow();
    // A deal line (no engine line) on a paused station is never checked.
    const deal = proposed([{ id: 'D1', item: { line_kind: 'deal', station_id: null, serve_mode: null } }]);
    expect(() => checkOrderable(paused, deal)).not.toThrow();
  });

  it('[03a AD-4] Review Focus 1: a 4-unit line on a capacity-3 station gets a finite T and promise; planOrder appends nothing', () => {
    const state = fold([config([{ station_id: 'S1', capacity: 3 }])]);
    const p = proposed([{ id: 'L1', item: { quantity: 4 } }]);
    const plan = planOrder(state, p, T0, {});
    // ceil(4 / 3) = 2 rounds of the whole station.
    expect(group(plan, 'O1:0').target_land_ms).toBe(T0 + 2 * COOK);
    expect(group(plan, 'O1:0').promise_ms).toBe(T0 + 2 * COOK + PAD);
    expect(Number.isFinite(group(plan, 'O1:0').promise_ms)).toBe(true);
    expect(state.diagnostics).toEqual([]);
    expect(Object.keys(plan).sort()).toEqual(['groups', 'lines']);

    // The fold books what occupancy says and appends the over_capacity diagnostic (AD-4).
    const s = fold(batchFrom(p, plan, T0), state);
    expect(s.lines.L1!.booked).toEqual({ start: T0, end: T0 + 2 * COOK, units: 3 });
    expect(s.diagnostics).toEqual([
      expect.objectContaining({ kind: 'over_capacity', order_item_id: 'L1', station_id: 'S1', detail: { units: 4, capacity: 3 } }),
    ]);
  });

  it('[03a §3.5.1] planOrder and the fold at awaiting = 0 give the same placement for the same (state, now)', () => {
    let state = fold([config([{ station_id: 'S1', capacity: 1 }, { station_id: 'S2', capacity: 2 }])]);
    state = withBookings(state, 'S1', [[T0 + 100_000, T0 + 700_000]]);
    state = withBookings(state, 'S2', [[T0, T0 + 900_000, 2]]);
    const p = proposed([
      { id: 'A', item: { cook_time_ms: 600_000 } },
      { id: 'I', item: { serve_mode: 'immediate', cook_time_ms: 200_000, station_id: 'S2' } },
      { id: 'B', item: { cook_time_ms: 400_000, station_id: 'S2', prep_buffer_ms: 30_000 }, engine: { carry_ms: 20_000 } },
      { id: 'C', item: { cook_time_ms: 300_000 } },
    ]);
    const plan = planOrder(state, p, T0, {});
    const s = fold(batchFrom(p, plan, T0), state);
    const T = group(plan, 'O1:0').target_land_ms;
    for (const l of plan.lines) {
      const line = s.lines[l.order_item_id]!;
      expect(line.booked!.end + line.carry_ms).toBe(l.eta_ms);
      expect(line.fire_ms).toBe(line.booked!.start - line.prep_ms);
      if (line.serve_mode === 'sync') expect(line.booked!.end).toBeLessThanOrEqual(T - line.carry_ms);
    }
    // The stored targets are the plan's (never recomputed by the fold, #18).
    expect(s.orders.O1!.groups['O1:0']!.target_land_ms).toBe(T);
    expect(s.orders.O1!.target_land_ms).toBe(Math.max(...plan.groups.map((g) => g.target_land_ms)));
    // Same-station sync siblings A and C (capacity 1) are serialised; the last one lands at T.
    expect(Math.max(eta(plan, 'A'), eta(plan, 'C'))).toBe(T);
  });

  it('[03a §3.5.1] property, 60 seeds: no sync line ends past T − carry, no station over capacity, fire ≥ now, planOrder = fold', () => {
    let seed = 7;
    const rnd = (n: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % n;
    };
    for (let run = 0; run < 60; run++) {
      const caps = [1 + rnd(3), 1 + rnd(3)];
      let state = fold([config([{ station_id: 'S1', capacity: caps[0]! }, { station_id: 'S2', capacity: caps[1]! }])]);
      for (const [i, st] of ['S1', 'S2'].entries()) {
        const bookings: Array<[number, number, number]> = [];
        for (let k = 0; k < 4; k++) {
          const start = T0 + rnd(2_000) * 1_000;
          bookings.push([start, start + (1 + rnd(900)) * 1_000, 1 + rnd(caps[i]!)]);
        }
        state = withBookings(state, st, bookings);
      }
      const n = 1 + rnd(4);
      const specs: LineSpec[] = [];
      for (let k = 0; k < n; k++) {
        specs.push({
          id: `L${k}`,
          item: {
            station_id: rnd(2) === 0 ? 'S1' : 'S2',
            serve_mode: rnd(4) === 0 ? 'immediate' : 'sync',
            cook_time_ms: (1 + rnd(900)) * 1_000,
            prep_buffer_ms: rnd(3) * 30_000,
            quantity: 1 + rnd(4),
          },
          engine: { carry_ms: rnd(3) * 10_000 },
        });
      }
      const p = proposed(specs);
      const now = T0 + rnd(500) * 1_000;
      const plan = planOrder(state, p, now, {});
      const s = fold(batchFrom(p, plan, now, 10 + run * 20), state);
      const T = plan.groups.find((g) => g.order_item_ids.some((id) => s.lines[id]!.serve_mode === 'sync'))?.target_land_ms;
      for (const l of plan.lines) {
        const line = s.lines[l.order_item_id]!;
        expect(line.booked!.end + line.carry_ms).toBe(l.eta_ms);
        expect(line.fire_ms!).toBeGreaterThanOrEqual(now);
        if (line.serve_mode === 'sync') expect(line.booked!.end).toBeLessThanOrEqual(T! - line.carry_ms);
      }
      for (const st of ['S1', 'S2']) {
        const prof = s.stations[st]!.profile;
        const cap = s.stations[st]!.capacity;
        const before = state.stations[st]!.profile;
        // Only the new lines are checked against capacity (the random bookings may already exceed it).
        if (Math.max(0, ...before.u) <= cap) expect(Math.max(0, ...prof.u)).toBeLessThanOrEqual(cap);
      }
    }
  });
});

describe('@pos/engine isEngineLine (§3.2)', () => {
  it('[03a §3.2] exported from the package index: a station and line_kind ≠ deal (02b §3.3 food rules import it)', () => {
    expect(isEngineLine({ station_id: 'st-1', line_kind: 'item' })).toBe(true);
    expect(isEngineLine({ station_id: 'st-1', line_kind: 'deal_part' })).toBe(true);
    expect(isEngineLine({ station_id: 'st-1', line_kind: 'option_child' })).toBe(true);
    expect(isEngineLine({ station_id: null, line_kind: 'item' })).toBe(false);
    expect(isEngineLine({ station_id: 'st-1', line_kind: 'deal' })).toBe(false);
  });
});

// ---- 02b-tk L-CLOSE-2: 03a v1.2.11 §10.3h open clauses of tests 31, 178, 180, 181 ----------------------------------

describe('@pos/engine §3.5.8 held lines: the §10.3h kit (tests 31, 178, 180, 181)', () => {
  const KIT = { station_id: 'S1', capacity: 1, policy: 'waada_guard' as const, freeze_ms: 120_000, min_slack_keep_ms: 60_000 };
  const P = T0 + 3_600_000;
  const held = (id = 'A'): LineSpec => ({ id, item: { serve_mode: 'immediate', cook_time_ms: 300_000, prep_buffer_ms: 60_000 }, engine: { carry_ms: 30_000, max_early_ms: 60_000 } });
  const takeaway = (pickup: number | null) => ({ order_type: 'takeaway' as const, table_id: null, table_key: 'takeaway:O1', pickup_at_ms: pickup });

  // ⚠️ Changed by 03a v1.2.12 (owner 2026-11-28, QA BUG-5): the kitchen targets p − padding, so the promise is p.
  it('[03a #178 (a)] one held line: target p − padding, promise p, eta p − padding, booked [p − pad − 5.5, p − pad − 0.5), fire = deadline = d_p; no tick fire at d_p − 1.5; early_fill at d_p − max_early_ms; no pickup → its v1.2.10 earliest fit', () => {
    const state = fold([config([KIT])]);
    const order = proposed([held()], takeaway(P));
    const plan = planOrder(state, order, T0, {});
    const live = fold(batchFrom(order, plan, T0), state);
    const K = P - PAD; // the kitchen's target
    const dp = K - 6.5 * 60_000;
    expect(plan.groups.map((g) => [g.target_land_ms, g.promise_ms])).toEqual([[K, P]]);
    expect(eta(plan, 'A')).toBe(K);
    expect(live.lines.A).toMatchObject({ fire_ms: dp, deadline_ms: dp, booked: { start: K - 5.5 * 60_000, end: K - 30_000 } });
    const fires = (t: number) => getTickIntents(live, t).filter((d) => d.event_type === 'FireDispatched' && (d.payload as { order_item_ids: string[] }).order_item_ids.includes('A'));
    expect(fires(K - 8 * 60_000)).toEqual([]);
    const early = fires(K - 7.5 * 60_000);
    expect(early).toHaveLength(1);
    expect((early[0]!.payload as { reason: string }).reason).toBe('early_fill');
    // the same order with no pickup keeps its v1.2.10 placement: fire now
    const plain = planOrder(state, proposed([held()], takeaway(null)), T0, {});
    const plainLive = fold(batchFrom(proposed([held()], takeaway(null)), plain, T0), state);
    expect(plainLive.lines.A!.fire_ms).toBe(T0);
    expect(eta(plain, 'A')).toBe(T0 + 6.5 * 60_000);
  });

  // ⚠️ Changed by 03a v1.2.12 (owner 2026-11-28, QA BUG-5): both land at K = p − padding; both promises = p.
  it.each([60_000, 0])('[03a #31, #178 (b), (e)] sync burger [K − 10, K) + immediate fries [K − 15, K − 10), both at K = p − padding, promise p; the sync line\'s eta = K (max_early %i ms)', (early) => {
    const state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const order = proposed([
      { id: 'burger', item: { cook_time_ms: 600_000 }, engine: { max_early_ms: early } },
      { id: 'fries', item: { serve_mode: 'immediate', cook_time_ms: 300_000 }, engine: { max_early_ms: early } },
    ], takeaway(P));
    const plan = planOrder(state, order, T0, {});
    const live = fold(batchFrom(order, plan, T0), state);
    const K = P - PAD;
    expect(live.lines.burger!.booked).toMatchObject({ start: K - 600_000, end: K });
    expect(live.lines.fries!.booked).toMatchObject({ start: K - 900_000, end: K - 600_000 });
    expect(eta(plan, 'burger')).toBe(K);
    expect(eta(plan, 'fries')).toBe(K);
    for (const id of ['burger', 'fries']) expect(live.lines[id]!.booked!.end, id).toBeLessThanOrEqual(K);
    expect(plan.groups.map((g) => [g.target_land_ms, g.promise_ms])).toEqual([[K, P], [K, P]]);
  });

  it('[03a #178 (f), v1.2.12 owner 2026-11-28] a held line on a FIFO counter (padding 0) targets p itself; a delivery\'s rider pickup (D3) stays a land floor: target p, promise p + padding', () => {
    const fifo = fold([config([{ ...KIT, policy: 'fifo' as const }])]);
    const onFifo = planOrder(fifo, proposed([held()], takeaway(P)), T0, {});
    expect(onFifo.groups.map((g) => [g.target_land_ms, g.promise_ms])).toEqual([[P, P]]);
    const state = fold([config([KIT])]);
    const delivery = planOrder(state, proposed([held()], { ...takeaway(P), order_type: 'delivery' as const, table_key: 'delivery:O1' }), T0, {});
    expect(delivery.groups.map((g) => [g.target_land_ms, g.promise_ms])).toEqual([[P, P + PAD]]);
  });

  it('[03a #181] S1 booked [0, p + 10 min): the held line at earliestFit after it, target its land > p, never fired before t; no slip while its estimate stays at T_L', () => {
    const state = withBookings(fold([config([KIT])]), 'S1', [[T0, P + 600_000]]);
    const order = proposed([held()], takeaway(P));
    const plan = planOrder(state, order, T0, {});
    const live = fold(batchFrom(order, plan, T0), state);
    expect(live.lines.A!.booked!.start).toBe(P + 600_000);
    expect(live.lines.A!.fire_ms!).toBeGreaterThanOrEqual(T0);
    const land = live.lines.A!.booked!.end + 30_000;
    expect(plan.groups[0]!.target_land_ms).toBe(land);
    expect(land).toBeGreaterThan(P);
    // an immediate line is no sync group: nothing slips while it keeps that land
    expect(live.slip_due['takeaway:O1']).toBeUndefined();
  });

  it('[03a #180, R3-M-4] boundary: p = t + 1 ms, recorded_at = t + 2 ms; preview and fold may order the burger and the drink differently; the fold is the plain order\'s, and a full replay reproduces it', () => {
    const state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const t = T0;
    const lines: LineSpec[] = [{ id: 'burger', item: { cook_time_ms: 600_000 } }, { id: 'drink', item: { serve_mode: 'immediate', cook_time_ms: 300_000 } }];
    const order = proposed(lines, takeaway(t + 1));
    const preview = planOrder(state, order, t, {});
    const events = batchFrom(order, preview, t + 2);
    const live = fold(events, state);
    // the fold normalises the elapsed pickup to null (PK-1): the same placement as the no-pickup order folded at t + 2
    const plainOrder = proposed(lines, takeaway(null));
    const plainLive = fold(batchFrom(plainOrder, planOrder(state, plainOrder, t + 2, {}), t + 2), state);
    expect(live.orders.O1!.pickup_at_ms).toBeNull();
    for (const id of ['burger', 'drink']) expect(live.lines[id]!.booked, id).toEqual(plainLive.lines[id]!.booked);
    // the stored promise is the preview's (the batch's groups), kept by the fold
    expect(live.orders.O1!.promise_ms).toBe(Math.max(...preview.groups.map((g) => g.promise_ms)));
    // full replay = live
    expect(fold(events, state)).toEqual(live);
  });
});

describe('@pos/engine [03a #179 (c)] station-less ready and zone lines stay no engine lines with a pickup', () => {
  it('isEngineLine: a station-less ready line and a zone-served (station-less) line are not engine lines; a pickup does not add them to the plan', () => {
    const state = fold([config([{ station_id: 'S1', capacity: 1 }])]);
    const order = proposed(
      [
        { id: 'burger', item: { cook_time_ms: 600_000 } },
        { id: 'water', item: { station_id: null, is_ready_item: true, cook_time_ms: 0 } },
        { id: 'cola', item: { station_id: null, cook_time_ms: 0 } },
      ],
      { order_type: 'takeaway', table_id: null, table_key: 'takeaway:O1', pickup_at_ms: T0 + 3_600_000 },
    );
    expect(order.lines.filter((l) => isEngineLine(l)).map((l) => l.order_item_id)).toEqual(['burger']);
    const plan = planOrder(state, { ...order, lines: order.lines.filter((l) => isEngineLine(l)) }, T0, {});
    expect(plan.lines.map((l) => l.order_item_id)).toEqual(['burger']);
  });
});

// ⚠️ BR-1 (owner 2026-11-27): paddingOf is exported for 03c customerReadyAt and 02b planned_ready_at_ms; behaviour
// unchanged (03a §3.5.1 step 5, D3, D6).
describe('@pos/engine paddingOf export (03a §3.5.1 step 5; BR-1)', () => {
  it('the station override, else the branch value per order type; 0 on FIFO / EDF; 0 without a config', () => {
    const state = fold([
      config(
        [
          { station_id: 'S1' },
          { station_id: 'S2', promise_padding_ms: 600_000 },
          { station_id: 'S3', policy: 'fifo', promise_padding_ms: 900_000 },
          { station_id: 'S4', policy: 'edf' },
        ],
        { promise_padding_takeaway_ms: 300_000 },
      ),
    ]);
    expect(paddingOf(state, 'S1', 'dine_in')).toBe(PAD);
    expect(paddingOf(state, 'S1', 'takeaway')).toBe(300_000);
    expect(paddingOf(state, 'S2', 'takeaway')).toBe(600_000);
    expect(paddingOf(state, 'S3', 'takeaway')).toBe(0);
    expect(paddingOf(state, 'S4', 'dine_in')).toBe(0);
    expect(paddingOf(initialEngineState(), 'S1', 'takeaway')).toBe(0);
  });
});
