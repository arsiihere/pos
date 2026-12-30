import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * 12r QA R-48: while she counts notes nothing under her finger moves. From the first note the window keeps its place (a sheet its
 * height), and what opens below it (a short's reasons, a hint) never pulls it back when it goes. `on` = notes are being counted,
 * `started` = one is. The look is in staff-12r-counter.css (`[data-held]`).
 */
export function useHeldPlace(box: RefObject<HTMLElement | null>, on: boolean, started: boolean): void {
  const free = useRef<{ dlg: HTMLElement; top: number; height: number; inner: number } | null>(null);
  const place = useRef<() => void>(() => undefined);
  place.current = () => {
    const inner = box.current;
    const dlg = inner?.closest<HTMLElement>('.dlg') ?? null;
    if (inner === null || dlg === null) return;
    if (!on) {
      dlg.removeAttribute('data-held');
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
    // another window size: free, measured, held again
    const again = () => {
      const inner = box.current;
      if (inner === null) return;
      inner.closest('.dlg')?.removeAttribute('data-held');
      inner.style.minHeight = '';
      free.current = null;
      place.current();
    };
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, [box]);
}
