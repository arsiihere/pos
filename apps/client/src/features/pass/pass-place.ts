import type { AlertLinkTarget } from '@pos/events';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { matchStaffRoute } from '../staff/shell/routes';
import { flash, glowLength } from '../alerts/glow';

// 01d v1.3 §3.13.5 (m12), test 95: on a Pass tablet on #/pass, an `order` target whose Pass card is on the screen is
// open by definition: the tap glows that card in place, with no navigation, no order-view read and no sheet (its
// escalation row is lock-only). Integrator ruling (a), cp7: the tap asks this first.

const cssId = (s: string) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));

/** The rendered, shown Pass card of an `order` target while the route is #/pass; null in every other case.
 *  ⚠️ 03b v1.0.34 KQ19-6 (QA19-6): an `order_line` target (a kitchen notice, 03a EF-2) is its line's card — the card
 *  that shows the line (`.pl[data-id]`), else its order's card. */
export function passPlace(target: AlertLinkTarget, root: ParentNode = document): HTMLElement | null {
  if (matchStaffRoute(window.location.hash.replace(/^#/, ''), 'tablet').name !== 'pass') return null;
  return passCardOf(target, root);
}

/** The shown Pass card of an `order` / `order_line` target on whatever route renders the Pass; null if none. */
export function passCardOf(target: AlertLinkTarget, root: ParentNode = document): HTMLElement | null {
  if (target.type !== 'order' && target.type !== 'order_line') return null;
  const shown = (card: HTMLElement | null): HTMLElement | null => {
    if (card === null || card.closest('[hidden]') !== null) return null;
    for (let el: Element | null = card; el !== null; el = el.parentElement) if (getComputedStyle(el).display === 'none') return null;
    return card;
  };
  if (target.type === 'order_line') {
    const byLine = shown(root.querySelector<HTMLElement>(`article.pc .pl[data-id="${cssId(target.order_item_id)}"]`)?.closest<HTMLElement>('article.pc') ?? null);
    if (byLine !== null) return byLine;
  }
  // ⚠️ 03b v1.0.17 §3.4: an addition's order is on its token's card (`data-orders`)
  const id = cssId(target.order_id);
  return shown(root.querySelector<HTMLElement>(`article.pc[data-order="${id}"], article.pc[data-orders~="${id}"]`));
}

/** ⚠️ 03b v1.0.34 KQ19-6: the line row of an `order_line` target inside its card, if shown (shown on arrival, KQ24-1). */
export function passLineOf(target: AlertLinkTarget, card: HTMLElement): HTMLElement | null {
  return target.type === 'order_line' ? card.querySelector<HTMLElement>(`.pl[data-id="${cssId(target.order_item_id)}"]`) : null;
}

/**
 * ⚠️ 03b v1.0.42 KQ24-1 (QA24-1): THE way an alert's Open shows its line on a Pass card — the card's own lines area
 * (`.pc__ls`, never the grid) scrolls so the line sits in its middle, and the line flashes (`pl--hit`) as long as the
 * card's glow. Every Open path calls this (in place on #/pass, after navigating there).
 */
export function showPassLine(line: HTMLElement): void {
  const list = line.closest<HTMLElement>('.pc__ls');
  if (list !== null) {
    const l = list.getBoundingClientRect();
    const r = line.getBoundingClientRect();
    list.scrollTop = Math.max(0, list.scrollTop + (r.top - l.top) - (list.clientHeight - r.height) / 2);
  }
  const card = line.closest<HTMLElement>('article.pc') ?? line;
  flash(line, 'pl--hit', glowLength(card));
}

/** §3.13.6 n4: "Opened Pass card <name>", the one label of both paths (the tap in place, and #/pass?focus=). The name
 *  is the card's identifier as the screen shows it; before the card renders, `fallback` (the Pass store's identifier),
 *  else the order id: never an empty name. */
export function passOpenedText(order_id: string, fallback = '', root: ParentNode = document): string {
  const id = cssId(order_id);
  const shown = root.querySelector(`article.pc[data-order="${id}"] .pc__n, article.pc[data-orders~="${id}"] .pc__n`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const name = shown !== '' ? shown : fallback.trim() !== '' ? fallback.trim() : order_id;
  return fill(t('alerts.opened.pass'), { name });
}
