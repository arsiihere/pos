import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

/**
 * ⚠️ 03b v1.0.33 KQ18-6 (QA18-6, lead 10 Dec): the Pass grid never reflows under the finger. For PASS_TAP_HOLD_MS after a
 * tap on the grid the cards keep the places they had at the tap: a card that left (handed to the customer) leaves its gap
 * (an invisible slot) and a new card goes after the last one; then the grid closes up.
 * ⚠️ 03b v1.0.34 KQ19-9 (QA19-9): a card that leaves without a tap keeps its gap for the same hold.
 * ⚠️ 03b v1.0.35 KQ21-15 (QA21-15): a card that grows or shrinks holds still too. The KDS Now grid uses the same hold.
 * ⚠️ 03b v1.0.38 KQ22-15 (QA21-15 not fixed in QA22, lead 11 Dec "no button may move under a finger"): the grid settles
 * only once NOBODY HAS TAPPED for PASS_TAP_HOLD_MS (1.5 s): a tap anywhere on the screen (the grid, a sheet, the undo bar,
 * the Next column) starts or extends the hold, and a card that leaves extends it too. In the hold every card keeps at
 * least the height it had when the hold began and grows only up to its row's height then (the tallest card of its row):
 * growing inside its row moves nothing; what more it gained shows when the hold ends. The tapped card is no exception
 * (v1.0.35 let it grow: T2's Ready band pushed the row under it, QA22). A filter change (`scope`) lays out at once.
 */
export const PASS_TAP_HOLD_MS = 1_500;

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

interface Hold {
  until: number;
  keys: string[];
  /** each card's height when the hold began (its floor) */
  frozen: Map<string, number>;
  /** ⚠️ KQ22-15: each card's row height when the hold began (its ceiling): growing up to it moves no other card */
  room: Map<string, number>;
}

export interface TapHold {
  /** `live`: every card that exists now, whatever a filter shows (default `keys`): only a card gone from it has left;
   *  `scope`: what selects the shown cards (the Pass filter): when it changes the grid lays out at once */
  arrange: (keys: readonly string[], live?: readonly string[], aliasOf?: (key: string) => string | undefined, scope?: string) => Slot[];
  onPointerDownCapture: (e?: PointerEvent) => void;
  gapHeight: (key: string) => number | undefined;
  grid: (el: HTMLElement | null) => void;
}

export function useTapHold(): TapHold {
  const last = useRef<string[]>([]);
  // the cards (not gaps) at the last arrange: one missing now has left
  const prevKeys = useRef<string[]>([]);
  const prevScope = useRef<string | undefined>(undefined);
  // each card's height and row height at the last settled commit (by key): a gap keeps its height
  const heights = useRef(new Map<string, number>());
  const rooms = useRef(new Map<string, number>());
  const gridEl = useRef<HTMLElement | null>(null);
  const hold = useRef<Hold | null>(null);
  const isActive = (h: Hold | null): h is Hold => h !== null && performance.now() < h.until;
  useLayoutEffect(() => {
    const el = gridEl.current;
    if (el === null) return;
    const keys = last.current;
    const h = hold.current;
    const active = isActive(h);
    const tops = new Map<string, number>();
    [...el.children].forEach((c, i) => {
      const k = keys[i];
      const card = c as HTMLElement;
      if (k === undefined || card.hasAttribute('data-gap')) return;
      // ⚠️ KQ22-15: in a hold, the height at its start is the floor and its row's height then the ceiling; else none
      const floor = active ? h.frozen.get(k) : undefined;
      const ceiling = floor === undefined ? undefined : Math.max(floor, h!.room.get(k) ?? floor);
      card.style.minHeight = floor === undefined ? '' : `${floor}px`;
      card.style.maxHeight = ceiling === undefined ? '' : `${ceiling}px`;
      card.style.overflow = floor === undefined ? '' : 'hidden';
      if (!active) {
        heights.current.set(k, card.offsetHeight);
        tops.set(k, card.offsetTop);
      }
    });
    if (active) return;
    // a row = the cards that start at the same top; its height is its tallest card's
    const rowHeight = new Map<number, number>();
    for (const [k, top] of tops) rowHeight.set(top, Math.max(rowHeight.get(top) ?? 0, heights.current.get(k) ?? 0));
    for (const [k, top] of tops) rooms.current.set(k, rowHeight.get(top) ?? 0);
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setTick] = useState(0);
  const settleAt = useCallback((until: number) => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      hold.current = null;
      setTick((n) => n + 1);
    }, Math.max(0, until - performance.now()));
  }, []);
  /** a tap or a departure: start the hold (the places now), or push its end to PASS_TAP_HOLD_MS from now */
  const touch = useCallback(() => {
    const now = performance.now();
    const h = hold.current;
    if (isActive(h)) h.until = Math.max(h.until, now + PASS_TAP_HOLD_MS);
    else hold.current = { until: now + PASS_TAP_HOLD_MS, keys: last.current, frozen: new Map(heights.current), room: new Map(rooms.current) };
    settleAt(hold.current!.until);
  }, [settleAt]);
  const release = () => {
    hold.current = null;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  // ⚠️ KQ22-15: a tap ANYWHERE on the screen counts (a Hand over sheet's button, the undo bar, a chip): the finger is busy
  useEffect(() => {
    document.addEventListener('pointerdown', touch, true);
    return () => {
      document.removeEventListener('pointerdown', touch, true);
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, [touch]);
  const onPointerDownCapture = useCallback(() => touch(), [touch]);
  const arrange = (keys: readonly string[], live: readonly string[] = keys, aliasOf?: (key: string) => string | undefined, scope?: string): Slot[] => {
    // ⚠️ KQ22-15: a filter change shows another set — laid out at once, never held, never a gap
    const rescoped = scope !== prevScope.current;
    if (rescoped) release();
    prevScope.current = scope;
    // ⚠️ 03b v1.0.34 KQ19-9 (QA19-9 (b)): a card that leaves with no tap here (served on a tablet, handed over at the
    // counter) keeps its gap too, so the cards after it never jump under a finger on its way; ⚠️ KQ22-15: a departure
    // also pushes an open hold's end (only while some card stays: a whole new set — another point, the retired state —
    // has nothing to hold still)
    if (!rescoped && prevKeys.current.some((k) => !keys.includes(k) && !live.includes(k)) && prevKeys.current.some((k) => keys.includes(k))) touch();
    prevKeys.current = [...keys];
    const h = hold.current;
    const slots = arrangeSlots(keys, isActive(h) ? h.keys : null, aliasOf);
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
