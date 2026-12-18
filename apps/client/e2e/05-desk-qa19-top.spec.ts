import { expect, test, type TestInfo } from '@playwright/test';
import { hub, rushOff, shiftOpen, signInOn } from './02b-support';
import { closeAll, LANGS, screen, t1Run, t1RunsHere } from './t1-support';

// ⚠️ 05 v1.0.80 QA19-16 (MAJOR): the counter's screen tabs (Takeaway, Dine in, Cash desk, Parking, Orders) stand in the
// same place on every desk screen. They followed the width of the slot before them (the screen's context — "Takeaway",
// "Manager tools" — or the brand), so Takeaway sat ~50 px further along on Cash desk than on Dine in and a cashier hit
// Parking aiming for Takeaway. That slot now has one width; its words end in "…" when they are longer.

for (const lang of LANGS)
  for (const width of [1568, 1280])
    test(`[05 v1.0.80 QA19-16] the screen tabs stand in the same place on every desk screen at ${width} (${lang})`, async ({ browser }, info: TestInfo) => {
      t1RunsHere(info, 180_000);
      test.skip(info.project.name !== 'kiosk', 'one run: the viewports are set here');
      t1Run('bag', info, lang);
      const c = await screen(browser, { width, height: 711 }); // 1568 × 711: QA19's window; 1280: the landscape tablet
      try {
        await rushOff(c.page);
        await signInOn(c.page, hub().kiosk2, lang, 'Manager', '0123');
        await shiftOpen(c.page, lang);
        // every screen the tabs open (clicked, as a cashier does) and Close the day (Manager tools, under Cash desk)
        await c.page.evaluate(() => (window.location.hash = '#/takeaway'));
        const tabs = c.page.locator('header.top nav.tabs-top a');
        await expect(tabs.first()).toBeVisible({ timeout: 15_000 });
        const hrefs = await tabs.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
        expect(hrefs.length, 'the counter has its screen tabs').toBeGreaterThanOrEqual(4);
        const seen: Record<string, number[]> = {};
        const lefts = () => tabs.evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().left)));
        for (const h of hrefs) {
          // a toast (the sign-in summary of other tests' alerts, "Open inbox") can sit over the tabs on the dine floor and
          // holds while a pointer is on it: wait for it to go, as a cashier does, before tapping a tab
          await c.page.mouse.move(0, 700);
          await expect(c.page.locator('.toast')).toHaveCount(0, { timeout: 30_000 });
          await c.page.locator(`header.top nav.tabs-top a[href="${h}"]`).click();
          await expect(c.page.locator(`header.top nav.tabs-top a[href="${h}"][aria-current="page"]`)).toBeVisible({ timeout: 15_000 });
          await expect(c.page.locator('header.top > :is(.tk-ctx, .brand)')).toBeVisible();
          seen[h] = await lefts();
          // nothing pushed off or over: the tabs, the clock / person group and the bar's edge keep apart
          const box = await c.page.locator('header.top').evaluate((top) => {
            const r = (q: string) => top.querySelector(q)!.getBoundingClientRect();
            const tabs = r(':scope > .tabs-top');
            const end = r(':scope > .end');
            return { apart: document.dir === 'rtl' || top.closest('[dir="rtl"]') !== null ? tabs.left - end.right : end.left - tabs.right, inside: end.left >= 0 && end.right <= window.innerWidth };
          });
          expect.soft(box.apart, `${h}: the tabs clear of the clock / person group`).toBeGreaterThanOrEqual(8);
          expect.soft(box.inside, `${h}: the clock / person group inside the window`).toBe(true);
        }
        await c.page.evaluate(() => (window.location.hash = '#/day-close'));
        await expect(c.page.locator('.dk-mgr')).toBeVisible({ timeout: 15_000 });
        seen['#/day-close'] = await lefts();
        const first = seen[hrefs[0]!]!;
        for (const [h, at] of Object.entries(seen)) expect.soft(at, `${h}: every tab where it is on ${hrefs[0]}`).toEqual(first);
      } finally {
        await closeAll(info, lang, c);
      }
    });
