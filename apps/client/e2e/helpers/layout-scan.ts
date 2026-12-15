import type { Locator, Page } from '@playwright/test';

// ⚠️ 02b v1.0.62 DN-B83 (QA25T layout class rule, lead ruling 12 Dec): the waiter tablet's layout scan. Run in the page on
// whatever screen is up, it lists
//   (a) `overflow` — an element whose content is taller / wider than its box while the box does not scroll
//       (overflow hidden / clip cuts it; overflow visible spills it over its neighbours). The page itself counts: a root
//       that does not scroll is a box like any other.
//   (s) `short`    — a box that scrolls but shows less than SHORT_MIN px of a longer content (QA25T-6: the 16 px list).
//   (b) `covered`  — a button whose centre, once scrolled into view inside its own scroll boxes, is not the button
//       (another element is on top: an action bar, a banner, a sheet). Only the buttons of the topmost modal (with
//       what paints above it) count while one is open: what a modal covers is covered on purpose. A toast is looked
//       through: it goes by itself in 4–8 s (02b DN-B48), and a resting test mouse would pin it.
//   (c) `small`    — a button under 48 × 48 CSS px (1 CSS px = 1 dp on the TCL 9198S, dpr 2).
// A button is `button`, `[role=button]`, `a[href]`, `[role=tab]`, `[role=checkbox]`, `[role=radio]`, `[role=menuitem]`,
// `[role=switch]`, `[role=option]` that is visible and enabled for the pointer. The scan restores every scroll it moves.

export interface LayoutIssue {
  kind: 'overflow' | 'short' | 'covered' | 'small';
  /** a short CSS path of the element (tag.class…) */
  el: string;
  /** its own text, first 40 characters */
  text: string;
  detail: string;
}

/** the least a scrolling box shows of a longer content (about two rows of a list) */
export const SHORT_MIN = 96;
/** a touch target's least side (owner rule: 48 dp; 1 CSS px = 1 dp on the tablet) */
export const TOUCH_MIN = 48;

export async function scanLayout(page: Page): Promise<LayoutIssue[]> {
  return page.evaluate(
    ({ SHORT_MIN, TOUCH_MIN }) => {
      const issues: Array<{ kind: 'overflow' | 'short' | 'covered' | 'small'; el: string; text: string; detail: string }> = [];
      const path = (el: Element): string => {
        const parts: string[] = [];
        for (let e: Element | null = el; e !== null && parts.length < 3 && e !== document.body; e = e.parentElement) {
          const cls = typeof e.className === 'string' ? e.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
          parts.unshift(e.tagName.toLowerCase() + (cls === '' ? '' : `.${cls}`));
        }
        return parts.join(' > ');
      };
      const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      /** the topmost element at a point, through a toast */
      const topAt = (x: number, y: number, b: Element): Element | null => {
        const own = b.closest('.toast');
        return document.elementsFromPoint(x, y).find((e) => e.closest('.toast') === null || e.closest('.toast') === own) ?? null;
      };
      const shown = (el: Element): boolean => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        for (let e: Element | null = el; e !== null; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse' || Number(s.opacity) === 0) return false;
          // a visually hidden (screen-reader) element: clip / clip-path to nothing
          if (s.clip !== 'auto' && s.clip !== '' && s.position === 'absolute') return false;
          if ((e as HTMLElement).inert || e.getAttribute('aria-hidden') === 'true') return false;
        }
        return true;
      };
      const scrolls = (v: string) => v === 'auto' || v === 'scroll';
      const root = document.scrollingElement ?? document.documentElement;

      // ---------------------------------------------------------------------------------------------- (a) and (s)
      const SLACK = 2;
      for (const el of Array.from(document.body.querySelectorAll('*'))) {
        if (el instanceof SVGElement || el.closest('svg') !== null) continue;
        if (el.matches('input, textarea, select, option, img, video, canvas, iframe, br, script, style, noscript')) continue;
        const s = getComputedStyle(el);
        if (s.display === 'inline' || s.display === 'contents' || s.display === 'none') continue;
        if (!shown(el)) continue;
        const h = el as HTMLElement;
        const overY = h.scrollHeight - h.clientHeight;
        const overX = h.scrollWidth - h.clientWidth;
        if (overY <= SLACK && overX <= SLACK) continue;
        const y = overY > SLACK;
        const x = overX > SLACK;
        const okY = !y || scrolls(s.overflowY);
        const okX = !x || scrolls(s.overflowX);
        if (okY && okX) {
          // it scrolls: it must show enough of what it holds
          if (y && h.clientHeight < Math.min(SHORT_MIN, h.scrollHeight) - SLACK)
            issues.push({ kind: 'short', el: path(el), text: textOf(el), detail: `shows ${h.clientHeight} px of ${h.scrollHeight}` });
          continue;
        }
        // overflow visible: the spill only counts when something of the content really lies outside the box
        // (a scrollHeight can grow from a child's margin or a focus ring that paints nothing outside)
        if (s.overflowX === 'visible' && s.overflowY === 'visible') {
          const box = el.getBoundingClientRect();
          let spill = '';
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n !== null && spill === ''; n = walker.nextNode()) {
            if ((n.textContent ?? '').trim() === '' || n.parentElement === null || !shown(n.parentElement)) continue;
            // text inside a box of its own that clips or scrolls is that box's business (it is checked on its own)
            let own = false;
            for (let e: Element | null = n.parentElement; e !== null && e !== el; e = e.parentElement) {
              const o = getComputedStyle(e);
              if (o.overflowX !== 'visible' || o.overflowY !== 'visible') own = true;
            }
            if (own) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            // a glyph box taller than its line (a big font on a tight line-height) is not a spill: the line box counts
            const ps = getComputedStyle(n.parentElement);
            const lh = ps.lineHeight === 'normal' ? parseFloat(ps.fontSize) * 1.2 : parseFloat(ps.lineHeight);
            for (const r of Array.from(range.getClientRects())) {
              if (r.width < 1 || r.height < 1) continue;
              const trim = Math.max(0, (r.height - lh) / 2);
              if (r.bottom - trim > box.bottom + SLACK || r.top + trim < box.top - SLACK || r.right > box.right + SLACK || r.left < box.left - SLACK) {
                spill = (n.textContent ?? '').trim().slice(0, 20);
                break;
              }
            }
          }
          if (spill === '') continue;
          issues.push({ kind: 'overflow', el: path(el), text: textOf(el), detail: `text "${spill}" spills out of a ${Math.round(box.width)}×${Math.round(box.height)} box` });
          continue;
        }
        issues.push({
          kind: 'overflow',
          el: path(el),
          text: textOf(el),
          detail: `${y ? `content ${h.scrollHeight} px tall in ${h.clientHeight} (overflow-y ${s.overflowY})` : ''}${y && x ? '; ' : ''}${x ? `content ${h.scrollWidth} px wide in ${h.clientWidth} (overflow-x ${s.overflowX})` : ''}`,
        });
      }
      // the page: a root that does not scroll and holds more than the screen
      {
        const rs = getComputedStyle(document.documentElement);
        const bs = getComputedStyle(document.body);
        const over = root.scrollHeight - window.innerHeight;
        if (over > SLACK && (rs.overflowY === 'hidden' || rs.overflowY === 'clip' || bs.overflowY === 'hidden' || bs.overflowY === 'clip'))
          issues.push({ kind: 'overflow', el: 'html', text: '', detail: `page ${root.scrollHeight} px tall in ${window.innerHeight}, the root does not scroll` });
      }

      // ---------------------------------------------------------------------------------------------- (b) and (c)
      const BUTTONS = 'button, [role="button"], a[href], [role="tab"], [role="checkbox"], [role="radio"], [role="menuitem"], [role="switch"], [role="option"]';
      // the topmost open sheet / dialog and its scrim: a button outside it that the scrim covers is covered on purpose
      const modals = Array.from(document.querySelectorAll('[aria-modal="true"], dialog[open], [role="dialog"], [role="alertdialog"]')).filter(shown);
      const top = modals.at(-1) ?? null;
      const layer = top === null ? null : (top.closest('.scrim, .pop-layer, [data-layer]') ?? top);
      const saved: Array<[Element, number, number]> = [];
      const scrollers = (el: Element): HTMLElement[] => {
        const out: HTMLElement[] = [];
        for (let p = el.parentElement; p !== null; p = p.parentElement) {
          const s = getComputedStyle(p);
          if ((scrolls(s.overflowY) && p.scrollHeight > p.clientHeight) || (scrolls(s.overflowX) && p.scrollWidth > p.clientWidth)) out.push(p);
        }
        return out;
      };
      const seen = new Set<Element>();
      for (const b of Array.from(document.querySelectorAll(BUTTONS))) {
        if (seen.has(b)) continue;
        seen.add(b);
        // a button inside another button counts once (the outer)
        if (b.parentElement?.closest(BUTTONS) != null) continue;
        if (!shown(b)) continue;
        const s = getComputedStyle(b);
        if (s.pointerEvents === 'none') continue;
        if ((b as HTMLButtonElement).disabled) continue;
        // into view inside its own scroll boxes (as a finger would scroll it). scrollIntoView also moves a box that clips
        // (overflow hidden / clip / visible can be scrolled by script, never by a finger): every ancestor is saved and
        // put back, and a button that only such a move brings into view is out of reach.
        const boxes = new Set<Element>(scrollers(b));
        for (let p = b.parentElement; p !== null; p = p.parentElement) saved.push([p, p.scrollTop, p.scrollLeft]);
        b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const forced = saved.find(([p, t, l]) => !boxes.has(p) && (p.scrollTop !== t || p.scrollLeft !== l) && p !== root);
        const r = b.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const hit = cx >= 0 && cy >= 0 && cx < window.innerWidth && cy < window.innerHeight ? topAt(cx, cy, b) : null;
        const underModal = layer !== null && top !== null && !top.contains(b) && hit !== null && layer.contains(hit);
        if (!underModal && forced !== undefined)
          issues.push({ kind: 'covered', el: path(b), text: textOf(b) || (b.getAttribute('aria-label') ?? ''), detail: `out of reach: only a scroll of ${path(forced[0])}, which does not scroll, brings it into view` });
        else if (!underModal && (hit === null || (hit !== b && !b.contains(hit)))) {
          const by = hit === null ? 'off the screen (no scroll box reaches it)' : `under ${path(hit)}${hit.textContent ? ` "${textOf(hit)}"` : ''}`;
          issues.push({ kind: 'covered', el: path(b), text: textOf(b) || (b.getAttribute('aria-label') ?? ''), detail: by });
        }
        if (!underModal && (r.width < TOUCH_MIN - 0.5 || r.height < TOUCH_MIN - 0.5))
          issues.push({ kind: 'small', el: path(b), text: textOf(b) || (b.getAttribute('aria-label') ?? ''), detail: `${Math.round(r.width)}×${Math.round(r.height)}` });
        for (const [p, t, l] of saved.splice(0)) {
          p.scrollTop = t;
          p.scrollLeft = l;
        }
      }
      if (root.scrollTop !== 0) root.scrollTop = 0;
      return issues;
    },
    { SHORT_MIN, TOUCH_MIN },
  );
}

/** the issues as lines, for a failure message */
export const describe = (where: string, issues: readonly LayoutIssue[]): string =>
  issues.map((i) => `${where} · ${i.kind} · ${i.el} "${i.text}" · ${i.detail}`).join('\n');

/**
 * A finger can reach the button: scrolled into view only through boxes that scroll (overflow auto / scroll), its centre
 * is the button. null when it can; else why not. The scroll stays where a finger would have left it.
 */
export async function reachable(loc: Locator): Promise<string | null> {
  return loc.evaluate((b) => {
    const scrolls = (v: string) => v === 'auto' || v === 'scroll';
    const saved: Array<[Element, number, number, boolean]> = [];
    for (let p = b.parentElement; p !== null; p = p.parentElement) {
      const s = getComputedStyle(p);
      saved.push([p, p.scrollTop, p.scrollLeft, scrolls(s.overflowY) || scrolls(s.overflowX) || p === document.scrollingElement]);
    }
    b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const forced = saved.find(([p, t, l, ok]) => !ok && (p.scrollTop !== t || p.scrollLeft !== l));
    if (forced !== undefined) {
      for (const [p, t, l] of saved) {
        p.scrollTop = t;
        p.scrollLeft = l;
      }
      return `only a scroll of ${forced[0].tagName.toLowerCase()}.${String(forced[0].className).split(' ')[0]}, which does not scroll, brings it into view`;
    }
    const r = b.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return 'off the screen';
    const own = b.closest('.toast');
    const hit = document.elementsFromPoint(x, y).find((e) => e.closest('.toast') === null || e.closest('.toast') === own) ?? null;
    return hit !== null && (hit === b || b.contains(hit)) ? null : `under ${hit === null ? 'nothing' : `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}`}`;
  });
}
