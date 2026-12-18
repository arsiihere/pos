import { announce } from './LiveRegion';

// 01d v1.3 §3.13.2 rule 2, §3.13.6: the place a deep link opens is scrolled to the centre of its scroller
// (smooth unless reduced motion), gets `pos-glow` for the length of its computed --motion-glow (the one source,
// n5; else 2 000 ms; the same timer with reduced motion, whose static ring lasts as long), and its name goes to
// the polite live region (n4). No focus move, no sound.

const GLOW = 'pos-glow';
const FALLBACK_MS = 2000;
/** A running glow: its timer, and the observer that keeps the class through a re-render. */
const running = new WeakMap<Element, Map<string, { timer: ReturnType<typeof setTimeout>; keep: MutationObserver }>>();

function stop(el: Element, cls: string): void {
  const r = running.get(el)?.get(cls);
  if (r === undefined) return;
  clearTimeout(r.timer);
  r.keep.disconnect();
  running.get(el)?.delete(cls);
}

/** The glow length in ms: the element's computed --motion-glow, else 2 000. */
export function glowLength(el: Element): number {
  // ⚠️ 01d v1.3.31 (QA19-6): Chrome can serialize the token as seconds ("2s", a registered <time>): read the unit, or the
  // glow lasted 2 ms on the Pass
  const raw = getComputedStyle(el).getPropertyValue('--motion-glow').trim();
  const n = parseFloat(raw);
  const ms = /\ds$/.test(raw) && !/ms$/.test(raw) ? n * 1000 : n;
  return Number.isFinite(ms) && ms > 0 ? ms : FALLBACK_MS;
}

const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface FocusPlaceOptions {
  /** a map tile is centred on both axes (§3.13.5 m7); default: the browser's ('nearest') */
  inline?: ScrollLogicalPosition;
}

/** Scrolls `el` into view, glows it, says `label` ("Opened <place>", already in the person's language). A repeat
 *  tap restarts the glow from the start; a re-render of the element keeps it (the class is managed here, in one
 *  place, so no screen has to keep it in its own className). */
export function focusPlace(el: HTMLElement, label: string, opts: FocusPlaceOptions = {}): void {
  el.scrollIntoView({ block: 'center', ...(opts.inline === undefined ? {} : { inline: opts.inline }), behavior: reducedMotion() ? 'auto' : 'smooth' });
  flash(el, GLOW, glowLength(el));
  announce(label);
}

/**
 * Puts `cls` on `el` for `ms` (restarted on a repeat), kept through a re-render that rewrites the class attribute.
 * ⚠️ 03b v1.0.42 KQ24-1: also the Pass line an alert's Open points at (`pl--hit`).
 */
export function flash(el: HTMLElement, cls: string, ms: number): void {
  stop(el, cls);
  el.classList.remove(cls);
  void el.offsetWidth; // restart the animation on a repeat tap
  el.classList.add(cls);
  // a re-render that sets className (React writes the whole attribute) would drop the class early: put it back in
  // the same microtask, before the next paint, until the length is over
  const keep = new MutationObserver(() => {
    if (!el.classList.contains(cls)) el.classList.add(cls);
  });
  keep.observe(el, { attributes: true, attributeFilter: ['class'] });
  const timer = setTimeout(() => {
    keep.disconnect();
    running.get(el)?.delete(cls);
    el.classList.remove(cls);
  }, ms);
  let mine = running.get(el);
  if (mine === undefined) running.set(el, (mine = new Map()));
  mine.set(cls, { timer, keep });
}
