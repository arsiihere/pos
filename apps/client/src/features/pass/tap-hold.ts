import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

/**
 * ⚠️ 03b v1.0.33 KQ18-6 (QA18-6, lead 10 Dec): the Pass grid never reflows under the finger. For PASS_TAP_HOLD_MS after a
 * tap on the grid the cards keep the places they had at the tap: a card that left (handed to the customer) leaves its gap
 * (an invisible slot) and a new card goes after the last one; then the grid closes up.
 * ⚠️ 03b v1.0.34 KQ19-9 (QA19-9): a card that leaves without a tap keeps its gap for the same 1 s.
 * ⚠️ 03b v1.0.35 KQ21-15 (QA21-15): a card that grows or shrinks holds still too. For the hold every card keeps the
 * height it had when the hold started (no card under it moves); a card other than the tapped one is held at exactly that
 * height (what it gained shows when the hold ends), the tapped card may grow (its own hint / note line sits in its
 * reserved slot under its buttons). Each tap restarts the hold: the layout moves ~1 s after the LAST tap. The KDS Now
 * grid uses the same hold.
 */
export const PASS_TAP_HOLD_MS = 1_000;

export interface Slot {
  key: string;
  /** a card that left during the hold: its place stays, empty */
  gap: boolean;
}

/** the slots for `keys` now: in a hold, the keys at the tap in their places (gone ones as gaps), new ones after */
export function arrangeSlots(keys: readonly string[], held: readonly string[] | null, aliasOf?: (key: string) => string | undefined): Slot[] {
  if (held === null) return keys.map((key) => ({ key, gap: false }));
  const now = new Set(keys);
  // ⚠️ 03b v1.0.35 KQ21-15: a held key that is now part of another shown card (KDS split-line parts grouped after a Start)
  // is that card's place, once — never a gap with the card appended at the end
  const placed = new Set<string>();
  const slots = held.map((key) => {
    const alias = now.has(key) ? key : aliasOf?.(key);
    if (alias !== undefined && now.has(alias) && !placed.has(alias)) {
      placed.add(alias);
      return { key: alias, gap: false };
    }
    return { key, gap: true };
  });
  return [...slots, ...keys.filter((k) => !placed.has(k)).map((key) => ({ key, gap: false }))];
}

export function useTapHold(): { arrange: (keys: readonly string[], live?: readonly string[], aliasOf?: (key: string) => string | undefined) => Slot[]; onPointerDownCapture: (e?: PointerEvent) => void; gapHeight: (key: string) => number | undefined; grid: (el: HTMLElement | null) => void } {
  const last = useRef<string[]>([]);
  // the cards (not gaps) at the last arrange: one missing now has left
  const prevKeys = useRef<string[]>([]);
  // each card's height at the last commit (by key): a gap keeps it, so the row it sat in keeps its height
  const heights = useRef(new Map<string, number>());
  const gridEl = useRef<HTMLElement | null>(null);
  const hold = useRef<{ until: number; keys: string[]; frozen: Map<string, number>; tapped: string | null } | null>(null);
  useLayoutEffect(() => {
    const el = gridEl.current;
    if (el === null) return;
    const keys = last.current;
    const h = hold.current;
    const active = h !== null && performance.now() < h.until;
    [...el.children].forEach((c, i) => {
      const k = keys[i];
      const card = c as HTMLElement;
      if (k === undefined || card.hasAttribute('data-gap')) return;
      // ⚠️ KQ21-15: in a hold, the height at its start (a floor for the tapped card, exact for the others); else none
      const held = active ? h.frozen.get(k) : undefined;
      const exact = held !== undefined && k !== h?.tapped;
      card.style.minHeight = held === undefined ? '' : `${held}px`;
      card.style.maxHeight = exact ? `${held}px` : '';
      card.style.overflow = exact ? 'hidden' : '';
      if (held === undefined) heights.current.set(k, card.offsetHeight);
    });
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setTick] = useState(0);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const startHold = useCallback((keys: string[], tapped: string | null = null) => {
    const prev = hold.current;
    // a tap inside a hold keeps the heights it froze (nothing jumps); a card measured since joins
    const frozen = prev !== null && performance.now() < prev.until ? new Map([...heights.current, ...prev.frozen]) : new Map(heights.current);
    hold.current = { until: performance.now() + PASS_TAP_HOLD_MS, keys, frozen, tapped };
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      hold.current = null;
      setTick((n) => n + 1);
    }, PASS_TAP_HOLD_MS);
  }, []);
  const onPointerDownCapture = useCallback(
    (e?: PointerEvent) => {
      // ⚠️ KQ21-15: the card under the finger (the grid child holding the target) may grow in the hold
      const el = gridEl.current;
      const target = e?.target;
      const i = el === null || !(target instanceof Node) ? -1 : [...el.children].findIndex((c) => c.contains(target));
      startHold(last.current, i < 0 ? null : (last.current[i] ?? null));
    },
    [startHold],
  );
  /** `live`: every card that exists now, whatever the filter shows (default `keys`): only a card gone from it has left —
   *  one a filter chip hides never leaves a gap */
  const arrange = (keys: readonly string[], live: readonly string[] = keys, aliasOf?: (key: string) => string | undefined): Slot[] => {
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
    const slots = arrangeSlots(keys, h !== null && performance.now() < h.until ? h.keys : null, aliasOf);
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
