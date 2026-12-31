import { expect, test } from '@playwright/test';
import { hub, signInOn, signOut } from './02b-support';

// ⚠️ 08e QA P9-50: Close the day in Urdu at 1280 × 800: a row's title and second line crossed the row's border.
for (const lang of ['en', 'ur'] as const) {
  test(`[QA P9-50] Close the day: every row holds its own lines (${lang})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'kiosk', 'one run: the window is set here');
    const context = await browser.newContext({ ...info.project.use, viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    try {
      await signInOn(page, hub().kiosk, lang, 'Owner');
      await page.evaluate(() => (window.location.hash = '#/day-close'));
      await expect(page.locator('.dk-check').nth(3)).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: info.outputPath(`close-${lang}.png`) });
      const out = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.dk-check, .dk-sub > div')].flatMap((row) => {
          const r = row.getBoundingClientRect();
          return [...row.querySelectorAll('b, small, span, button')]
            .filter((e) => { const b = e.getBoundingClientRect(); return b.height > 0 && (b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5 || b.left < r.left - 0.5 || b.right > r.right + 0.5); })
            .map((e) => `${row.className} ${Math.round(r.height)}: ${(e.textContent ?? '').trim().slice(0, 40)}`);
        }),
      );
      expect(out).toEqual([]);
    } finally {
      await signOut(page, info, lang).catch(() => undefined);
      await context.close();
    }
  });
}
