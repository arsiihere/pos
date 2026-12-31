import { useLayoutEffect, type RefObject } from 'react';

/**
 * ⚠️ 03b v1.0.44 KQ26-2 (QA26-2 MAJOR): the Pass's docked banners and toasts sit in a band that is ALWAYS reserved — empty
 * when nothing shows — between the cards' area and the bottom dock. The cards' area (`.pscroll`) never changes height
 * during service: a banner or a toast that comes or goes moves no card and hides no button. Was (v1.0.43 KQ25-4): the strip
 * was as tall as what showed in it, so every banner shrank the scroller (929 → 712 px) and cut row 2's footer buttons
 * (Bag ready, Ready to serve, Hand over) for 2–6 s.
 * The band is one row of `BAND_H` px with two fixed lanes: the alert stack at the inline start (`STACK_SHARE` of the
 * band), the toast and the shell's warning row at the inline end (the rest less `BAND_GAP`; a toast shows over the warning
 * row while it lasts). The lanes never change with what shows, so an arriving toast moves no Open button. Every item is
 * one line of at most `BAND_H` px (CSS); nothing in the band ever covers a card, a tab, the dock or Tidy.
 * One function places the lanes (`bandLanes`); the hook writes what it says into the page root's `--pb-*`.
 */
/** the band's height (px): one dock row */
export const BAND_H = 52;
/** px between the two lanes */
export const BAND_GAP = 8;
/** the alert stack's share of the band's width (the actionable lane); the toast / warning lane has the rest */
export const STACK_SHARE = 0.58;
/** the CSS variables the hook writes on the page root (`.pu`) */
export const BAND_VARS = ['--pb-bottom', '--pb-start', '--pb-end', '--pb-stack-w', '--pb-end-w'] as const;

export interface BandBox {
  left: number;
  right: number;
  bottom: number;
}

/**
 * ⚠️ KQ26-2: the lanes of a band drawn at `box` in a window `vw` × `vh` px: its foot (px above the window's foot), the
 * inline-start and inline-end offsets (px from the window's edges; `rtl` swaps the sides) and each lane's width.
 */
export function bandLanes(box: BandBox, vw: number, vh: number, rtl: boolean, gap: number = BAND_GAP): Record<(typeof BAND_VARS)[number], number> {
  const width = Math.max(0, Math.round(box.right - box.left));
  const stack = Math.round((width - gap) * STACK_SHARE);
  const left = Math.round(box.left);
  const right = Math.round(vw - box.right);
  return {
    '--pb-bottom': Math.round(vh - box.bottom),
    '--pb-start': rtl ? right : left,
    '--pb-end': rtl ? left : right,
    '--pb-stack-w': stack,
    '--pb-end-w': Math.max(0, width - gap - stack),
  };
}

/**
 * Places the band's items in its lanes: measured in the commit and again when the band's box changes (a resize, a
 * rotation). What shows in it never changes the band, so a banner or toast never re-measures anything. `on`: the band is
 * drawn (re-run when it comes).
 */
export function useBannerBand(band: RefObject<HTMLDivElement | null>, on = true): void {
  useLayoutEffect(() => {
    const el = band.current;
    const root = el?.closest<HTMLElement>('.pu') ?? null;
    if (el === null || root === null) return;
    let last = '';
    const fit = () => {
      const b = el.getBoundingClientRect();
      const lanes = bandLanes(b, window.innerWidth, window.innerHeight, getComputedStyle(root).direction === 'rtl');
      const key = BAND_VARS.map((v) => lanes[v]).join('|');
      if (key === last) return;
      last = key;
      for (const v of BAND_VARS) root.style.setProperty(v, `${lanes[v]}px`);
    };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el);
    // ⚠️ QA P9-50: the page above it too. When the phone's tab bar grows after the first measure (its Urdu font arrives), the
    // band moves up without a change of its own size, and the items stayed where it was: over the tab bar
    if (el.parentElement !== null) ro?.observe(el.parentElement);
    window.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fit);
      for (const v of BAND_VARS) root.style.removeProperty(v);
    };
  }, [band, on]);
}
