import { isOrderInEngine, type EngineLine, type EngineState } from '@pos/engine';

// ⚠️ 02a v1.1.14 §6.17 (owner 2026-11-30 DINE, DN-3 / DN-G3): the two tile numbers read from engine memory (0
// statements), per open seating, over the seating's live orders (02a `seating_orders`, statement 3).
//
// - `next_promise_ms`: the earliest `EngineOrder.promise_ms` of the live, NOT held, not fully served orders in the
//   engine; null when none. A held round (02b S6b, `EngineOrder.held`) is skipped here, on the tile only (its own
//   promise is the order screen's, DN-G25).
// - `late_min`: whole minutes the seating's most-late line is past its order's promise (the time the guest was told;
//   the same rule as the table sheet's "Late · n min", 02a v1.1.15 DN-22 #114), at least 1 once past; null when not
//   late. Only an IN-FLIGHT line can be late (03a v1.2.16 EQ1-1, the slip's own predicate): fired and not started, or
//   COOKING, and not waiting for a weight (EQ1-8). An unfired line (planned or held), a done / served / ended line and
//   a counter-only station's line (done at its fire, EQ1-7) are never late. Same value for every reader (Q-17 replaced).

const MIN = 60_000;
const OPEN: ReadonlySet<EngineLine['stage']> = new Set(['added', 'cooking', 'done']);

/** 03a v1.2.16 EQ1-1 / EQ1-8: the slip's in-flight set (packages/engine/src/slip.ts `inFlight`). */
export const inFlight = (line: EngineLine): boolean => line.weight_pending !== true && (line.stage === 'cooking' || (line.stage === 'added' && line.fired_at !== null));

export interface TileTimes {
  next_promise_ms: number | null;
  late_min: number | null;
}

export const NO_TIMES: TileTimes = { next_promise_ms: null, late_min: null };

/** The tile times of one seating from its live order ids at `now`. */
export function tileTimes(state: Readonly<EngineState>, order_ids: readonly string[], now: number): TileTimes {
  let next: number | null = null;
  let lateBy = 0;
  for (const order_id of order_ids) {
    const order = state.orders[order_id];
    if (order === undefined || !isOrderInEngine(state as EngineState, order_id, now)) continue;
    const lines = order.line_ids.map((id) => state.lines[id]).filter((l): l is EngineLine => l !== undefined && l.order_id === order_id);
    if (order.held !== true && lines.some((l) => OPEN.has(l.stage))) next = next === null ? order.promise_ms : Math.min(next, order.promise_ms);
    if (now > order.promise_ms && lines.some(inFlight)) lateBy = Math.max(lateBy, now - order.promise_ms);
  }
  return { next_promise_ms: next, late_min: lateBy > 0 ? Math.max(1, Math.floor(lateBy / MIN)) : null };
}
