import type { ContextSlotValue } from '../staff/shell/context-slot';

// ⚠️ 05b v1.0.2 TB-1 (QA25T-2 MAJOR, lead ruling 12 Dec): Android Back never leaves the POS. Native hands Back to the
// page (`PosNative` event `back`); the page closes the top sheet / dialog / popup, else goes back one screen, else does
// nothing. The soft keyboard is closed by Android's IME before the activity sees Back; a focused field is blurred here
// so the keyboard does not come back. A layer closes exactly as Escape closes it (the leave guard still asks first).

/** An open layer Back closes: a dialog / sheet (`aria-modal`), a route sheet, or a popup marked `data-back-layer`. */
export const BACK_LAYER = '[aria-modal="true"], [data-back-layer]';
/** A layer Back never closes (the idle lock, the PIN switch): Back does nothing while one is shown. */
export const BACK_BLOCK = '[data-back-block]';

/** The top open layer (the last in document order), or null. */
export function topLayer(doc: Document): HTMLElement | null {
  const layers = doc.querySelectorAll<HTMLElement>(BACK_LAYER);
  return layers.length === 0 ? null : layers[layers.length - 1]!;
}

export type BackResult = 'blocked' | 'layer' | 'screen' | 'none';

const isEditable = (el: Element | null): el is HTMLElement =>
  el !== null && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable === true);

/**
 * THE Back key: (1) blur a focused field; (2) a blocking layer → nothing; (3) the top open layer → Escape on it (the
 * last in document order: portals and nested sheets come after their parents); (4) `screenBack()` (the screen's own
 * Back, see `screenBackStep`); else nothing.
 */
export function handleBack(doc: Document, screenBack: () => boolean): BackResult {
  const active = doc.activeElement;
  if (isEditable(active)) active.blur();
  if (doc.querySelector(BACK_BLOCK) !== null) return 'blocked';
  const top = topLayer(doc);
  if (top !== null) {
    const focus = doc.activeElement;
    const target = focus instanceof HTMLElement && top.contains(focus) ? focus : top;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    return 'layer';
  }
  return screenBack() ? 'screen' : 'none';
}

/** What "back one screen" does: the same target as the screen's own Back (the top bar, the kiosk chip), else home. */
export type ScreenBackStep = { kind: 'tk_back' } | { kind: 'go'; route: string } | { kind: 'kiosk' } | { kind: 'none' };

export interface ScreenBackInput {
  /** the top bar's context slot (its Back / "‹ Floor" / home link) */
  ctx: ContextSlotValue | null;
  /** the kiosk Back chip's return record is set */
  kioskBack: boolean;
  /** the current route (hash without `#`, query included) */
  route: string;
  /** the device's home route (`homeOf(screens)`) */
  home: string;
  /** the roots of the screens this session shows (`SCREEN_ROUTE` of each tab) */
  tabRoots: readonly string[];
}

const pathOf = (route: string) => route.split('?')[0] ?? route;

export function screenBackStep(i: ScreenBackInput): ScreenBackStep {
  // the screen's own Back, as the top bar draws it (TopBar: `back` → the token view's Back, `back_to` → "‹ Floor")
  if (i.ctx?.back === true) return { kind: 'tk_back' };
  if (i.ctx?.back_to !== undefined) return { kind: 'go', route: i.ctx.back_to.route };
  if (i.kioskBack) return { kind: 'kiosk' };
  // a Manager tools sub-page: its slot links to Manager tools
  if (i.ctx?.home !== undefined && pathOf(i.ctx.home) !== pathOf(i.route)) return { kind: 'go', route: i.ctx.home };
  const path = pathOf(i.route);
  if (path === pathOf(i.home) || path === '' || path === '/') return { kind: 'none' };
  // a tab's own root is a top screen (the Dine in floor's Open orders list is not: it belongs under the floor)
  if (i.tabRoots.includes(path) && !(path === '/orders' && /[?&]type=dine_in\b/.test(i.route))) return { kind: 'none' };
  return { kind: 'go', route: i.home };
}
