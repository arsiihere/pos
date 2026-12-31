import { expect, test } from '@playwright/test';
import { hub, signInOn, signOut, tr } from './02b-support';

// ⚠️ 08e QA P9-50: a device with four screens or more, held upright (800 × 1280): the tabs took the red head's whole width, the
// table's or the page's name was squeezed to one letter a line and the head grew to 277 px. Now: name and buttons, then the tabs.

const PAGES = [
  ['order', '#/order/dine_in/R120?free=1&guests=2&floor=FL-R'],
  ['manager', '#/manager'],
  ['takeaway', '#/takeaway'],
  ['tables', '#/tables?floor=FL-R'],
] as const;

for (const lang of ['en', 'ur'] as const) {
  test(`[QA P9-50] held upright, the red head shows its name and every tab, the same height on every page (${lang})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'kiosk', 'the device with every screen');
    const context = await browser.newContext({ ...info.project.use, viewport: { width: 800, height: 1280 } });
    const page = await context.newPage();
    try {
      await page.route('**/commands/mark-table-ordering', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { ordering: false } }) }));
      await signInOn(page, hub().kiosk, lang, 'Owner');
      const heights: number[] = [];
      for (const [name, hash] of PAGES) {
        await page.evaluate((x) => (window.location.hash = x), hash);
        await expect(page.locator(name === 'tables' ? '.top .brand' : '.top .tk-ctx')).toBeVisible();
        await expect(page.locator('.top .tabs-top .btn.is-sel')).toBeVisible();
        // the page as it stands: while the socket is still joining, the pill reads "Reconnecting… · as of …" for a moment
        await expect(page.locator('header.top .live.tk-live')).toHaveText(tr(lang, 'alerts.live'));
        const r = await page.evaluate(() => {
          const top = document.querySelector('.top')!;
          const box = (e: Element) => e.getBoundingClientRect();
          const b = top.querySelector<HTMLElement>('.tk-ctx b, .brand b')!;
          const pad = (k: 'paddingTop' | 'paddingBottom') => parseFloat(getComputedStyle(b)[k]) || 0; // Urdu's room for its tails
          const cells = [...top.querySelectorAll('.tk-back, .tk-ctx, .brand, .tabs-top > .btn, .end')];
          const over: string[] = [];
          cells.forEach((x, i) => cells.slice(i + 1).forEach((y) => {
            const [p, q] = [box(x), box(y)];
            if (p.left < q.right - 1 && p.right > q.left + 1 && p.top < q.bottom - 1 && p.bottom > q.top + 1) over.push(`${x.className} / ${y.className}`);
          }));
          const out = cells.filter((e) => box(e).left < -1 || box(e).right > window.innerWidth + 1).map((e) => e.className);
          return { height: Math.round(box(top).height), over, out, nameCut: b.scrollWidth > b.clientWidth + 1 || box(b).width < 20 || box(b).top + pad('paddingTop') < box(b.closest('.tk-ctx, .brand')!).top - 1 || box(b).bottom - pad('paddingBottom') > box(b.closest('.tk-ctx, .brand')!).bottom + 1 };
        });
        await page.screenshot({ path: info.outputPath(`${name}-${lang}.png`) });
        expect.soft({ ...r, height: 0 }, name).toEqual({ height: 0, over: [], out: [], nameCut: false });
        heights.push(r.height);
      }
      // three tabs: one row, as it was
      const three = await page.evaluate(() => {
        const tabs = [...document.querySelectorAll<HTMLElement>('.top .tabs-top > .btn')];
        const gone = tabs.slice(3).map((x) => ({ x, parent: x.parentElement! }));
        for (const { x } of gone) x.remove();
        const h = Math.round(document.querySelector('.top')!.getBoundingClientRect().height);
        for (const { x, parent } of gone) parent.append(x);
        return h;
      });
      expect(three).toBe(80);
      expect(Math.max(...heights), heights.join()).toBeLessThanOrEqual(150);
      expect(new Set(heights).size, heights.join()).toBe(1);
    } finally {
      await signOut(page, info, lang).catch(() => undefined);
      await context.close();
    }
  });
}
