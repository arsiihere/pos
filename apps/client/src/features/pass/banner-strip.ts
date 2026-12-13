import { useLayoutEffect, type RefObject } from 'react';

/**
 * ⚠️ 03b v1.0.43 KQ25-4 (QA25-4): the Pass's docked banners and toasts sit in a strip of their own, between the cards'
 * area and the bottom dock — never over a card. Was: the alert stack floated over the bottom row (Token 1's lines, T5's
 * Reprint at 1280 × 800; T1 in portrait) and the toast over the filter tabs.
 * The strip holds, bottom to top, the alert stack (`.abns`), the shell's warning row (`.staff__warn`) and the toast
 * (`.toast`); it is as tall as what shows in it (0 and hidden when nothing does), so the cards' area ends above it: the
 * cards keep their place and the grid scrolls, and the card height is computed without it (`useFixedGrid`'s room,
 * KQ24-10). One function places them (`stripLayout`) and the hook writes what it says, so what is shown is what is placed.
 */
export const STRIP_ITEMS = ['.abns', '.staff__warn', '.toast'] as const;
/** px between two items of the strip, and between the strip and the cards' area / the dock (the Pass's flex gap) */
export const STRIP_GAP = 8;
/** the CSS variable of each item: its bottom, px from the window's foot */
export const STRIP_VARS = ['--pb-abns', '--pb-warn', '--pb-toast'] as const;

/**
 * The strip's height and each item's bottom (px above the strip's foot) for the items' heights, bottom to top (0 = not
 * shown: it takes no room).
 */
export function stripLayout(heights: readonly number[], gap: number = STRIP_GAP): { height: number; offsets: number[] } {
  let at = 0;
  let any = false;
  const offsets = heights.map((h) => {
    if (h <= 0) return at;
    if (any) at += gap;
    const mine = at;
    at += h;
    any = true;
    return mine;
  });
  return { height: Math.ceil(at), offsets };
}

/** an item shows when it has something in it (an empty stack or warning row takes no room) */
function shownHeight(el: Element | null): number {
  if (el === null) return 0;
  if (el.childElementCount === 0 && (el.textContent ?? '').trim() === '') return 0;
  return el.getBoundingClientRect().height;
}

/** the strip's own height, with the flex gap it adds while shown (0 when hidden): the room `useFixedGrid` adds back */
export function stripRoom(strip: HTMLElement | null): number {
  if (strip === null || strip.hidden) return 0;
  return strip.offsetHeight + STRIP_GAP;
}

/**
 * Keeps the strip (`strip`, above `dock`) as tall as the banners in it and places them in it. Measured in the commit and
 * on every change of the page root's content or of an item's size (a banner in or out, a toast, a resize). `on`: the
 * strip is drawn (re-run when it comes).
 */
export function useBannerStrip(strip: RefObject<HTMLDivElement | null>, dock: RefObject<HTMLElement | null>, on = true): void {
  useLayoutEffect(() => {
    const el = strip.current;
    const root = el?.closest<HTMLElement>('.pu') ?? null;
    if (el === null || root === null) return;
    let last = '';
    const fit = () => {
      const items = STRIP_ITEMS.map((sel) => root.querySelector(sel));
      const { height, offsets } = stripLayout(items.map(shownHeight));
      const d = dock.current;
      // the strip's foot: the dock's top less the gap, measured from the window's foot
      const base = d === null ? STRIP_GAP : Math.round(window.innerHeight - d.getBoundingClientRect().top + STRIP_GAP);
      const key = `${height}|${base}|${offsets.join(',')}`;
      if (key === last) return;
      last = key;
      el.hidden = height === 0;
      el.style.height = `${height}px`;
      STRIP_VARS.forEach((v, i) => root.style.setProperty(v, `${base + offsets[i]!}px`));
    };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    const watched = new Set<Element>();
    const watch = () => {
      for (const sel of STRIP_ITEMS) {
        const it = root.querySelector(sel);
        if (it !== null && !watched.has(it)) {
          watched.add(it);
          ro?.observe(it);
        }
      }
    };
    watch();
    if (dock.current !== null) ro?.observe(dock.current);
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => (watch(), fit()));
    mo?.observe(root, { childList: true, subtree: true });
    window.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', fit);
      for (const v of STRIP_VARS) root.style.removeProperty(v);
    };
    // `on`: the screen drew the strip (the Pass draws it once its view is there)
  }, [strip, dock, on]);
}
