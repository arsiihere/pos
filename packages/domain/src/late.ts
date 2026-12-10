// ⚠️ 03a v1.2.17 L-6 (desk lead 2026-12-05, "one place"): THE "running late" rule, pure, browser-safe. The engine's
// slip (03a §3.8), the hub's card minutes and every screen that says "late" against the promise call these; nobody
// computes late on their own. P is the group's / round's promise_ms (the token's ready-by, the table's "Food together
// at", a sent held round's plan at the send); no P → never late. The kitchen target T (priority, re-plans, the KDS line
// timer) is not this rule (L-3).
// ⚠️ 03a v1.2.18 LN-1 / LN-2 (QA2 D2-1, D2-13, D2-14; desk lead 2026-12-06): late only when NOW passes P. The engine's
// projection is never read for "late" any more (it lives only in kitchen priority, LN-4); minutes = now − P.

/** L-7: `slip_threshold_ms`'s default (the branch setting lives in `branch_engine_settings`, 03a §4.5 A-12). */
export const SLIP_THRESHOLD_DEFAULT_MS = 120_000;

const MINUTE_MS = 60_000;

/** The instant after which a dish promised for `promise_ms` is running late (the alert passes `slip_threshold_ms`). */
export function lateLevel(promise_ms: number, threshold_ms: number): number {
  return promise_ms + threshold_ms;
}

/**
 * ⚠️ 03a v1.2.18 LN-1: `in_flight` (EQ1-1: fired and not started, or COOKING; not weight-pending, a counter line is done
 * at its fire), a promise, and NOW strictly past `P + threshold_ms`. A screen passes threshold 0; the alert passes
 * `slip_threshold_ms`. (Was v1.2.17's `projected_land_ms`.)
 */
export function isRunningLate(a: { in_flight: boolean; promise_ms: number | null; now_ms: number; threshold_ms: number }): boolean {
  return a.in_flight && a.promise_ms !== null && a.now_ms > lateLevel(a.promise_ms, a.threshold_ms);
}

/** ⚠️ 03a v1.2.18 LN-2: whole minutes past the promise, `max(0, ceil((now − P) / 1 min))` ("Late N min"). */
export function lateMinutes(now_ms: number, promise_ms: number): number {
  return Math.max(0, Math.ceil((now_ms - promise_ms) / MINUTE_MS));
}

/**
 * ⚠️ 03a v1.2.18 LN-2: THE function every waiter-facing screen calls (tile, sheet, round line, phone, the token's Late
 * chip): the minutes late at `now_ms` (threshold 0), or null when not late.
 */
export function waiterLate(a: { in_flight: boolean; promise_ms: number | null; now_ms: number }): number | null {
  if (!isRunningLate({ ...a, threshold_ms: 0 })) return null;
  return lateMinutes(a.now_ms, a.promise_ms!);
}

/** ⚠️ 02a v1.1.29 DN-87 (was 02b v1.0.45 DN-B39's `foodTogetherAt` round): one round (order) as `nextFoodAt` reads it. */
export interface PromisedRound {
  /** the round's stored promise (seating-orders `promise_ms`; null = none: held, out of the engine) */
  promise_ms: number | null;
  held: boolean;
  cancelled: boolean;
  /** some live food line of the round is not served and still to cook (not done yet) — the kitchen still owes it */
  cooking: boolean;
}

/**
 * ⚠️ 02a v1.1.29 DN-87 (QA21-14): the earliest promise still owed — the smallest promise over the live (not
 * cancelled), not held rounds with food still to cook, whatever their bill; null when none. The tile's
 * `next_promise_ms` and the sheet call this one function, so they show one time. (Was DN-B39 / DN-34's
 * `foodTogetherAt`: the latest promise, which a second round moved later.)
 */
export function nextFoodAt(rounds: readonly PromisedRound[]): number | null {
  let at: number | null = null;
  for (const r of rounds) {
    if (r.cancelled || r.held || !r.cooking || r.promise_ms === null) continue;
    if (at === null || r.promise_ms < at) at = r.promise_ms;
  }
  return at;
}
