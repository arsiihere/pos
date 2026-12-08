import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { signInOn } from '../02b-support';
import { startDine } from './dine-demo';
import { TILES } from './floor-scene';

// ⚠️ 02a-DINE lane U1b, GAPS DN-G31 (01d §3.13 top bar; seen on the OrderNaanAfter portrait build shot): on a portrait
// tablet the dine order bar's "Alerts: Bilal — pauses at 11:04 PM" line stays inside the context pill (its third line,
// cut with an ellipsis) and never runs under the Live pill. Saved as TopBarOrder__800x1280__<lang>.png (no frame of its
// own: the OrderNaanAfter frame's bar). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.dine-shots.config.ts topbar.shots.ts --trace off

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design/handoff/02a-dine/build-shots');

for (const lang of ['en', 'ur'] as const) {
  test(`TopBarOrder · 800x1280 · ${lang}`, async ({ page }) => {
    const demo = await startDine(TILES);
    try {
      await page.setViewportSize({ width: 800, height: 1280 });
      await signInOn(page, demo.tablet, lang, 'Bilal');
      await page.evaluate(() => (window.location.hash = '#/order/dine_in/seat-G5'));
      await expect(page.locator('.mi').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400);
      const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
      const [ctx, bind, live] = [await box('.top .tk-ctx'), await box('.top .tk-ctx .bind'), await box('.top .tk-live')];
      // inside the pill, both edges; the pill and the Live pill never overlap; the bar keeps its height
      expect(bind.x).toBeGreaterThanOrEqual(ctx.x);
      expect(bind.x + bind.width).toBeLessThanOrEqual(ctx.x + ctx.width + 0.5);
      const apart = lang === 'en' ? live.x - (ctx.x + ctx.width) : ctx.x - (live.x + live.width);
      expect(apart).toBeGreaterThan(0);
      expect(bind.y + bind.height).toBeLessThanOrEqual(ctx.y + ctx.height + 0.5);
      expect((await box('.top')).height).toBeLessThanOrEqual(84);
      await page.screenshot({ path: join(OUT, `TopBarOrder__800x1280__${lang}.png`), clip: { x: 0, y: 0, width: 800, height: 160 } });
    } finally {
      await demo.close();
    }
  });
}
