import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * ⚠️ 03b v1.0.33 KQ18-6 (QA18-6, lead 10 Dec): the Pass grid never reflows under the finger. For PASS_TAP_HOLD_MS after a
 * tap on the grid the cards keep the places they had at the tap: a card that left (handed to the customer) leaves its gap
 * (an invisible slot) and a new card goes after the last one; then the grid closes up.
 * ⚠️ 03b v1.0.34 KQ19-9 (QA19-9): a card that leaves without a tap keeps its gap for the same 1 s.
 */
export const PASS_TAP_HOLD_MS = 1_000;

export interface Slot {
  key: string;
  /** a card that left during the hold: its place stays, empty */
  gap: boolean;
}

/** the slots for `keys` now: in a hold, the keys at the tap in their places (gone ones as gaps), new ones after */
export function arrangeSlots(keys: readonly string[], held: readonly string[] | null): Slot[] {
  if (held === null) return keys.map((key) => ({ key, gap: false }));
  const now = new Set(keys);
  const kept = new Set(held);
  return [...held.map((key) => ({ key, gap: !now.has(key) })), ...keys.filter((k) => !kept.has(k)).map((key) => ({ key, gap: false }))];
}

export function useTapHold(): { arrange: (keys: readonly string[], live?: readonly string[]) => Slot[]; onPointerDownCapture: () => void; gapHeight: (key: string) => number | undefined; grid: (el: HTMLElement | null) => void } {
  const last = useRef<string[]>([]);
  // the cards (not gaps) at the last arrange: one missing now has left
  const prevKeys = useRef<string[]>([]);
  // each card's height at the last commit (by key): a gap keeps it, so the row it sat in keeps its height
  const heights = useRef(new Map<string, number>());
  const gridEl = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = gridEl.current;
    if (el === null) return;
    const keys = last.current;
    [...el.children].forEach((c, i) => {
      const k = keys[i];
      if (k !== undefined && !(c as HTMLElement).hasAttribute('data-gap')) heights.current.set(k, (c as HTMLElement).offsetHeight);
    });
  });
  const hold = useRef<{ until: number; keys: string[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setTick] = useState(0);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const startHold = useCallback((keys: string[]) => {
    hold.current = { until: performance.now() + PASS_TAP_HOLD_MS, keys };
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      hold.current = null;
      setTick((n) => n + 1);
    }, PASS_TAP_HOLD_MS);
  }, []);
  const onPointerDownCapture = useCallback(() => startHold(last.current), [startHold]);
  /** `live`: every card that exists now, whatever the filter shows (default `keys`): only a card gone from it has left —
   *  one a filter chip hides never leaves a gap */
  const arrange = (keys: readonly string[], live: readonly string[] = keys): Slot[] => {
    let h = hold.current;
    const active = h !== null && performance.now() < h.until;
    // ⚠️ 03b v1.0.34 KQ19-9 (QA19-9 (b)): a card that leaves with no tap here (served on a tablet, handed over at the
    // counter) keeps its gap for PASS_TAP_HOLD_MS too, so the cards after it never jump under a finger on its way
    // (only while some card stays: a whole new set — another point, the retired state — has nothing to hold still)
    if (!active && prevKeys.current.some((k) => !keys.includes(k) && !live.includes(k)) && prevKeys.current.some((k) => keys.includes(k))) {
      startHold(last.current);
      h = hold.current;
    }
    prevKeys.current = [...keys];
    const slots = arrangeSlots(keys, h !== null && performance.now() < h.until ? h.keys : null);
    last.current = slots.map((s) => s.key);
    return slots;
  };
  return {
    arrange,
    onPointerDownCapture,
    gapHeight: (key) => heights.current.get(key),
    grid: (el) => {
      gridEl.current = el;
    },
  };
}
