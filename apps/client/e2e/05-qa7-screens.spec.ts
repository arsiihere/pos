import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { deviceFor, escapeRe, hub, menuTile, rushOff, sentToken, shiftOpen, signInOn, signOut, takeawayTab } from './02b-support';
import { clearStation } from './ipc';
import { qa7Table, t1Station } from './t1-fixture';
import { apiSession, closeAll, managerPhone, PIN_MANAGER, runId, screen, t1Hub, t1Run, t1RunsHere, tr, type ApiSession, type Lang } from './t1-support';

// ⚠️ 05 v1.0.60 / 02b v1.0.41 (docs/reviews/05-desk-qa7.md; the lead rulings are binding): QA round 7's screens-lane
// findings, each replayed through the UI the way QA played it, on the real hub.

// These replays order the run's items on the shared `bag` station and leave some uncooked: the T1 journeys that follow
// in the shard time pickups on that same station (CI: "[T1 #7]" read a promise 13 min past its pickup). Each replay
// leaves the station as it found it: every live line on it cooked (as 05-desk-qa5-leftovers).
test.afterEach(async ({ request }, info) => {
  void request; // Playwright needs a destructured fixture first
  if (!['kiosk', 'tablet-landscape'].includes(info.project.name)) return;
  for (const lang of ['en', 'ur'] as const) await clearStation(t1Station(t1Run('bag', info, lang).key));
});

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
/** QA7-2 diagnostics (no CI repro in 90 local runs): when the token's row is not found, the job log says what the customer
 *  display showed, what the hub holds for that bill and token, and how long since the sign-in. No behaviour change. */
type RowWhy = { display: Page; owner: ApiSession; order_id: string; signedInAt: number };
async function openOnDesk(page: Page, token: string, why?: RowWhy) {
  await toDesk(page);
  try {
    await expect(deskRow(page, token)).toBeVisible({ timeout: 15_000 });
  } catch (e) {
    if (why !== undefined) {
      const safe = async (f: () => Promise<unknown>) => f().then((v) => JSON.stringify(v), (x: unknown) => `(read failed: ${String(x)})`);
      // eslint-disable-next-line no-restricted-syntax -- diagnostics only: wall time since the sign-in, never asserted
      const sinceMs = Date.now() - why.signedInAt;
      console.log(
        [
          `[QA7-2 diag] no desk row for token ${token} (order ${why.order_id}), ${sinceMs} ms since sign-in`,
          `  customer display: ${await safe(() => why.display.locator('.cd').innerText({ timeout: 2_000 }))}`,
          `  desk rows: ${await safe(() => page.locator('.dk-row .dk-id').allInnerTexts())}`,
          `  hub bill: ${await safe(() => why.owner.query(`bill?order_id=${encodeURIComponent(why.order_id)}`))}`,
          `  hub open bills: ${await safe(() => why.owner.query('open-bills'))}`,
        ].join('\n'),
      );
    }
    throw e;
  }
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
  // eslint-disable-next-line no-restricted-syntax -- QA7-2 diagnostics only: wall time of the sign-in, never asserted
  const signedInAt = Date.now();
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
    await openOnDesk(page, first.token, { display, owner, order_id: first.order_id, signedInAt });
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
    await openOnDesk(page, second.token, { display, owner, order_id: second.order_id, signedInAt });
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

    // a sign-out while a method is picked: idle (the rail search still holds the first token: cleared first)
    await page.locator('.dk-rail input').first().fill('');
    await page.locator('.dk-rail input').first().press('Escape');
    await openOnDesk(page, second.token, { display, owner, order_id: second.order_id, signedInAt });
    await page.keyboard.press('/');
    await expect(display.locator('.cd-u4-big')).toHaveText(rs(secondCash), { timeout: 5_000 });
    await signOut(page, info, lang);
    await expect(cd).toContainText('Welcome', { timeout: 5_000 });
  } finally {
    await owner.close();
    await closeAll(info, lang, c);
  }
});

test('[05 v1.0.60 QA7-6 R7-6; 05 v1.0.61 QA8-7 R8-12] "AB-" typed in the card code keeps Card and what was typed — "-", "/" and "*" are characters in the box, never method keys', async ({ browser }, info: TestInfo) => {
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
    // ⚠️ 05 v1.0.61 QA8-7 (R8-12): a refused character never wipes what was typed — the letters stay
    await expect(page.locator('.dk-pay [data-code]')).toHaveText('ABABAB');
    for (let i = 0; i < 6; i += 1) await page.keyboard.press('Backspace');
    // the box still takes a real code after the refusal
    await page.keyboard.type('QA1234', { delay: 150 });
    await expect(page.locator('.dk-pay [data-code]')).toHaveText('QA1234');
    await expect(page.locator('.dk-method.is-sel[data-method="card"]')).toBeVisible();
  } finally {
    await closeAll(info, lang, c);
  }
});

// ⚠️ 02b v1.0.41 QA7-6b (lead ruling on R7-6: it wins everywhere, supersedes QR3-4): "/" in the takeaway phone field
test('[02b v1.0.41 QA7-6b R7-6] "0300/123" typed in the takeaway phone field stays in the field — the item search does not open', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
  const lang: Lang = 'en';
  const c = await cashier(browser, info, lang);
  try {
    const page = c.page;
    await takeawayTab(page);
    const phone = page.locator('.cust input[name="phone"]');
    const who = page.locator('.cart .cust--compact').getByRole('button', { name: tr(lang, 'c.who_add') });
    await expect(async () => {
      if ((await phone.count()) === 0) await who.click({ timeout: 1_000 });
      await phone.click({ timeout: 1_000 });
      await expect(phone).toBeFocused({ timeout: 1_000 });
    }).toPass();
    await page.keyboard.type('0300/123', { delay: 80 });
    await expect(phone).toBeFocused();
    await expect(phone).toHaveValue('0300/123');
    const search = page.locator('.menu input[type="search"]');
    await expect(search).not.toBeFocused();
    await expect(search).toHaveValue('');
    await expect(page.locator('.tk-sugg')).toHaveCount(0);
    await phone.fill('');
  } finally {
    await closeAll(info, lang, c);
  }
});

// ---- R7-7 / R7-13 (02b v1.0.41): the tablet's table panel and refused-round notices (QA: T2 and T11 on Tablet 1)

/** a seated table with its first round, sent by the hub API */
async function seatedWithRound(api: ApiSession, table: string, item_id: string): Promise<{ seating_id: string; first: string }> {
  const seating_id = runId('SEAT-QA7');
  await t1Hub({ kind: 'seat', table_id: table, seating_id, holder: 'S_OWNER' });
  const first = runId('QA7-R1');
  const placed = await api.command('SubmitOrder', { order_id: first, order_type: 'dine_in', table_id: table, seating_id, lines: [{ order_item_id: `${first}-M`, item_id, quantity: 3 }] });
  expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
  return { seating_id, first };
}
/** the desk pays the seating's open bill in cash and closes it */
async function deskPays(api: ApiSession, seating_id: string): Promise<string> {
  await api.command('OpenShift', { float_minor: 0, as_drawer: false });
  const bill = await api.query<{ splits: Array<{ balance_minor: number; dues?: { cash_due_minor: number } }> }>(`bill?seating_id=${seating_id}`);
  const due = bill.splits[0]!.balance_minor;
  const paid = await api.command('AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: bill.splits[0]!.dues?.cash_due_minor ?? due, tendered_minor: due });
  expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
  const bill_id = (paid.body.data!.result as { bill_id: string }).bill_id;
  const closed = await api.command('CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due });
  expect(closed.status, JSON.stringify(closed.body.error)).toBe(200);
  return bill_id;
}
const openBillsOf = async (api: ApiSession, seating_id: string) => (await api.query<{ bills: Array<{ seating_id: string | null }> }>('open-bills')).bills.filter((b) => b.seating_id === seating_id);
async function tablet(browser: import('@playwright/test').Browser, info: TestInfo, sockets?: Array<{ close(o: { code: number }): Promise<void> }>) {
  const tab = await screen(browser, info.project.use.viewport!);
  // the live socket through Playwright, so a test can drop it (setOffline alone keeps an open socket)
  if (sockets !== undefined)
    await tab.page.routeWebSocket(/\/ws$/, (ws) => {
      ws.connectToServer();
      sockets.push(ws);
    });
  await rushOff(tab.page);
  await signInOn(tab.page, deviceFor(info), 'en', 'Owner');
  return tab;
}
const go = (page: Page, hash: string) => page.evaluate((h) => (window.location.hash = h), hash);

test('[02b v1.0.41 QA7-7 R7-7] after a paid bill and "Start a new bill", the tablet\'s table panel shows only the new bill\'s orders and its total', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 200_000);
  const run = t1Run('bag', info, 'en');
  const table = qa7Table(info.project.name, 'paid');
  const tab = await tablet(browser, info);
  const api = await apiSession(request, 'S_OWNER');
  let seating: string | null = null;
  try {
    const { seating_id } = await seatedWithRound(api, table, run.items.main.item_id);
    seating = seating_id;
    // Owais starts round 2 on the tablet; the desk pays T2 meanwhile (QAS000017)
    await go(tab.page, `#/order/dine_in/${seating_id}`);
    await expect(tab.page.locator('.order').first()).toBeVisible({ timeout: 15_000 });
    await menuTile(tab.page, run.items.main.name).click();
    await deskPays(api, seating_id);
    const refused = tab.page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
    await tab.page.getByRole('button', { name: /^Send/ }).first().click();
    expect((await refused).status()).toBe(409);
    const again = tab.page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
    await tab.page.locator('[data-held-paid]').getByRole('button', { name: 'Start a new bill' }).click();
    expect((await again).status()).toBe(200);
    await expect.poll(async () => (await openBillsOf(api, seating_id)).length).toBe(1);
    const fresh = await api.query<{ summary: { total_minor: number } }>(`bill?seating_id=${seating_id}`);

    // the table panel: 1 order (the new bill's), its total — never the paid bill's round beside it ("2 orders · Rs 4,280")
    await go(tab.page, `#/tables/${encodeURIComponent(table)}?seating_id=${encodeURIComponent(seating_id)}`);
    const sec = tab.page.locator('.tv__sec').filter({ hasText: 'Orders' }).first();
    await expect(sec).toContainText('1 order', { timeout: 15_000 });
    await expect(sec).not.toContainText('2 orders');
    // ⚠️ 02a v1.1.15 DN-22: the U3 sheet shows the seating's total as "Bill so far" under the rounds (frames Sheet*)
    await expect(tab.page.locator('section.tv[role="dialog"] [data-bill-so-far]')).toContainText(rs(fresh.summary.total_minor));
  } finally {
    if (seating !== null && (await openBillsOf(api, seating).catch(() => [])).length > 0) await deskPays(api, seating).catch(() => undefined);
    await api.close();
    await closeAll(info, 'en', tab);
  }
});

test('[02b v1.0.41 QA7-13 R7-13] a round refused offline shows its notice while its bill is the table\'s last; once a new bill starts it is gone — it never shows a paid notice for a table with money due', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 200_000);
  const run = t1Run('bag', info, 'en');
  const table = qa7Table(info.project.name, 'stale');
  const sockets: Array<{ close(o: { code: number }): Promise<void> }> = [];
  const tab = await tablet(browser, info, sockets);
  const api = await apiSession(request, 'S_OWNER');
  let seating: string | null = null;
  try {
    const { seating_id } = await seatedWithRound(api, table, run.items.main.item_id);
    seating = seating_id;
    await go(tab.page, `#/order/dine_in/${seating_id}`);
    await expect(tab.page.locator('.order').first()).toBeVisible({ timeout: 15_000 });
    // the tablet loses the network, Owais sends round 2 (queued); the desk pays T11 meanwhile
    await tab.context.setOffline(true);
    for (const ws of sockets) await ws.close({ code: 1006 });
    await menuTile(tab.page, run.items.main.name).click();
    await tab.page.getByRole('button', { name: /^Send/ }).first().click();
    await expect(tab.page.getByText('It will send when the hub is back.')).toBeVisible();
    await deskPays(api, seating_id);
    // back to the floor (not that table's order screen) and online: the hub refuses the queued round
    await go(tab.page, '#/tables');
    await tab.context.setOffline(false);
    const notice = tab.page.locator('[data-queued-paid]');
    await expect(notice).toContainText(table, { timeout: 30_000 });
    // ⚠️ 02b v1.0.55 DN-B68 (QA19-33, owner copy): "<table>'s bill was paid before this round reached the kitchen · … not sent"
    await expect(notice).toContainText(`${table}'s bill was paid before this round reached the kitchen`);

    // the table gets a new bill elsewhere (the desk / another waiter): money is due again — the notice is gone
    const other = runId('QA7-R3');
    const placed = await api.command('SubmitOrder', { order_id: other, order_type: 'dine_in', table_id: table, seating_id, lines: [{ order_item_id: `${other}-M`, item_id: run.items.main.item_id, quantity: 1 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    await expect(notice).toHaveCount(0, { timeout: 15_000 });
    // a reload (the sign-in QA saw it at) brings no stale notice back. The refused round is still in the queue log; the
    // signed-in shell reads its seating again and decides on that answer (QueuedPaidNotice) — the check waits for that
    // read, then one paint, never a fixed time (lane-05 flaky-01: the old `.catch` on the sign-in hid a sign-in that
    // never landed — the test then waited out its 200 s with no error — and a fixed 3 s wait could check before the read)
    await tab.page.reload();
    const reread = tab.page.waitForResponse((r) => r.url().includes(`/queries/seating-orders?seating_id=${encodeURIComponent(seating_id)}`) && r.ok(), { timeout: 15_000 });
    await signInOn(tab.page, deviceFor(info), 'en', 'Owner');
    await go(tab.page, '#/tables');
    await reread;
    await tab.page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await expect(tab.page.locator('[data-queued-paid]')).toHaveCount(0);
  } finally {
    if (seating !== null && (await openBillsOf(api, seating).catch(() => [])).length > 0) await deskPays(api, seating).catch(() => undefined);
    await api.close();
    await closeAll(info, 'en', tab);
  }
});

test('[02b v1.0.41 QA7-9 R7-9] the takeaway screen picks up "Start day" live — no reload', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the takeaway counter (kiosk)');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c = await cashier(browser, info, lang);
  try {
    const page = c.page;
    // the hub says the day is not open (QA: Day 1 closed, Day 2 not started) — eta-preview answers 409 until Start day
    let dayOpen = false;
    await page.route('**/queries/eta-preview?**', async (route) => {
      if (dayOpen) return route.continue();
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'BUSINESS_DAY_NOT_OPEN', message: 'BUSINESS_DAY_NOT_OPEN', details: {} } }) });
    });
    // Start day: the hub answers yes (the shared hub's day is open already — so no BusinessDayOpened frame comes)
    await page.route('**/commands/open-business-day', async (route) => {
      dayOpen = true;
      await route.continue();
    });
    await takeawayTab(page);
    await menuTile(page, run.items.main.name).click();
    const block = page.getByText("The day hasn't started");
    await expect(block).toBeVisible({ timeout: 10_000 });
    const loads: string[] = [];
    page.on('framenavigated', (f) => f === page.mainFrame() && loads.push(f.url()));
    await page.getByRole('button', { name: 'Start day' }).first().click();
    // live: the block goes, Send comes back — no reload, no second tap
    await expect(block).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_later'))}`) })).toBeVisible();
    expect(loads).toEqual([]);
  } finally {
    await closeAll(info, lang, c);
  }
});

// ---- R7-15 / R7-16 (GUARD): nothing moves under the finger on the pay panel; no message covers it

/** the page boxes of the pay panel's targets and rows (what must never move or be covered) */
async function payBoxes(page: Page): Promise<Record<string, [number, number, number, number]>> {
  return page.evaluate(() => {
    const out: Record<string, [number, number, number, number]> = {};
    const add = (name: string, sel: string) =>
      document.querySelectorAll(sel).forEach((e, i) => {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) out[`${name}#${i}`] = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
      });
    add('pay panel', '.dk-pay');
    add('method', '.dk-pay .dk-method');
    add('paid', '.dk-pay [data-paid]');
    add('code', '.dk-pay [data-code]');
    add('person', '.dk-pay [data-person], .dk-pay .dk-person, .dk-pay .dk-split-row');
    add('bill act', '.dk-acts button');
    return out;
  });
}
const shifted = (a: Record<string, number[]>, b: Record<string, number[]>) =>
  Object.keys(a)
    .filter((k) => b[k] !== undefined && (Math.abs(a[k]![0]! - b[k]![0]!) > 1 || Math.abs(a[k]![1]! - b[k]![1]!) > 1))
    .map((k) => `${k} ${a[k]!.slice(0, 2).join(',')} → ${b[k]!.slice(0, 2).join(',')}`);
/** what is drawn over the centre of each target (a toast or banner covering it) */
async function covered(page: Page, sel: string): Promise<string[]> {
  return page.evaluate((s) => {
    const bad: string[] = [];
    document.querySelectorAll(s).forEach((e, i) => {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(r.height / 2, 12));
      if (top !== null && top !== e && !e.contains(top)) bad.push(`${s}#${i} under ${top.className || top.tagName}`);
    });
    return bad;
  }, sel);
}

for (const size of [{ width: 1456, height: 816 }, { width: 1920, height: 1080 }]) {
  test(`[05 v1.0.60 QA7-15 QA7-16 R7-15 R7-16 GUARD] at ${size.width}: on a 2-person split by card, the offline banner and "Only letters and digits" move nothing and cover nothing`, async ({ browser, request }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the cashier kiosk');
    const lang: Lang = 'en';
    const run = t1Run('bag', info, lang);
    const c = await screen(browser, size);
    const sockets: Array<{ close(o: { code: number }): Promise<void> }> = [];
    await c.page.routeWebSocket(/\/ws$/, (ws) => {
      ws.connectToServer();
      sockets.push(ws);
    });
    const owner = await apiSession(request, 'S_OWNER');
    try {
      const page = c.page;
      await rushOff(page);
      await signInOn(page, hub().kiosk, lang, 'Owner');
      await shiftOpen(page, lang);
      const { order_id, token } = await payLater(page, lang, run.items.main.name);
      // T11: split in two (QA: Person 1 / Person 2), then Card
      const split = await owner.command('SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 });
      expect(split.status, JSON.stringify(split.body.error)).toBe(200);
      await openOnDesk(page, token);
      await page.keyboard.press('*');
      await expect(page.locator('.dk-method.is-sel[data-method="card"]')).toBeVisible();
      await page.waitForTimeout(1_500);
      const bad: string[] = [];
      const before = await payBoxes(page);
      // R7-16: a refused key — the message has its own place; it covers no row of the panel
      await page.keyboard.type('AB-', { delay: 150 });
      await expect(page.locator('.dk-pay')).toContainText('Only letters and digits');
      expect(await page.locator('.dk-pay [data-person]').count()).toBe(2);
      bad.push(...shifted(before, await payBoxes(page)).map((x) => `refused key: ${x}`));
      bad.push(...(await covered(page, '.dk-pay .dk-method, .dk-pay [data-paid], .dk-pay [data-code], .dk-pay [data-person]')).map((x) => `refused key: ${x}`));
      // R7-16: a shell toast (the one-at-a-time bus, 02a-T01) stands over the bill column, never over the pay panel
      await page.evaluate(() => {
        const t = document.createElement('div');
        t.className = 'toast toast--warn';
        t.id = 'qa7-toast';
        t.textContent = 'Only letters and digits';
        document.querySelector('.pu')!.appendChild(t);
      });
      bad.push(...(await covered(page, '.dk-pay .dk-method, .dk-pay [data-paid], .dk-pay [data-code], .dk-pay [data-person], .dk-pay [data-msgslot]')).map((x) => `shell toast: ${x}`));
      const pay = (await page.locator('.dk-pay').boundingBox())!;
      const tb = (await page.locator('#qa7-toast').boundingBox())!;
      if (tb.x + tb.width > pay.x) bad.push(`shell toast reaches into the pay column (${Math.round(tb.x + tb.width)} > ${Math.round(pay.x)})`);
      await page.evaluate(() => document.getElementById('qa7-toast')?.remove());
      await page.keyboard.type('QA12', { delay: 150 });
      // R7-15: the hub goes offline and comes back with the card panel up
      const mid = await payBoxes(page);
      await c.context.setOffline(true);
      for (const ws of sockets) await ws.close({ code: 1006 });
      await expect(page.locator('.dk-root .tk-banner--danger').first()).toBeVisible({ timeout: 40_000 });
      await page.waitForTimeout(500);
      bad.push(...shifted(mid, await payBoxes(page)).map((x) => `offline: ${x}`));
      bad.push(...(await covered(page, '.dk-pay .dk-method, .dk-acts button')).map((x) => `offline: ${x}`));
      await c.context.setOffline(false);
      await page.waitForTimeout(8_000);
      bad.push(...shifted(mid, await payBoxes(page)).map((x) => `back online: ${x}`));
      expect(bad).toEqual([]);
    } finally {
      await c.context.setOffline(false);
      await owner.close();
      await closeAll(info, lang, c);
    }
  });
}

// ---- R7-15 (tablet) / R7-20: the table panel never moves under the finger. ⚠️ 02a v1.1.15 DN-22 / §3.13 DN-19c: the
// buttons are the four fixed slots; "Ask for bill" is one tap with a 5 s Undo toast (QA7-20's confirm superseded)

/** the page boxes of the table panel's buttons and its orders section */
async function sheetBoxes(page: Page): Promise<Record<string, [number, number, number, number]>> {
  return page.evaluate(() => {
    const out: Record<string, [number, number, number, number]> = {};
    const add = (name: string, sel: string) =>
      document.querySelectorAll(sel).forEach((e, i) => {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) out[`${name}#${i}`] = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
      });
    add('main', '.tv__main button');
    add('act', '.dn-slots > .dn-slot');
    add('orders', '.tv__b');
    return out;
  });
}

test('[02b v1.0.41 QA7-15 R7-15; 02a v1.1.15 DN-22, DN-19c] Tablet 1: the table panel keeps its four slots in place when the network goes and comes back; "Ask for bill" is one tap with Undo and moves nothing', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 200_000);
  const run = t1Run('bag', info, 'en');
  const table = qa7Table(info.project.name, 'sheet');
  const sockets: Array<{ close(o: { code: number }): Promise<void> }> = [];
  const tab = await tablet(browser, info, sockets);
  const api = await apiSession(request, 'S_OWNER');
  let seating: string | null = null;
  try {
    const { seating_id } = await seatedWithRound(api, table, run.items.main.item_id);
    seating = seating_id;
    await go(tab.page, `#/tables/${encodeURIComponent(table)}?seating_id=${encodeURIComponent(seating_id)}`);
    const acts = tab.page.locator('.dn-slots');
    await expect(acts.locator('button[data-slot="bill"]')).toBeVisible({ timeout: 15_000 });
    await expect(tab.page.locator('.tv__sec').filter({ hasText: 'Orders' }).first()).toContainText('1 order', { timeout: 15_000 });
    await tab.page.waitForTimeout(1_000);
    const before = await sheetBoxes(tab.page);
    const bad: string[] = [];
    // R7-15: the hub goes away — "Hub offline" shows — and comes back; Add · Serve · Bill · More stay put
    await tab.context.setOffline(true);
    for (const ws of sockets) await ws.close({ code: 1006 });
    // ⚠️ 02a v1.1.16 DN-29: the U3 sheet's offline box (SheetOffline) replaces the v1.1.14 "Hub offline" line
    await expect(tab.page.locator('[data-offline-box]')).toBeVisible({ timeout: 40_000 });
    bad.push(...shifted(before, await sheetBoxes(tab.page)).map((x) => `offline: ${x}`));
    await tab.context.setOffline(false);
    await expect(tab.page.locator('[data-offline-box]')).toHaveCount(0, { timeout: 40_000 });
    await tab.page.waitForTimeout(1_000);
    bad.push(...shifted(before, await sheetBoxes(tab.page)).map((x) => `back online: ${x}`));

    // ⚠️ 02a v1.1.15 §3.13 DN-19c (supersedes R7-20's confirm): the Bill slot opens the bill part above the slots; Ask for
    // bill is one tap — "Bill asked for <table> · Undo" — and Undo inside the 5 s sends nothing. The slots and the orders
    // never move.
    await acts.locator('button[data-slot="bill"]').click();
    await tab.page.locator('[data-ask-bill]').click();
    const asked = tab.page.locator('.toast, [role="status"]').filter({ hasText: `Bill asked for ${table}` }).first();
    await expect(asked).toBeVisible();
    await asked.getByRole('button', { name: 'Undo' }).click();
    const orders = before['orders#0'];
    const now = await sheetBoxes(tab.page);
    bad.push(...shifted(before, now).filter((x) => x.startsWith('act')).map((x) => `bill part open: ${x}`));
    if (orders !== undefined && now['orders#0'] !== undefined && Math.abs(now['orders#0'][1] - orders[1]) > 1) bad.push(`orders moved ${orders[1]} → ${now['orders#0'][1]}`);
    // past the 5 s: Undo dropped it — the seating has no ask
    await tab.page.waitForTimeout(6_000);
    await expect(acts.locator('button[data-slot="bill"]')).toContainText('ask · no print');
    expect(bad).toEqual([]);
  } finally {
    await tab.context.setOffline(false);
    if (seating !== null && (await openBillsOf(api, seating).catch(() => [])).length > 0) await deskPays(api, seating).catch(() => undefined);
    await api.close();
    await closeAll(info, 'en', tab);
  }
});

test('[02b v1.0.41 QA7-23 R7-23] Tablet 2 → Dine in: a joined T4 + T5 with the bill asked is one "Needs you" line, counted once — and once more after it is paid', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 200_000);
  const run = t1Run('bag', info, 'en');
  const [t4, t5] = [qa7Table(info.project.name, 'j4'), qa7Table(info.project.name, 'j5')];
  const tab = await tablet(browser, info);
  const api = await apiSession(request, 'S_OWNER');
  let seating: string | null = null;
  try {
    const opened = await api.command('OpenTable', { table_id: t4, party_size: 4 });
    expect(opened.status, JSON.stringify(opened.body.error)).toBe(200);
    const seating_id = opened.body.data!.result['seating_id'] as string;
    seating = seating_id;
    const merged = await api.command('MergeTables', { into_table_id: t4, into_seating_id: seating_id, table_id: t5, table_seating_id: null });
    expect(merged.status, JSON.stringify(merged.body.error)).toBe(200);
    const order = runId('QA7-J');
    const placed = await api.command('SubmitOrder', { order_id: order, order_type: 'dine_in', table_id: t4, seating_id, lines: [{ order_item_id: `${order}-M`, item_id: run.items.main.item_id, quantity: 1 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    const asked = await api.command('RequestBill', { table_id: t4, seating_id });
    expect(asked.status, JSON.stringify(asked.body.error)).toBe(200);

    await go(tab.page, '#/tables');
    // the 02a-DINE U1a floor (FloorNeeds): the list is .dn-ny__b (landscape / kiosk), each need a .dn-nyr row, the count the heading's chip
    const needs = tab.page.locator('.dn-ny__b');
    const ours = needs.locator('.dn-nyr').filter({ hasText: `${t4}+${t5}` });
    const count = tab.page.locator('.dn-ny__h .tk-chip');
    await expect(ours).toHaveCount(1, { timeout: 15_000 });
    await tab.page.waitForTimeout(1_500);
    await expect(ours).toHaveCount(1);
    await expect(count).toHaveText(String(await needs.locator('.dn-nyr').count()));

    // paid: T4 + T5 waits for cleaning — still one line
    await deskPays(api, seating_id);
    seating = null;
    await expect(ours).toHaveCount(1, { timeout: 15_000 });
    await expect(ours).toHaveAttribute('data-kind', 'clean', { timeout: 15_000 });
    await tab.page.waitForTimeout(1_500);
    await expect(ours).toHaveCount(1);
    await expect(count).toHaveText(String(await needs.locator('.dn-nyr').count()));
  } finally {
    if (seating !== null && (await openBillsOf(api, seating).catch(() => [])).length > 0) await deskPays(api, seating).catch(() => undefined);
    await api.close();
    await closeAll(info, 'en', tab);
  }
});

test('[05 v1.0.60 QA7-26 R7-26] a new bill on a table after its paid bill shows its own age on the desk — never the old bill\'s "open 12 min"', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info, 200_000);
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const table = qa7Table(info.project.name, 'age');
  const api = await apiSession(request, 'S_OWNER');
  let c: Awaited<ReturnType<typeof cashier>> | null = null;
  let seating: string | null = null;
  try {
    const { seating_id } = await seatedWithRound(api, table, run.items.main.item_id);
    seating = seating_id;
    // the first bill is 12 minutes old when the desk takes it (the desk signs in after, on the hub's time now)
    await t1Hub({ kind: 'advance', ms: 12 * 60_000 });
    await deskPays(api, seating_id);
    // the table orders again (QA: "Start a new bill" on T2): a new bill, opened now
    const again = runId('QA7-AGE');
    const placed = await api.command('SubmitOrder', { order_id: again, order_type: 'dine_in', table_id: table, seating_id, lines: [{ order_item_id: `${again}-M`, item_id: run.items.main.item_id, quantity: 1 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    c = await cashier(browser, info, lang);
    await toDesk(c.page);
    const row = c.page.locator('.dk-row').filter({ hasText: table });
    await expect(row).toHaveCount(1, { timeout: 15_000 });
    await expect(row).toContainText('just now'); // desk.just_now
    await expect(row).not.toContainText(/1[2-9] min/);
  } finally {
    if (seating !== null && (await openBillsOf(api, seating).catch(() => [])).length > 0) await deskPays(api, seating).catch(() => undefined);
    await api.close();
    if (c !== null) await closeAll(info, lang, c);
  }
});

test('[05 v1.0.60 QA7-25 R7-25] Card on the takeaway screen asks for the same 6-character approval code as the desk', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c = await cashier(browser, info, lang);
  try {
    const page = c.page;
    await takeawayTab(page);
    await menuTile(page, run.items.main.name).click();
    await page.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'c.send_pay'))}`) }).click();
    const panel = page.locator('.cart .tk-paypanel');
    await panel.locator('.tk-modes').getByRole('button', { name: /^Card/ }).click();
    const box = panel.locator('.tk-qrbox input');
    await expect(panel).toContainText('Approval code from the slip');
    await expect(panel).toContainText('6 letters or numbers');
    await expect(panel).not.toContainText('Last 4 digits');
    await expect(panel).not.toContainText('/60');
    const paid = panel.getByRole('button', { name: new RegExp(`^${escapeRe(tr(lang, 'p.done'))}`) });
    await box.click();
    await page.keyboard.type('4417');
    await expect(paid).toHaveAttribute('aria-disabled', 'true');
    await box.fill('');
    await page.keyboard.type('AB-');
    await expect(panel).toContainText('Only letters and digits');
    await expect(box).toHaveValue('AB');
    await expect(paid).toHaveAttribute('aria-disabled', 'true');
    await box.fill('');
    await page.keyboard.type('qa1234');
    await expect(box).toHaveValue('QA1234');
    await expect(paid).not.toHaveAttribute('aria-disabled', 'true');
    const sent = page.waitForResponse((r) => r.url().endsWith('/commands/add-payment'));
    await paid.click();
    const res = await sent;
    expect((res.request().postDataJSON() as { payload: { reference?: string } }).payload.reference).toBe('QA1234');
    expect(res.status()).toBe(200);
    await expect(panel).toContainText(/Paid · Rs/);
  } finally {
    await closeAll(info, lang, c);
  }
});

test('[05 v1.0.60 QA7-27 R7-27a] the activity log is live — a check bill printed on another device shows on top without a reload', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c = await cashier(browser, info, lang);
  const api = await apiSession(request, 'S_OWNER');
  try {
    const page = c.page;
    await go(page, '#/audit');
    const rows = page.locator('.au__body .aur:not(.aur--sk):not(.th)');
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1_500);
    const before = await rows.count();
    const order_id = runId('QA7-LOG');
    const placed = await api.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-M`, item_id: run.items.main.item_id, quantity: 1 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    const printed = await api.command('PrintCheckBill', { bill_ref: { order_id } });
    expect(printed.status, JSON.stringify(printed.body.error)).toBe(200);
    // no reload, no tap: the new row is on top within seconds
    await expect.poll(() => rows.count(), { timeout: 15_000 }).toBeGreaterThan(before);
    await expect(page.locator('.au__body .aur--sk')).toHaveCount(0);
  } finally {
    await api.close();
    await closeAll(info, lang, c);
  }
});

test('[05 v1.0.60 QA7-27 R7-27b] the activity log names a parking bill "Parking · LEC 2210" — never the raw "PARKING LEC 2210 SEDAN"', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const c = await cashier(browser, info, lang);
  const api = await apiSession(request, 'S_OWNER');
  try {
    const plate = `LEC ${2200 + (info.project.name === 'kiosk' ? 10 : 11)}`;
    const order_id = runId('QA7-PARK');
    const placed = await api.command('SubmitOrder', { order_id, order_type: 'parking', parking: { car_number: plate, car_type: 'sedan' }, lines: [{ order_item_id: `${order_id}-M`, item_id: run.items.main.item_id, quantity: 1 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    await api.command('OpenShift', { float_minor: 0, as_drawer: false });
    const bill = await api.query<{ splits: Array<{ balance_minor: number; dues?: { cash_due_minor: number } }> }>(`bill?order_id=${order_id}`);
    const due = bill.splits[0]!.balance_minor;
    const paid = await api.command('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: bill.splits[0]!.dues?.cash_due_minor ?? due, tendered_minor: due });
    expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);

    await go(c.page, '#/audit');
    const body = c.page.locator('.au__body');
    await expect(body).toContainText(`Parking · ${plate}`, { timeout: 15_000 });
    await expect(body).not.toContainText(`PARKING ${plate}`);
  } finally {
    await api.close();
    await closeAll(info, lang, c);
  }
});

test('[05 v1.0.60 QA7-27 R7-27c] the manager\'s phone names a joined table\'s request "T4 + T5" — never "T4"', async ({ browser, request }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'one phone replay is enough (the phone has its own viewport)');
  const lang: Lang = 'en';
  const run = t1Run('bag', info, lang);
  const [m4, m5] = [qa7Table(info.project.name, 'm4'), qa7Table(info.project.name, 'm5')];
  let owner: ApiSession | null = await apiSession(request, 'S_OWNER');
  let cashierApi: ApiSession | null = null;
  const phone = await screen(browser, { width: 390, height: 844 });
  let alert_id: string | null = null;
  try {
    const opened = await owner.command('OpenTable', { table_id: m4, party_size: 4 });
    expect(opened.status, JSON.stringify(opened.body.error)).toBe(200);
    const seating_id = opened.body.data!.result['seating_id'] as string;
    const merged = await owner.command('MergeTables', { into_table_id: m4, into_seating_id: seating_id, table_id: m5, table_seating_id: null });
    expect(merged.status, JSON.stringify(merged.body.error)).toBe(200);
    const order = runId('QA7-M');
    const placed = await owner.command('SubmitOrder', { order_id: order, order_type: 'dine_in', table_id: m4, seating_id, lines: [{ order_item_id: `${order}-M`, item_id: run.items.main.item_id, quantity: 2 }] });
    expect(placed.status, JSON.stringify(placed.body.error)).toBe(200);
    // the Cashier asks for a discount on T4 + T5: it waits for a manager (one session per device: the owner's ends)
    await owner.close();
    owner = null;
    cashierApi = await apiSession(request, 'S_CASH', '999999');
    const asked = await cashierApi.command('ApplyDiscount', { bill_ref: { seating_id }, kind: 'amount', value: 1_000, reason_code: 'regular_customer' });
    expect([200, 202], JSON.stringify(asked.body.error)).toContain(asked.status);
    alert_id = ((asked.body.data?.result as { pending?: { alert_id: string } } | undefined)?.pending?.alert_id) ?? null;
    expect(alert_id).not.toBeNull();

    await managerPhone(phone.page, lang);
    // other tests' requests may be open on the shared hub: this test's own card, by its alert id (as 05-desk-qa6-screens);
    // the hash again until it holds (the phone's home route can land just after the sign-in)
    const own = phone.page.locator(`[data-alert-id="${alert_id}"]`);
    await expect(async () => {
      await go(phone.page, '#/approve');
      await expect(own.first()).toBeAttached({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    if ((await own.first().getAttribute('data-mini')) !== null) await own.first().click();
    const card = phone.page.locator(`.ph-card[data-alert-id="${alert_id}"]:not([data-mini])`);
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText(`${m4} + ${m5}`);
  } finally {
    if (alert_id !== null) await managerAnswers(request, alert_id, 'reject').catch(() => undefined);
    await cashierApi?.close();
    await owner?.close();
    await closeAll(info, lang, phone);
  }
});

for (const size of [{ width: 1456, height: 816 }, { width: 1920, height: 1080 }]) {
  test(`[05 v1.0.60 QA7-27 R7-27d] at ${size.width}: no menu name on the takeaway grid breaks inside a word`, async ({ browser }, info: TestInfo) => {
    t1RunsHere(info);
    test.skip(info.project.name !== 'kiosk', 'the counter kiosk (C1)');
    const lang: Lang = 'en';
    const c = await screen(browser, size);
    try {
      await rushOff(c.page);
      await signInOn(c.page, hub().kiosk, lang, 'Owner');
      await shiftOpen(c.page, lang);
      await takeawayTab(c.page);
      await expect(c.page.locator('.mi--tk .mi__name').first()).toBeVisible();
      // every word of every tile name: on one line (a word split over two lines has two line boxes)
      const split = await c.page.locator('.mi--tk .mi__name').evaluateAll((els) => {
        const bad: string[] = [];
        for (const el of els) {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
            const text = n.textContent ?? '';
            // a hyphen is a break point ("bag-kiosk-en"); a break INSIDE letters is not
            for (const m of text.matchAll(/[^\s\-‐]+/g)) {
              const r = document.createRange();
              r.setStart(n, m.index!);
              r.setEnd(n, m.index! + m[0].length);
              const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
              if (lines.size > 1) bad.push(`${el.textContent} — "${m[0]}"`);
            }
          }
        }
        return bad;
      });
      expect(split).toEqual([]);
    } finally {
      await closeAll(info, lang, c);
    }
  });
}

test('[05 v1.0.60 QA7-27 R7-27e] a POSB code in the desk search that matches no bill says "Not found"', async ({ browser }, info: TestInfo) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cash desk kiosk');
  const lang: Lang = 'en';
  const c = await cashier(browser, info, lang);
  try {
    await toDesk(c.page);
    const search = c.page.locator('.dk-rail input').first();
    await search.click();
    await search.fill('POSB:SZZZZ9999');
    await search.press('Enter');
    await expect(c.page.getByText('Not found · POSB:SZZZZ9999')).toBeVisible({ timeout: 10_000 });
  } finally {
    await closeAll(info, lang, c);
  }
});
