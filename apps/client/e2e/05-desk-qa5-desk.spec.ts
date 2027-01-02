import { scan } from './helpers/scan';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { deviceFor, escapeRe, menuTile, rushOff, sentToken, shiftOpen, signInOn, takeawayTab } from './02b-support';
import { apiSession, closeAll, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.55 (docs/reviews/05-desk-qa5.md; lead triage binding): QA round 5's desk MAJORs replayed on the real hub,
// the cashier kiosk with the Owner:
// - R5-8 (Family 2): a bill with a discount waiting for a manager starts no payment — the reason shows before any
//   amount is entered; "Part cash, part card" is off.
// - R5-11 (T9 "8HB100"): nothing moves under the finger — the card panel's keypad and code box keep their place when
//   its message shows and goes.
// - R5-41: scanner junk `]C1POSB<>&"';9x` into the card code → "Only letters and digits"; never an accepted C1POSB.
// - R5-12 / R5-47: two discounts asked → the strip goes up by exactly 2 (open manager requests only; the many open
//   kitchen alerts of the shared hub never count); no "#n" in its sheet (R5-18). R5-42's token name is pinned by the hub
//   test (fires-alerts-tick.int) and requests-qa5.test.tsx.

async function payLater(page: Page, lang: Lang, item: string): Promise<{ order_id: string; token: string }> {
  await takeawayTab(page);
  await menuTile(page, item).click();
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) }).click();
  const res = await sent;
  const order_id = (res.request().postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  // the token from the hub's answer (the "sent" card may still show the last one)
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
  await page.waitForTimeout(700);
}
async function desk(browser: import('@playwright/test').Browser, info: TestInfo, lang: Lang) {
  const cash = await screen(browser, info.project.use.viewport!);
  await rushOff(cash.page);
  await signInOn(cash.page, deviceFor(info), lang, 'Owner');
  await shiftOpen(cash.page, lang);
  return cash;
}

test('[05 v1.0.55 QA5-8 R5-8] Family 2: a discount waiting → no payment starts, the reason shows before any amount', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cash desk: the kiosk (a tablet shows no pay column until it pays at the table)');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const api = await apiSession(request, 'S_CASH', '999999');
  const cash = await desk(browser, info, lang);
  try {
    const page = cash.page;
    const { order_id, token } = await payLater(page, lang, run.items.main.name);
    // a discount asked by the Cashier (apply-discount requires approval: it waits for a manager)
    const asked = await api.command('ApplyDiscount', { bill_ref: { order_id }, kind: 'amount', value: 1_000, reason_code: 'regular_customer' });
    expect([200, 202]).toContain(asked.status);
    await openOnDesk(page, token);
    await expect(page.locator('.dk-pay')).toContainText('Can’t close yet: discount waiting for a manager', { timeout: 15_000 });
    for (const k of ['/', '*', '-']) await page.keyboard.press(k);
    await expect(page.locator('.tk-notes, .dk-ref, [data-mixed-amount]')).toHaveCount(0);
    const mixed = page.locator('.dk-pay button', { hasText: 'Part cash, part card' });
    await expect(mixed).toHaveAttribute('aria-disabled', 'true');
    await mixed.click({ force: true });
    await expect(page.locator('.tk-notes, .dk-pad')).toHaveCount(0);
  } finally {
    await api.close();
    await closeAll(info, lang, cash);
  }
});

test('[05 v1.0.55 QA5-11 R5-11, QA5-41 R5-41] T9: the keypad never moves when the message shows / goes; scanner junk → "Only letters and digits", never C1POSB', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cash desk: the kiosk (a tablet shows no pay column until it pays at the table)');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const cash = await desk(browser, info, lang);
  try {
    const page = cash.page;
    const { token } = await payLater(page, lang, run.items.main.name);
    await openOnDesk(page, token);
    await page.keyboard.press('*');
    await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
    const pad = page.locator('.dk-pay .dk-pad, .dk-pay .tk-pad').first();
    const code = page.locator('.dk-pay .dk-ref').first();
    const at = async () => [await pad.boundingBox(), await code.boundingBox()].map((b) => (b === null ? null : [Math.round(b.x), Math.round(b.y)]));
    const before = await at();
    // junk from a scanner: refused out loud, the box emptied, Paid waits — and the keypad stays where it was
    await scan(page, ']C1POSB<>&"\';9x');
    await expect(page.locator('.dk-pay [role=alert]')).toContainText('Only letters and digits');
    await expect(page.locator('[data-code]')).not.toHaveText('C1POSB');
    await expect(page.locator('[data-paid]')).toHaveAttribute('aria-disabled', 'true');
    expect(await at()).toEqual(before);
    let added = 0;
    page.on('request', (r) => r.url().endsWith('/commands/add-payment') && (added += 1));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    expect(added).toBe(0);
    // cleared → the message goes; the keypad still in place; a good code types in full
    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
    await expect(page.locator('.dk-pay [role=alert]')).toHaveCount(0);
    expect(await at()).toEqual(before);
    await page.keyboard.type('QA1234');
    await expect(page.locator('[data-code]')).toHaveText('QA1234');
  } finally {
    await closeAll(info, lang, cash);
  }
});

test('[05 v1.0.55 QA5-12 R5-12, R5-47] the strip counts open manager requests only (never a kitchen alert); no "#n" in its sheet', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cash desk: the kiosk (a tablet shows no pay column until it pays at the table)');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  // ⚠️ Changed by 01d v1.3.41 QA26-5: a request reaches a counter only for a person who may answer it — the Cashier's
  // discounts need R_MGR (fixture), so the desk is a Manager's (the Owner, not an approver here, no longer gets them)
  const cash = await screen(browser, info.project.use.viewport!);
  await rushOff(cash.page);
  await signInOn(cash.page, deviceFor(info), lang, 'Manager', '0123');
  await shiftOpen(cash.page, lang);
  try {
    const page = cash.page;
    const a = await payLater(page, lang, run.items.main.name);
    const b = await payLater(page, lang, run.items.main.name);
    // the strip before (the shared hub may hold other runs' open requests): its count of open manager requests
    await toDesk(page);
    const strip = page.locator('[data-strip]');
    await expect(strip).toBeVisible();
    await page.waitForTimeout(2_000);
    const countOf = async () => {
      const m = /(\d+) requests?/.exec((await strip.textContent()) ?? '');
      return m === null ? 0 : Number(m[1]);
    };
    const before = await countOf();
    // two discounts asked by the Cashier : 2 more manager requests open
    const usman = await apiSession(request, 'S_CASH', '999999');
    for (const o of [a, b]) {
      const r = await usman.command('ApplyDiscount', { bill_ref: { order_id: o.order_id }, kind: 'amount', value: 1_000, reason_code: 'regular_customer' });
      expect([200, 202], JSON.stringify(r.body)).toContain(r.status);
    }
    await usman.close();
    // exactly 2 more — the open kitchen alerts never count
    await expect.poll(countOf, { timeout: 20_000 }).toBe(before + 2);
    // the sheet still lists every open alert (kitchen ones too); tokens there read "Token n", never "#n"
    await strip.locator('button').click();
    const sheet = page.locator('[data-strip-sheet]');
    await expect(sheet).toBeVisible();
    await expect(sheet).not.toContainText(/#\d+/);
  } finally {
    await closeAll(info, lang, cash);
  }
});
