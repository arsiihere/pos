import { readFileSync } from 'node:fs';
import { parseEvent, type EngineConfig, type PosEvent } from '@pos/events';
import { aBusinessDayOpened, aStockSet, anEngineConfigApplied } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import {
  addDiagnostic,
  applyEvent,
  buildEngineState,
  ENGINE_REPLAY_EVENTS,
  ENGINE_STATE_VERSION,
  groupReadiness,
  initialEngineState,
  type BusinessDay,
  type DayDraws,
  type Diagnostic,
  type EngineLine,
  type EngineOrder,
  type EngineState,
  type Load,
  type Profile,
  type SlipRecord,
  type StationRuntime,
  type StockEntry,
} from '../src/index';

const T0 = 1_761_000_000_000;

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')) as unknown;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

// D62 key-set snapshot. One entry per ENGINE_STATE_VERSION; an entry is never edited once its version
// ships. Adding or removing a key of any interface below fails the type check of this file (R31) until a
// new entry is written, and that entry needs ENGINE_STATE_VERSION bumped to its number.
// AD-6: EngineState.diagnostics is host-side scratch (logged at warn and cleared after commit), not part of
// snapshots / checkpoints, so it stays outside every key set.
const historicalKeySets = {
  3: {
    EngineState: ['stock', 'business_day', 'config', 'stations', 'orders', 'lines', 'slips', 'next_alert_due_at', 'slip_due'],
    StockEntry: ['on_hand', 'reserved', 'set_at', 'unit'],
    BusinessDay: ['business_date', 'opened_at', 'closed_at', 'stock_units', 'draws'],
    DayDraws: ['sale_unit', 'stock_draws'],
    SlipRecord: ['order_ids', 'last_estimate', 'alert_id', 'resolved_at'],
    StationRuntime: ['station_id', 'type', 'capacity', 'capacity_override', 'paused', 'profile', 'unfired', 'loads'],
    Profile: ['t', 'u'],
    Load: ['load_id', 'program_id', 'order_item_ids', 'fire_ms', 'booked'],
    LoadBooked: ['start', 'end', 'units'],
    EngineOrder: [
      'order_id', 'order_type', 'table_key', 'table_id', 'follow_up', 'pickup_at_ms', 'placed_at', 'placed_by',
      'target_land_ms', 'promise_ms', 'boosted', 'line_ids', 'awaiting', 'last_served_at', 'last_line_fold_at',
      'next_group_index', 'groups',
    ],
    EngineLine: [
      'order_item_id', 'order_id', 'group_id', 'serve_mode', 'station_id', 'alternates', 'point_id', 'carry_ms',
      'units', 'prep_ms', 'cook_ms', 'full_cook_ms', 'from_stock', 'program_id', 'stock_cook_ms', 'stock_program_id',
      'draws', 'reserved_seq', 'weight_pct', 'max_early_ms', 'max_late_ms', 'max_carry_ms', 'stage', 'fire_ms',
      'deadline_ms', 'fired_at', 'started_at', 'done_at', 'mark', 'return_of', 'load_id', 'booked',
      'capped', 'routed_station_id', 'expedited', 'rounds',
    ],
    EngineOrderGroup: ['target_land_ms', 'line_ids'],
    EngineLineAlternate: ['station_id', 'carry_ms', 'home'],
    EngineLineDraw: ['stock_item_id', 'quantity', 'reserved'],
    EngineLineReturnOf: ['order_item_id', 'mode'],
    EngineLineBooked: ['start', 'end', 'units'],
  },
  // 03a v1.2.2 (owner 2026-11-11, B2-2): v4 adds EngineLine.done_undone; every other set is v3's.
  4: {
    EngineState: ['stock', 'business_day', 'config', 'stations', 'orders', 'lines', 'slips', 'next_alert_due_at', 'slip_due'],
    StockEntry: ['on_hand', 'reserved', 'set_at', 'unit'],
    BusinessDay: ['business_date', 'opened_at', 'closed_at', 'stock_units', 'draws'],
    DayDraws: ['sale_unit', 'stock_draws'],
    SlipRecord: ['order_ids', 'last_estimate', 'alert_id', 'resolved_at'],
    StationRuntime: ['station_id', 'type', 'capacity', 'capacity_override', 'paused', 'profile', 'unfired', 'loads'],
    Profile: ['t', 'u'],
    Load: ['load_id', 'program_id', 'order_item_ids', 'fire_ms', 'booked'],
    LoadBooked: ['start', 'end', 'units'],
    EngineOrder: [
      'order_id', 'order_type', 'table_key', 'table_id', 'follow_up', 'pickup_at_ms', 'placed_at', 'placed_by',
      'target_land_ms', 'promise_ms', 'boosted', 'line_ids', 'awaiting', 'last_served_at', 'last_line_fold_at',
      'next_group_index', 'groups',
    ],
    EngineLine: [
      'order_item_id', 'order_id', 'group_id', 'serve_mode', 'station_id', 'alternates', 'point_id', 'carry_ms',
      'units', 'prep_ms', 'cook_ms', 'full_cook_ms', 'from_stock', 'program_id', 'stock_cook_ms', 'stock_program_id',
      'draws', 'reserved_seq', 'weight_pct', 'max_early_ms', 'max_late_ms', 'max_carry_ms', 'stage', 'fire_ms',
      'deadline_ms', 'fired_at', 'started_at', 'done_at', 'mark', 'return_of', 'load_id', 'booked',
      'capped', 'routed_station_id', 'expedited', 'rounds', 'done_undone',
    ],
    EngineOrderGroup: ['target_land_ms', 'line_ids'],
    EngineLineAlternate: ['station_id', 'carry_ms', 'home'],
    EngineLineDraw: ['stock_item_id', 'quantity', 'reserved'],
    EngineLineReturnOf: ['order_item_id', 'mode'],
    EngineLineBooked: ['start', 'end', 'units'],
  },
  // 03a v1.2.10 §3.3 (STAB-6, STAB-7; v1.2.8 post-review B-1, B-2, M-3): v5 adds EngineLine.max_delay_ms, priority_at,
  // arrived_at; groups[].priority_land_ms, priority_delay_ms; EngineState.priority_due. Every other set is v4's.
  // v5 is unreleased: this entry may change until the STAB-6/7 update ships.
  5: {
    EngineState: ['stock', 'business_day', 'config', 'stations', 'orders', 'lines', 'slips', 'next_alert_due_at', 'slip_due', 'priority_due'],
    StockEntry: ['on_hand', 'reserved', 'set_at', 'unit'],
    BusinessDay: ['business_date', 'opened_at', 'closed_at', 'stock_units', 'draws'],
    DayDraws: ['sale_unit', 'stock_draws'],
    SlipRecord: ['order_ids', 'last_estimate', 'alert_id', 'resolved_at'],
    StationRuntime: ['station_id', 'type', 'capacity', 'capacity_override', 'paused', 'profile', 'unfired', 'loads'],
    Profile: ['t', 'u'],
    Load: ['load_id', 'program_id', 'order_item_ids', 'fire_ms', 'booked'],
    LoadBooked: ['start', 'end', 'units'],
    EngineOrder: [
      'order_id', 'order_type', 'table_key', 'table_id', 'follow_up', 'pickup_at_ms', 'placed_at', 'placed_by',
      'target_land_ms', 'promise_ms', 'boosted', 'line_ids', 'awaiting', 'last_served_at', 'last_line_fold_at',
      'next_group_index', 'groups',
    ],
    EngineLine: [
      'order_item_id', 'order_id', 'group_id', 'serve_mode', 'station_id', 'alternates', 'point_id', 'carry_ms',
      'units', 'prep_ms', 'cook_ms', 'full_cook_ms', 'from_stock', 'program_id', 'stock_cook_ms', 'stock_program_id',
      'draws', 'reserved_seq', 'weight_pct', 'max_early_ms', 'max_late_ms', 'max_carry_ms', 'stage', 'fire_ms',
      'deadline_ms', 'fired_at', 'started_at', 'done_at', 'mark', 'return_of', 'load_id', 'booked',
      'capped', 'routed_station_id', 'expedited', 'rounds', 'done_undone', 'max_delay_ms', 'priority_at', 'arrived_at',
    ],
    EngineOrderGroup: ['target_land_ms', 'line_ids', 'priority_land_ms', 'priority_delay_ms'],
    EngineLineAlternate: ['station_id', 'carry_ms', 'home'],
    EngineLineDraw: ['stock_item_id', 'quantity', 'reserved'],
    EngineLineReturnOf: ['order_item_id', 'mode'],
    EngineLineBooked: ['start', 'end', 'units'],
  },
} as const;

// ⚠️ 03a v1.2.11 §3.3 D7 (run 3 reconcile (a); v6 unreleased, owner 2026-11-26): v6 = v5's key set + EngineLine
// from_point_id, from_point_name (the recorded PassPointLinesMoved source).
const keySetsTo6 = {
  ...historicalKeySets,
  // ⚠️ 03a v1.2.14 §3.3 S6b (v6 still unreleased): + EngineOrder.held (optional; absent = not held)
  // ⚠️ 03a v1.2.16 EQ1-8 (v6 still unreleased): + EngineLine.weight_pending (optional; absent = not pending)
  // ⚠️ 03a v1.2.17 L-8 (v6 still unreleased): + EngineOrderGroup.promise_ms (optional; absent = the R6 reading)
  6: { ...historicalKeySets[5], EngineLine: [...historicalKeySets[5].EngineLine, 'from_point_id', 'from_point_name', 'weight_pending'], EngineOrder: [...historicalKeySets[5].EngineOrder, 'held'], EngineOrderGroup: [...historicalKeySets[5].EngineOrderGroup, 'promise_ms'] },
} as const;
// 21 §4: v7 folds OrderLinesMoved; no interface gains a key.
const KEY_SETS = { ...keySetsTo6, 7: keySetsTo6[6] } as const;

type Current = (typeof KEY_SETS)[typeof ENGINE_STATE_VERSION];
type SameKeys<T, K extends readonly PropertyKey[]> = [Exclude<keyof T, K[number]>, Exclude<K[number], keyof T>] extends [
  never,
  never,
]
  ? true
  : false;
const keysMatch: {
  EngineState: SameKeys<Omit<EngineState, 'diagnostics'>, Current['EngineState']>;
  StockEntry: SameKeys<StockEntry, Current['StockEntry']>;
  BusinessDay: SameKeys<BusinessDay, Current['BusinessDay']>;
  DayDraws: SameKeys<DayDraws, Current['DayDraws']>;
  SlipRecord: SameKeys<SlipRecord, Current['SlipRecord']>;
  StationRuntime: SameKeys<StationRuntime, Current['StationRuntime']>;
  Profile: SameKeys<Profile, Current['Profile']>;
  Load: SameKeys<Load, Current['Load']>;
  EngineOrder: SameKeys<EngineOrder, Current['EngineOrder']>;
  EngineLine: SameKeys<EngineLine, Current['EngineLine']>;
  EngineOrderGroup: SameKeys<EngineOrder['groups'][string], Current['EngineOrderGroup']>;
  EngineLineAlternate: SameKeys<EngineLine['alternates'][number], Current['EngineLineAlternate']>;
  EngineLineDraw: SameKeys<EngineLine['draws'][number], Current['EngineLineDraw']>;
  EngineLineReturnOf: SameKeys<NonNullable<EngineLine['return_of']>, Current['EngineLineReturnOf']>;
  EngineLineBooked: SameKeys<NonNullable<EngineLine['booked']>, Current['EngineLineBooked']>;
  LoadBooked: SameKeys<Load['booked'], Current['LoadBooked']>;
} = {
  EngineState: true,
  StockEntry: true,
  BusinessDay: true,
  DayDraws: true,
  SlipRecord: true,
  StationRuntime: true,
  Profile: true,
  Load: true,
  EngineOrder: true,
  EngineLine: true,
  EngineOrderGroup: true,
  EngineLineAlternate: true,
  EngineLineDraw: true,
  EngineLineReturnOf: true,
  EngineLineBooked: true,
  LoadBooked: true,
};

function stationConfig(payload: EngineConfig, id: string): EngineConfig['stations'][number] {
  const found = payload.stations.find((s) => s.station_id === id);
  if (found === undefined) throw new Error(id);
  return found;
}

const S1 = stationConfig(parseEvent(anEngineConfigApplied()).payload as unknown as EngineConfig, 'S1');

function configEvent(stations: Array<Partial<EngineConfig['stations'][number]>>, recorded_at = T0): PosEvent {
  return anEngineConfigApplied({ recorded_at, occurred_at: recorded_at, payload: { stations: stations.map((s) => ({ ...S1, ...s })) } });
}

describe('@pos/engine EngineState v7 (21 §4)', () => {
  // The v6 log, then two moves: O2 (boosted; one dish done, one cooking) goes whole to a delivery; of O1 (a pickup at +60)
  // the karahi and the kebab go to table T9, the karahi planned again (R-12), the kebab as it is.
  it('buildEngineState(engine-log.v7.json) deep-equals engine-state.v7.json; the v6 log folds to the v6 state unchanged', () => {
    const log = (fixture('engine-log.v7.json') as unknown[]).map((e) => parseEvent(e));
    expect(log.slice(0, -2)).toEqual((fixture('engine-log.v6.json') as unknown[]).map((e) => parseEvent(e)));
    expect(log.slice(-2).map((e) => e.event_type)).toEqual(['OrderLinesMoved', 'OrderLinesMoved']);
    const { diagnostics, ...state } = buildEngineState(deepFreeze(log));
    expect(diagnostics).toEqual([]);
    expect(state).toEqual(fixture('engine-state.v7.json'));
    expect(state.orders.N1).toMatchObject({ order_type: 'delivery', boosted: true, line_ids: ['B1', 'D1'] });
    expect([state.lines.B1!.stage, state.lines.D1!.stage]).toEqual(['done', 'cooking']);
    expect(state.orders.N2).toMatchObject({ order_type: 'dine_in', table_key: 'dine_in:T9', pickup_at_ms: null, line_ids: ['K1', 'K2'] });
    expect(state.orders.O1!.line_ids).toEqual(['K3', 'K4', 'K5']);
    const keys = KEY_SETS[ENGINE_STATE_VERSION];
    for (const line of Object.values(state.lines)) expect(Object.keys(line).sort()).toEqual([...keys.EngineLine].filter((k) => k !== 'weight_pending').sort());
    for (const o of Object.values(state.orders)) expect(Object.keys(o).sort()).toEqual([...keys.EngineOrder].filter((k) => k !== 'held').sort());
  });
});

describe('@pos/engine EngineState v6', () => {
  it('[03a #56, #160] buildEngineState(engine-log.v6.json) deep-equals engine-state.v6.json; the key set is snapshotted per ENGINE_STATE_VERSION', () => {
    // ⚠️ 03a v1.2.10 §3.3 (STAB-6, STAB-7): v5 (was 4) adds max_delay_ms, priority_at, arrived_at on a line, the two
    // priority fields on a group and EngineState.priority_due. 03a v1.2.2 (B2-2): v4 (was 3) added done_undone.
    expect(ENGINE_STATE_VERSION).toBe(7);
    const log = (fixture('engine-log.v6.json') as unknown[]).map((e) => parseEvent(e));
    // ⚠️ 03a v1.2.11 §3.5.8 PK-11, test 189 (M-7, m-13, R2-m-4): the v6 log holds pickup orders. O1 (pickup +60) has
    // a sync karahi and four held lines: a from-stock kebab (immediate), fries on the batch fryer, a drink on the FIFO
    // counter and a ready item (cook 0); O2 (pickup +40) is boosted at +1, its burger done and its drink cooking
    // (R3-B-1); O3 is a dine-in order without pickup.
    expect(log.map((e) => e.event_type)).toEqual([
      'EngineConfigApplied', 'BusinessDayOpened', 'StockSet',
      'OrderPlaced', 'ItemAdded', 'ItemAdded', 'ItemAdded', 'ItemAdded', 'ItemAdded', 'StockReserved',
      'OrderPlaced', 'ItemAdded', 'ItemAdded', 'OrderPlaced', 'ItemAdded',
      'OrderBoosted', 'FireDispatched', 'FireDispatched', 'FireDispatched', 'ItemStarted', 'ItemStarted', 'ItemStarted', 'ItemDone',
    ]);
    const { diagnostics, ...state } = buildEngineState(deepFreeze(log));
    expect(diagnostics).toEqual([]);
    expect(state).toEqual(fixture('engine-state.v6.json'));
    const p1 = T0 + 3_600_000;
    expect(state.orders.O1).toMatchObject({ pickup_at_ms: p1, boosted: false });
    expect(Object.values(state.orders.O1!.groups).map((g) => g.target_land_ms)).toEqual([p1, p1, p1, p1, p1]);
    expect(state.lines.K2).toMatchObject({ serve_mode: 'immediate', from_stock: true, stage: 'added', fired_at: null });
    expect(state.lines.K3!.load_id).not.toBeNull();
    expect(state.config!.stations.find((s) => s.station_id === 'S3')!.policy).toBe('fifo');
    expect(state.lines.K4).toMatchObject({ station_id: 'S3', serve_mode: 'immediate', fired_at: null });
    expect(state.lines.K5).toMatchObject({ station_id: 'S4', cook_ms: 0, fired_at: null });
    for (const id of ['K2', 'K3', 'K4', 'K5']) expect(state.lines[id]!.fire_ms, id).toBeGreaterThan(T0 + 45 * 60_000);
    expect(state.orders.O2).toMatchObject({ pickup_at_ms: T0 + 2_400_000, boosted: true });
    expect(state.lines.B1!.stage).toBe('done');
    expect(state.lines.D1!.stage).toBe('cooking');
    expect(state.orders.O3!.pickup_at_ms).toBeNull();
    // v5 fields keep their defaults: no ItemAdded here carries max_delay_ms, no priority, arrival = the listing
    // OrderPlaced's recorded_at; the groups have no priority fields set; no priority crossing.
    const placed = log.find((e) => e.event_type === 'OrderPlaced')!;
    for (const line of Object.values(state.lines)) expect(line).toMatchObject({ max_delay_ms: null, priority_at: null, arrived_at: placed.recorded_at });
    for (const order of Object.values(state.orders)) {
      for (const g of Object.values(order.groups)) {
        expect(g).toMatchObject({ priority_land_ms: null, priority_delay_ms: null });
        // ⚠️ 03a v1.2.17 L-8: a v6 group from OrderPlaced also carries its promise_ms (none of these orders is held)
        expect(Object.keys(g).sort()).toEqual([...KEY_SETS[6].EngineOrderGroup].sort());
        expect(typeof g.promise_ms).toBe('number');
      }
    }
    // "No limit" lines (max_delay_ms null) of the waiting pickup groups cross from T_L (PK-6, PR-3); the rest have started.
    expect(Object.keys(state.priority_due).sort()).toEqual(['O1:0', 'O1:1', 'O1:2', 'O1:3', 'O1:4']);
    // weight_pending is optional (EQ1-8): absent on a line not waiting for a weight, as on every line here.
    for (const line of Object.values(state.lines)) expect(Object.keys(line).sort()).toEqual([...KEY_SETS[6].EngineLine].filter((k) => k !== 'weight_pending').sort());
    // The v5 log (frozen, R2-m-4: no pickup order) folds to the v5 state unchanged under the v6 meaning, its lines
    // with the v6 defaults (⚠️ 03a v1.2.11 §3.3 D7: from_point_id / from_point_name null, not moved).
    const { diagnostics: v5Diagnostics, ...v5 } = buildEngineState(deepFreeze((fixture('engine-log.v5.json') as unknown[]).map((e) => parseEvent(e))));
    expect(v5Diagnostics).toEqual([]);
    const v5State = fixture('engine-state.v5.json') as EngineState;
    // ⚠️ 03a v1.2.17 L-8: the fold also stores each group's promise_ms from its OrderPlaced (a number); stripped, the state is v5's
    for (const o of Object.values(v5.orders)) for (const g of Object.values(o.groups)) expect(typeof g.promise_ms).toBe('number');
    const noPromise = { ...v5, orders: Object.fromEntries(Object.entries(v5.orders).map(([id, o]) => [id, { ...o, groups: Object.fromEntries(Object.entries(o.groups).map(([gid, g]) => {
      const rest = { ...g };
      delete rest.promise_ms;
      return [gid, rest];
    })) }])) };
    // ⚠️ 03a v1.2.18 LN-3 (QA2 D2-1): the v5 log's dine-in order T12 has an in-flight line, so under the v6 meaning its
    // key is due the first instant now passes its promise P + slip_threshold_ms (v1.2.17 searched the projection, which
    // never crossed before the exit: {}). The frozen v5 file keeps its old value; the slip terms are checked here.
    const t12 = Object.values(v5.orders).find((o) => o.table_key === 'dine_in:T12')!;
    const t12P = Math.max(...Object.values(t12.groups).map((g) => g.promise_ms!));
    expect(v5.slip_due).toEqual({ 'dine_in:T12': t12P + v5.config!.settings.slip_threshold_ms + 1 });
    expect(v5.next_alert_due_at).toBe(v5.slip_due['dine_in:T12']);
    expect(noPromise).toEqual({ ...v5State, slip_due: v5.slip_due, next_alert_due_at: v5.next_alert_due_at, lines: Object.fromEntries(Object.entries(v5State.lines).map(([id, l]) => [id, { ...l, from_point_id: null, from_point_name: null }])) });
    // The older logs still fold (the v4 and v3 files stay as written); the v5 engine adds its keys with the defaults.
    const { diagnostics: v4Diagnostics, ...v4 } = buildEngineState(deepFreeze((fixture('engine-log.v4.json') as unknown[]).map((e) => parseEvent(e))));
    expect(v4Diagnostics).toEqual([]);
    const v4State = fixture('engine-state.v4.json') as EngineState;
    expect(Object.keys(v4).sort()).toEqual([...Object.keys(v4State), 'priority_due'].sort());
    for (const id of Object.keys(v4State.lines)) expect(v4.lines[id]).toMatchObject(v4State.lines[id]!);
    const { diagnostics: v3Diagnostics, ...v3 } = buildEngineState(deepFreeze((fixture('engine-log.v3.json') as unknown[]).map((e) => parseEvent(e))));
    expect(v3Diagnostics).toEqual([]);
    expect(v3).toEqual({ ...(fixture('engine-state.v3.json') as object), priority_due: {} });

    const keys = KEY_SETS[ENGINE_STATE_VERSION];
    expect(Object.values(keysMatch).every(Boolean)).toBe(true);
    expect(Object.keys(state).sort()).toEqual([...keys.EngineState].sort());
    expect(Object.keys(state.stations)).toEqual(['S1', 'S2', 'S3', 'S4']);
    for (const station of Object.values(state.stations)) {
      expect(Object.keys(station).sort()).toEqual([...keys.StationRuntime].sort());
    }
    const { diagnostics: initialDiagnostics, ...initial } = initialEngineState();
    expect(initialDiagnostics).toEqual([]);
    expect(Object.keys(initial).sort()).toEqual([...keys.EngineState].sort());
  });

  it('[03a #189 R3-B-1] the boosted burger-done / drink-waiting state: original pickup, boosted, unready in live, full replay and v6 snapshot recovery; drink Done makes it Ready', () => {
    const log = (fixture('engine-log.v6.json') as unknown[]).map((e) => deepFreeze(parseEvent(e)));
    let live = initialEngineState();
    for (const e of log) live = applyEvent(live, e);
    const cut = log.findIndex((e) => e.event_type === 'OrderBoosted') + 1;
    // A v6 snapshot row is the JSON of the state at its seq (§3.12); recovery folds the rest of the log onto it.
    let snapshot = JSON.parse(JSON.stringify(buildEngineState(log.slice(0, cut)))) as EngineState;
    for (const e of log.slice(cut)) snapshot = applyEvent(snapshot, e);
    const replay = buildEngineState(log);
    const last = log[log.length - 1]!;
    const now = last.recorded_at;
    const doneAt = now + 60_000;
    const drinkDone = deepFreeze({ ...last, seq: last.seq + 1, event_id: '01J00000000000000000000999', recorded_at: doneAt, occurred_at: doneAt, payload: { order_item_id: 'D1', done_at: doneAt, source: 'tap' } }) as PosEvent;
    const ready = (s: EngineState, t: number): boolean => groupReadiness(s, 'O2', t).every((g) => g.waiting.length === 0);
    for (const [name, s] of [['live', live], ['full replay', replay], ['snapshot', snapshot]] as const) {
      expect(s.orders.O2, name).toMatchObject({ pickup_at_ms: T0 + 2_400_000, boosted: true });
      expect(s.lines.B1!.stage, name).toBe('done');
      expect(ready(s, now), name).toBe(false);
      expect(groupReadiness(s, 'O2', now).flatMap((g) => g.waiting), name).toEqual(['D1']);
      const after = applyEvent(s, drinkDone);
      expect(after.lines.D1!.stage, name).toBe('done');
      expect(ready(after, doneAt), name).toBe(true);
    }
    expect(snapshot).toEqual(replay);
    expect(live).toEqual(replay);
  });

  it('[03a #189] OrderPlaced v1 fixtures: a pickup timestamp and null parse unchanged; an omitted pickup_at_ms is rejected (03a §4.2: required, nullable)', () => {
    const log = fixture('engine-log.v6.json') as Array<{ event_type: string; payload: Record<string, unknown> }>;
    const placed = log.filter((e) => e.event_type === 'OrderPlaced');
    expect(placed.map((e) => e.payload.pickup_at_ms)).toEqual([T0 + 3_600_000, T0 + 2_400_000, null]);
    for (const raw of placed) expect(parseEvent(raw).payload).toEqual(raw.payload);
    const without: Record<string, unknown> = { ...placed[2]!.payload };
    delete without.pickup_at_ms;
    expect(() => parseEvent({ ...placed[2]!, payload: without })).toThrow();
  });

  it('[03a AD-6] the key-set guard ignores diagnostics and still fails at compile time when a real key is added', () => {
    // A new real key breaks the current set (checked by typecheck:tests).
    // @ts-expect-error extra is not in the current EngineState key set
    const added: SameKeys<Omit<EngineState, 'diagnostics'> & { extra: number }, Current['EngineState']> = true;
    // diagnostics itself is outside the current set: comparing the full EngineState fails.
    // @ts-expect-error diagnostics is not in the current EngineState key set
    const full: SameKeys<EngineState, Current['EngineState']> = true;
    expect([added, full]).toEqual([true, true]);
    expect(fixture('engine-state.v6.json')).not.toHaveProperty('diagnostics');
  });

  it('[03a AD-6] applyEvent defaults to strict and accepts { strict: false }; both fold the v3 log to the same state', () => {
    const log = (fixture('engine-log.v6.json') as unknown[]).map((e) => deepFreeze(parseEvent(e)));
    const strict = buildEngineState(log);
    expect(buildEngineState(log, { strict: true })).toEqual(strict);
    expect(buildEngineState(log, { strict: false })).toEqual(strict);
    let s = initialEngineState();
    for (const e of log) s = applyEvent(s, e, { strict: false });
    expect(s).toEqual(strict);
    // Task 12 (BF-13, A-20): a StockAdded unit mismatch throws only when strict; non-strict leaves the entry as it is
    // and appends one 'stock_breach' diagnostic.
    const mismatch = { ...aStockSet({ recorded_at: T0 + 2 }), event_type: 'StockAdded', payload: { stock_item_id: 'I1', quantity: 1, unit: 'g' } } as PosEvent;
    expect(() => applyEvent(strict, mismatch)).toThrow('StockAdded unit mismatch');
    const loose = applyEvent(strict, mismatch, { strict: false });
    expect(loose.stock).toEqual(strict.stock);
    expect(loose.diagnostics).toMatchObject([{ kind: 'stock_breach', event_id: mismatch.event_id, stock_item_id: 'I1' }]);
  });

  it('[03a AD-6] addDiagnostic appends to a copy and never mutates the input', () => {
    const before = deepFreeze(initialEngineState());
    const d: Diagnostic = { kind: 'profile_underflow', event_id: 'E1', station_id: 'S1', detail: { at: T0, deficit: 2 } };
    const once = addDiagnostic(before, d);
    expect(before.diagnostics).toEqual([]);
    expect(once.diagnostics).toEqual([d]);
    expect(once).not.toBe(before);
    expect(once.stock).toBe(before.stock);
    const d2: Diagnostic = { kind: 'stock_breach', event_id: 'E2', stock_item_id: 'I1', detail: { on_hand: 1, reserved: 3 } };
    const twice = addDiagnostic(deepFreeze(once), d2);
    expect(once.diagnostics).toEqual([d]);
    expect(twice.diagnostics).toEqual([d, d2]);
  });

  it('[03a §3.3] initialEngineState is the empty v5 state', () => {
    expect(initialEngineState()).toEqual({
      stock: {},
      business_day: null,
      config: null,
      stations: {},
      orders: {},
      lines: {},
      slips: {},
      next_alert_due_at: null,
      slip_due: {},
      priority_due: {}, // ⚠️ 03a v1.2.10 §3.3 (STAB-7, B-1): v5
      diagnostics: [],
    });
  });

  it('[03a §3.12] ENGINE_REPLAY_EVENTS are the §3.12 lists per stream', () => {
    expect(ENGINE_REPLAY_EVENTS).toEqual({
      order: [
        'OrderPlaced', 'OrderLinesAdded', 'ItemAdded', 'ItemStarted', 'ItemDone', 'ItemDoneUndone', 'ItemServed',
        'ItemRemoved', 'ItemVoided', 'ItemMovedToStock', 'ItemReturned', 'OrderBoosted', 'OrderHeld', 'HeldOrderSent', 'ItemsReleased', // ⚠️ 03a v1.2.14 S6b
        'SlipWarned',
        'AlertClosed', 'LinePrioritized', 'PassPointLinesMoved', // ⚠️ 03a v1.2.11 §3.12 D7
        'OrderLinesMoved', // 21 §4
        'LineWeightSet', // ⚠️ 03a v1.2.16 EQ1-8
      ],
      station: ['FireDispatched', 'ReservationsShifted', 'EngineConfigApplied', 'StationCapacitySet', 'StationPauseSet'],
      stock: ['StockSet', 'StockAdded', 'StockReserved', 'StockReleased', 'StockConsumed', 'StockTransferredOut'],
      hub: ['BusinessDayOpened', 'BusinessDayClosed'],
    });
  });

  it('[03a §3.11] EngineConfigApplied stores config and creates a StationRuntime per station with an empty profile', () => {
    const event = deepFreeze(configEvent([{ station_id: 'S1' }, { station_id: 'S2', station_type: 'batch', capacity: 2 }]));
    const before = deepFreeze(initialEngineState());
    const state = applyEvent(before, event);
    expect(before).toEqual(initialEngineState());
    expect(state.config).toEqual(event.payload);
    expect(state.stations).toEqual({
      S1: { station_id: 'S1', type: 'slot', capacity: 4, capacity_override: null, paused: false, profile: { t: [], u: [] }, unfired: [], loads: {} },
      S2: { station_id: 'S2', type: 'batch', capacity: 2, capacity_override: null, paused: false, profile: { t: [], u: [] }, unfired: [], loads: {} },
    });
  });

  it('[03a §3.11] the config fold keeps capacity_override / paused of an existing station and sets type / capacity from the payload', () => {
    const first = applyEvent(initialEngineState(), configEvent([{ station_id: 'S1' }, { station_id: 'S2' }]));
    const profile: Profile = { t: [T0, T0 + 60_000], u: [1, 0] };
    const held: EngineState = deepFreeze({
      ...first,
      stations: {
        ...first.stations,
        S1: { ...first.stations.S1!, capacity_override: 2, paused: true, profile, unfired: ['L1'] },
      },
    });
    const next = applyEvent(held, deepFreeze(configEvent([{ station_id: 'S1', station_type: 'batch', capacity: 6 }, { station_id: 'S2' }], T0 + 1000)));
    expect(next.stations.S1).toEqual({
      station_id: 'S1', type: 'batch', capacity: 6, capacity_override: 2, paused: true, profile, unfired: ['L1'], loads: {},
    });
    // §3.3 copy-on-write: an unchanged station keeps its reference (P-7 touchedStations).
    expect(next.stations.S2).toBe(held.stations.S2);
    expect(next.config?.stations.map((s) => s.capacity)).toEqual([6, 4]);
  });

  it('[03a §6.1a] a type off the replay lists returns state itself; the existing stock and day folds still apply', () => {
    const state = buildEngineState([anEngineConfigApplied(), aBusinessDayOpened({ recorded_at: T0 }), aStockSet({ recorded_at: T0 + 1 })]);
    const unknown = { ...aStockSet(), event_type: 'AlertSeen' } as PosEvent;
    expect(applyEvent(state, unknown)).toBe(state);
    expect(state.stock.I1).toEqual({ on_hand: 10, reserved: 0, set_at: T0 + 1, unit: 'piece' });
    expect(state.business_day?.opened_at).toBe(T0);
  });
});
