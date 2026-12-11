import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

// ⚠️ 03b v1.0.42 KQ24-2 (QA24-2 MAJOR): a confirm or popover opened from a Pass or KDS card never sits inside the card.
// The card (and its line's 92 px action box, `position: relative`) clipped "Due 12:14 AM · Start now?" at its edge behind
// a sideways scrollbar, in every column. Every one renders through CardLayer into the page root (`.pu` — the staff page's
// `.pu.staff`, else the KDS page's `.pu`), so a dialog's scrim covers the whole page and its box is centred on it; the
// early-Done ask ("Done already? Tap again", CardAsk) is a fixed overlay over its Done box, clamped to the screen
// (anchorBox). With no `.pu` (a component alone in a test) it renders where it is.

/** the widest the early-Done ask may grow (two short rows: "Done already? Tap again" over "m:ss / m:ss") */
export const ASK_MAX_W = 240;

export function CardLayer({ children }: { children: ReactNode }) {
  const root = typeof document === 'undefined' ? null : (document.querySelector('.pu.staff') ?? document.querySelector('.pu'));
  return root === null ? <>{children}</> : createPortal(children, root);
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * The early-Done ask's box: the Done box's height and row, at least its width, as wide as its text (≤ ASK_MAX_W, ≤ the
 * screen). LTR: its end on Done's end (it grows towards the line's name); RTL: its start on Done's start. Then clamped
 * so it is wholly on the screen — a Done box at the screen's edge moves the ask in, never off.
 */
export function anchorBox(r: Rect, view: { width: number; height: number }, dir: 'ltr' | 'rtl', textWidth: number): { left: number; top: number; width: number; height: number } {
  const width = Math.min(Math.max(r.width, textWidth), ASK_MAX_W, view.width);
  const height = Math.min(r.height, view.height);
  const start = dir === 'rtl' ? r.left : r.right - width;
  const left = Math.max(0, Math.min(start, view.width - width));
  const top = Math.max(0, Math.min(r.top, view.height - height));
  return { left, top, width, height };
}

/**
 * The early-Done ask over its Done button (`anchor`), in the page layer: a button, so its tap is the confirm (the same
 * pixels as Done). It follows the Done box while the card's list or the page scrolls or the window resizes.
 */
export function CardAsk({ anchor, order, className, label, onTap, children }: { anchor: RefObject<HTMLElement | null>; order: string; className: string; label: string; onTap: () => void; children: ReactNode }) {
  const me = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current;
      const el = me.current;
      if (a === null || el === null) return;
      const dir = getComputedStyle(a).direction === 'rtl' ? 'rtl' : 'ltr';
      const next = anchorBox(a.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }, dir, el.scrollWidth);
      setBox((b) => (b !== null && b.left === next.left && b.top === next.top && b.width === next.width && b.height === next.height ? b : next));
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [anchor]);
  return (
    <CardLayer>
      <button
        ref={me}
        type="button"
        className={className}
        data-order={order}
        title={label}
        style={{ position: 'fixed', ...(box === null ? { visibility: 'hidden' } : { left: box.left, top: box.top, width: box.width, height: box.height }) }}
        onClick={onTap}
      >
        {children}
      </button>
    </CardLayer>
  );
}
