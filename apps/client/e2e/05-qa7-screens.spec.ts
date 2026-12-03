import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, signOut, takeawayTab } from './02b-support';
import { apiSession, closeAll, PIN_MANAGER, runId, screen, t1Run, t1RunsHere, tr, type Lang } from './t1-support';

// ⚠️ 05 v1.0.60 / 02b v1.0.41 (docs/reviews/05-desk-qa7.md; the lead rulings are binding): QA round 7's screens-lane
// findings, each replayed through the UI the way QA played it, on the real hub.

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
async function cashier(browser: import('@playwright/test').Browser, info: TestInfo, lang: Lang) {
  const c = await screen(browser, info.project.use.viewport!);
  await rushOff(c.page);
  await signInOn(c.page, hub().kiosk, lang, 'Owner');
  await shiftOpen(c.page, lang);
  return c;
}
/** the Manager answers a request on tablet 2 (a request is answered on another device, 01d DN-1) */
async function managerAnswers(request: APIRequestContext, alert_id: string, decision: 'approve' | 'reject' = 'approve', who: 'manager' | 'owner' = 'manager'): Promise<void> {
  const h = hub();
  const device = who === 'owner' ? h.device : h.device2;
  const staff_id = who === 'owner' ? 'S_OWNER' : 'S_MGR';
  const pin = who === 'owner' ? '1234' : PIN_MANAGER;
  const dev = { Authorization: `Bearer ${device.token}` };
  const login = await request.post(`${h.baseURL}/auth/pin`, { headers: dev, data: { staff_id, pin, takeover: true } });
  expect(login.status(), await login.text()).toBe(200);
  const headers = { ...dev, 'X-Session-Token': ((await login.json()) as { data: { session_token: string } }).data.session_token };
  try {
    const res = await request.post(`${h.baseURL}/commands/answer-request`, {
      headers,
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: runId('e2e-qa7-answer'), tenant_id: h.tenant_id, branch_id: h.branch_id, command_type: 'AnswerRequest', payload: { alert_id, decision, method: 'pin', pin }, occurred_at: Date.now(), actor_id: staff_id, device_id: device.device_id },
    });
    expect(res.status(), await res.text()).toBe(200);
  } finally {
    await request.post(`${h.baseURL}/auth/logout`, { headers, data: {} });
  }
}
const rs = (minor: number) => `Rs ${Math.round(minor / 100).toLocaleString('en-US')}`;

test('[05 v1.0.60 QA7-2 R7-2] the customer display shows only the bill being paid — Token 7 after LEB 118, a re-close after a return, a sign-out', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 240_000);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk and its customer display');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c = await cashier(browser, info, lang);
  const owner = await apiSession(request, 'S_OWNER');
  try {
    const page = c.page;
    // "LEB 118" (the first bill) and "Token 7" (the next one): two pay-later tokens, different totals
    const first = await payLater(page, lang, run.items.main.name);
    await menuTile(page, run.items.main.name).click();
    const second = await payLater(page, lang, run.items.main.name);
    const display = await c.context.newPage();
    await display.goto(`${hub().baseURL}/staff/#/customer-display`);
    const cd = display.locator('.cd');
    await expect(cd).toContainText('Welcome');

    // the first bill, cash: the display shows its total at cash, then "Thank you · Rs X", then idle
    await openOnDesk(page, first.token);
    await page.keyboard.press('/');
    const firstBill = await owner.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(`bill?order_id=${encodeURIComponent(first.order_id)}`);
    const firstCash = firstBill.totals_by_mode.find((t) => t.mode_id === 'cash')?.total_minor ?? firstBill.totals_by_mode[0]!.total_minor;
    await expect(display.locator('[data-cd-pay]')).toContainText('Cash', { timeout: 5_000 });
    await expect(display.locator('.cd-u4-big')).toHaveText(rs(firstCash));
    await expect(display.locator('.cd-row, .tk-readyby, .cd-sum')).toHaveCount(0);
    await page.locator('.tk-notes button').first().click();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done')).toBeVisible({ timeout: 10_000 });
    await expect(display.locator('[data-cd-thanks]')).toContainText('Thank you');
    await expect(display.locator('[data-cd-thanks]')).toContainText(rs(firstCash));
    await expect(display.locator('[data-cd-thanks]')).toHaveCount(0, { timeout: 8_000 });
    await expect(cd).toContainText('Welcome');

    // the next bill ("Token 7"): its own amount at once — never the previous bill's "Paid · Rs 1,255"
    await openOnDesk(page, second.token);
    await expect(cd).toContainText('Welcome');
    await page.keyboard.press('/');
    const secondBill = await owner.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(`bill?order_id=${encodeURIComponent(second.order_id)}`);
    const secondCash = secondBill.totals_by_mode.find((t) => t.mode_id === 'cash')!.total_minor;
    expect(secondCash).not.toBe(firstCash);
    await expect(display.locator('.cd-u4-big')).toHaveText(rs(secondCash), { timeout: 5_000 });
    await expect(cd).not.toContainText('Paid');
    // Esc: the hold ends → idle
    await page.keyboard.press('Escape');
    await expect(cd).toContainText('Welcome', { timeout: 5_000 });

    // a re-close (the T14 path): the first bill's return is refunded, the bill reopened, then closed again on the desk
    const paidFirst = await owner.query<{ bill_id: string; lines: Array<{ order_item_id: string; units: number }>; invoices?: Array<{ invoice_id: string }> }>(`bill?order_id=${encodeURIComponent(first.order_id)}`);
    const cashierApi = await apiSession(request, 'S_MGR', PIN_MANAGER);
    const reopen = await cashierApi.command('ReopenBill', { bill_id: paidFirst.bill_id, reason_code: 'wrong_item_billed' });
    const pending = (reopen.body.data?.result as { pending?: { alert_id: string } } | undefined)?.pending;
    await cashierApi.close();
    if (pending !== undefined) await managerAnswers(request, pending.alert_id, 'approve', 'owner');
    expect([200, 202]).toContain(reopen.status);
    await page.locator('.dk-rail input').first().fill(first.token);
    await page.locator('.dk-rail input').first().press('Enter');
    await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^(Token )?${escapeRe(first.token)}$`), { timeout: 10_000 });
    await page.waitForTimeout(700);
    await page.keyboard.press('/');
    if (await page.locator('.tk-notes button').first().isVisible()) await page.locator('.tk-notes button').first().click();
    await page.locator('.dk-pay [data-paid]:not([aria-disabled="true"])').click({ timeout: 10_000 });
    await expect(page.locator('.dk-done')).toBeVisible({ timeout: 10_000 });
    // never "Paid · Total Rs 0": the money the bill took, or idle
    await expect(display.locator('[data-cd-thanks]')).not.toContainText('Rs 0');
    await expect(cd).not.toContainText(/Rs 0\b/);

    // a sign-out while a method is picked: idle
    await openOnDesk(page, second.token);
    await page.keyboard.press('/');
    await expect(display.locator('.cd-u4-big')).toHaveText(rs(secondCash), { timeout: 5_000 });
    await signOut(page, info, lang);
    await expect(cd).toContainText('Welcome', { timeout: 5_000 });
  } finally {
    await owner.close();
    await closeAll(info, lang, c);
  }
});

test('[05 v1.0.60 QA7-6 R7-6] "AB-" typed in the card code keeps Card — "-", "/" and "*" are characters in the box, never method keys', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c = await cashier(browser, info, lang);
  try {
    const page = c.page;
    const { token } = await payLater(page, lang, run.items.main.name);
    await openOnDesk(page, token);
    await page.keyboard.press('*');
    await expect(page.locator('.dk-method.is-sel[data-method="card"]')).toBeVisible();
    for (const typed of ['AB-', 'AB/', 'AB*']) {
      await page.keyboard.type(typed, { delay: 150 });
      await page.waitForTimeout(300);
      // still on Card: no QR, no Cash
      await expect(page.locator('.dk-method.is-sel[data-method="card"]')).toBeVisible();
      await expect(page.locator('.dk-method.is-sel[data-method="qr"], .dk-method.is-sel[data-method="cash"]')).toHaveCount(0);
      await expect(page.locator('.dk-pay')).toContainText('Only letters and digits');
    }
    // the box still takes a real code after the refusal
    await page.keyboard.type('QA1234', { delay: 150 });
    await expect(page.locator('.dk-pay [data-code]')).toHaveText('QA1234');
    await expect(page.locator('.dk-method.is-sel[data-method="card"]')).toBeVisible();
  } finally {
    await closeAll(info, lang, c);
  }
});
