import type { EngineState } from '@pos/engine';

/**
 * ⚠️ 03b v1.0.54 TR-1 (QA P9-57), 02b §6.16 QR2-3: the date beside a token on the kitchen screens, the Pass, their alerts and
 * the kitchen's paper. Null only for a token of the current day's date begun since that day began; one carried over a close
 * keeps its date, also when the day started again on the SAME date (its token numbers begin again at 1, O12-QA22).
 * `root_placed_at` = `rootPlacedAtSql`: an addition made today to a carried token is still the carried one. Memory.
 */
export function tokenDate(state: Pick<EngineState, 'business_day'>, o: { business_date: string; root_placed_at: number | null }): string | null {
  const day = state.business_day;
  return day !== null && o.business_date === day.business_date && (o.root_placed_at === null || o.root_placed_at >= day.opened_at) ? null : o.business_date;
}

/** The placing time of the order whose token row `o` carries (`bill_key` = '<type>:<root>'), else its own: part of the caller's statement. */
export function rootPlacedAtSql(o: string): string {
  return `COALESCE((SELECT rt.placed_at FROM orders rt WHERE ${o}.order_type IN ('takeaway', 'delivery') AND rt.order_id = substr(${o}.bill_key, instr(${o}.bill_key, ':') + 1)), ${o}.placed_at)`;
}
