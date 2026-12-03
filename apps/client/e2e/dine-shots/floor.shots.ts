import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { signInOn, tr, type Lang } from '../02b-support';
import { EMPTY, FLOOR, RUSH, startDine, type DineDemo, type Scene } from './dine-demo';

// ⚠️ 02a-DINE lane U1a: the build shots of the Floor frames (INDEX.html "Floor · 11"), one file per frame, same names.

const OUT = join(__dirname, '../../../../docs/design/handoff/02a-dine/build-shots');
mkdirSync(OUT, { recursive: true });

const P = { width: 800, height: 1280 };
const L = { width: 1280, height: 800 };
const K = { width: 1920, height: 1080 };

interface Shot {
  name: string;
  scene: Scene;
  size: { width: number; height: number };
  lang: Lang;
  kiosk?: boolean;
  offline?: boolean;
  rush?: boolean;
}

const SHOTS: Shot[] = [
  { name: 'Floor__800x1280__en', scene: FLOOR, size: P, lang: 'en' },
  { name: 'Floor__1280x800__en', scene: FLOOR, size: L, lang: 'en' },
  { name: 'FloorRush__800x1280__en', scene: RUSH, size: P, lang: 'en', rush: true },
  { name: 'FloorRush__1280x800__en', scene: RUSH, size: L, lang: 'en', rush: true },
  { name: 'FloorEmpty__800x1280__en', scene: EMPTY, size: P, lang: 'en' },
  { name: 'FloorEmpty__1280x800__en', scene: EMPTY, size: L, lang: 'en' },
  { name: 'FloorOffline__800x1280__en', scene: FLOOR, size: P, lang: 'en', offline: true },
  { name: 'FloorOffline__1280x800__en', scene: FLOOR, size: L, lang: 'en', offline: true },
  { name: 'Floor__800x1280__ur', scene: FLOOR, size: P, lang: 'ur' },
  { name: 'Floor__1280x800__ur', scene: FLOOR, size: L, lang: 'ur' },
  { name: 'FloorKiosk__1920x1080__en', scene: FLOOR, size: K, lang: 'en', kiosk: true },
];

async function settle(page: Page): Promise<void> {
  await expect(page.locator('main.dn-floor')).toHaveAttribute('aria-busy', 'false');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

for (const shot of SHOTS) {
  test(shot.name, async ({ page }) => {
    let demo: DineDemo | null = await startDine(shot.scene);
    try {
      await page.setViewportSize(shot.size);
      await signInOn(page, shot.kiosk === true ? demo.kiosk : demo.tablet, shot.lang, shot.kiosk === true ? 'Sana' : 'Bilal');
      if (shot.kiosk === true) await page.evaluate(() => (window.location.hash = '#/tables'));
      await settle(page);
      // the floor frames show Mine (the build opens on Everyone; see the report)
      if (shot.rush !== true && shot.kiosk !== true) await page.getByRole('button', { name: tr(shot.lang, 'dn.f.mine'), exact: true }).first().click();
      if (shot.rush === true) {
        // the frame: Everyone, dense tiles
        await page.locator('.dn-icb[aria-pressed]').click();
      }
      if (shot.offline === true) {
        await demo.close();
        demo = null;
        await expect(page.locator('.dn-banner')).toBeVisible({ timeout: 30_000 });
      }
      await settle(page);
      await page.screenshot({ path: join(OUT, `${shot.name}.png`) });
    } finally {
      await demo?.close();
    }
  });
}
