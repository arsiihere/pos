// A seeded hostile log for the tests that compare two ways of folding (apply-events.test.ts, held-dishes.test.ts).
import type { PosEvent } from '@pos/events';
import { aBusinessDayClosed, aBusinessDayOpened, anAlertClosed, anEngineConfigApplied, anItemAdded, anOrderBatch, aStockAdded, aStockConsumed, aStockReleased, aStockReserved, aStockSet } from '@pos/events/testing';
import { applyEvent, initialEngineState, type ApplyOptions, type EngineLine } from '../src/index';
import { generateDay, runDay } from './sim/index';

const NON_STRICT: ApplyOptions = { strict: false };

// ---- a hostile log: the day's real events, with writer bugs and legal surprises between them, seeded ------------------

export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export const THREE_HOURS = 3 * 3_600_000;

export function hostileLog(seed: number, orders = 30, density = 0.15): PosEvent[] {
  const r = prng(seed);
  const day = runDay(generateDay(seed, { orders }));
  let state = initialEngineState();
  let n = 0;
  const log: PosEvent[] = [];
  const stamp = (e: PosEvent, at: number): PosEvent => {
    n++;
    return { ...e, recorded_at: at, occurred_at: at, seq: 1_000_000 + n, event_id: `01Z${String(n).padStart(23, '0')}` };
  };
  const pick = <T,>(list: readonly T[]): T | undefined => list[Math.floor(r() * list.length)];
  const envelope = (at: PosEvent, event_type: string, stream_id: string, payload: Record<string, unknown>): PosEvent => ({ ...at, event_type, stream_id, payload, schema_version: 1 });

  const makers: Array<(at: PosEvent, line: EngineLine | undefined, other: EngineLine | undefined) => PosEvent[]> = [
    // Writes its lines into the fold's copy, then finds the group id wrong: the classic write-then-throw.
    (at) => anOrderBatch({ order_id: `BADG${n}`, recorded_at: at.recorded_at, seq: 1, lines: [{ order_item_id: `BADGL${n}` }], order: { groups: [{ group_id: `BADG${n}:7`, target_land_ms: at.recorded_at + 60_000, promise_ms: at.recorded_at + 240_000, order_item_ids: [`BADGL${n}`] }] } }).slice(0, 1),
    // A listed line not in order_item_ids: throws before it writes.
    (at) => {
      const placed = anOrderBatch({ order_id: `BADL${n}`, recorded_at: at.recorded_at, seq: 1 })[0]!;
      return [{ ...placed, payload: { ...placed.payload, order_item_ids: [] } }];
    },
    // A whole order on a station with a real id, one listed line naming no real station (dropped), then a deal line.
    (at, line) => {
      const station_id = line?.station_id ?? 'tandoor';
      const oid = `MIX${n}`;
      return anOrderBatch({
        order_id: oid,
        recorded_at: at.recorded_at,
        seq: 1,
        lines: [
          { order_item_id: `${oid}A`, item: { station_id, cook_time_ms: 60_000 }, line: { station_id } },
          { order_item_id: `${oid}B`, item: { station_id: 'GHOST', cook_time_ms: 60_000 }, line: { station_id: 'GHOST' } },
          { order_item_id: `${oid}C`, item: { station_id: null, cook_time_ms: null }, line: { station_id } },
        ],
        order: { groups: [{ group_id: `${oid}:0`, target_land_ms: at.recorded_at + 600_000, promise_ms: at.recorded_at + 780_000, order_item_ids: [`${oid}A`, `${oid}B`, `${oid}C`] }] },
      });
    },
    (at) => [envelope(at, 'ItemAdded', 'GHOST-ORDER', { ...anItemAdded().payload, order_id: 'GHOST-ORDER', order_item_id: 'GHOST' })],
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemAdded', line.order_id, { ...anItemAdded().payload, order_id: line.order_id, order_item_id: 'GHOST-LINE' })]),
    (at, line, other) => (line === undefined ? [] : [envelope(at, 'FireDispatched', line.station_id, { station_id: line.station_id, order_item_ids: [line.order_item_id, other?.order_item_id ?? 'GHOST', 'GHOST'], load_id: null, due_at: at.recorded_at, reason: 'pulled' })]),
    (at, line, other) => (line === undefined ? [] : [envelope(at, 'ReservationsShifted', line.station_id, { station_id: line.station_id, cause: 'overrun', shifts: [{ order_item_id: line.order_item_id, by_ms: 60_000 }, { order_item_id: line.order_item_id, by_ms: 120_000 }, { order_item_id: other?.order_item_id ?? 'GHOST', by_ms: 60_000 }] })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemStarted', r() < 0.5 ? line.order_id : 'WRONG-STREAM', { order_item_id: line.order_item_id, started_at: at.recorded_at, source: 'tap' })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemDone', line.order_id, { order_item_id: line.order_item_id, done_at: at.recorded_at, source: 'tap' })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemDoneUndone', line.order_id, { order_item_id: line.order_item_id })]),
    (at, line, other) => (line === undefined ? [] : [envelope(at, 'ItemServed', line.order_id, { order_item_ids: [line.order_item_id, other?.order_item_id ?? 'GHOST', 'GHOST'], source: 'tap' })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemVoided', line.order_id, { order_item_id: line.order_item_id, units: line.units })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemRemoved', line.order_id, { order_item_id: line.order_item_id })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemReturned', line.order_id, { order_item_id: line.order_item_id, replacement_order_item_id: 'GHOST' })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'ItemMovedToStock', line.order_id, { order_item_id: line.order_item_id })]),
    (at, line) => [envelope(at, 'OrderBoosted', line?.order_id ?? 'GHOST', { order_id: line?.order_id ?? 'GHOST' })],
    (at, line, other) => (line === undefined ? [] : [envelope(at, 'ItemsReleased', line.order_id, { order_id: line.order_id, released: [line.order_item_id], expedite: [other?.order_item_id ?? 'GHOST'] })]),
    (at, line) => [aStockSet({ recorded_at: at.recorded_at, payload: { stock_item_id: line?.station_id ?? 'K', on_hand: 2, unit: 'piece' } })],
    (at) => [aStockAdded({ recorded_at: at.recorded_at, payload: { stock_item_id: 'K', quantity: 1, unit: r() < 0.5 ? 'piece' : 'kg' } })],
    (at, line) => [aStockReserved({ recorded_at: at.recorded_at, stream_id: 'K', payload: { stock_item_id: 'K', order_item_id: line?.order_item_id ?? 'GHOST', quantity: 1 } })],
    (at, line) => [aStockReleased({ recorded_at: at.recorded_at, stream_id: 'K', payload: { stock_item_id: 'K', order_item_id: line?.order_item_id ?? 'GHOST', quantity: 1, reason: 'void' } })],
    (at, line) => [aStockConsumed({ recorded_at: at.recorded_at, stream_id: 'K', payload: { stock_item_id: 'K', order_item_id: line?.order_item_id ?? 'GHOST', quantity: 1 } })],
    (at, line) => [envelope(at, 'SlipWarned', 'H', { table_key: line === undefined ? 'GHOST-KEY' : (state.orders[line.order_id]?.table_key ?? 'GHOST-KEY'), order_ids: line === undefined ? ['GHOST'] : [line.order_id], estimated_land_ms: at.recorded_at, alert_id: `AL${n % 3}` })],
    (_at, line) => [anAlertClosed({ stream_type: 'order', stream_id: line?.order_id ?? 'GHOST', payload: { alert_id: `AL${n % 3}`, reason: 'done' } })],
    (at, line) => (line === undefined ? [] : [envelope(at, 'StationCapacitySet', line.station_id, { station_id: line.station_id, capacity_override: 1 + Math.floor(r() * 6) })]),
    (at, line) => (line === undefined ? [] : [envelope(at, 'StationPauseSet', line.station_id, { station_id: line.station_id, paused: r() < 0.5 })]),
    // The config path of the upkeep: it walks every order before and after, so it needs the true "before" of `orders`.
    () => {
      const config = state.config;
      if (config === null) return [];
      return [anEngineConfigApplied({ payload: { ...config, settings: { ...config.settings, slip_threshold_ms: 60_000 + Math.floor(r() * 300_000) } } as never })];
    },
    () => [aBusinessDayClosed()],
    () => [aBusinessDayOpened({ payload: { business_date: '2026-11-08', stock_units: {}, draws: {} } })],
  ];

  const push = (e: PosEvent): void => {
    try {
      state = applyEvent(state, e, NON_STRICT);
      log.push(e);
    } catch {
      // A throw in both modes (test 'parity of a throw' below): the log goes on without it.
    }
  };

  for (const real of day.events) {
    if (r() < density) {
      const ids = Object.keys(state.lines);
      const line = ids.length === 0 ? undefined : state.lines[pick(ids)!];
      const other = ids.length === 0 ? undefined : state.lines[pick(ids)!];
      // A jump puts the removal step in front of the bad event: the rollback must keep what the removal did.
      const at = real.recorded_at + (r() < 0.2 ? THREE_HOURS : 0);
      // The first one is always the write-then-throw, so no seed's log misses it.
      const maker = log.length === 0 || n === 0 ? makers[0]! : pick(makers)!;
      for (const e of maker({ ...real, recorded_at: at }, line, other)) push(stamp(e, at));
    }
    push(real);
  }
  return log;
}
