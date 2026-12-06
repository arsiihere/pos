import { isRunningLate, lateMinutes } from '@pos/domain';
import { isOrderInEngine, slipGroupsAt, type EngineLine, type EngineState } from '@pos/engine';

// ⚠️ 02a v1.1.14 §6.17 (owner 2026-11-30 DINE, DN-3 / DN-G3): the two tile numbers read from engine memory (0
// statements), per open seating, over the seating's live orders (02a `seating_orders`, statement 3).
//
// - `next_promise_ms`: the earliest `EngineOrder.promise_ms` of the live, NOT held, not fully served orders in the
//   engine; null when none. A held round (02b S6b, `EngineOrder.held`) is skipped here, on the tile only (its own
//   promise is the order screen's, DN-G25).
// - `late_min`: ⚠️ owner ruling 03a v1.2.17 (lane dine-late-promise): late = the customer PROMISE P is passed, not the
//   kitchen target T. Whole minutes by which the seating's most-late order's in-flight food is projected to land after
//   its promise (`EngineOrder.promise_ms`, the time the guest was told): projected land − P, at least 1; null when no
//   in-flight line projects past P (a line can be late before P comes, once its land is already past it). Only an
//   IN-FLIGHT line counts (03a v1.2.16 EQ1-1: fired and not started, or COOKING, not waiting for a weight EQ1-8); an
//   unfired (planned or held), done / served / ended or counter-only (done at its fire, EQ1-7) line never makes it late.
//   The projected land is the engine's own §3.8 estimate, read through the exported read-only `slipGroupsAt`
//   (`in_flight_estimate` per sync group; this file never edits the slip / alert code). Same value for every reader.

/**
 * ⚠️ 03a v1.2.17 L-6 (one place): the tile's late is the screen form of the shared `@pos/domain` rule — threshold 0
 * (a screen states the fact once the projected land passes the promise P; the "Running late" alert waits for
 * `P + slip_threshold_ms`), minutes = `lateMinutes(projected land, P)` (whole minutes, rounded up). No P or no finite
 * land → null. Replaces U1b's temporary floor helper (this lane merged second).
 */
export function tileLateMinutes(projected_land_ms: number, promise_ms: number | null): number | null {
  if (!Number.isFinite(projected_land_ms) || !isRunningLate({ in_flight: true, promise_ms, projected_land_ms, threshold_ms: 0 })) return null;
  return lateMinutes(projected_land_ms, promise_ms!);
}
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
  let late: number | null = null;
  const estimates = new Map<string, ReturnType<typeof slipGroupsAt>>(); // per table key (a seating's orders share one)
  for (const order_id of order_ids) {
    const order = state.orders[order_id];
    if (order === undefined || !isOrderInEngine(state as EngineState, order_id, now)) continue;
    const lines = order.line_ids.map((id) => state.lines[id]).filter((l): l is EngineLine => l !== undefined && l.order_id === order_id);
    if (order.held !== true && lines.some((l) => OPEN.has(l.stage))) next = next === null ? order.promise_ms : Math.min(next, order.promise_ms);
    if (!lines.some(inFlight)) continue;
    let groups = estimates.get(order.table_key);
    if (groups === undefined) {
      groups = slipGroupsAt(state as EngineState, order.table_key, now);
      estimates.set(order.table_key, groups);
    }
    for (const g of groups) {
      if (g.order_id !== order_id) continue;
      // food not landed yet cannot land in the past: a COOKING line past its estimate (an overrun) lands now at the earliest
      const land = Number.isFinite(g.in_flight_estimate) ? Math.max(g.in_flight_estimate, now) : g.in_flight_estimate;
      const m = tileLateMinutes(land, order.promise_ms);
      if (m !== null) late = Math.max(late ?? 0, m);
    }
  }
  return { next_promise_ms: next, late_min: late };
}
