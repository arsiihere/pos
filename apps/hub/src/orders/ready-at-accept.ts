/**
 * ⚠️ 05 v1.0.56 L1 (lead 2026-12-02, R5-54; 03a v1.2.15 §4.2 RT-1): an order's promised ready / pickup time, computed
 * ONCE when it is accepted — from its OrderPlaced alone, so the `orders` projection (which stores it, 0039) and
 * SubmitOrder's result give the same value and a refold gives it again. A kitchen delay never rewrites it; it shows
 * separately as "Food is late".
 * - the plan's latest promise (`groups[].promise_ms`, = the EngineOrder's promise);
 * - a takeaway ROOT with a pickup still ahead at accept, every land at or before it → the pickup itself (03c §3.11's rule);
 * - no group (a zone-only round) → null.
 * A token's time is the latest over its live orders (03c v1.0.18 RT-2 `tokenReadyOf`). 0 statements.
 */
export function readyAtAccept(
  p: { order_type: string; groups: ReadonlyArray<{ target_land_ms: number; promise_ms: number }>; pickup_at_ms?: number | null; adds_to_order_id?: string },
  accepted_at: number,
): number | null {
  if (p.groups.length === 0) return null;
  const land = Math.max(...p.groups.map((g) => g.target_land_ms));
  const promise = Math.max(...p.groups.map((g) => g.promise_ms));
  const pickup = p.pickup_at_ms ?? null;
  if (p.order_type === 'takeaway' && p.adds_to_order_id === undefined && pickup !== null && pickup > accepted_at && land <= pickup) return pickup;
  return promise;
}
