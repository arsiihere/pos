import { parseEvent, type EngineConfig, type PosEvent } from '@pos/events';
import { aFireDispatched, anEngineConfigApplied, anItemDone, anOrderBatch, anOrderLinesAdded, anItemAdded, aStockReserved, aStockSet } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import { applyEvent, applyEvents, buildEngineState, ENGINE_STATE_VERSION, getAlertIntents, getTickIntents, initialEngineState, isOrderInEngine, ORDER_EXIT_AFTER_SERVED_MS, type EngineState } from '../src/index';
import { InvalidEvent } from '../src/invalid-event';

const T0 = 1_761_000_000_000;
const COOK = 1_200_000;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const S1 = (parseEvent(anEngineConfigApplied()).payload as unknown as EngineConfig).stations[0]!;

function config(stations: Array<Partial<EngineConfig['stations'][number]>>, settings?: Record<string, unknown>, recorded_at = T0 - 60_000): PosEvent {
  const base = anEngineConfigApplied().payload as unknown as EngineConfig;
  return deepFreeze(
    anEngineConfigApplied({
      recorded_at,
      occurred_at: recorded_at,
      payload: { stations: stations.map((s) => ({ ...S1, ...s })), settings: { ...base.settings, ...settings } },
    }),
  );
}

function fold(events: PosEvent[], state: EngineState = initialEngineState(), opts?: { strict?: boolean }): EngineState {
  let s = deepFreeze(state);
  for (const e of events) s = deepFreeze(applyEvent(s, deepFreeze(e), opts));
  return s;
}

describe('@pos/engine order folds: lines, units, cook time, plan at awaiting = 0', () => {
  it.each([-1, 0, 1])('[03a #180] a pickup offset of %i ms is compared to recorded_at', (offset) => {
    const pickup = T0 + offset;
    const batch = anOrderBatch({ order: { pickup_at_ms: pickup }, lines: [{ order_item_id: 'L1' }], recorded_at: T0 });
    const state = fold([config([{ station_id: 'S1' }]), ...batch]);
    expect(state.orders.O1!.pickup_at_ms).toBe(offset > 0 ? pickup : null);
    if (offset <= 0) {
      const ordinary = anOrderBatch({ order: { pickup_at_ms: null }, lines: [{ order_item_id: 'L1' }], recorded_at: T0 });
      expect(state).toEqual(fold([config([{ station_id: 'S1' }]), ...ordinary]));
    }
  });

  it('[03a #16] "Roti ×4" holds 4 units; capacity 30 with 28 used → the line waits for the blocking interval', () => {
    const cfg = config([{ station_id: 'S1', capacity: 30 }]);
    const blocking = anOrderBatch({ order_id: 'O1', lines: [{ order_item_id: 'L1', item: { name: 'Roti', quantity: 28 } }], recorded_at: T0, seq: 1 });
    const roti = anOrderBatch({ order_id: 'O2', lines: [{ order_item_id: 'L2', item: { name: 'Roti', quantity: 4 } }], recorded_at: T0 + 1_000, seq: 3 });
    const s = fold([cfg, ...blocking, ...roti]);

    expect(s.lines.L1!.units).toBe(28);
    expect(s.lines.L1!.booked).toEqual({ start: T0, end: T0 + COOK, units: 28 });
    expect(s.lines.L2!.units).toBe(4);
    // 28 + 4 > 30: the line's fire is at the end of the blocking interval.
    expect(s.lines.L2!.fire_ms).toBe(T0 + COOK);
    expect(s.lines.L2!.fire_ms).toBeGreaterThanOrEqual(s.lines.L1!.booked!.end);
    expect(s.lines.L2!.booked).toEqual({ start: T0 + COOK, end: T0 + 2 * COOK, units: 4 });
    expect(s.stations.S1!.profile).toEqual({ t: [T0, T0 + COOK, T0 + 2 * COOK], u: [28, 4, 0] });
    expect(s.stations.S1!.unfired).toEqual(['L1', 'L2']);

    // Control: with 26 used the same 4 units fit at once.
    const fits = fold([cfg, ...anOrderBatch({ order_id: 'O1', lines: [{ order_item_id: 'L1', item: { quantity: 26 } }], recorded_at: T0, seq: 1 }), ...roti]);
    expect(fits.lines.L2!.fire_ms).toBe(T0 + 1_000);
    expect(fits.stations.S1!.profile).toEqual({ t: [T0, T0 + 1_000, T0 + COOK, T0 + COOK + 1_000], u: [26, 30, 4, 0] });
  });

  it('[03a #18] OrderPlaced target_land_ms / promise_ms are stored unchanged, also when replayed under a different config', () => {
    const groups = [
      { group_id: 'O1:0', target_land_ms: T0 + 1_234_567, promise_ms: T0 + 1_234_567 + 180_000, order_item_ids: ['L1'] },
      { group_id: 'O1:1', target_land_ms: T0 + 7_000_001, promise_ms: T0 + 7_000_001 + 99_999, order_item_ids: ['L2'] },
    ];
    const batch = anOrderBatch({
      lines: [{ order_item_id: 'L1' }, { order_item_id: 'L2', item: { serve_mode: 'immediate' } }],
      order: { groups },
      recorded_at: T0,
    });
    const live = fold([config([{ station_id: 'S1' }]), ...batch]);
    // A different config (padding, weights, capacity) folded before the replay changes no stored promise.
    const other = config([{ station_id: 'S1', capacity: 1, promise_padding_ms: 900_000 }], {
      promise_padding_dine_in_ms: 600_000,
      weight_dine_in_pct: 300,
    });
    const replayed = buildEngineState([other, ...batch].map(deepFreeze));
    for (const s of [live, replayed]) {
      const o = s.orders.O1!;
      // ⚠️ 03a v1.2.10 (STAB-6/7): a v5 group also carries priority_land_ms / priority_delay_ms (null until prioritised).
      expect(o.groups).toEqual({
        'O1:0': { target_land_ms: groups[0]!.target_land_ms, line_ids: ['L1'], priority_land_ms: null, priority_delay_ms: null, promise_ms: groups[0]!.promise_ms },
        'O1:1': { target_land_ms: groups[1]!.target_land_ms, line_ids: ['L2'], priority_land_ms: null, priority_delay_ms: null, promise_ms: groups[1]!.promise_ms },
      });
      // The order's target / promise are the latest group's (F §4.7: the order lands with its last group).
      expect(o.target_land_ms).toBe(groups[1]!.target_land_ms);
      expect(o.promise_ms).toBe(groups[1]!.promise_ms);
      expect(o.next_group_index).toBe(2);
      expect(s.lines.L1!.group_id).toBe('O1:0');
      expect(s.lines.L2!.group_id).toBe('O1:1');
      // §3.2: d = T − carry − cook − prep from the stored group target.
      expect(s.lines.L1!.deadline_ms).toBe(groups[0]!.target_land_ms - COOK);
      expect(s.lines.L2!.deadline_ms).toBe(groups[1]!.target_land_ms - COOK);
    }
  });

  it('[03a #19] no line is placed before the last listed ItemAdded; a deal line never enters lines', () => {
    const cfg = config([{ station_id: 'S1' }]);
    const batch = anOrderBatch({
      lines: [
        { order_item_id: 'D1', item: { line_kind: 'deal', item_id: null, deal_id: 'DL1', station_id: null, serve_mode: null, cook_time_ms: null, prep_buffer_ms: null } },
        // Task 12: the StockReserved below names L1's draw on K1 (a from-stock line; §3.7 a stock event on a line
        // with no draw on that item is a writer bug).
        { order_item_id: 'L1', item: { line_kind: 'deal_part', parent_order_item_id: 'D1', stock_time_ms: 300_000, stock_draws: [{ stock_item_id: 'K1', quantity: 1 }] } },
        { order_item_id: 'L2', item: { line_kind: 'deal_part', parent_order_item_id: 'D1', serve_mode: 'immediate' } },
      ],
      order: {
        lines: [
          { order_item_id: 'L1', station_id: 'S1', alternates: [], point_id: null, carry_ms: 0, from_stock: true, weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null },
          { order_item_id: 'L2', station_id: 'S1', alternates: [], point_id: null, carry_ms: 0, from_stock: false, weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null },
        ],
        groups: [
          { group_id: 'O1:0', target_land_ms: T0 + 1_500_000, promise_ms: T0 + 1_680_000, order_item_ids: ['L1'] },
          { group_id: 'O1:1', target_land_ms: T0 + COOK, promise_ms: T0 + COOK + 180_000, order_item_ids: ['L2'] },
        ],
      },
      recorded_at: T0,
      reserved: [{ stock_item_id: 'K1', order_item_id: 'L1', quantity: 1 }],
    });
    expect(batch.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded', 'ItemAdded', 'ItemAdded', 'StockReserved']);

    let s = fold([cfg]);
    const empty = s.stations.S1!.profile;
    const awaiting: number[] = [];
    for (const e of batch.slice(0, 3)) {
      s = fold([e], s);
      awaiting.push(s.orders.O1!.awaiting);
      expect(s.stations.S1!.profile).toEqual(empty);
      expect(s.stations.S1!.unfired).toEqual([]);
      for (const l of Object.values(s.lines)) {
        expect(l.fire_ms).toBeNull();
        expect(l.booked).toBeNull();
      }
    }
    expect(awaiting).toEqual([3, 2, 1]);
    const planned = fold([batch[3]!], s);
    expect(planned.orders.O1!.awaiting).toBe(0);
    expect(Object.keys(planned.lines).sort()).toEqual(['L1', 'L2']);
    expect(planned.lines.D1).toBeUndefined();
    expect(planned.orders.O1!.line_ids).toEqual(['L1', 'L2']);
    expect(planned.lines.L1!.fire_ms).not.toBeNull();
    expect(planned.lines.L2!.fire_ms).not.toBeNull();
    expect(planned.lines.L2!.serve_mode).toBe('immediate');
    expect(planned.stations.S1!.unfired.slice().sort()).toEqual(['L1', 'L2']);

    // The batch's own StockReserved folds after the plan and places nothing again (once per batch).
    const after = fold([batch[4]!], planned);
    expect(after.stations.S1).toBe(planned.stations.S1);
    expect(after.lines.L1!.booked).toEqual(planned.lines.L1!.booked);
    // Live = replay.
    expect(buildEngineState([cfg, ...batch].map(deepFreeze))).toEqual(after);
  });

  it('[03a §3.5.1] OrderLinesAdded adds to awaiting and plans at its last ItemAdded; placed lines stay; absent order throws', () => {
    const cfg = config([{ station_id: 'S1' }]);
    const placed = fold([cfg, ...anOrderBatch({ recorded_at: T0 })]);
    const added = deepFreeze(
      anOrderLinesAdded({
        recorded_at: T0 + 60_000,
        payload: {
          order_item_ids: ['L2', 'L3'],
          groups: [
            { group_id: 'O1:1', target_land_ms: T0 + 2_000_000, promise_ms: T0 + 2_180_000, order_item_ids: ['L2', 'L3'] },
          ],
          lines: ['L2', 'L3'].map((id) => ({
            order_item_id: id, station_id: 'S1', alternates: [], point_id: null, carry_ms: 0, from_stock: false,
            weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null, return_of: null, cook_ms_override: null,
          })),
        },
      }),
    );
    const item = (id: string): PosEvent => anItemAdded({ recorded_at: T0 + 60_000, payload: { order_item_id: id } });

    const s1 = fold([added], placed);
    expect(s1.orders.O1!.awaiting).toBe(2);
    expect(s1.orders.O1!.next_group_index).toBe(2);
    expect(s1.orders.O1!.line_ids).toEqual(['L1', 'L2', 'L3']);
    // ⚠️ 03a v1.2.10 (STAB-6/7): a v5 group also carries priority_land_ms / priority_delay_ms (null until prioritised).
    // ⚠️ 03a v1.2.17 L-8: a group also carries its promise_ms (the customer promise P).
    expect(s1.orders.O1!.groups['O1:1']).toEqual({ target_land_ms: T0 + 2_000_000, line_ids: ['L2', 'L3'], priority_land_ms: null, priority_delay_ms: null, promise_ms: expect.any(Number) });
    // §3.5.1: target and promise are copied from OrderPlaced only.
    expect(s1.orders.O1!.target_land_ms).toBe(placed.orders.O1!.target_land_ms);
    expect(s1.orders.O1!.promise_ms).toBe(placed.orders.O1!.promise_ms);
    expect(s1.orders.O1!.last_line_fold_at).toBe(T0 + 60_000);
    const s2 = fold([item('L2')], s1);
    expect(s2.stations.S1).toBe(s1.stations.S1);
    expect(s2.lines.L2!.fire_ms).toBeNull();
    const s3 = fold([item('L3')], s2);
    expect(s3.orders.O1!.awaiting).toBe(0);
    expect(s3.lines.L1).toEqual(placed.lines.L1);
    expect(s3.lines.L2!.fire_ms).toBe(T0 + 60_000);
    expect(s3.lines.L3!.fire_ms).toBe(T0 + 60_000);
    expect(s3.stations.S1!.unfired).toEqual(['L1', 'L2', 'L3']);

    // §3.3: an OrderLinesAdded for an order not in the state is a bug and throws.
    expect(() => fold([anOrderLinesAdded({ stream_id: 'O9', payload: { order_id: 'O9', groups: [] } })], fold([cfg]))).toThrow();
  });

  it('[03a #43] a weighed line with its weight pending is 1 unit with the item cook time, placed normally (V18)', () => {
    const s = fold([
      config([{ station_id: 'S1' }]),
      ...anOrderBatch({
        lines: [{ order_item_id: 'L1', item: { sale_unit: 'g', requires_weighing: true, quantity: null, cook_time_ms: 900_000, line_total_minor: null } }],
        recorded_at: T0,
      }),
    ]);
    expect(s.lines.L1!.units).toBe(1);
    expect(s.lines.L1!.cook_ms).toBe(900_000);
    expect(s.lines.L1!.full_cook_ms).toBe(900_000);
    expect(s.lines.L1!.fire_ms).toBe(T0);
    expect(s.lines.L1!.booked).toEqual({ start: T0, end: T0 + 900_000, units: 1 });
  });

  it('[03a §3.3 placed_by] placed_by = the OrderPlaced actor_id, placed_at = its recorded_at', () => {
    const cfg = config([{ station_id: 'S1' }]);
    const s = fold([cfg, ...anOrderBatch({ recorded_at: T0 + 5, actor_id: '01JSTAFF000000000000000001' })]);
    const o = s.orders.O1!;
    expect(o.placed_by).toBe('01JSTAFF000000000000000001');
    expect(o.placed_at).toBe(T0 + 5);
    expect(o.last_line_fold_at).toBe(T0 + 5);
    expect(o).toMatchObject({
      order_id: 'O1', order_type: 'dine_in', table_key: 'dine_in:T12', table_id: 'T12', follow_up: false,
      pickup_at_ms: null, boosted: false, last_served_at: null, awaiting: 0, line_ids: ['L1'],
    });
    expect(fold([cfg, ...anOrderBatch({ recorded_at: T0 })]).orders.O1!.placed_by).toBeNull();
  });

  it('[03a §3.2] units and cook time per line: g / ml = 1 unit; from-stock slot line uses stock_time_ms; batch copies; deadline', () => {
    const s = fold([
      config([{ station_id: 'S1', capacity: 10 }, { station_id: 'S2', station_type: 'batch', capacity: 2 }]),
      ...anOrderBatch({
        lines: [
          { order_item_id: 'G1', item: { sale_unit: 'g', quantity: 500 } },
          { order_item_id: 'M1', item: { sale_unit: 'ml', quantity: 330 } },
          { order_item_id: 'P3', item: { quantity: 3, prep_buffer_ms: 60_000, stock_time_ms: 300_000 }, line: { carry_ms: 30_000 } },
          {
            order_item_id: 'ST',
            item: { stock_time_ms: 300_000, stock_draws: [{ stock_item_id: 'K1', quantity: 500 }] },
            line: { from_stock: true },
          },
          {
            // ItemAdded.station_id is the home route (S1); the engine places on OrderPlaced.lines[].station_id (S2, batch).
            order_item_id: 'B1',
            item: { program_id: 'PR1', stock_program_id: 'PR2', program_cook_time_ms: 600_000, stock_program_cook_time_ms: 120_000 },
            line: { station_id: 'S2', from_stock: true },
          },
        ],
        recorded_at: T0,
      }),
    ]);
    const T = T0 + 1_500_000;
    expect(s.lines.G1!.units).toBe(1);
    expect(s.lines.M1!.units).toBe(1);
    expect(s.lines.P3!).toMatchObject({ units: 3, prep_ms: 60_000, cook_ms: COOK, full_cook_ms: COOK, stock_cook_ms: 300_000, from_stock: false, carry_ms: 30_000 });
    expect(s.lines.P3!.deadline_ms).toBe(T - 30_000 - COOK - 60_000);
    // Prep is off-station: the booking starts at fire + prep.
    expect(s.lines.P3!.booked).toEqual({ start: s.lines.P3!.fire_ms! + 60_000, end: s.lines.P3!.fire_ms! + 60_000 + COOK, units: 3 });
    expect(s.lines.ST!).toMatchObject({
      cook_ms: 300_000, full_cook_ms: COOK, stock_cook_ms: 300_000, from_stock: true,
      draws: [{ stock_item_id: 'K1', quantity: 500, reserved: 0 }], reserved_seq: null,
    });
    expect(s.lines.ST!.deadline_ms).toBe(T - 300_000);
    expect(s.lines.B1!).toMatchObject({
      station_id: 'S2', cook_ms: 120_000, full_cook_ms: 600_000, stock_cook_ms: 120_000, program_id: 'PR1', stock_program_id: 'PR2',
    });
    expect(s.lines.B1!).toMatchObject({
      stage: 'added', mark: null, return_of: null, fired_at: null, started_at: null, done_at: null,
      weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null, alternates: [], point_id: null,
    });
    // Task 13: an unfired batch line is a member of a load (§3.3 name station_id:earliest order_item_id) running
    // its current program (BF-1: from stock → the copied stock program), booked once on the load.
    expect(s.lines.B1!).toMatchObject({ load_id: 'S2:B1', booked: null });
    expect(s.stations.S2!.loads['S2:B1']).toMatchObject({ program_id: 'PR2', order_item_ids: ['B1'] });
    expect(s.stations.S2!.unfired).toEqual(['B1']);
    expect(s.stations.S1!.unfired.slice().sort()).toEqual(['G1', 'M1', 'P3', 'ST']);
  });

  it('[03a Review Focus 4] an order whose every line is a deal line or has no station: awaiting reaches 0, nothing placed, no throw', () => {
    const cfg = config([{ station_id: 'S1' }]);
    const before = fold([cfg]);
    const batch = anOrderBatch({
      lines: [
        { order_item_id: 'D1', item: { line_kind: 'deal', item_id: null, deal_id: 'DL1', station_id: null, serve_mode: null, cook_time_ms: null } },
        { order_item_id: 'N1', item: { station_id: null, serve_mode: null, cook_time_ms: null } },
      ],
      order: { lines: [], groups: [] },
      recorded_at: T0,
    });
    const s = fold(batch, before);
    expect(s.orders.O1!.awaiting).toBe(0);
    expect(s.orders.O1!.line_ids).toEqual([]);
    expect(s.orders.O1!.groups).toEqual({});
    expect(s.lines).toEqual({});
    expect(s.stations).toBe(before.stations);
    expect(s.diagnostics).toEqual([]);
    // The builder's default lines[] lists every id; a deal / no-station ItemAdded still never enters lines.
    const listed = fold(anOrderBatch({ lines: [{ order_item_id: 'D1', item: { line_kind: 'deal', station_id: null, serve_mode: null } }], recorded_at: T0 }), before);
    expect(listed.lines).toEqual({});
    expect(listed.orders.O1!.line_ids).toEqual([]);
    expect(listed.orders.O1!.groups['O1:0']!.line_ids).toEqual([]);
    expect(listed.stations).toBe(before.stations);
  });

  it('[03a AD-4] a line over effective capacity books the whole station for ceil(units / cap) rounds and appends over_capacity in both modes', () => {
    const cfg = config([{ station_id: 'S1', capacity: 3 }, { station_id: 'S2' }]);
    const batch = anOrderBatch({ lines: [{ order_item_id: 'L1', item: { quantity: 4 } }], recorded_at: T0 });
    for (const opts of [undefined, { strict: false }]) {
      const before = fold([cfg], initialEngineState(), opts);
      const s = fold(batch, before, opts);
      expect(s.lines.L1!.units).toBe(4);
      expect(s.lines.L1!.booked).toEqual({ start: T0, end: T0 + 2 * COOK, units: 3 });
      expect(s.stations.S1!.profile).toEqual({ t: [T0, T0 + 2 * COOK], u: [3, 0] });
      expect(s.diagnostics).toEqual([
        { kind: 'over_capacity', event_id: batch[1]!.event_id, order_item_id: 'L1', station_id: 'S1', detail: { units: 4, capacity: 3 } },
      ]);
      // §3.3 copy-on-write: the untouched station keeps its reference.
      expect(s.stations.S2).toBe(before.stations.S2);
    }
    // capacity_override is the effective capacity (D37).
    const base = fold([cfg]);
    const overridden = deepFreeze({ ...base, stations: { ...base.stations, S1: { ...base.stations.S1!, capacity_override: 4 } } });
    const s = fold(batch, overridden);
    expect(s.lines.L1!.booked).toEqual({ start: T0, end: T0 + COOK, units: 4 });
    expect(s.diagnostics).toEqual([]);
  });

  it('[03a §6.1a] the order folds never mutate their inputs', () => {
    const cfg = config([{ station_id: 'S1' }]);
    const state = deepFreeze(fold([cfg]));
    const snapshot = JSON.parse(JSON.stringify(state)) as unknown;
    // Task 12: L1 draws aStockReserved's 500 of K1 (a stock event on a line with no such draw is a writer bug).
    const l1 = { order_item_id: 'L1', item: { stock_time_ms: 300_000, stock_draws: [{ stock_item_id: 'K1', quantity: 500 }] }, line: { from_stock: true } };
    const batch = anOrderBatch({ lines: [l1, { order_item_id: 'L2' }], recorded_at: T0 }).map(deepFreeze);
    expect(() => fold([...batch, aStockReserved()], state)).not.toThrow();
    expect(state).toEqual(snapshot);
  });

  const wbCfg = config([{ station_id: 'S1' }, { station_id: 'S2', station_type: 'batch', capacity: 2 }]);
  const wbFields = { alternates: [], point_id: null, carry_ms: 0, from_stock: false, weight_pct: 100, max_early_ms: 60_000, max_late_ms: null, max_carry_ms: null };
  type Unlisted = { name: string; events: () => PosEvent[]; reason: string; event_type: string; station_id?: string; order_item_id: string };
  const unlisted: Unlisted[] = [
    {
      name: 'station ItemAdded not listed by OrderPlaced.lines',
      events: () => anOrderBatch({ lines: [{ order_item_id: 'L1' }], order: { lines: [], groups: [] }, recorded_at: T0 }),
      reason: 'line_not_listed', event_type: 'ItemAdded', order_item_id: 'L1',
    },
    {
      name: 'station ItemAdded after awaiting reached 0',
      events: () => [...anOrderBatch({ recorded_at: T0 }), anItemAdded({ recorded_at: T0, seq: 9, payload: { order_item_id: 'L1' } })],
      reason: 'line_not_listed', event_type: 'ItemAdded', order_item_id: 'L1',
    },
    {
      name: 'duplicate ItemAdded of an already filled line (awaiting > 0)',
      events: () => {
        const b = anOrderBatch({ lines: [{ order_item_id: 'L1' }, { order_item_id: 'L2' }], recorded_at: T0 });
        return [b[0]!, b[1]!, { ...b[1]!, seq: 9, event_id: '01J00000000000000000000099' }];
      },
      reason: 'line_not_listed', event_type: 'ItemAdded', order_item_id: 'L1',
    },
    {
      name: 'listed line in no group (OrderPlaced)',
      events: () =>
        anOrderBatch({
          lines: [{ order_item_id: 'L1' }],
          order: { groups: [{ group_id: 'O1:0', target_land_ms: T0 + 1_500_000, promise_ms: T0 + 1_680_000, order_item_ids: [] }] },
          recorded_at: T0,
        }).slice(0, 1),
      reason: 'line_in_no_group', event_type: 'OrderPlaced', station_id: 'S1', order_item_id: 'L1',
    },
  ];

  it.each(unlisted)('[03a AD-6] unlisted writer bug: $name → strict throws; non-strict changes nothing but one invalid_event', (c) => {
    const events = c.events();
    const bad = deepFreeze(events[events.length - 1]!);
    for (const opts of [undefined, { strict: true }]) {
      const before = fold([wbCfg, ...events.slice(0, -1)], initialEngineState(), opts);
      expect(() => applyEvent(before, bad, opts)).toThrow(c.reason);
    }
    const before = fold([wbCfg, ...events.slice(0, -1)], initialEngineState(), { strict: false });
    const { diagnostics, ...rest } = applyEvent(before, bad, { strict: false });
    const { diagnostics: prior, ...beforeRest } = before;
    for (const k of Object.keys(beforeRest) as Array<keyof typeof beforeRest>) expect(rest[k], k).toBe(beforeRest[k]);
    expect(diagnostics).toEqual([
      ...prior,
      {
        kind: 'invalid_event',
        event_id: bad.event_id,
        ...(c.station_id === undefined ? {} : { station_id: c.station_id }),
        detail: { event_type: c.event_type, order_id: 'O1', order_item_id: c.order_item_id, reason: c.reason },
      },
    ]);
  });

  type Listed = { reason: string; item?: Record<string, unknown>; line?: Record<string, unknown>; station_id: string };
  const listedBugs: Listed[] = [
    { reason: 'station_missing', line: { station_id: 'S9' }, station_id: 'S9' },
    { reason: 'serve_mode_null', item: { serve_mode: null }, station_id: 'S1' },
    { reason: 'cook_time_ms_null', item: { cook_time_ms: null }, station_id: 'S1' },
    { reason: 'program_cook_time_ms_null', line: { station_id: 'S2', ...wbFields }, station_id: 'S2' },
    { reason: 'stock_time_ms_null', item: { stock_time_ms: null }, line: { from_stock: true }, station_id: 'S1' },
    {
      reason: 'stock_program_cook_time_ms_null',
      item: { program_id: 'PR1', program_cook_time_ms: 600_000, stock_program_cook_time_ms: null },
      line: { station_id: 'S2', ...wbFields, from_stock: true },
      station_id: 'S2',
    },
    { reason: 'quantity_invalid', item: { quantity: 0 }, station_id: 'S1' },
  ];

  it.each(listedBugs)('[03a AD-6] listed writer bug $reason: strict throws; non-strict drops the line, still plans the other lines', (c) => {
    for (const badAt of [1, 2]) {
      const ids = ['L1', 'L2', 'L3'];
      const bad = ids[badAt]!;
      const batch = anOrderBatch({
        lines: ids.map((id) => (id === bad ? { order_item_id: id, item: c.item, line: c.line } : { order_item_id: id })),
        recorded_at: T0,
      });
      const badEvent = batch[1 + badAt]!;
      expect(() => fold([wbCfg, ...batch])).toThrow(c.reason);
      expect(() => fold([wbCfg, ...batch], initialEngineState(), { strict: true })).toThrow(c.reason);

      const s = fold([wbCfg, ...batch], initialEngineState(), { strict: false });
      const good = ids.filter((id) => id !== bad);
      expect(s.orders.O1!.awaiting).toBe(0);
      expect(s.lines[bad]).toBeUndefined();
      expect(s.orders.O1!.line_ids).toEqual(good);
      expect(s.orders.O1!.groups['O1:0']!.line_ids).toEqual(good);
      for (const id of good) expect(s.lines[id]!.fire_ms).toBe(T0);
      expect(s.stations.S1!.unfired).toEqual(good);
      expect(s.diagnostics).toEqual([
        {
          kind: 'invalid_event',
          event_id: badEvent.event_id,
          station_id: c.station_id,
          detail: { event_type: 'ItemAdded', order_id: 'O1', order_item_id: bad, reason: c.reason },
        },
      ]);
    }
  });

  it('[03a §3.3] a group lists only engine lines: deal and no-station ids are left out', () => {
    const batch = anOrderBatch({
      lines: [
        { order_item_id: 'D1', item: { line_kind: 'deal', item_id: null, deal_id: 'DL1', station_id: null, serve_mode: null, cook_time_ms: null } },
        { order_item_id: 'L1', item: { line_kind: 'deal_part', parent_order_item_id: 'D1' } },
        { order_item_id: 'N1', item: { station_id: null, serve_mode: null, cook_time_ms: null } },
      ],
      order: {
        lines: [{ order_item_id: 'L1', station_id: 'S1', ...wbFields }],
        groups: [{ group_id: 'O1:0', target_land_ms: T0 + 1_500_000, promise_ms: T0 + 1_680_000, order_item_ids: ['D1', 'L1', 'N1'] }],
      },
      recorded_at: T0,
    });
    const placed = fold([wbCfg, batch[0]!]);
    expect(placed.orders.O1!.groups['O1:0']!.line_ids).toEqual(['L1']);
    const s = fold(batch.slice(1), placed);
    expect(s.orders.O1!.groups['O1:0']!.line_ids).toEqual(['L1']);
    expect(s.orders.O1!.line_ids).toEqual(['L1']);
    expect(s.lines.L1!.fire_ms).toBe(T0);
  });

  it('[03a #124] Q-3: a zone ItemAdded and an empty OrderPlaced return the same state object, no diagnostic', () => {
    const s = fold([config([{ station_id: 'S1' }]), ...anOrderBatch({ order_id: 'O1', lines: [{ order_item_id: 'L1' }], recorded_at: T0 })]);
    // A zone line on a present order (the builder's station S1 would make it an engine line), and one on an absent order.
    const zone = deepFreeze(anItemAdded({ stream_id: 'O1', recorded_at: T0 + 1_000, payload: { order_id: 'O1', order_item_id: 'Z1', served_from_zone_id: 'ZN1' } }));
    const zoneAbsent = deepFreeze(anItemAdded({ stream_id: 'O9', recorded_at: T0 + 1_000, payload: { order_id: 'O9', order_item_id: 'Z9', served_from_zone_id: 'ZN1' } }));
    const empty = deepFreeze(
      anOrderBatch({ order_id: 'O2', lines: [], order: { groups: [], lines: [] }, recorded_at: T0 + 2_000, seq: 10 })[0]!,
    );
    expect(empty.payload).toMatchObject({ order_item_ids: [] });
    for (const strict of [true, false]) {
      for (const e of [zone, zoneAbsent, empty]) {
        const next = applyEvent(s, e, { strict });
        expect(next, `${e.event_type} strict=${strict}`).toBe(s);
        expect(next.diagnostics).toEqual([]);
      }
    }
    // Control: without the zone the same ItemAdded is an unlisted engine line (line_not_listed, AD-6).
    const plain = deepFreeze(anItemAdded({ stream_id: 'O1', recorded_at: T0 + 1_000, payload: { order_id: 'O1', order_item_id: 'Z1' } }));
    expect(applyEvent(s, plain, { strict: false }).diagnostics).toEqual([expect.objectContaining({ kind: 'invalid_event' })]);
    expect(applyEvent(s, empty).orders.O2).toBeUndefined();
  });
});

// ---- 03a v1.2 §3.3 E-4 (02p task 15b): "drinks first, food later" ------------------------------------------------------
describe('@pos/engine E-4: the first OrderLinesAdded creates the engine order; the safety net', () => {
  const T1 = T0 + 600_000; // the food is ordered 10 min after the drinks
  const HEADER = { order_type: 'dine_in', table_key: 'dine_in:T12', table_id: 'T12', follow_up: false, pickup_at_ms: null, placed_by: 'S_WAIT' } as const;
  const LINE = (anOrderLinesAdded().payload as { lines: Array<Record<string, unknown>> }).lines[0]!;
  let seq = 100;
  const stamp = (e: PosEvent, t: number): PosEvent => {
    seq += 1;
    return deepFreeze({ ...e, recorded_at: t, occurred_at: t, seq, event_id: `01J${String(seq).padStart(23, '0')}` });
  };
  const cfg = (): PosEvent => config([{ station_id: 'S1' }]);
  // Two drinks: an OrderPlaced with empty order_item_ids (Q-3), no EngineOrder.
  const drinks = (order_id = 'O1', t = T0): PosEvent =>
    stamp(anOrderBatch({ order_id, lines: [], order: { groups: [], lines: [] }, recorded_at: t })[0]!, t);
  // The food addition: `ids` in one group order_id:<group>, with or without the header.
  function addition(o: { order_id?: string; ids?: string[]; header?: Record<string, unknown> | null; group?: number; target?: number; t?: number } = {}): PosEvent {
    const order_id = o.order_id ?? 'O1';
    const ids = o.ids ?? ['F1', 'F2'];
    const t = o.t ?? T1;
    const target = o.target ?? t + COOK;
    const payload: Record<string, unknown> = {
      order_id,
      order_item_ids: ids,
      groups: ids.length === 0 ? [] : [{ group_id: `${order_id}:${o.group ?? 0}`, target_land_ms: target, promise_ms: target + 180_000, order_item_ids: ids }],
      lines: ids.map((id) => ({ ...LINE, order_item_id: id })),
    };
    if (o.header !== null) payload.order_header = o.header ?? HEADER;
    return stamp(anOrderLinesAdded({ stream_id: order_id, payload }), t);
  }
  const food = (order_id: string, ids: string[], t = T1): PosEvent[] =>
    ids.map((id) => stamp(anItemAdded({ stream_id: order_id, payload: { order_id, order_item_id: id } }), t));
  // The control: the same food as a new order (OrderPlaced) at the same recorded_at, placed by the header's placer.
  const asNewOrder = (target = T1 + COOK): PosEvent[] =>
    anOrderBatch({
      order_id: 'O1',
      lines: [{ order_item_id: 'F1' }, { order_item_id: 'F2' }],
      order: { groups: [{ group_id: 'O1:0', target_land_ms: target, promise_ms: target + 180_000, order_item_ids: ['F1', 'F2'] }] },
      recorded_at: T1,
      actor_id: 'S_WAIT',
    }).map((e) => stamp(e, T1));

  it('[03a #131] empty OrderPlaced, then OrderLinesAdded with order_header and two food lines → an EngineOrder from the header, planned and fired as a new order, a slip possible', () => {
    const late = T1 + 60_000; // a target the kitchen cannot make: 20 min of cook
    const log = [cfg(), drinks(), addition({ target: late }), ...food('O1', ['F1', 'F2'])];
    const s = fold(log);
    expect(s.diagnostics).toEqual([]);
    const o = s.orders.O1!;
    expect(o).toMatchObject({ order_type: 'dine_in', table_key: 'dine_in:T12', table_id: 'T12', follow_up: false, pickup_at_ms: null, placed_by: 'S_WAIT' });
    expect(o.placed_at).toBe(T1);
    expect(o.next_group_index).toBe(1);
    expect(o.line_ids).toEqual(['F1', 'F2']);
    expect(o.boosted).toBe(false);
    expect(o.awaiting).toBe(0);
    expect(isOrderInEngine(s, 'O1', T1)).toBe(true);
    // As for a new order: the same order and lines as the same food in an OrderPlaced at that recorded_at.
    const control = fold([cfg(), ...asNewOrder(late)]);
    expect(o).toEqual(control.orders.O1);
    expect(s.lines).toEqual(control.lines);
    expect(s.stations).toEqual(control.stations);
    expect(s.lines.F1!.fire_ms).toBe(T1);
    const fires = getTickIntents(s, T1).filter((d) => d.event_type === 'FireDispatched');
    expect(fires.flatMap((d) => (d.payload as { order_item_ids: string[] }).order_item_ids).sort()).toEqual(['F1', 'F2']);
    // A slip is possible: the table's slip comes due as for the new order, once its lines are fired (⚠️ 03a v1.2.16 EQ1-1).
    expect(s.slip_due).toEqual(control.slip_due);
    const firedLog = [stamp(aFireDispatched({ payload: { station_id: 'S1', order_item_ids: ['F1', 'F2'], due_at: T1 } }), T1)];
    const sf = fold(firedLog, s, { strict: false });
    expect(sf.slip_due).toEqual(fold(firedLog, control, { strict: false }).slip_due);
    const due = sf.slip_due['dine_in:T12']!;
    expect(due).toEqual(expect.any(Number));
    expect(getAlertIntents(sf, due).slips.map((x) => x.table_key)).toEqual(['dine_in:T12']);
  });

  it('[03a #132] the log of #131 → buildEngineState = applyEvents = live; ENGINE_STATE_VERSION 6', () => {
    const log = [cfg(), drinks(), addition(), ...food('O1', ['F1', 'F2']), stamp(aFireDispatched({ payload: { station_id: 'S1', order_item_ids: ['F1', 'F2'], due_at: T1 } }), T1)];
    const live = fold(log, initialEngineState(), { strict: false });
    expect(live.orders.O1).toBeDefined();
    expect(buildEngineState(log)).toEqual(live);
    expect(applyEvents(initialEngineState(), log)).toEqual(live);
    expect(ENGINE_STATE_VERSION).toBe(6);
  });

  it('[03a #135] safety net: non-empty order_item_ids without order_header on an order the engine does not hold → InvalidEvent(order_not_in_engine) with order_item_ids[0]', () => {
    const base = fold([cfg(), drinks()]);
    const bad = addition({ header: null });
    // Strict: throws InvalidEvent, never a plain Error.
    let thrown: unknown;
    try {
      applyEvent(base, bad);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(InvalidEvent);
    expect(thrown).toMatchObject({ reason: 'order_not_in_engine', order_item_id: 'F1' });
    // Non-strict: one invalid_event diagnostic, the event skipped.
    const next = applyEvent(base, bad, { strict: false });
    expect(next.diagnostics).toEqual([
      { kind: 'invalid_event', event_id: bad.event_id, detail: { event_type: 'OrderLinesAdded', order_id: 'O1', order_item_id: 'F1', reason: 'order_not_in_engine' } },
    ]);
    expect({ ...next, diagnostics: [] }).toEqual(base);
    // Its ItemAdded events are absent-order no-ops; the fold of the log equals the log without it, diagnostics aside.
    const items = food('O1', ['F1', 'F2']);
    const withIt = fold([bad, ...items], base, { strict: false });
    expect(withIt.orders.O1).toBeUndefined();
    expect({ ...withIt, diagnostics: [] }).toEqual(fold(items, base, { strict: false }));
    expect(buildEngineState([cfg(), drinks(), bad, ...items], { strict: false }).diagnostics).toHaveLength(1);
  });

  it('[03a #135] empty addition: order_item_ids = [] on an order the engine does not hold → the same state object, header or not; no diagnostic, no EngineOrder', () => {
    const base = fold([cfg(), drinks()]);
    for (const header of [undefined, null]) {
      const empty = addition({ ids: [], header });
      for (const strict of [true, false]) {
        const next = applyEvent(base, empty, { strict });
        expect(next, `header=${String(header)} strict=${strict}`).toBe(base);
        expect(next.diagnostics).toEqual([]);
        expect(next.orders.O1).toBeUndefined();
      }
    }
  });

  it('[03a AD-E26] an empty OrderLinesAdded on the wrong stream is InvalidEvent(stream_id_mismatch), as for an empty OrderPlaced', () => {
    const base = fold([cfg(), drinks()]);
    const placedWrong = deepFreeze({ ...drinks('O3'), stream_id: 'OTHER' });
    for (const header of [undefined, null]) {
      const wrong = deepFreeze({ ...addition({ ids: [], header }), stream_id: 'OTHER' });
      for (const e of [wrong, placedWrong]) {
        expect(() => applyEvent(base, e), e.event_type).toThrow(InvalidEvent);
        expect(() => applyEvent(base, e), e.event_type).toThrow(/stream_id_mismatch/);
        expect(applyEvent(base, e, { strict: false }).diagnostics.map((d) => d.detail.reason), e.event_type).toEqual(['stream_id_mismatch']);
      }
    }
  });

  it('[03a #135] a refused OrderLinesAdded with order_header (group_id_invalid) is an InvalidEvent: strict throws, non-strict one diagnostic and no EngineOrder', () => {
    const base = fold([cfg(), drinks()]);
    const bad = addition({ group: 5 }); // a created order's groups start at order_id:0
    expect(() => applyEvent(base, bad)).toThrow(InvalidEvent);
    const next = applyEvent(base, bad, { strict: false });
    expect(next.diagnostics.map((d) => d.detail.reason)).toEqual(['group_id_invalid']);
    expect(next.orders.O1).toBeUndefined();
    expect(next.lines.F1).toBeUndefined();
  });

  it('[03a #137] order_header on an order the engine holds is ignored: folded as today, also past its window and for an AD-20-kept order', () => {
    const other = { order_type: 'takeaway', table_key: 'takeaway:X', table_id: null, follow_up: true, pickup_at_ms: T0, placed_by: 'SOMEONE' };
    const L1 = { order_item_id: 'L1', item: { serve_mode: 'immediate' } };
    const held = (extra: Parameters<typeof anOrderBatch>[0] = {}): PosEvent[] =>
      anOrderBatch({ order_id: 'O1', lines: [L1], recorded_at: T0, ...extra }).map((e) => stamp(e, T0));
    const servedAt = T0 + COOK;
    const doneAndServed = (): PosEvent[] => [
      stamp(aFireDispatched({ payload: { station_id: 'S1', order_item_ids: ['L1'], due_at: T0 } }), T0),
      stamp(anItemDone({ stream_id: 'O1', payload: { order_item_id: 'L1', done_at: servedAt, source: 'tap' } }), servedAt),
      stamp({ ...anItemDone({ stream_id: 'O1' }), event_type: 'ItemServed', payload: { order_item_ids: ['L1'], source: 'tap' } } as PosEvent, servedAt),
    ];
    const past = servedAt + ORDER_EXIT_AFTER_SERVED_MS + 1_000;
    // (1) held and open; (2) present but past its window, no listed fold since; (3) kept by AD-20 (a live reservation).
    const open = fold([cfg(), ...held()]);
    const pastWindow = fold([cfg(), ...held(), ...doneAndServed()]);
    expect(isOrderInEngine(pastWindow, 'O1', past)).toBe(false);
    const kb = stamp(aStockSet({ stream_id: 'KB', payload: { stock_item_id: 'KB', on_hand: 4, unit: 'piece' } }), T0 - 60_000);
    const reservedLine = { order_item_id: 'L1', item: { serve_mode: 'immediate', stock_time_ms: 60_000, stock_draws: [{ stock_item_id: 'KB', quantity: 1 }] }, line: { from_stock: true } };
    const kept = fold(
      [stamp(aStockSet({ recorded_at: past - 1 }), past - 1)],
      fold([cfg(), kb, ...held({ lines: [reservedLine], reserved: [{ stock_item_id: 'KB', order_item_id: 'L1', quantity: 1 }] }), ...doneAndServed()]),
    );
    expect(kept.orders.O1).toBeDefined();
    expect(kept.lines.L1!.reserved_seq).not.toBeNull();
    expect(isOrderInEngine(kept, 'O1', past)).toBe(false);
    for (const [name, base, t] of [['open', open, T1], ['past window', pastWindow, past], ['AD-20 kept', kept, past]] as const) {
      const withHeader = addition({ ids: ['L2'], group: 1, header: other, t });
      const without = { ...withHeader, payload: { ...withHeader.payload } };
      delete (without.payload as Record<string, unknown>).order_header;
      const a = fold([withHeader, ...food('O1', ['L2'], t)], base);
      const b = fold([deepFreeze(without), ...food('O1', ['L2'], t)], base);
      expect(a, name).toEqual(b);
      expect(a.orders.O1!.table_key, name).toBe('dine_in:T12');
      expect(a.orders.O1!.placed_at, name).toBe(T0);
      expect(a.orders.O1!.last_served_at, name).toBeNull();
      expect(a.orders.O1!.line_ids, name).toEqual(['L1', 'L2']);
      expect(isOrderInEngine(a, 'O1', t), name).toBe(true);
    }
  });

  it('[03a #139] re-entry: an order served and removed; then OrderLinesAdded with order_header and one line → a new EngineOrder, same order_id, groups from order_id:0; replay = live', () => {
    const servedAt = T0 + COOK;
    const meal = [
      cfg(),
      ...anOrderBatch({ order_id: 'O1', lines: [{ order_item_id: 'L1', item: { serve_mode: 'immediate' } }], recorded_at: T0 }).map((e) => stamp(e, T0)),
      stamp(aFireDispatched({ payload: { station_id: 'S1', order_item_ids: ['L1'], due_at: T0 } }), T0),
      stamp(anItemDone({ stream_id: 'O1', payload: { order_item_id: 'L1', done_at: servedAt, source: 'tap' } }), servedAt),
      stamp({ ...anItemDone({ stream_id: 'O1' }), event_type: 'ItemServed', payload: { order_item_ids: ['L1'], source: 'tap' } } as PosEvent, servedAt),
    ];
    const removedAt = servedAt + ORDER_EXIT_AFTER_SERVED_MS + 1_000;
    const log = [...meal, stamp(aStockSet({}), removedAt)];
    const gone = fold(log);
    expect(gone.orders.O1).toBeUndefined();
    expect(gone.lines.L1).toBeUndefined();
    const naanAt = removedAt + 60_000; // one more naan after the meal
    const naan = [addition({ ids: ['N1'], t: naanAt, header: { ...HEADER, placed_by: 'S_OTHER' } }), ...food('O1', ['N1'], naanAt)];
    const s = fold(naan, gone);
    const o = s.orders.O1!;
    expect(o).toMatchObject({ ...HEADER, placed_by: 'S_OTHER', placed_at: naanAt, next_group_index: 1, line_ids: ['N1'] });
    expect(Object.keys(o.groups)).toEqual(['O1:0']);
    expect(s.lines.N1!.group_id).toBe('O1:0');
    expect(s.lines.L1).toBeUndefined();
    expect(s.diagnostics).toEqual([]);
    expect(buildEngineState([...log, ...naan])).toEqual(s);
  });
});
