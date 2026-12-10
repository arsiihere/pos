import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * ⚠️ 03b v1.0.33 KQ18-6 (QA18-6, lead 10 Dec): the Pass grid never reflows under the finger. For PASS_TAP_HOLD_MS after a
 * tap on the grid the cards keep the places they had at the tap: a card that left (handed to the customer) leaves its gap
 * (an invisible slot) and a new card goes after the last one; then the grid closes up.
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

export function useTapHold(): { arrange: (keys: readonly string[]) => Slot[]; onPointerDownCapture: () => void; gapHeight: (key: string) => number | undefined; grid: (el: HTMLElement | null) => void } {
  const last = useRef<string[]>([]);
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
  const onPointerDownCapture = useCallback(() => {
    hold.current = { until: performance.now() + PASS_TAP_HOLD_MS, keys: last.current };
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      hold.current = null;
      setTick((n) => n + 1);
    }, PASS_TAP_HOLD_MS);
  }, []);
  const arrange = (keys: readonly string[]): Slot[] => {
    const h = hold.current;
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
