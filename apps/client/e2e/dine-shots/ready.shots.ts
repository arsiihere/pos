import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { signInOn, tr } from '../02b-support';
import { startDine } from './dine-demo';
import { TILES } from './floor-scene';

// ⚠️ 02a-DINE lane U1b: GAPS DN-G26 (01d v1.3.25 DN-16a, QA D1-11) — the Pass's Ready reads "G2 · 3 dishes" in the
// inbox (the table from the card's identifier, then Σ quantity; no separate table chip), on the tablet and the phone,
// EN and UR; GAPS DN-G30 — the phone's line under "Food ready" is the waiter and the floors of their tables. Saved as
// ReadyInbox__<size>__<lang>.png (no frame of its own). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.dine-shots.config.ts ready.shots.ts --trace off

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design/handoff/02a-dine/build-shots');
const bare = (x: string | null) => (x ?? '').replace(/[⁦-⁩]/g, '');

for (const lang of ['en', 'ur'] as const) {
  test(`ReadyInbox · 800x1280 · ${lang}`, async ({ page }) => {
    const demo = await startDine(TILES);
    try {
      await page.setViewportSize({ width: 800, height: 1280 });
      await signInOn(page, demo.tablet, lang, 'Bilal');
      await page.evaluate(() => (window.location.hash = '#/inbox'));
      const card = page.locator('[data-alert]', { hasText: 'G2' }).first();
      await expect(card).toBeVisible();
      expect(bare(await card.locator('.ac__title b, .ar__t').first().textContent())).toContain(bare(tr(lang, 'alert.ready_to_serve.dishes', { identifier: 'G2', n: '3' })));
      await expect(card.locator('.tcode')).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(OUT, `ReadyInbox__800x1280__${lang}.png`) });
    } finally {
      await demo.close();
    }
  });
}

test('ReadyPhone · 390x844 · en: the line under Food ready, and the Ready in the inbox', async ({ page }) => {
  const demo = await startDine(TILES);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInOn(page, demo.phone('S_BILAL'), 'en', 'Bilal');
    await page.evaluate(() => (window.location.hash = '#/ready'));
    await expect(page.locator('.dn-wr')).toBeVisible();
    // Bilal holds tables on Ground and Family Hall (none on Rooftop)
    await expect(page.getByRole('banner')).toContainText('Bilal · Ground + Family Hall');
    await page.evaluate(() => (window.location.hash = '#/inbox'));
    await expect(page.locator('[data-alert]', { hasText: 'G2 · 3 dishes' }).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(OUT, 'ReadyInbox__390x844__en.png') });
  } finally {
    await demo.close();
  }
});
