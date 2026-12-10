import { expect, test } from '@playwright/test';
import { DESK_STRINGS } from '../src/features/desk/strings.gen';
import { escapeRe, hub, LANGS, menuTile, shiftOpen, signInOn, signOut, takeawayTab, tr } from './02b-support';

for (const lang of LANGS) {
  test(`[02b §8/O17 as of 05 v1.0.60 QA7-2; CustomerDisplay] shows only the bill being paid, then Thank you, then idle (${lang})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'kiosk', 'the customer screen opener is kiosk only');
    await signInOn(page, hub().kiosk, lang, 'Owner');
    try {
      await page.evaluate(() => { window.location.hash = '#/shift'; });
      await expect(page.locator('main.b5-page :is(.b5-card, .b5-bh), [data-shift-state="open"], [data-shift-state="none"] .dk-pay').first()).toBeVisible(); // ⚠️ 05 v1.0.80 QA19-28: the open card
      await shiftOpen(page, lang);
      await takeawayTab(page);
      const [display] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('button', { name: tr(lang, 'cd.open') }).click(),
      ]);
      try {
        const requests: string[] = [];
        display.on('request', (request) => {
          if (['fetch', 'xhr'].includes(request.resourceType())) requests.push(request.url());
        });
        const screen = display.locator('.cd');
        const screenshot = async (state: string) => {
          const path = info.outputPath(`customer-display-${lang}-${state}.png`);
          await display.screenshot({ path });
          await info.attach(state, { path, contentType: 'image/png' });
        };
        await expect(screen.getByRole('heading', { name: 'Welcome · خوش آمدید' })).toBeVisible();
        await screenshot('idle');

        const name = page.locator('input[name="customer_name"]');
        const addContact = page.getByRole('button', { name: tr(lang, 'c.who_add') });
        await expect(name.or(addContact)).toBeVisible();
        if (await addContact.isVisible()) await addContact.click();
        await name.fill('Private Customer');
        await page.locator('input[name="phone"]').fill('03001234567');
        for (const item of ['Naan', 'Raita', 'Water', 'Cola', 'Kheer']) {
          await menuTile(page, item).click();
        }
        // QA7-2 (R7-2): the cart being built is never on the display — no lines, no ready time
        await page.waitForTimeout(500);
        await expect(screen.getByRole('heading', { name: 'Welcome · خوش آمدید' })).toBeVisible();
        await expect(screen.locator('.cd-row, .tk-readyby')).toHaveCount(0);
        await expect(screen).not.toContainText(/Private Customer|03001234567/);

        await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_pay'))}`) }).click();
        const panel = page.locator('.cart .tk-paypanel');
        // ⚠️ 05 v1.0.61 QA8-15 (R8-15): nothing until a method is picked; then the bill being paid: the method and its amount
        await page.waitForTimeout(500);
        await expect(screen.locator('[data-cd-pay]')).toHaveCount(0);
        // ⚠️ 05 v1.0.79 QA18-7: the panel names Cash in the screen's language ("کیش" on the Urdu counter)
        await panel.locator('.tk-modes').getByRole('button', { name: new RegExp(`^${DESK_STRINGS['pay.cash'][lang === 'ur' ? 1 : 0]}`) }).click();
        await expect(screen.locator('[data-cd-pay]')).toContainText('Cash', { timeout: 10_000 });
        await expect(screen.locator('.cd-u4-big')).toHaveText(/^Rs [1-9]/);
        const amount = (await screen.locator('.cd-u4-big').textContent())!;
        await screenshot('pay');
        await panel.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'p.exact'))}`) }).click();
        await panel.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'p.done'))}`) }).click();
        await expect(screen.locator('[data-cd-thanks]')).toContainText('Thank you');
        await expect(screen.locator('[data-cd-thanks]')).toContainText(amount);
        await expect(screen).not.toContainText(/Private Customer|03001234567/);
        await screenshot('paid');

        await panel.getByRole('button', { name: tr(lang, 'p.next') }).click();
        await expect(screen.getByRole('heading', { name: 'Welcome · خوش آمدید' })).toBeVisible();
        await display.reload();
        await expect(screen.getByRole('heading', { name: 'Welcome · خوش آمدید' })).toBeVisible();
        expect(requests).toEqual([]);
      } finally {
        await display.close();
      }
    } finally {
      await signOut(page, info, lang);
    }
  });
}
