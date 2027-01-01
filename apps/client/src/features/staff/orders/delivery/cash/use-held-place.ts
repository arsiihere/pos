import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const NOTES = '.dk-count';
const ROWS = '[data-settle-row], [data-bag-row]';
const keyOfRow = (el: Element | null): string | null => el?.getAttribute('data-settle-row') ?? el?.getAttribute('data-bag-row') ?? null;
/** where the notes and each order stand on the screen now */
function topsOf(inner: HTMLElement): Map<string, number> {
  const out = new Map<string, number>();
  for (const el of inner.querySelectorAll(`${NOTES}, ${ROWS}`)) out.set(keyOfRow(el) ?? NOTES, el.getBoundingClientRect().top);
  return out;
}

interface Stood { data: unknown; scroll: number; top: number; height: number; tops: Map<string, number> }

/**
 * 12r QA R-87: the hub's news made the rows above grow or shrink. A window with room (`hold`) keeps its place and its upper edge gives
 * way; what is left over, its list scrolls.
 */
function keepUnderFinger(dlg: HTMLElement, inner: HTMLElement, was: Stood, scroll: number, tapped: string | null, hold: boolean): void {
  const scrolled = scroll - was.scroll; // by herself, since then
  const stoodAt = (k: string): number => was.tops.get(k)! - scrolled;
  const seen = [...topsOf(inner).keys()].filter((k) => was.tops.has(k) && stoodAt(k) < was.top + was.height && (k === NOTES || stoodAt(k) >= was.top));
  const key = tapped !== null && seen.includes(tapped) ? tapped : seen.includes(NOTES) ? NOTES : seen[0];
  if (key === undefined) return;
  const moved = (): number => topsOf(inner).get(key)! - stoodAt(key);
  const free = hold && !dlg.parentElement!.classList.contains('scrim--sheet');
  if (free) {
    dlg.style.setProperty('--held-top', `${was.top}px`);
    dlg.setAttribute('data-held', '');
    const top = Math.max(EDGE, was.top - moved());
    dlg.style.setProperty('--held-top', `${top}px`);
    // no room above for all of it: the window stays as low as it was, so that its list can scroll
    if (moved() >= 1) dlg.style.setProperty('--held-max', `${was.top + was.height - top}px`);
  }
  dlg.scrollTop += moved();
}
const EDGE = 24;

/**
 * 12r QA R-48: while she counts notes nothing under her finger moves. From the first note the window keeps its place (a sheet its
 * height), and what opens below it (a short's reasons, a hint) never pulls it back when it goes. `on` = notes are being counted,
 * `started` = one is. The look is in staff-12r-counter.css (`[data-held]`).
 * `data` = what the hub says (QA R-87): when it changes, the rows above may grow (his phone sent something), and what she is about to
 * tap stays where it is: the order she tapped last, else the notes, else the first order she sees.
 */
export function useHeldPlace(box: RefObject<HTMLElement | null>, on: boolean, started: boolean, data: unknown): void {
  const stood = useRef<Stood | null>(null);
  const tapped = useRef<string | null>(null);
  const scroll = useRef(0); // as she left it: a list that gets shorter is pulled up by the browser before we can read it
  const free = useRef<{ dlg: HTMLElement; top: number; height: number; inner: number } | null>(null);
  const place = useRef<() => void>(() => undefined);
  place.current = () => {
    const inner = box.current;
    const dlg = inner?.closest<HTMLElement>('.dlg') ?? null;
    if (inner === null || dlg === null) return;
    const was = stood.current;
    if (was !== null && was.data !== data) keepUnderFinger(dlg, inner, was, scroll.current, started ? null : tapped.current, on);
    settleIn(inner, dlg);
    const { top, height } = dlg.getBoundingClientRect();
    scroll.current = dlg.scrollTop;
    stood.current = { data, scroll: dlg.scrollTop, top, height, tops: topsOf(inner) };
  };
  const settleIn = (inner: HTMLElement, dlg: HTMLElement): void => {
    if (!on) {
      dlg.removeAttribute('data-held');
      dlg.style.removeProperty('--held-max');
      inner.style.minHeight = '';
    }
    const held = dlg.hasAttribute('data-held');
    if (!held && on && started) {
      // where it stood before this note
      const was = free.current?.dlg === dlg ? free.current : { top: dlg.offsetTop, height: dlg.offsetHeight, inner: inner.offsetHeight };
      inner.style.minHeight = `${was.inner}px`;
      dlg.style.setProperty('--held-top', `${was.top}px`);
      dlg.style.setProperty('--held-height', `${was.height}px`);
      dlg.setAttribute('data-held', '');
    } else if (!held) free.current = { dlg, top: dlg.offsetTop, height: dlg.offsetHeight, inner: inner.offsetHeight };
    if (dlg.hasAttribute('data-held')) inner.style.minHeight = `${inner.offsetHeight}px`;
  };
  useLayoutEffect(() => place.current());
  useEffect(() => {
    const down = (e: Event) => (tapped.current = e.target instanceof Element ? keyOfRow(e.target.closest(ROWS)) : null);
    const scrolled = (e: Event) => {
      const dlg = box.current?.closest('.dlg');
      if (dlg != null && e.target === dlg) scroll.current = dlg.scrollTop;
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('scroll', scrolled, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('scroll', scrolled, true);
    };
  }, [box]);
  useEffect(() => {
    // another window size: free, measured, held again
    const again = () => {
      const inner = box.current;
      if (inner === null) return;
      const dlg = inner.closest<HTMLElement>('.dlg');
      dlg?.removeAttribute('data-held');
      dlg?.style.removeProperty('--held-max');
      stood.current = null;
      inner.style.minHeight = '';
      free.current = null;
      place.current();
    };
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, [box]);
}
