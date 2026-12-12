import { useEffect, useRef, type RefObject } from 'react';

// ⚠️ 02a v1.1.33 DN-101 (QA25T-9, QA25T-25): ONE rule for a part that opens inside a sheet body — the selected line's
// actions, a comp's / void's waiting box — it scrolls into view inside its own scrolling body, above the sheet's foot
// (the foot is outside the body, so "in the body's box" = "above the action bar"). Only the nearest scrolling box
// moves: never the page, the shell or the floor behind the sheet (scrollIntoView would move them too).

/** the gap kept between the part and the body's edge */
export const REVEAL_PAD = 8;

function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p !== null; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if ((y === 'auto' || y === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    if (p.matches('[role="dialog"], dialog, .tv, body')) return null;
  }
  return null;
}

/** Scrolls `el`'s nearest scrolling box so `el` shows whole (or its top, when taller than the box). */
export function revealInSheet(el: HTMLElement): void {
  const box = scroller(el);
  if (box === null) return;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const top = b.top + REVEAL_PAD;
  const bottom = b.top + box.clientHeight - REVEAL_PAD;
  let delta = 0;
  if (r.bottom > bottom) delta = Math.min(r.bottom - bottom, r.top - top); // whole, else its top
  else if (r.top < top) delta = r.top - top;
  if (delta !== 0) box.scrollTop += delta;
}

/**
 * Reveals the element behind the ref once laid out, each time `key` turns non-null / changes. `onMount: false` skips
 * the key the part was drawn with (a waiting box already there when the sheet opens stays where it is: the sheet opens
 * at its top, whose approval card names it — it reveals itself only when it appears under an open sheet).
 */
export function useRevealInSheet<T extends HTMLElement>(key: unknown, o: { onMount?: boolean } = {}): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const first = useRef<{ key: unknown } | null>(null);
  useEffect(() => {
    const initial = first.current === null;
    if (initial) first.current = { key };
    if (initial && o.onMount === false) return;
    if (key === null || key === undefined || key === false) return;
    const id = requestAnimationFrame(() => {
      if (ref.current !== null) revealInSheet(ref.current);
    });
    return () => cancelAnimationFrame(id);
  }, [key, o.onMount]);
  return ref;
}
