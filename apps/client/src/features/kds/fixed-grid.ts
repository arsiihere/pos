import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * ⚠️ 03b v1.0.40 KQ23-15 (QA21-15, failed a third time in QA23; lead ruling 12 Dec, replaces the tap hold of v1.0.33 –
 * v1.0.39): during service a card's slot and height never change because of a tap or an event.
 * (1) Every card of a grid has ONE height for the screen: `fixedCardHeight` of the card area (the Pass: 2 rows of 3 in
 *     landscape, so 6 fit at 1280 × 800; the KDS: 3 rows at 1920, 2 on the 1280 wall tablet). `useFixedGrid` writes it
 *     and the gap into the grid's `--card-h` / `--card-gap` (CSS `grid-auto-rows`), so the drawn height is this one.
 *     ⚠️ 03b v1.0.42 KQ24-10 (QA24-10): computed once per screen width and orientation (`gridKey`); a height-only change
 *     (a browser bar, an on-screen keyboard, a system bar) never recomputes it.
 * (3) A card that leaves keeps its slot, empty; a card whose place in the true order changed keeps its slot.
 *     ⚠️ 03b v1.0.42 KQ24-9 (QA24-9): a new card takes the FIRST empty slot (else goes after the last); existing cards
 *     never move by themselves — (4) the grid lays out in its true order ONLY when the cook taps Tidy (the 8 s idle
 *     compaction of v1.0.40 is withdrawn). (5) A filter change (`scope`) lays out at once. (6) `settled` holds a value
 *     that would move the grid (the Pass station strip, the takeover sections) until the same Tidy.
 */
export interface GridSpec {
  /** the rows of cards that fill the area */
  rows: number;
  /** px between cards (the grid's gap) */
  gap: number;
  /** the smallest card height, px (a short window scrolls the grid instead) */
  floor: number;
}

/** the Pass: 2 rows of 3 in landscape (6 at 1280 × 800), 3 rows of 1 in portrait */
export const PASS_GRID: { landscape: GridSpec; portrait: GridSpec } = {
  landscape: { rows: 2, gap: 12, floor: 260 },
  portrait: { rows: 3, gap: 12, floor: 260 },
};
/** the KDS Now grid: 3 rows at 1920 (9 cards), 2 on the 1280 wall tablet; a Pass takeover section: 1 row */
export const KDS_GRID: { wide: GridSpec; compact: GridSpec; takeover: GridSpec } = {
  wide: { rows: 3, gap: 16, floor: 220 },
  compact: { rows: 2, gap: 16, floor: 220 },
  takeover: { rows: 1, gap: 16, floor: 180 },
};

/** ⚠️ KQ23-15 (1): THE card height of a grid whose cards fill `area` px in `spec.rows` rows */
export function fixedCardHeight(area: number, spec: GridSpec): number {
  const h = Math.floor((area - (spec.rows - 1) * spec.gap) / spec.rows);
  return Math.max(spec.floor, Number.isFinite(h) ? h : spec.floor);
}

/**
 * the height the cards fill: the element's box less its borders and padding. Not `clientHeight`: a scroll bar that comes
 * and goes (a wide ask overlay, more cards) would change it, and so every card's height — an event moving the cards.
 */
export function innerHeight(el: HTMLElement): number {
  // the stylesheet's padding only: the alert stack's room under the cards (an inline padding, alerts/Banner.tsx ROOMS,
  // KQ19-9) adds scroll room and moves no card — it must not change their height either
  const inline = [el.style.paddingTop, el.style.paddingBottom] as const;
  el.style.paddingTop = '';
  el.style.paddingBottom = '';
  const cs = getComputedStyle(el);
  const px = (v: string) => parseFloat(v) || 0;
  const h = el.offsetHeight - px(cs.borderTopWidth) - px(cs.borderBottomWidth) - px(cs.paddingTop) - px(cs.paddingBottom);
  el.style.paddingTop = inline[0];
  el.style.paddingBottom = inline[1];
  return h;
}

/**
 * ⚠️ KQ23-15 (1): sets `--card-h` and `--card-gap` on the grid from `area(grid)` (default: the grid's own inner height),
 * again when the area is resized to another screen width or orientation (⚠️ KQ24-10: a height-only resize keeps it).
 */
/**
 * ⚠️ 03b v1.0.42 KQ24-10: what the card height depends on — the screen's width and orientation and the grid's rule; never
 * its height alone. The same key → the same card height.
 */
export function gridKey(spec: GridSpec, width: number, portrait: boolean): string {
  return `${width}|${portrait ? 'p' : 'l'}|${spec.rows}|${spec.gap}|${spec.floor}`;
}

const screenKey = (spec: GridSpec): string => gridKey(spec, window.innerWidth, typeof window.matchMedia === 'function' && window.matchMedia('(orientation: portrait)').matches);

export function useFixedGrid(spec: GridSpec, area: (grid: HTMLElement) => HTMLElement = (g) => g): (el: HTMLElement | null) => void {
  const grid = useRef<HTMLElement | null>(null);
  const specRef = useRef(spec);
  specRef.current = spec;
  const areaRef = useRef(area);
  areaRef.current = area;
  /** the key the height was computed for (KQ24-10) */
  const appliedKey = useRef<string | null>(null);
  const apply = useCallback(() => {
    const el = grid.current;
    if (el === null) return;
    const key = screenKey(specRef.current);
    if (key === appliedKey.current && el.dataset['cardH'] !== undefined) return;
    const area = innerHeight(areaRef.current(el));
    // an area not laid out yet (0 px) does not fix the height: the first real layout of this screen does
    appliedKey.current = area > 0 ? key : null;
    const h = fixedCardHeight(area, specRef.current);
    el.style.setProperty('--card-h', `${h}px`);
    el.style.setProperty('--card-gap', `${specRef.current.gap}px`);
    el.dataset['cardH'] = String(h);
  }, []);
  const observer = useRef<ResizeObserver | null>(null);
  // only when the rule changes (rotation) or the area is resized (the observer below): never on a render of service, where a
  // one-frame layout (a sheet, a band) would otherwise leave every card at another height
  useLayoutEffect(apply, [apply, spec.rows, spec.gap, spec.floor]);
  useEffect(
    () => () => {
      observer.current?.disconnect();
      observer.current = null;
    },
    [],
  );
  return useCallback(
    (el: HTMLElement | null) => {
      observer.current?.disconnect();
      observer.current = null;
      grid.current = el;
      if (el === null) return;
      apply();
      if (typeof ResizeObserver === 'function') {
        observer.current = new ResizeObserver(apply);
        observer.current.observe(areaRef.current(el));
      }
    },
    [apply],
  );
}

export interface Slot {
  key: string;
  /** a card that left: its place stays, empty */
  gap: boolean;
}

/**
 * ⚠️ KQ23-15 (3): the slots for `keys` given the slots placed before (`placed`, null = lay out in the true order): every
 * placed key keeps its place (a part merged into another shown card gives that card its place, once), a gone one is a
 * gap. ⚠️ 03b v1.0.42 KQ24-9: a new key takes the first gap; with no gap left it goes after the last slot.
 */
export function arrangeSlots(keys: readonly string[], placed: readonly string[] | null, aliasOf?: (key: string) => string | undefined): Slot[] {
  if (placed === null) return keys.map((key) => ({ key, gap: false }));
  const now = new Set(keys);
  const used = new Set<string>();
  const slots: Slot[] = placed.map((key) => {
    const alias = now.has(key) ? key : aliasOf?.(key);
    if (alias !== undefined && now.has(alias) && !used.has(alias)) {
      used.add(alias);
      return { key: alias, gap: false };
    }
    return { key, gap: true };
  });
  for (const key of keys) {
    if (used.has(key)) continue;
    const gap = slots.findIndex((s) => s.gap);
    if (gap >= 0) slots[gap] = { key, gap: false };
    else slots.push({ key, gap: false });
  }
  return slots;
}

/** the slots are not the true order: something waits for the next tidy (a gap, or a card out of its true place) */
export function slotsPending(slots: readonly Slot[], keys: readonly string[]): number {
  const gaps = slots.filter((s) => s.gap).length;
  const order = slots.filter((s) => !s.gap).map((s) => s.key);
  return gaps + (order.every((k, i) => k === keys[i]) ? 0 : 1);
}

export interface StableSlots {
  /** the slots for the cards shown now, in their kept places; `scope` (the Pass filter) lays out at once when it changes */
  arrange: (keys: readonly string[], aliasOf?: (key: string) => string | undefined, scope?: string) => Slot[];
  /** ⚠️ KQ23-15 (6): `value` as it was at the last tidy (the first value at once); a new value waits for the next tidy */
  settled: <T>(id: string, value: T, same?: (a: T, b: T) => boolean) => T;
  /** what waits for the next tidy (gaps, cards out of place, settled values that changed); 0 = nothing */
  pending: () => number;
  /** the cook's Tidy: lay out now */
  tidy: () => void;
}

/** ⚠️ KQ23-15 (3)–(6), ⚠️ v1.0.42 KQ24-9: one per grid; nothing moves until Tidy (no timer, no tap listener) */
export function useStableSlots(): StableSlots {
  const placed = useRef<string[] | null>(null);
  const prevScope = useRef<string | undefined>(undefined);
  const slotsPendingN = useRef(0);
  const kept = useRef(new Map<string, unknown>());
  const latest = useRef(new Map<string, unknown>());
  const differs = useRef(new Set<string>());
  const [, setTick] = useState(0);

  const compact = useCallback(() => {
    placed.current = null;
    for (const [id, v] of latest.current) kept.current.set(id, v);
    differs.current.clear();
    setTick((n) => n + 1);
  }, []);

  const arrange = (keys: readonly string[], aliasOf?: (key: string) => string | undefined, scope?: string): Slot[] => {
    if (scope !== prevScope.current) placed.current = null;
    prevScope.current = scope;
    const slots = arrangeSlots(keys, placed.current, aliasOf);
    placed.current = slots.map((s) => s.key);
    slotsPendingN.current = slotsPending(slots, keys);
    return slots;
  };
  const settled = <T,>(id: string, value: T, same: (a: T, b: T) => boolean = Object.is): T => {
    latest.current.set(id, value);
    if (!kept.current.has(id)) {
      kept.current.set(id, value);
      return value;
    }
    const was = kept.current.get(id) as T;
    if (same(was, value)) differs.current.delete(id);
    else differs.current.add(id);
    return was;
  };
  return { arrange, settled, pending: () => slotsPendingN.current + differs.current.size, tidy: compact };
}
