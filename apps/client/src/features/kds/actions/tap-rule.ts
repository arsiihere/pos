import { useEffect, useReducer } from 'react';

/**
 * ⚠️ 03b v1.0.42 KQ24-7 (QA24-7, lead ruling 12 Dec): ONE tap rule for the Pass and the KDS — every place that shows or
 * acts on these reads them here.
 * (1) "Done already? Tap again" shows for CONFIRM_MS after it appears; while it shows, a tap on it is its confirm (a
 *     finger that went down while it showed counts, KQ18-6); after, a tap on Done is a new Done.
 * (2) A button that takes the place of the one just tapped — the Undo in Done's place (KDS row, Pass takeover row, Pass
 *     line), Hand over in Ready's place (KQ21-F1) — ignores taps for UNDO_GUARD_MS after it appears, and is SHOWN inert
 *     (disabled) for exactly that long: what the button shows is what a tap on it does.
 * Was: the Pass ask never expired (QA24-7: 23:35 → 23:53), the Pass guard was 1 s and the KDS had none (a habitual second
 * tap 1.5 s after a Done undid it).
 */
export const CONFIRM_MS = 5_000;
export const UNDO_GUARD_MS = 2_500;

/** the ask that appeared at `since` still shows at `now` */
export function confirmShown(since: number, now: number): boolean {
  return now - since < CONFIRM_MS;
}

/** a button that appeared at `since` (null = not shown) still ignores taps at `now` */
export function guarded(since: number | null, now: number): boolean {
  return since !== null && now - since < UNDO_GUARD_MS;
}

/** when the guard of a button that appeared at `since` ends (null = no guard running at `now`) */
export function guardEnd(since: number | null, now: number): number | null {
  return guarded(since, now) ? since! + UNDO_GUARD_MS : null;
}

/**
 * Re-renders the caller once `clock()` reaches `at` (null = nothing to wait for), so a state that ends at a time (a
 * guard, an ask) is redrawn when it ends — not up to a tick later.
 */
export function useRenderAt(at: number | null, clock: () => number): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (at === null) return;
    const h = setTimeout(bump, Math.max(0, at - clock()) + 1);
    return () => clearTimeout(h);
    // the clock is read when `at` changes; a new function each render must not restart the wait
  }, [at]);
}
