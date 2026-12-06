// ⚠️ 03a v1.2.17 L-6 (desk lead 2026-12-05, "one place"): THE "running late" rule. A dish is running late only when it is
// in flight (fired and not done: EQ1-1) AND its group has a promise P AND its projected land passes P + the threshold
// (L-1). P is the group's promise_ms — the token's ready-by, the table's "Food together at", a sent held round's plan
// at the send (L-8); no P → never late. The engine's slip (03a §3.8), the hub's card minutes and every screen that says
// "late" against the promise call these; nobody computes late on their own. The kitchen target T (priority, re-plans,
// the KDS line timer) is not this rule (L-3). Pure, browser-safe.

/** L-7: `slip_threshold_ms`'s default (the branch setting lives in `branch_engine_settings`, 03a §4.5 A-12). */
export const SLIP_THRESHOLD_DEFAULT_MS = 120_000;

const MINUTE_MS = 60_000;

/** The projected land above which a dish promised for `promise_ms` is running late (L-1). */
export function lateLevel(promise_ms: number, threshold_ms: number): number {
  return promise_ms + threshold_ms;
}

/**
 * L-1 / L-8: `in_flight` (fired, not done; EQ1-1 exclusions already applied by the caller), a promise, and the projected
 * land strictly past `P + threshold_ms`. A screen that only knows `now` passes `projected_land_ms = now`.
 */
export function isRunningLate(a: { in_flight: boolean; promise_ms: number | null; projected_land_ms: number; threshold_ms: number }): boolean {
  return a.in_flight && a.promise_ms !== null && a.projected_land_ms > lateLevel(a.promise_ms, a.threshold_ms);
}

/** L-2: whole minutes past the promise, rounded up, never below 0 ("≈ N min late"). */
export function lateMinutes(projected_land_ms: number, promise_ms: number): number {
  return Math.max(0, Math.ceil((projected_land_ms - promise_ms) / MINUTE_MS));
}
