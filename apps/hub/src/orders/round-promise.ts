import { isOrderInEngine, type EngineLine, type EngineState } from '@pos/engine';
import { customerReadyAt } from '../print/render/ready-at.js';

// ⚠️ 02b v1.0.45 DN-B39 / DN-B41, 02a v1.1.17 DN-34 / DN-35, 03a v1.2.18 LN-6 (QA2 D2-1, D2-9; lane lead H-4): the two
// per-round facts every waiter-facing screen reads, in ONE place, so the tile, the table sheet (seating-orders /
// order-view) and the alert agree: the round's one stored promise, and whether it has food in flight. Memory only.

/**
 * ⚠️ 02b v1.0.44 DN-B33 (review H-4): a round that was held stores no accept time (OrderHeld clears it); once sent, for
 * a round sent before v1.0.45 (no `HeldOrderSent.promise_ms`) its time is the engine's plan made at the send, read as
 * the kitchen ticket reads it (03c §4.2 customerReadyAt, the latest land less carry over its lines). Null when no line
 * has a plan (the caller falls back).
 */
export function sentHeldReady(state: Readonly<EngineState>, order_id: string): number | null {
  const order = state.orders[order_id];
  return order === undefined ? null : linesReady(state, order.line_ids);
}

/** The latest land less carry over these lines; null when none has a plan. 02q §3.6 reads it for a dish made again. */
export function linesReady(state: Readonly<EngineState>, line_ids: readonly string[]): number | null {
  let at: number | null = null;
  for (const id of line_ids) {
    const line = state.lines[id];
    if (line === undefined) continue;
    const t = customerReadyAt(state as EngineState, line);
    if (t !== null) at = Math.max(at ?? -Infinity, t.land_at - line.carry_ms);
  }
  return at;
}

/**
 * The round's one promise P: null for a held round (DN-B33) or a round out of the engine; else its stored
 * `orders.ready_at_ms` (the accept promise, 05 v1.0.56 L1; a sent held round: `HeldOrderSent.promise_ms`, DN-B40), a
 * round sent before v1.0.45 the send-time plan (`sentHeldReady`), else `EngineOrder.promise_ms`.
 */
export function roundPromise(state: Readonly<EngineState>, o: { order_id: string; held: boolean; ready_at_ms: number | null }, now: number): number | null {
  if (o.held || !isOrderInEngine(state as EngineState, o.order_id, now)) return null;
  const again = onlyMadeAgain(state, o.order_id);
  if (again !== null) return linesReady(state, again);
  return o.ready_at_ms ?? sentHeldReady(state, o.order_id) ?? state.orders[o.order_id]!.promise_ms;
}

/**
 * ⚠️ 03b v1.0.55 KR4-11 (QA KR-11): the round's food still to cook when all of it was sent back and is made again; else null.
 * The round's promise was for its first dishes, which are out: the new ones have their own ready time (the Pass's).
 */
function onlyMadeAgain(state: Readonly<EngineState>, order_id: string): string[] | null {
  const open = state.orders[order_id]!.line_ids.filter((id) => {
    const l = state.lines[id];
    return l !== undefined && l.order_id === order_id && (l.stage === 'added' || l.stage === 'cooking');
  });
  return open.length > 0 && open.every((id) => state.lines[id]!.return_of !== null) ? open : null;
}

/** 03a v1.2.16 EQ1-1 / EQ1-8: the slip's in-flight set (packages/engine/src/slip.ts `inFlight`). A counter line is in flight from its fire to its Ready tap (⚠️ 03a v1.2.24 LN-10; was done at its fire, EQ1-7 / LN-5). */
export const inFlight = (line: EngineLine): boolean => line.weight_pending !== true && (line.stage === 'cooking' || (line.stage === 'added' && line.fired_at !== null));

/** ⚠️ 02b v1.0.45 DN-B41 / 03a v1.2.18 LN-6: some line of the round (in the engine at `now`) is in flight. */
export function roundInFlight(state: Readonly<EngineState>, order_id: string, now: number): boolean {
  const order = state.orders[order_id];
  if (order === undefined || !isOrderInEngine(state as EngineState, order_id, now)) return false;
  for (const id of order.line_ids) {
    const l = state.lines[id];
    if (l !== undefined && l.order_id === order_id && inFlight(l)) return true;
  }
  return false;
}

/**
 * ⚠️ 02a v1.1.29 DN-86 / DN-87 (QA21-4, QA21-14): the round still has food to cook — a line of the round (in the engine
 * at `now`) not yet done (`added`, fired or planned, or `cooking`). The caller adds "not held" and "unserved food".
 */
export function roundCooking(state: Readonly<EngineState>, order_id: string, now: number): boolean {
  const order = state.orders[order_id];
  if (order === undefined || !isOrderInEngine(state as EngineState, order_id, now)) return false;
  for (const id of order.line_ids) {
    const l = state.lines[id];
    if (l !== undefined && l.order_id === order_id && (l.stage === 'added' || l.stage === 'cooking')) return true;
  }
  return false;
}
