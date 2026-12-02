import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { apiSession, closeAll, LANGS, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.50 S2 (owner 2026-11-30, DESK simplify: one bill, one counter) on the real hub, two paired counters (the
// kiosk with the Owner, "Counter 2 e2e" with the Manager), per language: Counter 1 starts paying a pay-later token →
// Counter 2 sees it frozen with "Kiosk e2e (Owner) is taking payment"; Counter 2 takes it over after the confirm →
// Counter 1 freezes live ("Taken over by Manager …") with no keypad and no Paid; Counter 2 pays it and the hub closes
// it (and its hold). Kiosk viewport only (the counter).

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

async function openOnDesk(page: Page, token: string) {
  await toDesk(page);
  await expect(deskRow(page, token)).toBeVisible({ timeout: 15_000 });
  await deskRow(page, token).click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^#?${escapeRe(token)}$`), { timeout: 15_000 });
  await page.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
}

/** the words of a filled string without its slot values (the Urdu one isolates them) */
const words = (lang: Lang, key: Parameters<typeof tr>[1]) => tr(lang, key).split(/\{\w+\}/).map((x) => x.trim()).filter((x) => x.length > 1);

for (const lang of LANGS) {
  test(`[05 v1.0.50 S2] one bill, one counter: Counter 1 pays, Counter 2 frozen, takes it over, Counter 1 frozen live, Counter 2 is paid (${lang})`, async ({ browser, request }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
    const run = t1Run('bag', info, lang);
    const c1 = await screen(browser, info.project.use.viewport!);
    const c2 = await screen(browser, info.project.use.viewport!);
    const api = await apiSession(request, 'S_OWNER');
    try {
      const h = hub();
      await rushOff(c1.page);
      await signInOn(c1.page, h.kiosk, lang, 'Owner');
      await shiftOpen(c1.page, lang);
      await rushOff(c2.page);
      await signInOn(c2.page, h.kiosk2, lang, 'Manager', '0123');
      await shiftOpen(c2.page, lang);
      const { order_id, token } = await payLater(c1.page, lang, run.items.main.name);

      // Counter 1 starts paying (Cash)
      await openOnDesk(c1.page, token);
      const started = c1.page.waitForResponse((r) => r.url().endsWith('/commands/start-paying') && r.status() === 200);
      await c1.page.keyboard.press('/');
      await started;
      await expect(c1.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();

      // Counter 2: frozen, the banner names Counter 1 and its cashier, no pay panel
      await openOnDesk(c2.page, token);
      const banner = c2.page.locator('[data-hold="other"]');
      await expect(banner).toBeVisible({ timeout: 15_000 });
      await expect(banner).toContainText('Kiosk e2e');
      await expect(banner).toContainText('Owner');
      for (const w of words(lang, 'billing.desk.hold.taking')) await expect(banner).toContainText(w);
      await expect(c2.page.locator('.dk-bill[data-frozen]')).toBeVisible();
      await expect(c2.page.locator('.dk-pay .dk-method')).toHaveCount(0);
      await expect(c2.page.locator('.tk-notes')).toHaveCount(0);

      // "I'll take it" → the confirm → TakeOverBill
      await c2.page.locator('[data-take-over]').click();
      const dlg = c2.page.locator('[data-takeover-dlg]');
      await expect(dlg).toBeVisible();
      for (const w of words(lang, 'billing.desk.hold.confirm')) await expect(dlg).toContainText(w);
      const took = c2.page.waitForResponse((r) => r.url().endsWith('/commands/take-over-bill') && r.status() === 200);
      await c2.page.locator('[data-take-confirm]').click();
      await took;
      await expect(c2.page.locator('.dk-bill[data-frozen]')).toHaveCount(0, { timeout: 15_000 });

      // Counter 1 freezes live: taken over, no keypad, Paid off
      const taken = c1.page.locator('[data-hold="taken"]');
      await expect(taken).toBeVisible({ timeout: 15_000 });
      await expect(taken).toContainText('Manager');
      for (const w of words(lang, 'billing.desk.hold.taken')) await expect(taken).toContainText(w);
      await expect(c1.page.locator('.tk-notes')).toHaveCount(0);
      // ⚠️ 05 v1.0.55 QA5-31 (R5-31): no Paid button at all on the frozen counter
      await expect(c1.page.locator('.dk-paid')).toHaveCount(0);

      // Counter 2 takes the money; the hub's bill is closed
      await c2.page.waitForTimeout(700); // DU-14: the bill re-opens on the taker; keys wait 600 ms
      await c2.page.keyboard.press('/');
      await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
      await c2.page.locator('.tk-notes button').first().click(); // Exact
      await c2.page.keyboard.press('Enter');
      await expect(c2.page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
      await expect.poll(async () => (await api.query<{ state: string }>(`bill?order_id=${encodeURIComponent(order_id)}`)).state, { timeout: 15_000 }).toBe('closed');
      const bill = await api.query<{ hold: unknown }>(`bill?order_id=${encodeURIComponent(order_id)}`);
      expect(bill.hold).toBeNull();
      // (the `bill_taken_over` trail row: hub test bill-hold.int.test.ts — no e2e person holds view-audit-log)
    } finally {
      await api.close();
      await closeAll(info, lang, c1, c2);
    }
  });
}
