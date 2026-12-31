import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { closeAll, LANGS, managerPhone, screen, t1RunsHere } from './t1-support';

// ⚠️ 05 v1.0.58 QA6 PHONE GUARD (docs/reviews/05-desk-qa6.md: QA could not size its window — this lane is the phone
// check). The manager's phone at 390 × 844, en + ur, EVERY phone route of the shell: the QA5 size audit (no text < 14 px,
// no target < 56 px tall), the Urdu overlap audit (two texts whose glyph cores cross), no floating card over a money /
// manager screen (PHONE_NO_FLOAT), and no text box drawn in the browser's default style. Day close in Urdu included.

const PHONE = { width: 390, height: 844 };
/** every route the phone shell serves (StaffApp's route table), the money / manager side first */
export const PHONE_ROUTES = ['/approve', '/requests', '/to-verify', '/inbox', '/day-close', '/trail', '/days', '/reports', '/manager', '/shift', '/bills', '/audit', '/devices', '/test-alert', '/tables', '/takeaway', '/orders'];
const NO_FLOAT = new Set(['/requests', '/approve', '/to-verify', '/inbox', '/day-close', '/trail', '/days', '/reports', '/manager', '/shift', '/bills', '/bill', '/audit', '/devices', '/test-alert']);

/** every visible text under 14 px and every visible target under 56 px tall, as "what · size" lines */
async function audit(page: Page, root = 'body'): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    const host = document.querySelector(sel);
    if (host === null) return ['no root'];
    const seen = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      if (r.bottom <= 0 || r.right <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) return false;
      for (let e: Element | null = el; e !== null; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
        if (e.getAttribute('aria-hidden') === 'true') return false;
      }
      // on top at its own centre: a screen kept mounted under another, or a row scrolled out of its list, is not seen
      const hit = document.elementFromPoint(Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2)));
      return hit !== null && (hit === el || el.contains(hit) || hit.contains(el));
    };
    const name = (el: Element) => {
      const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const cls = typeof el.className === 'string' ? el.className.split(' ').filter(Boolean).slice(0, 2).join('.') : '';
      return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''} "${t || el.getAttribute('aria-label') || el.getAttribute('placeholder') || ''}"`;
    };
    // texts: an element with its own non-empty text node
    for (const el of host.querySelectorAll('*')) {
      const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (!own || !seen(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 14) out.push(`text ${fs}px ${name(el)}`);
    }
    // targets
    for (const el of host.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]')) {
      if (!seen(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 55.5) out.push(`target ${Math.round(r.width)}×${Math.round(r.height)} ${name(el)}`);
    }
    // overlaps (R5-29): two different texts whose glyph boxes cross (Urdu labels running into values / buttons)
    const boxes: Array<{ el: Element; r: DOMRect; t: string }> = [];
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const t = (n.textContent ?? '').trim();
      const el = n.parentElement;
      if (t === '' || el === null || !seen(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width <= 1 || r.height <= 1) continue;
        const hit = document.elementFromPoint(Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2)));
        if (hit === null || !(hit === el || el.contains(hit) || hit.contains(el))) continue;
        // clipped by its scrolling / ellipsis boxes (a cut text draws nothing past them)
        let left = r.left, right = r.right, top = r.top, bottom = r.bottom;
        for (let e: Element | null = el; e !== null && e !== document.body; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
          const c = e.getBoundingClientRect();
          left = Math.max(left, c.left); right = Math.min(right, c.right); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
        }
        if (right - left <= 1 || bottom - top <= 1) continue;
        // the text's core band (a Nastaliq line box is far taller than its letters: a label over its value is no collision)
        const pad = (bottom - top) * 0.3;
        boxes.push({ el, r: new DOMRect(left, top + pad, right - left, bottom - top - 2 * pad), t: t.slice(0, 24) });
      }
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 2 && h > 1) out.push(`overlap "${a.t}" × "${b.t}"`);
      }
    return [...new Set(out)];
  }, root);
}


/** visible text boxes drawn in the browser's default style (an inset border) */
async function bareInputs(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).borderTopStyle === 'inset'; })
      .map((e) => `bare input ${e.getAttribute('name') ?? e.getAttribute('aria-label') ?? e.className ?? ''}`),
  );
}
/** floating cards (fixed / absolute 01d banners, toasts) on screen */
async function floaters(page: Page): Promise<number> {
  return page.locator('.abn, .abns').evaluateAll((els) => els.filter((e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return (cs.position === 'fixed' || cs.position === 'absolute') && r.width > 0 && r.height > 0; }).length);
}

for (const lang of LANGS) {
  test(`[05 v1.0.58 QA6 PHONE GUARD] every phone route at 390 × 844: sizes, overlaps, no float, no bare input (${lang})`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info, 300_000);
    test.skip(info.project.name !== 'kiosk', 'one run: the phone viewport is set here');
    const phone = await screen(browser, PHONE);
    try {
      const page = phone.page;
      await managerPhone(page, lang);
      const bad: string[] = [];
      const checked: string[] = [];
      for (const path of PHONE_ROUTES) {
        await page.evaluate((p) => (window.location.hash = `#${p}`), path);
        await page.waitForTimeout(1_200);
        checked.push(`${path} → ${await page.evaluate(() => window.location.hash)}`);
        bad.push(...(await audit(page)).map((x) => `${path} · ${x}`));
        bad.push(...(await bareInputs(page)).map((x) => `${path} · ${x}`));
        if (NO_FLOAT.has(path)) {
          const n = await floaters(page);
          if (n > 0) bad.push(`${path} · ${n} floating card(s)`);
        }
      }
      console.log(`PHONE ROUTES CHECKED (${lang}):\n${checked.join('\n')}`);
      expect(bad).toEqual([]);
    } finally {
      await closeAll(info, lang, phone);
    }
  });
}

// ⚠️ 08e QA P9-59: a filter of the Activity log opened past the bottom of the phone (Clear and Show n actions could not be
// reached, the page does not scroll) and pushed the page sideways.
for (const lang of LANGS) {
  test(`[04 §8 04-C04 – 04-C06; QA P9-59] the Activity log's filters on a phone: each panel stands in the screen above the bottom bar, its buttons in reach (${lang})`, async ({ browser }, info) => {
    t1RunsHere(info, 180_000);
    test.skip(info.project.name !== 'kiosk', 'one run: the phone viewport is set here');
    const phone = await screen(browser, PHONE);
    try {
      const page = phone.page;
      await managerPhone(page, lang);
      await page.evaluate(() => (window.location.hash = '#/audit'));
      const filters = page.locator('.au__bar .flt-w');
      await expect(filters.first()).toBeVisible();
      const n = await filters.count();
      expect(n).toBe(3);
      for (let i = 0; i < n; i += 1) {
        await filters.nth(i).locator('.flt').click();
        const pop = page.locator('.au__bar .pop');
        await expect(pop).toBeVisible();
        await page.screenshot({ path: info.outputPath(`pop-${i}-${lang}.png`) });
        const box = (await pop.boundingBox())!;
        const nav = await page.locator('nav').last().boundingBox();
        expect.soft(box.x, `filter ${i}: left`).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, `filter ${i}: right`).toBeLessThanOrEqual(390);
        expect.soft(box.y, `filter ${i}: top`).toBeGreaterThanOrEqual(0);
        expect.soft(box.y + box.height, `filter ${i}: bottom, above the bar`).toBeLessThanOrEqual(nav!.y);
        for (const b of await pop.locator('.pop__f .btn').all()) await expect.soft(b).toBeInViewport({ ratio: 0.99 });
        expect.soft(await page.evaluate(() => [document.documentElement.scrollLeft, ...[...document.querySelectorAll('*')].map((e) => Math.abs(e.scrollLeft))].reduce((a, b) => Math.max(a, b)), undefined), `filter ${i}: pushed sideways`).toBe(0);
        await page.keyboard.press('Escape');
        await expect(pop).toHaveCount(0);
      }
    } finally {
      await closeAll(info, lang, phone);
    }
  });
}
