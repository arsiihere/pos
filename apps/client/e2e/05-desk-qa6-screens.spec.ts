import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { t1Hub } from './hub-driver';
import { E2E_QR } from './t1-fixture';
import { apiSession, closeAll, managerPhone, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.58 (docs/reviews/05-desk-qa6.md; lead triage binding): QA round 6's desk MAJORs of the screens lane,
// replayed on the real hub with two paired counters (the kiosk with the Owner = Counter 1, "Counter 2 e2e" with the
// Manager) and the Manager's phone:
// - R6-7: Split (the button and the S key) on a bill with a discount waiting starts no hold — the other counter is not
//   frozen, the reason shows, no split sheet opens, no StartPaying is sent.
// - R6-12: removing someone else's payment — the dialog names the real method and payer; the request is in the
//   cashier's waiting list with its bill; the phone card shows the bill, the payer, the amount and the note.
// - R6-17: the My shift panel is live — "1 to verify · Rs n" goes to 0 when the payment is verified elsewhere, with no
//   reload.

async function payLater(page: Page, lang: Lang, item: string): Promise<{ order_id: string; token: string }> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const res = await sent;
  const order_id = (res.request().postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  const token = ((await res.json()) as { data?: { result?: { token?: number } } }).data?.result?.token;
  return { order_id, token: token === undefined ? await sentToken(page) : String(token) };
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
async function twoCounters(browser: import('@playwright/test').Browser, info: TestInfo, lang: Lang) {
  const c1 = await screen(browser, info.project.use.viewport!);
  const c2 = await screen(browser, info.project.use.viewport!);
  const h = hub();
  await rushOff(c1.page);
  await signInOn(c1.page, h.kiosk, lang, 'Owner');
  await shiftOpen(c1.page, lang);
  await rushOff(c2.page);
  await signInOn(c2.page, h.kiosk2, lang, 'Manager', '0123');
  await shiftOpen(c2.page, lang);
  return { c1, c2 };
}

test('[05 v1.0.58 QA6-7 R6-7] a discount waiting: Split (button and S) holds nothing — the other counter stays free, the reason shows, no split sheet', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const api = await apiSession(request, 'S_CASH', '999999');
  const { c1, c2 } = await twoCounters(browser, info, lang);
  try {
    const { order_id, token } = await payLater(c1.page, lang, run.items.main.name);
    const asked = await api.command('ApplyDiscount', { bill_ref: { order_id }, kind: 'amount', value: 1_000, reason_code: 'regular_customer' });
    expect([200, 202]).toContain(asked.status);
    await openOnDesk(c2.page, token);
    await openOnDesk(c1.page, token);
    let starts = 0;
    c1.page.on('request', (r) => r.url().endsWith('/commands/start-paying') && (starts += 1));
    // the S key, then the Split button
    await c1.page.keyboard.press('s');
    await c1.page.locator('.dk-acts button', { hasText: 'Split' }).click();
    await c1.page.waitForTimeout(2_500);
    expect(starts).toBe(0);
    await expect(c1.page.locator('[data-split-go]')).toHaveCount(0);
    // the reason, on the bill, before anything else
    await expect(c1.page.locator('.dk-pay')).toContainText('Can’t close yet: discount waiting for a manager');
    // the other counter is not frozen
    await expect(c2.page.locator('[data-hold]')).toHaveCount(0);
    const owner = await apiSession(request, 'S_OWNER');
    const bill = await owner.query<{ hold?: unknown }>(`bill?order_id=${encodeURIComponent(order_id)}`);
    await owner.close();
    expect(bill.hold ?? null).toBeNull();
  } finally {
    await api.close();
    await closeAll(info, lang, c1, c2);
  }
});

test('[05 v1.0.58 QA6-12 R6-12] removing someone else\'s payment: the real method and payer in the dialog, the request in the waiting list, the phone card with the bill, payer, amount and note', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'two counters + the phone: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const { c1, c2 } = await twoCounters(browser, info, lang);
  const phone = await screen(browser, { width: 390, height: 844 });
  try {
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    // Counter 2 (the Manager) takes Rs 10 cash as a part payment, then leaves the pay screen
    await openOnDesk(c2.page, token);
    await c2.page.locator('.dk-pay button', { hasText: 'Part cash, part card' }).click();
    await c2.page.keyboard.type('10');
    await c2.page.keyboard.press('Enter');
    await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await c2.page.locator('.tk-notes button').first().click();
    const added = c2.page.waitForResponse((r) => r.url().endsWith('/commands/add-payment') && r.status() === 200);
    await c2.page.keyboard.press('Enter');
    await added;
    await expect(c2.page.locator('.dk-method.is-sel[data-method="card"]')).toBeVisible({ timeout: 10_000 });
    await c2.page.keyboard.press('Escape');
    await expect(c2.page.locator('.dk-method.is-sel')).toHaveCount(0);

    // Counter 1 (the Owner): the Manager's cash payment → ask a manager
    await openOnDesk(c1.page, token);
    const row = c1.page.locator('[data-payment]').first();
    await expect(row).toContainText('Manager');
    await row.locator('button').click();
    const dlg = c1.page.locator('[role=dialog]');
    await expect(dlg).toContainText('Cash');
    await expect(dlg).toContainText('Manager');
    await expect(dlg).toContainText('Rs 10');
    await expect(dlg).not.toContainText(/card payment/i);
    await dlg.locator('[data-rm-reason="other"]').click();
    await dlg.locator('input').fill('Customer paid twice');
    const ask = c1.page.waitForResponse((r) => r.url().endsWith('/commands/remove-payment'));
    await dlg.locator('[data-rm-other-go]').click();
    expect((await ask).status()).toBe(200);
    // the cashier's waiting list names it with its bill
    const mine = c1.page.locator('[data-mine] .dk-mine__r', { hasText: 'Remove payment' });
    await expect(mine).toHaveCount(1, { timeout: 3_000 });
    await expect(mine).toContainText(`Token ${token}`);

    // the phone (the Manager): the card names the bill, the payer, the amount and the note
    await closeAll(info, lang, c2);
    await managerPhone(phone.page, lang);
    await phone.page.evaluate(() => (window.location.hash = '#/approve'));
    const card = phone.page.locator('.ph-card', { hasText: 'Remove payment' }).first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText(`Token ${token}`);
    await expect(card.locator('[data-payment-of]')).toContainText('Cash');
    await expect(card.locator('[data-payment-of]')).toContainText('Manager');
    await expect(card).toContainText('Rs 10');
    await expect(card).toContainText('Customer paid twice');
  } finally {
    await closeAll(info, lang, c1, c2, phone);
  }
});

test('[05 v1.0.58 QA6-17 R6-17] My shift is live: "1 to verify" goes to 0 when the wallet payment is verified elsewhere — no reload', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const applied = await t1Hub<{ outcome: string; problem: unknown }>({ kind: 'qrMode', on: true });
  expect(applied.outcome, JSON.stringify(applied.problem)).toBe('applied');
  const cash = await screen(browser, info.project.use.viewport!);
  // the Manager verifies (never one's own payment: 403 own_payment)
  const api = await apiSession(request, 'S_MGR', '0123');
  try {
    const page = cash.page;
    await rushOff(page);
    await signInOn(page, hub().kiosk, lang, 'Owner');
    await shiftOpen(page, lang);
    const { order_id, token } = await payLater(page, lang, run.items.main.name);
    await openOnDesk(page, token);
    // paid by the wallet (to verify)
    await page.keyboard.press('-');
    await expect(page.locator('.dk-method.is-sel[data-method="qr"]')).toBeVisible();
    await page.keyboard.type(`R6${Date.now() % 100000}`);
    const closed = page.waitForResponse((r) => r.url().endsWith('/commands/close-split') && r.status() === 200);
    await page.keyboard.press('Enter');
    await closed;
    // My shift
    await page.evaluate(() => (window.location.hash = '#/shift'));
    const verify = page.locator('[data-shift-state="open"]').getByText(/\d+ to verify/);
    await expect(verify).toBeVisible({ timeout: 15_000 });
    const before = Number(/(\d+) to verify/.exec((await verify.textContent()) ?? '')![1]);
    expect(before).toBeGreaterThanOrEqual(1);
    // verified on another device (the manager's To verify)
    const bill = await api.query<{ bill_id: string }>(`bill?order_id=${encodeURIComponent(order_id)}`);
    const list = await api.query<{ payments: Array<{ payment_id: string; bill_id: string }> }>('to-verify?state=all');
    const pay = list.payments.find((x) => x.bill_id === bill.bill_id);
    expect(pay, 'the wallet payment is listed to verify').toBeDefined();
    const v = await api.command('VerifyPayment', { payment_id: pay!.payment_id, outcome: 'verified' });
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    await expect(page.locator('[data-shift-state="open"]').getByText(`${before - 1} to verify`)).toBeVisible({ timeout: 5_000 });
  } finally {
    await api.close();
    await closeAll(info, lang, cash);
    await t1Hub({ kind: 'qrMode', on: false });
  }
});

test('[05 v1.0.58 QA6-21 R6-21] Esc leaves the pay screen and ends the hold — also pressed before the hub answered, and on a split\'s people', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const api = await apiSession(request, 'S_OWNER');
  const { c1, c2 } = await twoCounters(browser, info, lang);
  try {
    const { order_id, token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c2.page, token);
    await openOnDesk(c1.page, token);
    const other = c2.page.locator('[data-hold="other"]');
    // card, then Esc at once (before StartPaying's answer)
    for (const k of ['*', '/', '-']) {
      await c1.page.keyboard.press(k);
      await c1.page.keyboard.press('Escape');
      await expect(c1.page.locator('.dk-method.is-sel')).toHaveCount(0);
      await expect(other).toHaveCount(0, { timeout: 2_500 });
    }
    // Esc with the focus in the search box
    await c1.page.keyboard.press('*');
    await expect(other).toBeVisible({ timeout: 2_500 });
    await c1.page.locator('.dk-rail input').first().focus();
    await c1.page.keyboard.press('Escape');
    await expect(c1.page.locator('.dk-method.is-sel')).toHaveCount(0);
    await expect(other).toHaveCount(0, { timeout: 2_500 });
    // a split's people (no method picked): Esc ends the split's one hold
    const split = await api.command('SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 });
    expect(split.status, JSON.stringify(split.body)).toBe(200);
    await openOnDesk(c1.page, token);
    await c1.page.keyboard.press('/');
    await expect(other).toBeVisible({ timeout: 2_500 });
    await c1.page.locator('.tk-notes button').first().click();
    const closed = c1.page.waitForResponse((r) => r.url().endsWith('/commands/close-split') && r.status() === 200);
    await c1.page.keyboard.press('Enter');
    await closed;
    await c1.page.waitForTimeout(1_500);
    await expect(other).toBeVisible(); // QA5-6: one hold between the people
    await c1.page.keyboard.press('Escape');
    await expect(other).toHaveCount(0, { timeout: 2_500 });
  } finally {
    await api.close();
    await closeAll(info, lang, c1, c2);
  }
});

test('[05 v1.0.58 QA6-22 R6-22] a hold that idles out (the holder\'s tab asleep past 60 s) closes the pay panel on BOTH counters', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'two counters: the kiosk viewport');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c1 = await screen(browser, info.project.use.viewport!);
  const c2 = await screen(browser, info.project.use.viewport!);
  // Counter 2's page clock is ours: paused = a background tab whose timers the browser stopped (no heartbeat, no tick);
  // one jump forward = the tab waking up (each due timer fires once, as after a laptop lid)
  await c2.page.clock.install();
  try {
    const h = hub();
    await rushOff(c1.page);
    await signInOn(c1.page, h.kiosk, lang, 'Owner');
    await shiftOpen(c1.page, lang);
    await rushOff(c2.page);
    await signInOn(c2.page, h.kiosk2, lang, 'Manager', '0123');
    await shiftOpen(c2.page, lang);
    const { token } = await payLater(c1.page, lang, run.items.main.name);
    await openOnDesk(c1.page, token);
    await openOnDesk(c2.page, token);
    await c2.page.keyboard.press('/');
    await expect(c2.page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await expect(c1.page.locator('[data-hold="other"]')).toBeVisible({ timeout: 2_500 });
    await c2.page.clock.pauseAt((await c2.page.evaluate(() => Date.now())) + 1_000);
    // the hub drops the hold after 60 s with no heartbeat: Counter 1 is free again (no frozen banner, its methods)
    await expect(c1.page.locator('[data-hold]')).toHaveCount(0, { timeout: 85_000 });
    await expect(c1.page.locator('.dk-pay .dk-method').first()).toBeVisible();
    // Counter 2 wakes up: its pay panel closes at once and it takes no hold back (no heartbeat on a lost hold)
    let starts = 0;
    c2.page.on('request', (r) => r.url().endsWith('/commands/start-paying') && (starts += 1));
    await c2.page.clock.fastForward(70_000);
    await c2.page.clock.resume();
    await expect(c2.page.locator('.dk-method.is-sel')).toHaveCount(0, { timeout: 3_000 });
    await c2.page.waitForTimeout(2_000);
    expect(starts).toBe(0);
    await expect(c1.page.locator('[data-hold]')).toHaveCount(0);
  } finally {
    await closeAll(info, lang, c1, c2);
  }
});
