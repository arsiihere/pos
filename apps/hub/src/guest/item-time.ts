import { availableStock, canServeFromStock, dayDraws, openDayStartMs, paddingOf, stationsLive, type EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';

// 02q P-2: about how long a dish takes if it were ordered now: the staff tile's estimate (the station's wait, prep, cook,
// 02b-tk C3-3) and the way to the table and the padding a promise gets. For one dish, nothing is planned or reserved.

const MIN_MS = 60_000;
/** whole minutes to 10, then the next 5 */
export const shownMinutes = (ms: number): number => {
  const m = Math.max(0, Math.ceil(ms / MIN_MS));
  return m <= 10 ? m : Math.ceil(m / 5) * 5;
};

/** Per dish and deal; what has no time (no open day, a paused station) is left out. 0 = it stands ready. */
export function itemMinutes(state: EngineState, config: BranchConfig, now: number): Record<string, number> {
  const dayStart = openDayStartMs(state);
  if (dayStart === null) return {};
  const live = new Map(stationsLive(state, now).stations.map((s) => [s.station_id, s]));
  const stations = new Map(config.stations.map((s) => [s.station_id, s]));
  const stock = new Map(config.stock_items.map((s) => [s.stock_item_id, s]));
  const units = Object.fromEntries(config.stock_items.map((s) => [s.stock_item_id, s.stock_unit]));
  const took = new Map<string, number>();
  for (const item of config.items) {
    // as the engine routes a dine-in line (03a §3.5.5)
    const home = stations.get(item.station_id)?.alternates.find((a) => a.order_types.includes('dine_in') && a.home_for_order_types.includes('dine_in'))?.station_id ?? item.station_id;
    const s = live.get(home);
    const station = stations.get(home);
    if (s === undefined || station === undefined || s.paused) continue;
    const draws = item.stock_time_ms === null ? [] : dayDraws(state, item, units).stock_draws;
    const cooked = draws.length > 0 && draws.every((d) => {
      const x = stock.get(d.stock_item_id);
      return canServeFromStock(x === undefined ? 0 : availableStock(state, d.stock_item_id, dayStart, x), 1, d.quantity_per_sale_unit);
    });
    if (item.is_ready_item || (cooked && item.stock_time_ms === 0)) {
      took.set(item.item_id, 0);
      continue;
    }
    const carry = station.carry_times.find((c) => c.point_id === station.point_id)?.carry_ms ?? 0;
    took.set(item.item_id, s.wait_ms + item.prep_buffer_ms + (cooked ? item.stock_time_ms! : item.cook_time_ms) + carry + paddingOf(state, home, 'dine_in'));
  }
  for (const deal of config.deals) {
    const parts = deal.parts.map((p) => Math.max(...p.choices.map((c) => took.get(c.item_id) ?? Infinity)));
    const slowest = Math.max(...parts);
    if (Number.isFinite(slowest)) took.set(deal.deal_id, slowest);
  }
  return Object.fromEntries([...took].map(([id, ms]) => [id, shownMinutes(ms)]));
}
