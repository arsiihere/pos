import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { withLiveClock } from './03b-support';
import { apiSession, closeAll, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.52 QA4-1 (R4-1, S2; docs/reviews/05-desk-qa4.md): the bill hold is visible on every counter LIVE. QA's
// steps on the real hub, two paired counters (the kiosk with the Owner = Counter 1, "Counter 2 e2e" with the Manager):
// Counter 2 already has the bill open (no reload), Counter 1 starts paying (Cash / Card / split) → Counter 2 frozen
// within 2 s; Counter 2 can't start a payment (its key does nothing; the hub refuses another device with 409
// BILL_HELD_ELSEWHERE); "I'll take it" → Counter 1 frozen live (⚠️ 05 v1.0.55 QA5-5: until the taker's hold ends —
// then un-frozen, never back on a ready-to-pay screen). ⚠️ 05 v1.0.76 QA17-1: no 60 s expiry — the hold lives while the
// holder's pay panel is open and connected (below).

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

const deskRow = (page: Page, token: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(token)}$`) }) });

async function openOnDesk(page: Page, token: string) {
  await toDesk(page);
  await expect(deskRow(page, token)).toBeVisible({ timeout: 15_000 });
  await deskRow(page, token).click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^(#|Token )?${escapeRe(token)}$`), { timeout: 15_000 });
  await page.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
}

/** a ready-to-pay screen: a picked method, the cash notes / keypad, or the split panel */
const payScreen = (page: Page) => page.locator('.dk-method.is-sel, .tk-notes, [data-split-go]');

type How = 'cash' | 'card' | 'split';
const KEY: Record<How, string> = { cash: '/', card: '*', split: 's' };

for (const how of ['cash', 'card', 'split'] as const) {
  test(`[05 v1.0.52 QA4-1 R4-1] the hold is live on the other counter (${how}): C2 open → C1 starts → C2 frozen ≤ 2 s; C2 can't start; take-over → C1 frozen live until the hold ends`, async ({ browser, request }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
    const lang: Lang = 'en';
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

      // Counter 2 has the bill open first (QA: "Counter 2 opens the same bill with the full payment screen")
      await openOnDesk(c2.page, token);
      await expect(c2.page.locator('[data-hold]')).toHaveCount(0);

      // Counter 1 starts paying
      await openOnDesk(c1.page, token);
      const started = c1.page.waitForResponse((r) => r.url().endsWith('/commands/start-paying') && r.status() === 200);
      await c1.page.keyboard.press(KEY[how]);
      await started;

      // Counter 2 freezes LIVE, within 2 s, naming Counter 1 and its cashier; no pay buttons usable
      const banner = c2.page.locator('[data-hold="other"]');
      await expect(banner).toBeVisible({ timeout: 2_000 });
      await expect(banner).toContainText('Kiosk e2e (Owner) is taking payment');
      await expect(c2.page.locator('.dk-bill[data-frozen]')).toBeVisible();
      await expect(c2.page.locator('.dk-pay .dk-method')).toHaveCount(0);

      // Counter 2 can't start a payment: its keys do nothing, and the hub refuses any other device
      for (const k of ['/', '*', 's']) await c2.page.keyboard.press(k);
      await c2.page.waitForTimeout(500);
      await expect(payScreen(c2.page)).toHaveCount(0);
      await expect(banner).toBeVisible();
      const ref = { order_id };
      const start = await api.command('StartPaying', { bill_ref: ref });
      expect(start.status).toBe(409);
      expect(start.body.error?.code).toBe('BILL_HELD_ELSEWHERE');
      expect(start.body.error?.details['staff_name']).toBe('Owner');

      // "I'll take it" (its confirm) moves the hold; Counter 1 freezes LIVE: "Taken over by …"
      await c2.page.locator('[data-take-over]').click();
      const took = c2.page.waitForResponse((r) => r.url().endsWith('/commands/take-over-bill') && r.status() === 200);
      await c2.page.locator('[data-take-confirm]').click();
      await took;
      await c2.page.waitForTimeout(700); // DU-14: the bill re-opens on the taker; keys wait 600 ms
      const taken = c1.page.locator('[data-hold="taken"]');
      await expect(taken).toBeVisible({ timeout: 2_000 });
      await expect(taken).toContainText("Don't take money for this bill.");
      await expect(payScreen(c1.page)).toHaveCount(0);

      // ⚠️ 05 v1.0.55 QA5-5 (R5-5; replaces "stays frozen"): the take-over state ends with the hold — Counter 2 starts
      // and cancels → Counter 1 is un-frozen within 2 s and is never put back on a ready-to-pay screen it had
      await c2.page.keyboard.press('/');
      await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
      const stopped = c2.page.waitForResponse((r) => r.url().endsWith('/commands/stop-paying'));
      await c2.page.keyboard.press('Escape');
      await stopped;
      await expect(taken).toHaveCount(0, { timeout: 2_000 });
      await expect(payScreen(c1.page)).toHaveCount(0);
    } finally {
      await api.close();
      await closeAll(info, lang, c1, c2);
    }
  });
}

/** a pay-later token, its number read from the hub's answer (two in a row: the toast may still show the first) */
async function payLaterToken(page: Page, lang: Lang, item: string): Promise<{ order_id: string; token: string }> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const res = await sent;
  const order_id = (res.request().postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  const token = ((await res.json()) as { data?: { result?: { token?: number } } }).data?.result?.token;
  return { order_id, token: token === undefined ? await sentToken(page) : String(token) };
}

// ⚠️ 05 v1.0.76 QA17-1 (MAJOR; replaces QA4-1's "60 s with no activity: the hold ends", the bug QA17 found): the
// tester's case — Counter 2 picks Cash and waits over a minute (a customer counting notes). Real time on both pages and
// the hub's clock at wall speed (withLiveClock): the hold stays, Counter 2's Cash pick stays, Counter 1 sees "taking
// payment" the whole time; Counter 1 pays another token → its done screen's Next bill never names the held bill and
// the jump never lands on it (QA16-6).
test('[05 v1.0.76 QA17-1 · was QA4-1 R4-1] Cash picked and untouched for 70 s (the tester\'s case): the hold stays on both counters; Counter 1\'s Next bill / jump never lands on it', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c1 = await screen(browser, info.project.use.viewport!);
  const c2 = await screen(browser, info.project.use.viewport!);
  try {
    const h = hub();
    await rushOff(c1.page);
    await signInOn(c1.page, h.kiosk, lang, 'Owner');
    await shiftOpen(c1.page, lang);
    await rushOff(c2.page);
    await signInOn(c2.page, h.kiosk2, lang, 'Manager', '0123');
    await shiftOpen(c2.page, lang);
    const held = await payLaterToken(c1.page, lang, run.items.main.name);
    const other = await payLaterToken(c1.page, lang, run.items.main.name);
    expect(other.token, 'two tokens').not.toBe(held.token);
    await openOnDesk(c2.page, held.token);
    await c2.page.keyboard.press('/');
    await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await openOnDesk(c1.page, held.token);
    const taking = c1.page.locator('[data-hold="other"]');
    await expect(taking).toContainText('is taking payment', { timeout: 5_000 });
    await withLiveClock(async () => {
      // nobody touches Counter 2 for 70 s (QA17: the hold was gone by about 1:10)
      for (let s = 0; s < 7; s += 1) {
        await c1.page.waitForTimeout(10_000);
        await expect(taking, `Counter 1 still sees "taking payment" (${(s + 1) * 10} s)`).toContainText('is taking payment');
      }
      await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]'), 'Counter 2\'s Cash pick is still there').toBeVisible();
      await expect(c2.page.locator('[data-still-paying]'), 'not asked before 3 min').toHaveCount(0);
      // Counter 1 pays the other token in cash, exact; the done screen and its jump skip the held bill
      await openOnDesk(c1.page, other.token);
      await c1.page.keyboard.press('/');
      await expect(c1.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
      await c1.page.locator('.tk-notes button').first().click(); // Exact
      await c1.page.keyboard.press('Enter');
      await expect(c1.page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
      const nextText = (await c1.page.locator('[data-next]').first().textContent({ timeout: 2_000 }).catch(() => null)) ?? '';
      expect(new RegExp(`(#|Token )${escapeRe(held.token)}(?!\\d)`).test(nextText), `Next bill never names the held bill: "${nextText}"`).toBe(false);
      // ⚠️ Changed by 05 v1.0.81 QA21-5: the e2e hub runs no print worker (global-setup starts none; only the golden hubs
      // do), so this receipt is never confirmed: after RECEIPT_CONFIRM_MS the done screen says "Not printed" and stays
      // (no jump on its own). The cashier moves on as at the counter — Enter (Next bill) — and the jump still skips the
      // held bill (QA16-6), which is this test's point
      await expect(c1.page.locator('.dk-done'), 'an unconfirmed receipt says Not printed (QA21-5)').toContainText(tr(lang, 'billing.desk.not_printed_chip'), { timeout: 15_000 });
      await c1.page.waitForTimeout(4_000);
      await expect(c1.page.locator('.dk-done__hero'), 'Not printed stays: no jump on its own (QA21-5)').toBeVisible();
      await c1.page.keyboard.press('Enter');
      await expect(c1.page.locator('.dk-done__hero')).toHaveCount(0, { timeout: 15_000 });
      const opened = (await c1.page.locator('.dk-bh .dk-id').count()) > 0 ? ((await c1.page.locator('.dk-bh .dk-id').first().textContent()) ?? '') : '';
      expect(new RegExp(`^(#|Token )?${escapeRe(held.token)}$`).test(opened.trim()), `the jump never opens the held bill (opened "${opened}")`).toBe(false);
      await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]'), 'still paying on Counter 2').toBeVisible();
    });
    await c2.page.keyboard.press('Escape');
  } finally {
    await closeAll(info, lang, c1, c2);
  }
});
