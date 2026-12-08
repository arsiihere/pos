import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { bootDineHub, floorOf, PEOPLE, type DineDevice, type DineHub } from '../02-dine-fixture';
import * as ui from '../helpers/dine-ui';

// ⚠️ dine-in QA round 2 fix lane (docs/reviews/02-dinein-qa2.md): build shots of the screens this lane changed that the
// other dine-shots files do not take — the KDS early-Done confirm in place (03b v1.0.26 KQ2-3, D2-28) and the Pass's "What is ready?" sheet with a
// kitchen line still cooking (KQ2-2, D2-4 / D1-13). Portrait 800×1280 and landscape 1280×800, English and Urdu, on the
// golden service's hub (02-dine-fixture.ts: real KDS and Pass devices). Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.dine-shots.config.ts --trace off qa2

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design/handoff/02a-dine/build-shots');
mkdirSync(OUT, { recursive: true });

const SIZES = { '800x1280': { width: 800, height: 1280 }, '1280x800': { width: 1280, height: 800 } } as const;
type Size = keyof typeof SIZES;
type Lang = 'en' | 'ur';

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

/** a paired screen in `lang` (dine-ui's screenOn is English only) */
async function screenIn(browser: Browser, g: DineHub, device: DineDevice, lang: Lang, size: Size, path = '/staff/'): Promise<Page> {
  const s = await ui.screenOn(browser, g.baseURL, device, { viewport: SIZES[size], path });
  if (lang === 'ur') await s.page.goto(`${g.baseURL}${path}?lang=ur`);
  return s.page;
}
async function signIn(page: Page, who: keyof typeof PEOPLE): Promise<void> {
  await ui.signIn(page, PEOPLE[who].name, PEOPLE[who].pin);
}

let g: DineHub | undefined;
test.afterEach(async () => {
  await g?.close();
  g = undefined;
});

for (const size of ['800x1280', '1280x800'] as const)
  for (const lang of ['en', 'ur'] as const) {
    test(`KdsDoneConfirm + PassReadySheet · ${size} · ${lang}`, async ({ browser }) => {
      g = await bootDineHub();
      const driver = (await ui.screenOn(browser, g.baseURL, g.tablet1)).page;
      await signIn(driver, 'bilal');
      await ui.openTable(driver, 'T6', floorOf('T6'));
      await ui.startRound(driver);
      await ui.addItem(driver, 'Chicken Tikka', 1);
      await ui.addItem(driver, 'Roghni Naan', 2);
      await ui.send(driver);
      // the BBQ screen in `lang`: Start, then Done at once → the confirm in the Done button itself (KQ2-3)
      const bbq = await screenIn(browser, g, g.kds.bbq, lang, size, '/kds/');
      const row = ui.kdsRow(bbq, 'T6', 'Chicken Tikka').first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await row.locator('.btn--start').click();
      await row.locator('.btn--done').click();
      await expect(row.locator('.btn--confirm')).toBeVisible();
      await shot(bbq, `KdsDoneConfirm__${size}__${lang}`);
      await row.locator('.btn--confirm').click();
      await expect(row.locator('.btn--undo')).toBeVisible();
      // the Pass in `lang`: the Tikka is done, the naan is not → "What is ready?" greys the naan (KQ2-2)
      const pass = await screenIn(browser, g, g.pass, lang, size);
      await signIn(pass, 'kashif');
      const card = ui.passCard(pass, 'T6');
      await expect(card).toBeVisible({ timeout: 15_000 });
      await card.locator('.btn--hand').first().click();
      await expect(pass.locator('.dlg[role="dialog"]')).toBeVisible();
      await shot(pass, `PassReadySheet__${size}__${lang}`);
    });
  }
