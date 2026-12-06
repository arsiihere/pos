import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { EventDraft } from '@pos/events';
import { bootDineHub, floorOf, PEOPLE, type DineDevice, type DineHub } from '../02-dine-fixture';
import * as ui from '../helpers/dine-ui';

// ⚠️ dine-in QA round 2 fix lane (docs/reviews/02-dinein-qa2.md): build shots of the screens this lane changed that the
// other dine-shots files do not take — the order screen's "table changed" state and Held (02b v1.0.45 DN-B42, D2-5 /
// D2-25), the KDS early-Done confirm in place (03b v1.0.26 KQ2-3, D2-28) and the Pass's "What is ready?" sheet with a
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
    test(`OrderTableChanged + Held · ${size} · ${lang}`, async ({ browser }) => {
      g = await bootDineHub();
      // Bilal seats T5 on tablet 1 (English), then takes T5's order on tablet 2 in `lang`
      const driver = (await ui.screenOn(browser, g.baseURL, g.tablet1)).page;
      await signIn(driver, 'bilal');
      await ui.openTable(driver, 'T5', floorOf('T5'));
      await ui.seatOnly(driver);
      await driver.context().close();
      const page = await screenIn(browser, g, g.tablet2, lang, size);
      await signIn(page, 'bilal');
      await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T5'));
      await page.getByRole('button', { name: /^T5(,|$)/ }).filter({ visible: true }).first().click();
      await page.locator('section.tv[role="dialog"]').locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first().click();
      await expect(page).toHaveURL(/#\/order\/dine_in\//);
      for (const item of ['Chicken Tikka', 'Roghni Naan', 'Roghni Naan']) await page.locator(`.mi[aria-label="${item}"]`).click();
      // the guests leave (another device): T5's seating closes under the open order screen
      const seat = g.hub.deps.db.prepare(`SELECT seating_id AS s FROM seating_tables WHERE table_id = 'T5'`).get() as { s: string };
      const at = g.hub.clock.branchNow();
      const env = { stream_type: 'table', stream_id: 'T5', schema_version: 1, occurred_at: at, actor_id: 'S_BILAL', device_id: g.tablet1.device_id };
      g.hub.deps.writer.run((tx) =>
        tx.append([
          { ...env, event_type: 'TableLockReleased', payload: { table_id: 'T5', seating_id: seat.s, staff_id: 'S_BILAL', reason: 'force' } },
          { ...env, event_type: 'TableCleaned', payload: { seating_id: seat.s, table_ids: ['T5'], reason: 'left_without_order', by_staff_id: 'S_BILAL' } },
        ] as EventDraft[]),
      );
      // ⚠️ 02b v1.0.45 DN-B42: the slot names the table change, the message names T5, with a way back to the floor
      await expect(page.locator('.top .tk-ctx')).not.toBeEmpty({ timeout: 15_000 });
      await expect(page.getByText(/T5/).first()).toBeVisible();
      await page.waitForTimeout(1_500);
      await shot(page, `OrderTableChanged__${size}__${lang}`);
      await page.evaluate(() => (window.location.hash = '#/held'));
      await expect(page.locator('.top .tk-back').first()).toBeVisible({ timeout: 15_000 });
      await shot(page, `Held__${size}__${lang}`);
    });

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
