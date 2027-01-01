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
  /** the rows of cards that fill the area (the most: a short area takes fewer, see `gridRows`) */
  rows: number;
  /** px between cards (the grid's gap) */
  gap: number;
  /**
   * the smallest card height, px. ⚠️ 03b v1.0.44 KQ26-8b (QA25-8): the smallest card that shows its first line whole — the
   * card's fixed parts plus one line (on the KDS with one option line), so a card with one line never scrolls
   */
  floor: number;
}

/**
 * the Pass: 2 rows of 3 in landscape (6 at 1280 × 800), 3 rows of 1 in portrait. ⚠️ 03b v1.0.44 KQ26-8b: floor 260 → 234
 * (the card's header, status slot and footer, 168 px, plus a station heading and one line, 66 px): at 1568 × 711 the
 * area under the always-reserved banner band (KQ26-2) still takes two whole rows
 * ⚠️ 03b v1.0.46 KR3-16: NO Pass screen uses it any more (layout (c), pass/layout.ts + pass/PassGrid.tsx); kept only as
 * a second spec for fixedCardHeight's own tests (the KDS's grid)
 */
export const PASS_GRID: { landscape: GridSpec; portrait: GridSpec } = {
  landscape: { rows: 2, gap: 12, floor: 234 },
  portrait: { rows: 3, gap: 12, floor: 234 },
};
/**
 * the KDS Now grid: 3 rows at 1920 (9 cards), 2 on the 1280 wall tablet; a Pass takeover section: 1 row.
 * ⚠️ 03b v1.0.44 KQ26-8b: floor 220 → 258 (a fixed card's padding, top row, acts and status slot, 136 px, plus a one-line
 * item with one option line, 122 px): "Medium" / "Hot" never sit behind a scroll bar
 */
export const KDS_GRID: { wide: GridSpec; compact: GridSpec; takeover: GridSpec } = {
  wide: { rows: 3, gap: 16, floor: 258 },
  compact: { rows: 2, gap: 16, floor: 258 },
  // ⚠️ 03b v1.0.44 KQ26-8b: 180 → 268 (a takeover card: its id row wraps its chips, 66 px; with a one-line item and one
  // option it never scrolls); the section is that card plus its head (kds-03-additions.css `.pscroll > .tko`)
  takeover: { rows: 1, gap: 16, floor: 268 },
};

/**
 * ⚠️ 03b v1.0.44 KQ26-8b (QA25-8): the rows a grid lays out in `area` px — `spec.rows`, or fewer when that many would make a
 * card shorter than the floor (a short window: whole rows of whole cards, never a row cut by the window); at least 1
 */
export function gridRows(area: number, spec: GridSpec): number {
  if (!Number.isFinite(area)) return spec.rows;
  const fit = Math.floor((area + spec.gap) / (spec.floor + spec.gap));
  return Math.max(1, Math.min(spec.rows, fit));
}

/**
 * ⚠️ KQ23-15 (1): THE card height of a grid whose cards fill `area` px in `gridRows(area, spec)` rows (⚠️ 03b v1.0.44
 * KQ26-8b: was always `spec.rows`, so a short window cut every card to the floor and the third row in half)
 */
export function fixedCardHeight(area: number, spec: GridSpec): number {
  const rows = gridRows(area, spec);
  const h = Math.floor((area - (rows - 1) * spec.gap) / rows);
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

/**
 * ~~⚠️ 03b v1.0.43 KQ25-4: `room(grid)` = px a docked strip takes from the area while it shows (the Pass's banner strip):
 * added back~~ ⚠️ 03b v1.0.44 KQ26-2: withdrawn — the Pass's banner band is always reserved, so the area is never shorter
 * because of a banner and nothing is added back.
 */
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
  /** ⚠️ 03b v1.0.46 KR3-16 (4): the gap this new card took, on the draw it took it (its box becomes the card's) */
  took?: string;
}

/**
 * ⚠️ 03b v1.0.46 KR3-16 (4): a Pass slot's kept box (pass/layout.ts): its first column, its span, the height it was last
 * placed at (a gap keeps it) and the least height it holds (the gap a new card took). Kept with the slot (KQ25-1).
 */
export interface SlotBox {
  col: number;
  span: number;
  h: number;
  min: number;
}

/**
 * ⚠️ KQ23-15 (3): the slots for `keys` given the slots placed before (`placed`, null = lay out in the true order): every
 * placed key keeps its place (a part merged into another shown card gives that card its place, once), a gone one is a
 * gap. ⚠️ 03b v1.0.42 KQ24-9: a new key takes the first gap; with no gap left it goes after the last slot.
 */
export function arrangeSlots(
  keys: readonly string[],
  placed: readonly string[] | null,
  aliasOf?: (key: string) => string | undefined,
  /** ⚠️ 03b v1.0.46 KR3-16 (4): a new key takes only a gap it fits (default: any gap) */
  fits?: (key: string, gapKey: string) => boolean,
): Slot[] {
  if (placed === null) return keys.map((key) => ({ key, gap: false }));
  const now = new Set(keys);
  const used = new Set<string>();
  // ⚠️ 03b v1.0.55 KR4-7 (QA KR-4): a card that has its own place keeps it; only a card with none takes its merged part's
  const own = new Set(placed.filter((key) => now.has(key)));
  const slots: Slot[] = placed.map((key) => {
    const alias = now.has(key) ? key : aliasOf?.(key);
    if (alias !== undefined && now.has(alias) && !used.has(alias) && (alias === key || !own.has(alias))) {
      used.add(alias);
      return { key: alias, gap: false };
    }
    return { key, gap: true };
  });
  for (const key of keys) {
    if (used.has(key)) continue;
    const gap = slots.findIndex((s) => s.gap && (fits === undefined || fits(key, s.key)));
    // the Pass (`fits` given) learns which gap the card took (its box); the KDS's slots stay { key, gap }
    if (gap >= 0) slots[gap] = fits === undefined ? { key, gap: false } : { key, gap: false, took: slots[gap]!.key };
    else slots.push({ key, gap: false });
  }
  return slots;
}

/**
 * what waits for the next tidy: ~~a gap, or a card out of its true place~~ ⚠️ 03b v1.0.44 KQ26-8 (QA26-8): the cards Tidy
 * would MOVE — every card whose slot is not its place in the true order (`keys`). A gap after the last card moves nothing
 * and counts 0 (was: "Tidy · 1" with one card in slot 1, on the Pass and the KDS). The one count for every grid (the Pass,
 * its takeover sections, the KDS Now grid); the Pass dock and the KDS show "Tidy · n" only when it is above 0.
 */
export function slotsPending(slots: readonly Slot[], keys: readonly string[]): number {
  const at = new Map(keys.map((k, i) => [k, i]));
  let moves = 0;
  slots.forEach((s, i) => {
    if (!s.gap && at.get(s.key) !== i) moves += 1;
  });
  return moves;
}

export interface StableSlots {
  /** the slots for the cards shown now, in their kept places; `scope` (the Pass filter) lays out at once when it changes */
  arrange: (keys: readonly string[], aliasOf?: (key: string) => string | undefined, scope?: string, fits?: (key: string, gapKey: string) => boolean) => Slot[];
  /** ⚠️ 03b v1.0.46 KR3-16: the slots' kept boxes (the Pass); emptied by a Tidy and a scope change */
  boxes: () => ReadonlyMap<string, SlotBox>;
  /** ⚠️ KR3-16: keep the boxes the layout placed now (written to this device with the slots) */
  keepBoxes: (boxes: ReadonlyMap<string, SlotBox>) => void;
  /** ⚠️ KQ23-15 (6): `value` as it was at the last tidy (the first value at once); a new value waits for the next tidy */
  settled: <T>(id: string, value: T, same?: (a: T, b: T) => boolean) => T;
  /** what waits for the next tidy (gaps, cards out of place, settled values that changed); 0 = nothing */
  pending: () => number;
  /** the cook's Tidy: lay out now */
  tidy: () => void;
}

/**
 * ⚠️ 03b v1.0.43 KQ25-1 (QA25-1 MAJOR): a grid's slot map lives OUTSIDE the grid's route, in this store, keyed by the grid
 * (`pass/<point>`, `pass/<point>/takeovers`, `pass/<point>/takeover/<station>`, `kds/<station>`), and is kept in this device's
 * localStorage (`pos.grid.<id>`): the inbox, an alert's Answer, settings or a reload unmount the screen, and coming back
 * shows every card (and every gap) where it was. Was: the map was the grid component's own refs — lost on every unmount,
 * so the Pass came back laid out afresh in its true order (and its filter back on All).
 */
interface GridState {
  placed: string[] | null;
  /** ⚠️ 03b v1.0.46 KR3-16: each slot's box (the Pass's layout (c)); empty off the Pass */
  boxes: Map<string, SlotBox>;
  scope: string | undefined;
  kept: Map<string, unknown>;
  latest: Map<string, unknown>;
  differs: Set<string>;
  slotsPending: number;
  /** the pending count last published (`publish`), for the screen that sums its grids (the Pass dock's Tidy) */
  published: number;
  listeners: Set<() => void>;
}

export const GRID_STORAGE_PREFIX = 'pos.grid.';
const grids = new Map<string, GridState>();
const groupListeners = new Set<() => void>();

const isBox = (v: unknown): v is SlotBox =>
  typeof v === 'object' && v !== null && ['col', 'span', 'h', 'min'].every((k) => typeof (v as Record<string, unknown>)[k] === 'number');

function readStored(id: string): Pick<GridState, 'placed' | 'scope' | 'kept' | 'boxes'> | null {
  try {
    const raw = window.localStorage.getItem(GRID_STORAGE_PREFIX + id);
    if (raw === null) return null;
    const v = JSON.parse(raw) as { placed?: unknown; scope?: unknown; kept?: unknown; boxes?: unknown };
    const placed = Array.isArray(v.placed) && v.placed.every((k) => typeof k === 'string') ? (v.placed as string[]) : null;
    const scope = typeof v.scope === 'string' ? v.scope : undefined;
    const kept = new Map<string, unknown>(Array.isArray(v.kept) ? (v.kept as Array<[string, unknown]>).filter((e) => Array.isArray(e) && typeof e[0] === 'string') : []);
    const boxes = new Map<string, SlotBox>(Array.isArray(v.boxes) ? (v.boxes as Array<[unknown, unknown]>).filter((e): e is [string, SlotBox] => Array.isArray(e) && typeof e[0] === 'string' && isBox(e[1])) : []);
    return { placed, scope, kept, boxes };
  } catch {
    return null; // blocked or broken storage: the map lasts while the page is open
  }
}

function writeStored(id: string, g: GridState): void {
  try {
    window.localStorage.setItem(GRID_STORAGE_PREFIX + id, JSON.stringify({ placed: g.placed, scope: g.scope ?? null, kept: [...g.kept], ...(g.boxes.size > 0 ? { boxes: [...g.boxes] } : {}) }));
  } catch {
    // blocked storage: kept in memory only
  }
}

function gridOf(id: string): GridState {
  let g = grids.get(id);
  if (g === undefined) {
    const stored = typeof window === 'undefined' ? null : readStored(id);
    g = { placed: stored?.placed ?? null, boxes: stored?.boxes ?? new Map(), scope: stored?.scope, kept: stored?.kept ?? new Map(), latest: new Map(), differs: new Set(), slotsPending: 0, published: 0, listeners: new Set() };
    grids.set(id, g);
  }
  return g;
}

/** the Pass grid of a point (its takeover sections are `…/takeovers` and `…/takeover/<station>`) */
export const passGridId = (point_id: string): string => `pass/${point_id}`;
/** a KDS station's Now grid */
export const kdsGridId = (station_id: string): string => `kds/${station_id}`;

/** `id` is `group` or one of its grids (`group/…`) */
const inGroup = (id: string, group: string): boolean => id === group || id.startsWith(`${group}/`);

/** ⚠️ KQ25-1: the grid `group` and its grids (`group/…`: the Pass's takeover sections) laid out now — one Tidy */
export function tidyGrids(group: string, exact = false): void {
  for (const [id, g] of grids) {
    if (exact ? id !== group : !inGroup(id, group)) continue;
    g.placed = null;
    g.boxes = new Map();
    for (const [k, v] of g.latest) g.kept.set(k, v);
    g.differs.clear();
    writeStored(id, g);
    for (const fn of [...g.listeners]) fn();
  }
  for (const fn of [...groupListeners]) fn();
}

/** ⚠️ KQ25-1: what waits for a Tidy in the grid `group` and its grids, as each last published it */
export function pendingGrids(group: string): number {
  let n = 0;
  for (const [id, g] of grids) if (inGroup(id, group)) n += g.published;
  return n;
}

/** re-renders `fn` when a grid publishes another pending count or is tidied (the Pass dock's Tidy) */
export function onGridsChanged(fn: () => void): () => void {
  groupListeners.add(fn);
  return () => groupListeners.delete(fn);
}

/** tests: forget every map (memory and this device's storage) */
export function resetGridStore(): void {
  for (const id of grids.keys()) {
    try {
      window.localStorage.removeItem(GRID_STORAGE_PREFIX + id);
    } catch {
      // nothing kept
    }
  }
  grids.clear();
}

/**
 * ⚠️ KQ23-15 (3)–(6), ⚠️ v1.0.42 KQ24-9: one per grid; nothing moves until Tidy (no timer, no tap listener).
 * ⚠️ v1.0.43 KQ25-1: the map is the store's (`gridId`), never the component's: it outlives the route and a reload.
 */
export function useStableSlots(gridId: string): StableSlots {
  const g = gridOf(gridId);
  const [, setTick] = useState(0);
  useEffect(() => {
    const st = gridOf(gridId);
    const fn = () => setTick((n) => n + 1);
    st.listeners.add(fn);
    return () => {
      st.listeners.delete(fn);
    };
  }, [gridId]);
  // after each commit: publish this grid's pending count (the dock that sums several grids re-renders only on a change)
  useEffect(() => {
    const st = gridOf(gridId);
    const n = st.slotsPending + st.differs.size;
    if (n !== st.published) {
      st.published = n;
      for (const fn of [...groupListeners]) fn();
    }
  });

  const arrange = (keys: readonly string[], aliasOf?: (key: string) => string | undefined, scope?: string, fits?: (key: string, gapKey: string) => boolean): Slot[] => {
    if (scope !== g.scope) {
      g.placed = null;
      g.boxes = new Map();
    }
    g.scope = scope;
    const slots = arrangeSlots(keys, g.placed, aliasOf, fits);
    const placed = slots.map((s) => s.key);
    const changed = g.placed === null || placed.length !== g.placed.length || placed.some((k, i) => k !== g.placed![i]);
    g.placed = placed;
    g.slotsPending = slotsPending(slots, keys);
    if (changed) writeStored(gridId, g);
    return slots;
  };
  const settled = <T,>(id: string, value: T, same: (a: T, b: T) => boolean = Object.is): T => {
    g.latest.set(id, value);
    if (!g.kept.has(id)) {
      g.kept.set(id, value);
      writeStored(gridId, g);
      return value;
    }
    const was = g.kept.get(id) as T;
    if (same(was, value)) g.differs.delete(id);
    else g.differs.add(id);
    return was;
  };
  const keepBoxes = (boxes: ReadonlyMap<string, SlotBox>) => {
    const same = boxes.size === g.boxes.size && [...boxes].every(([k, b]) => {
      const w = g.boxes.get(k);
      return w !== undefined && w.col === b.col && w.span === b.span && w.h === b.h && w.min === b.min;
    });
    if (same) return;
    g.boxes = new Map(boxes);
    writeStored(gridId, g);
  };
  return {
    arrange,
    boxes: () => g.boxes,
    keepBoxes,
    settled,
    pending: () => g.slotsPending + g.differs.size,
    tidy: () => tidyGrids(gridId, true),
  };
}
