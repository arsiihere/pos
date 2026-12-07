import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { apiSession, closeAll, deviceFor, LANGS, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';
import { DESK_STRINGS, type DeskKey } from '../src/features/desk/strings.gen';

// 05 v1.0.43 DU-1 – DU-14 (owner 2026-11-29 DESK-UI), 02b v1.0.37 SH-1: the cash desk on the real hub (lane-05/desk-build's
// api, 05 v1.0.41). A takeaway sent "pay later" is paid at the desk — by keys (search, `/` cash, Exact, Enter) and by
// card (`*`, a 6-character approval code with a letter) — and the hub's bill is closed. Kiosk and landscape tablet runs
// (the counter), per language.

const ds = (lang: Lang, key: DeskKey) => DESK_STRINGS[key][lang === 'ur' ? 1 : 0];

/** a takeaway of one item sent "pay later": its order id and token */
async function payLater(page: Page, lang: Lang, item: string): Promise<{ order_id: string; token: string }> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const order_id = ((await sent).postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  return { order_id, token: await sentToken(page) };
}

async function toDesk(page: Page) {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
}

const deskRow = (page: Page, token: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^#?${escapeRe(token)}$`) }) });

for (const lang of LANGS) {
  test(`[05 v1.0.43 DU-2, DU-3, DU-9, DU-12, DU-14; 02b v1.0.37 SH-1] a pay-later token paid in cash at the desk by keys (${lang})`, async ({ browser, request }, info: TestInfo) => {
    t1RunsHere(info);
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    const api = await apiSession(request, 'S_OWNER');
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      const { order_id, token } = await payLater(page, lang, run.items.main.name);

      await toDesk(page);
      await expect(deskRow(page, token)).toBeVisible({ timeout: 15_000 });
      // a pay-later token not asked for yet is "still eating"; its check bill (DB-13 asked_at) puts it in Waiting to pay
      await deskRow(page, token).click();
      await page.locator('.dk-acts .tk-btn').nth(2).click();
      // ⚠️ 05 v1.0.65 QA10-1 (R10-1): the tap queues the check bill — the header says its print state ("Check bill printing
      // on <printer>"; "Check bill printed <time>" only on the printer's ack, which this hub's printer never gives)
      await expect(page.locator('[data-check-print]')).toBeVisible({ timeout: 15_000 });
      // SH-1: the Cash desk tab counts the bills waiting, shown on the other tabs
      await takeawayTab(page);
      await expect(page.locator('header.top nav.tabs-top a', { hasText: tr(lang, 'alerts.screen.cashier') }).locator('.tk-count')).toBeVisible({ timeout: 15_000 });
      await toDesk(page);
      // the rail's first read is in (the shared e2e hub holds many open bills) before the cashier types
      await expect(deskRow(page, token)).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press('Escape');
      // DU-3 / DU-14: digits type into search, Enter opens the top match
      for (const ch of token) await page.keyboard.press(ch);
      await expect(page.locator('[data-q]')).toHaveValue(token);
      await expect(deskRow(page, token)).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^#?${escapeRe(token)}$`));
      await page.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
      await page.keyboard.press('/');
      await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
      await page.locator('.tk-notes button').first().click(); // Exact
      await page.keyboard.press('Enter');
      // DU-12: the Paid screen, the receipt queued, the hub's bill closed
      await expect(page.locator('.dk-done__hero')).toContainText(ds(lang, 'pay.cash'), { timeout: 15_000 });
      await expect(deskRow(page, token)).toHaveCount(0);
      const bill = await api.query<{ state: string }>(`bill?order_id=${encodeURIComponent(order_id)}`);
      expect(bill.state).toBe('closed');
    } finally {
      await api.close();
      await closeAll(info, lang, cash);
    }
  });

  test(`[05 v1.0.43 DU-10; 05 v1.0.41 DB-3] a pay-later token paid by card with a 6-character code at the desk (${lang})`, async ({ browser, request }, info: TestInfo) => {
    t1RunsHere(info);
    const run = t1Run('bag', info, lang);
    const cash = await screen(browser, info.project.use.viewport!);
    const api = await apiSession(request, 'S_OWNER');
    try {
      const page = cash.page;
      await rushOff(page);
      await signInOn(page, deviceFor(info), lang, 'Owner');
      await shiftOpen(page, lang);
      const { order_id, token } = await payLater(page, lang, run.items.main.name);
      await toDesk(page);
      await deskRow(page, token).click();
      await page.waitForTimeout(700);
      await page.keyboard.press('*');
      // ⚠️ 05 v1.0.50 S1: Card → code → Paid (no "on the card machine" lane)
      await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
      await expect(page.locator('.dk-lane')).toHaveCount(0);
      // a 5-character code is refused on the screen (DB-3: exactly 6, A–Z 0–9)
      for (const ch of '48K29') await page.keyboard.press(ch);
      await expect(page.locator('.dk-ref--err')).toBeVisible();
      await expect(page.locator('[data-paid]')).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('1');
      await expect(page.locator('[data-code]')).toHaveText('48K291');
      await page.keyboard.press('Enter');
      await expect(page.locator('.dk-done__hero')).toContainText(ds(lang, 'pay.card'), { timeout: 15_000 });
      const bill = await api.query<{ state: string; splits: Array<{ payments: Array<{ mode_name: string; has_reference: boolean }> }> }>(`bill?order_id=${encodeURIComponent(order_id)}`);
      expect(bill.state).toBe('closed');
      expect(bill.splits.flatMap((s) => s.payments).some((p) => p.has_reference)).toBe(true);
    } finally {
      await api.close();
      await closeAll(info, lang, cash);
    }
  });
}
