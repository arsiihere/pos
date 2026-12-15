import { paddingOf, type EngineLine, type EngineOrder, type EngineState } from '@pos/engine';

type ReadyLine = Pick<EngineLine, 'order_id' | 'station_id' | 'carry_ms' | 'cook_ms' | 'load_id'
  | 'booked' | 'done_at' | 'started_at' | 'fired_at' | 'fire_ms'>;
type Station = EngineState['stations'][string];
type ReadyState = {
  // ⚠️ BR-1: `boosted` / `order_type` and `config` for a boosted order's padding (absent = never boosted)
  orders: Record<string, Pick<EngineOrder, 'promise_ms' | 'target_land_ms'> & Partial<Pick<EngineOrder, 'boosted' | 'order_type'>>>;
  config?: EngineState['config'];
  stations: Record<string, { loads: Record<string, Pick<Station['loads'][string], 'booked'>> }>;
};

function landOf(state: ReadyState, l: ReadyLine): number | null {
  if (l.done_at !== null) return l.done_at + l.carry_ms;
  const booked = l.booked ?? (l.load_id === null ? null : (state.stations[l.station_id]?.loads[l.load_id]?.booked ?? null));
  if (booked !== null) return booked.end + l.carry_ms;
  const start = l.started_at ?? l.fired_at ?? l.fire_ms;
  return start === null ? null : start + l.cook_ms + l.carry_ms;
}

/**
 * 03c §4.2: the customer's line time, shared by receipts and takeaway slips (and 02b §6.16 `planned_ready_at_ms`).
 * ⚠️ BR-1 (owner 2026-11-27; 03a PK-1, PK-5): a boosted order keeps its promise while the boost moves its target land
 * (engine boostOrder), so its time is land + the engine's padding (`paddingOf`: the line's station, the order's type);
 * an order never boosted keeps land + (promise − target_land), unchanged.
 */
export function customerReadyAt(state: ReadyState, line: ReadyLine): { land_at: number; ready_at: number } | null {
  const order = state.orders[line.order_id];
  const land = landOf(state, line);
  if (order === undefined || land === null) return null;
  const padding =
    order.boosted === true && order.order_type !== undefined && state.config != null
      ? paddingOf(state as EngineState, line.station_id, order.order_type)
      : order.promise_ms - order.target_land_ms;
  return { land_at: land, ready_at: land + padding };
}

/**
 * ⚠️ 03c v1.0.18 RT-2 (05 v1.0.56 L1, lead 2026-12-02 R5-54): a token's ONE ready time — the latest stored
 * `orders.ready_at_ms` over its live (non-cancelled) orders, each computed once at accept (03a v1.2.15 RT-1). The token
 * slip (at send and on a reprint), the receipt and the takeaway kitchen ticket all print it; a kitchen delay never
 * rewrites it. Memory only (the rows come with the caller's token read). Null when no live order has one.
 */
export function tokenReadyOf(orders: ReadonlyArray<{ cancelled_at: number | null; ready_at_ms: number | null }>): number | null {
  let at: number | null = null;
  for (const o of orders) if (o.cancelled_at === null && o.ready_at_ms !== null) at = Math.max(at ?? o.ready_at_ms, o.ready_at_ms);
  return at;
}

type TokenState = ReadyState & { lines: Record<string, ReadyLine & Pick<EngineLine, 'stage'>> };

/** 03c §3.11: time for the token's non-cancelled orders, across both serve modes. */
export function takeawaySlipReadyAt(state: TokenState, orderIds: readonly string[], pickupAt: number | null): number | null {
  const included = new Set(orderIds);
  let latestLand: number | null = null;
  let latestReady: number | null = null;
  for (const line of Object.values(state.lines)) {
    if (!included.has(line.order_id) || (line.stage !== 'added' && line.stage !== 'cooking' && line.stage !== 'done')) continue;
    const time = customerReadyAt(state, line);
    if (time === null) return null;
    latestLand = Math.max(latestLand ?? time.land_at, time.land_at);
    latestReady = Math.max(latestReady ?? time.ready_at, time.ready_at);
  }
  if (pickupAt !== null && latestLand !== null && latestLand <= pickupAt) return pickupAt;
  return latestReady;
}

const GONE = new Set(['removed', 'voided', 'returned']);

/**
 * ⚠️ 05 v1.0.88 QA24-14 (03c v1.0.35 PQ24-14): THE "Ready now" rule of a token — every live line of `ids` is in the
 * engine at a counter station (01a `is_counter`, "Ready at once": done at its fire, 03a LN-5). A line the engine no
 * longer holds is not known: false; no live line: false. The receipt (`counterOnlyInvoice`), the takeaway slip and the
 * open-orders row's `ready_now` (the counter's tile, token sheet and All orders) all read it. Memory only.
 */
export function counterOnlyLines(state: Pick<EngineState, 'lines'>, config: { stations: ReadonlyArray<{ station_id: string; is_counter?: boolean }> } | null, ids: Iterable<string>): boolean {
  if (config === null) return false;
  const counters = new Set(config.stations.filter((s) => s.is_counter === true).map((s) => s.station_id));
  if (counters.size === 0) return false;
  let any = false;
  for (const id of ids) {
    const l = state.lines[id];
    if (l === undefined) return false;
    if (GONE.has(l.stage)) continue;
    if (!counters.has(l.station_id)) return false;
    any = true;
  }
  return any;
}

/** ⚠️ 05 v1.0.88 QA24-14: `counterOnlyLines` over the engine lines of the given orders (an order not in the engine: false) */
export function counterOnlyOrders(state: Pick<EngineState, 'lines' | 'orders'>, config: Parameters<typeof counterOnlyLines>[1], order_ids: readonly string[]): boolean {
  const ids: string[] = [];
  for (const o of order_ids) {
    const order = state.orders[o];
    if (order === undefined) return false;
    ids.push(...order.line_ids);
  }
  return counterOnlyLines(state, config, ids);
}
