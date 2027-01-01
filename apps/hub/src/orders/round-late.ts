import { DISH_LATE, dishLateAt, dishDue, type LateDish, type LateDishAt, type LateFacts } from '@pos/domain';
import { isOrderInEngine, type EngineLine, type EngineState } from '@pos/engine';
import { lineName } from '../kds/line-names.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { inFlight, linesReady, roundPromise } from './round-promise.js';

// ⚠️ 03b v1.0.55 KR4-2, KR4-3, KR4-11: what the hub knows of a late dish, in ONE place, over the engine's memory (0
// statements). The counting itself is `@pos/domain` dish-late.ts; the tile, the sheet, the token, the day close and the
// kitchen's alerts all start here, so they say the Pass's number.

/** The branch's "late from" percent (`dish_late_pct`). */
export const dishLatePct = (): number => branchConfig()?.engine_settings?.dish_late_pct ?? DISH_LATE.orange_pct;

/** The engine's line as `dish-late.ts` reads it; `cooked` false at a "Ready at once" station. */
export function lateDish(line: EngineLine): LateDish {
  const station = branchConfig()?.stations?.find((s) => s.station_id === line.station_id);
  const cooked = station?.is_counter !== true;
  const start = station?.completion_mode !== 'single_tap' && station?.completion_mode !== 'auto_done' && !line.from_stock;
  const stage = line.stage === 'added' || line.stage === 'cooking' || line.stage === 'done' ? line.stage : 'served';
  return { stage, fired_at: line.fired_at, started_at: line.started_at, prep_ms: line.prep_ms, cook_ms: line.cook_ms, cooked, start, weigh: line.weight_pending === true };
}

/** The line's due and orange instants while it is on the fire (fired, not done, not waiting for its weight); else null. */
export function lateDishAt(line: EngineLine, pct: number = dishLatePct()): LateDishAt | null {
  const dish = lateDish(line);
  const due_ms = inFlight(line) ? dishDue(dish) : null;
  return due_ms === null ? null : { order_item_id: line.order_item_id, name: lineName(line.order_item_id), due_ms, orange_ms: dishLateAt(dish, pct)!.orange };
}

export const NOT_LATE: LateFacts = { late_dishes: [], late_queue_ms: null };

/**
 * One round (order) as the waiter counts it (`lateFromDishes`): its dishes on the fire, and its promise while a dish of it
 * still waits to be fired. A held round has neither; a later pickup has no dish fired yet and its promise is the pickup.
 */
export function roundLate(state: Readonly<EngineState>, o: { order_id: string; held: boolean; ready_at_ms: number | null }, now: number): LateFacts {
  const order = state.orders[o.order_id];
  if (o.held || order === undefined || !isOrderInEngine(state as EngineState, o.order_id, now)) return NOT_LATE;
  const pct = dishLatePct();
  const late_dishes: LateDishAt[] = [];
  let waits = false;
  for (const id of order.line_ids) {
    const line = state.lines[id];
    if (line === undefined || line.order_id !== o.order_id) continue;
    const at = lateDishAt(line, pct);
    if (at !== null) late_dishes.push(at);
    waits ||= line.stage === 'added' && line.fired_at === null && line.weight_pending !== true;
  }
  return { late_dishes, late_queue_ms: waits ? roundPromise(state, o, now) : null };
}

/** Several rounds as one (a table, a token): every dish on the fire, and the first promise of a round that still waits. */
export function roundsLate(rounds: readonly LateFacts[]): LateFacts {
  const queues = rounds.flatMap((r) => (r.late_queue_ms === null ? [] : [r.late_queue_ms]));
  return { late_dishes: rounds.flatMap((r) => r.late_dishes), late_queue_ms: queues.length === 0 ? null : Math.min(...queues) };
}

/**
 * KR4-11: the made-again mark of a line the guest sent back, for the Pass and the waiter's sheet: since when the guest
 * waits (the return's commit) and the new dish's own ready time (when it was done, once done). Null on any other line.
 */
export function madeAgain(state: Readonly<EngineState>, order_item_id: string): { since_ms: number; ready_ms: number | null } | null {
  const line = state.lines[order_item_id];
  if (line === undefined || line.return_of === null || (line.stage !== 'added' && line.stage !== 'cooking' && line.stage !== 'done')) return null;
  return { since_ms: line.arrived_at, ready_ms: linesReady(state, [order_item_id]) };
}
