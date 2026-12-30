import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { hubTime } from '../../hub/src/lib/hub-time';
import { bootGoldenHub, itemId, PEOPLE, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ QA23 manager lane (docs/reviews/00-qa23.md; 01d v1.3.36 QA23-3, 05 v1.0.86 QA23-4, -11, -12), on one fresh golden
// hub (its clock is the hub's own, hours away from the browser's: every time a screen shows must be the hub's).
// - QA23-3: Imran's phone answers a free-item (comp) request from the floor (1568 × 711 and 390 × 844), with a table
//   sheet open, from the sheet's waiting box and from "Floor now" — Approve / Reject on top, the answer sent.
// - QA23-4: the inbox row of the request he answered shows the hub's time, never the browser's.
// - QA23-11: on a Manager tools sub-page, the top "Manager tools" tab and the top context block go to Manager tools.
// - QA23-12: To verify — after Matched, the next row's buttons stay where they were; Not received ≥ 24 px from Matched.
// Add a step: a new test at the end, on its own table (T6, T7, … are free); it runs on tablet-landscape only.

test.describe.configure({ mode: 'serial' });
test.setTimeout(150_000);

let g: GoldenHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootGoldenHub();
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own golden hub; the viewports are set per test');
});

const FLOOR = 'GF_0';
const WIDE = { width: 1568, height: 711 };
const PHONE = { width: 390, height: 844 };

/** Owais's tablet: the table gets a round with `items`, sent to the kitchen */
async function seat(tab: Page, table: string, items: string[]): Promise<void> {
  await ui.openTable(tab, table, FLOOR);
  await ui.startRound(tab);
  for (const item of items) await ui.addItem(tab, item);
  await ui.send(tab);
}

/** Owais asks for `item` free (the first reason chip), as the tester does on the table's sheet */
async function askFree(tab: Page, table: string, item: string): Promise<void> {
  await ui.openTable(tab, table, FLOOR);
  const line = ui.sheet(tab).locator('[aria-expanded]', { hasText: item }).last();
  if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
  await line.getByRole('button', { name: 'Comp', exact: true }).click();
  const comp = tab.locator('.dlg').last();
  await comp.locator('.chips .chip').first().click();
  await comp.getByRole('button', { name: 'Ask for approval' }).click();
  await tab.keyboard.press('Escape');
}

/** the Approve / Reject dialog for `item` is on top and stays; Approve with Imran's PIN answers it */
async function approveDialog(phone: Page, item: string, what: string): Promise<void> {
  const dialog = phone.locator('.dlg[role="dialog"]').filter({ hasText: item });
  await expect(dialog, `${what}: the Approve / Reject dialog opens`).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByRole('button', { name: 'Reject' })).toBeVisible();
  await phone.waitForTimeout(1_200);
  await expect(dialog, `${what}: the dialog stays`).toBeVisible();
  const answered = phone.waitForResponse((r) => r.url().endsWith('/commands/answer-request'));
  await dialog.getByRole('button', { name: 'Approve' }).click();
  const keys = phone.locator('.pin__keys');
  await phone.waitForTimeout(450);
  for (const d of PEOPLE.imran.pin) await keys.locator('.btn', { hasText: new RegExp(`^${d}$`) }).click();
  await keys.getByRole('button', { name: 'Approve' }).click();
  expect((await answered).status(), `${what}: the answer reaches the hub`).toBe(200);
}

/** the free-item card for `item` (ACTION) — its Open */
async function openCard(phone: Page, item: string): Promise<void> {
  const card = phone.locator('.abns .abn[data-alert][data-family="action"]').filter({ hasText: item }).first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.locator('> .btn').click();
}

/** "h:mm AM" as the screens write it */
function clock(ms: number, offset: number): string {
  const d = new Date(ms + offset);
  const h = d.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

test('[01d v1.3.36 QA23-3, 05 v1.0.86 QA23-4] phone on Dine in › All floors (1568 × 711): the free-item card\'s Open → Approve / Reject; the inbox shows the answer at hub time', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet);
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: WIDE });
  try {
    await ui.signIn(tab.page, PEOPLE.owais.name, PEOPLE.owais.pin);
    await seat(tab.page, 'T1', ['Halwa Puri']);
    await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin);
    await phone.page.evaluate(() => (window.location.hash = '#/tables'));
    await askFree(tab.page, 'T1', 'Halwa Puri');
    await openCard(phone.page, 'Halwa Puri');
    await approveDialog(phone.page, 'Halwa Puri', 'QA23-3 floor');
    const answeredAt = hubTime(g.hub.clock);
    // QA23-4: the inbox row of that request — the hub's time (the browser runs hours away from this hub)
    await phone.page.keyboard.press('Escape');
    await phone.page.evaluate(() => (window.location.hash = '#/inbox'));
    const row = phone.page.getByRole('button', { name: /^T1 .*Comp.*Approved by Imran/ }).first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    const text = (await row.textContent()) ?? '';
    const hub = [0, 1, 2, 3].map((m) => clock(answeredAt.now_ms + m * 60_000, answeredAt.utc_offset_ms));
    expect(hub.some((h) => text.includes(h)), `QA23-4: the row "${text}" shows the hub time (${hub[0]}…)`).toBe(true);
    // eslint-disable-next-line no-restricted-syntax -- the browser's own clock, which the row must never show
    const device = clock(Date.now(), answeredAt.utc_offset_ms);
    if (!hub.includes(device)) expect(text, 'QA23-4: never the browser clock').not.toContain(device);
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
});

test('[01d v1.3.36 QA23-3] phone on Dine in › All floors (390 × 844): the free-item card\'s Open → Approve / Reject', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet);
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: PHONE });
  try {
    await ui.signIn(tab.page, PEOPLE.owais.name, PEOPLE.owais.pin);
    await seat(tab.page, 'T2', ['Chai']);
    await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, true);
    await phone.page.evaluate(() => (window.location.hash = '#/tables'));
    await askFree(tab.page, 'T2', 'Chai');
    await openCard(phone.page, 'Chai');
    await approveDialog(phone.page, 'Chai', 'QA23-3 floor, 390');
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
});

test('[01d v1.3.36 QA23-3] phone with T3\'s sheet open: the card\'s Open → Approve / Reject', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet);
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: WIDE });
  try {
    await ui.signIn(tab.page, PEOPLE.owais.name, PEOPLE.owais.pin);
    await seat(tab.page, 'T3', ['Raita']);
    await ui.signIn(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin);
    await ui.openTable(phone.page, 'T3', FLOOR);
    await askFree(tab.page, 'T3', 'Raita');
    await openCard(phone.page, 'Raita');
    await approveDialog(phone.page, 'Raita', 'QA23-3 sheet open');
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
});

test('[01d v1.3.36 QA23-3] the sheet\'s waiting box ("Waiting for approval") answers it on the approver\'s phone', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet);
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: WIDE });
  try {
    await ui.signIn(tab.page, PEOPLE.owais.name, PEOPLE.owais.pin);
    await seat(tab.page, 'T4', ['Salad']);
    await ui.signIn(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin);
    await askFree(tab.page, 'T4', 'Salad');
    await expect(phone.page.locator('.abns .abn[data-alert]').filter({ hasText: 'Salad' }).first()).toBeVisible({ timeout: 20_000 });
    await ui.openTable(phone.page, 'T4', FLOOR);
    const line = ui.sheet(phone.page).locator('[aria-expanded]', { hasText: 'Salad' }).last();
    if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
    const answer = ui.sheet(phone.page).getByRole('button', { name: 'Answer', exact: true }).first();
    await expect(answer, 'QA23-3: the waiting box offers Answer to the approver').toBeVisible({ timeout: 10_000 });
    await answer.click();
    await approveDialog(phone.page, 'Salad', 'QA23-3 waiting box');
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
});

test('[01d v1.3.36 QA23-3] "Floor now": the "Comp waiting" row reads "Tap to answer" and opens Approve / Reject', async ({ browser }) => {
  const tab = await ui.screenOn(browser, g.baseURL, g.tablet);
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: WIDE });
  try {
    await ui.signIn(tab.page, PEOPLE.owais.name, PEOPLE.owais.pin);
    await seat(tab.page, 'T5', ['Kheer']);
    await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin);
    await phone.page.evaluate(() => (window.location.hash = '#/tables'));
    await askFree(tab.page, 'T5', 'Kheer');
    const row = phone.page.locator('.dn-nyr--approval', { hasText: 'T5' }).first();
    await expect(row, 'QA23-3: Floor now lists the comp').toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText('Tap to answer');
    await row.click();
    await approveDialog(phone.page, 'Kheer', 'QA23-3 Floor now');
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
});

for (const vp of [WIDE, PHONE]) {
  test(`[05 v1.0.86 QA23-11] ${vp.width}: on a Manager tools sub-page the top "Manager tools" tab and the top block go to Manager tools`, async ({ browser }) => {
    const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: vp });
    try {
      await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, vp.width < 600);
      for (const sub of ['#/trail', '#/reports', '#/day-close', '#/days', '#/to-verify']) {
        await phone.page.evaluate((h) => (window.location.hash = h), sub);
        const tabLink = phone.page.locator(vp.width < 600 ? 'nav a[href="#/manager"]' : '.tabs-top a[href="#/manager"]').first();
        await expect(tabLink, `${sub}: the Manager tools tab is the selected one`).toHaveAttribute('aria-current', 'page', { timeout: 10_000 });
        await tabLink.click();
        await expect.poll(() => phone.page.evaluate(() => window.location.hash), { message: `${sub}: the tab → Manager tools` }).toBe('#/manager');
        if (vp.width >= 600) {
          await phone.page.evaluate((h) => (window.location.hash = h), sub);
          await phone.page.locator('a.tk-ctx[data-ctx-home="/manager"]').click();
          await expect.poll(() => phone.page.evaluate(() => window.location.hash), { message: `${sub}: the top block → Manager tools` }).toBe('#/manager');
        }
      }
    } finally {
      await phone.context.close();
    }
  });
}

// ------------------------------------------------------------------------------------------------ QA23-12

let seq = 0;
async function command(request: APIRequestContext, who: Who, device: GoldenDevice, token: string, type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  seq += 1;
  const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
    headers: { Authorization: `Bearer ${device.token}`, 'X-Session-Token': token },
    // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
    data: { command_id: `qa23-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[who].staff_id, device_id: device.device_id },
  });
  const body = (await res.json()) as { data?: { result?: Record<string, unknown> }; error?: unknown };
  expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
  return body.data?.result ?? {};
}

/** Sana on Counter 1 keys `n` takeaways and takes each one's whole due by Easypaisa (a static QR: To verify) */
async function qrPayments(request: APIRequestContext, n: number): Promise<void> {
  const signed = await request.post(`${g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${g.counter1.token}` }, data: { staff_id: PEOPLE.sana.staff_id, pin: PEOPLE.sana.pin, takeover: true } });
  const token = ((await signed.json()) as { data: { session_token: string } }).data.session_token;
  await command(request, 'sana', g.counter1, token, 'OpenShift', { float_minor: 0, as_drawer: true });
  for (let i = 0; i < n; i += 1) {
    const order_id = `QA23-V-${process.pid}-${i}`;
    await command(request, 'sana', g.counter1, token, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: [{ order_item_id: `${order_id}-L0`, item_id: itemId('Chai'), quantity: 1 + i }] });
    const bill = await request.get(`${g.baseURL}/queries/bill?order_id=${order_id}`, { headers: { Authorization: `Bearer ${g.counter1.token}`, 'X-Session-Token': token } });
    const v = ((await bill.json()) as { data: { totals_by_mode: Array<{ mode_id: string; total_minor: number }> } }).data;
    const due = v.totals_by_mode.find((m) => m.mode_id === 'easypaisa')!.total_minor;
    await command(request, 'sana', g.counter1, token, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'easypaisa', direction: 'in', amount_minor: due, expected_due_minor: due, reference: `QA23V${i}` });
  }
}

test('[05 v1.0.86 QA23-12] To verify (phone 390, desk 1568): after Matched the next row\'s buttons stay under the finger; Not received stands apart from Matched', async ({ browser, request }) => {
  await qrPayments(request, 4);
  for (const vp of [PHONE, WIDE]) {
    const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: vp });
    try {
      await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, vp.width < 600);
      await phone.page.evaluate(() => (window.location.hash = '#/to-verify'));
      const rowSel = vp.width < 600 ? '.ph-card[data-payment]' : 'tr:has(.dk-ver-acts)';
      // the first two rows still to verify (the phone matched one already when the desk runs), by their token
      const open = phone.page.locator(`${rowSel}:has(.dk-ver-acts:not(.is-done))`);
      await expect(open.nth(1).getByRole('button', { name: 'Matched', exact: true })).toBeVisible({ timeout: 15_000 });
      const tokenOf = async (i: number) => (/Token \d+/.exec((await open.nth(i).textContent()) ?? '') ?? [''])[0];
      const [first, next] = [await tokenOf(0), await tokenOf(1)];
      expect(first !== '' && next !== '' && first !== next, `two rows to verify: ${first}, ${next}`).toBe(true);
      const rowOf = (token: string) => phone.page.locator(rowSel).filter({ hasText: new RegExp(`${token}(?!\\d)`) }).first();
      const box = async (token: string, name: string) => (await rowOf(token).getByRole('button', { name, exact: true }).boundingBox())!;
      const matched = await box(next, 'Matched');
      const notReceived = await box(next, 'Not received');
      // the empty space between the two boxes, whichever way they stack
      const gapX = Math.max(notReceived.x - (matched.x + matched.width), matched.x - (notReceived.x + notReceived.width));
      const gapY = Math.max(notReceived.y - (matched.y + matched.height), matched.y - (notReceived.y + notReceived.height));
      expect(Math.max(gapX, gapY), `QA23-12 ${vp.width}: Not received is spaced away from Matched`).toBeGreaterThanOrEqual(24);
      const verified = phone.page.waitForResponse((r) => r.url().endsWith('/commands/verify-payment'));
      await rowOf(first).getByRole('button', { name: 'Matched', exact: true }).click();
      expect((await verified).status()).toBe(200);
      await expect(rowOf(first).locator('.dk-ver-done, .dk-ver-state')).toContainText('Matched');
      await phone.page.waitForTimeout(800);
      const after = await box(next, 'Matched');
      expect.soft(Math.round(after.y), `QA23-12 ${vp.width}: the next row's Matched did not move`).toBe(Math.round(matched.y));
      expect.soft(Math.round(after.x), `QA23-12 ${vp.width}: the next row's Matched did not move sideways`).toBe(Math.round(matched.x));
    } finally {
      await phone.context.close();
    }
  }
});
