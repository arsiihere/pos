import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { tile } from './02a-support';
import { deviceFor, escapeRe, hub, KITCHEN, landing, menuTile, newOrder, rushOff, sendCart, shiftOpen, signInOn, tr } from './02b-support';
import { netOf } from './helpers/net';
import { netTable } from './t1-fixture';
import { apiSession, closeAll, runId, screen, t1RunsHere, type ApiSession } from './t1-support';

// ⚠️ 00 v1.16 §8.7 (QA14 NET, lead rulings): the client request rules on the real hub, through the network test
// helper (helpers/net.ts):
//   (a) CR-5 — a slow bill read, then a quick switch to another bill: the switched bill stays (QA14-2);
//   (b) CR-4 — a PIN switch while the earlier person's reads are in flight: no sign-out, no "taken off" toast (QA14-6,
//       QA14-23);
//   (c) CR-7 — an order queued, the tab closed while it sends, a new tab: exactly one order, one command_id (QA14-4);
//   (d) CR-3 / CR-8 — a pay whose answer is lost: "Try again" → the same command → the done screen with the change,
//       one payment (QA14-11);
//   (e) CR-6 — the tablet off the network while a table is seated elsewhere, back on: its tile matches the hub (QA14-3).
// The kiosk's service worker can send a page's fetch past page.route (02b-queue F-2): no worker here.
test.use({ serviceWorkers: 'block' });

const deskRow = (page: Page, token: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(token)}$`) }) });
const openHead = (page: Page) => page.locator('.dk-bh .dk-id');
const tokenRe = (token: string) => new RegExp(`^(#|Token )?${escapeRe(token)}$`);

/** a takeaway sent by another device (not paid): an open bill on the desk */
async function takeaway(api: ApiSession, tag: string): Promise<{ order_id: string; token: string }> {
  const order_id = runId(tag);
  const r = await api.command('SubmitOrder', { order_id, order_type: 'takeaway', lines: [{ order_item_id: `${order_id}-N`, item_id: KITCHEN.naan.item_id, quantity: 1 }] });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return { order_id, token: String(r.body.data!.result['token']) };
}

async function deskOn(page: Page, info: TestInfo): Promise<void> {
  await rushOff(page);
  await signInOn(page, deviceFor(info), 'en', 'Owner');
  await shiftOpen(page, 'en');
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
}

test('[00 v1.16 CR-5; QA14-2] (a) a slow bill read, then a quick switch: the switched bill stays when the slow reply lands', async ({ browser, request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cash desk (kiosk)');
  const cash = await screen(browser, info.project.use.viewport!);
  const net = await netOf(cash.context);
  const api = await apiSession(request, 'S_MGR', '0123');
  try {
    const page = cash.page;
    const a = await takeaway(api, 'NETA');
    const b = await takeaway(api, 'NETB');
    await deskOn(page, info);
    await expect(deskRow(page, a.token)).toBeVisible({ timeout: 15_000 });
    await expect(deskRow(page, b.token)).toBeVisible({ timeout: 15_000 });
    const slow = await net.slow((u) => u.pathname.endsWith('/queries/bill'), 4_000, { times: 1 });
    await deskRow(page, a.token).click();
    await page.waitForTimeout(300);
    await deskRow(page, b.token).click();
    await expect(openHead(page)).toHaveText(tokenRe(b.token), { timeout: 10_000 });
    // the slow read of the first bill would have landed by now
    await page.waitForTimeout(5_000);
    await expect(openHead(page)).toHaveText(tokenRe(b.token));
    expect(slow.hits()).toBe(1);
  } finally {
    await net.dispose();
    await api.close();
    await closeAll(info, 'en', cash);
  }
});

test('[00 v1.16 CR-4; QA14-6, QA14-23] (b) a PIN switch while the earlier person\'s reads are in flight: no sign-out, no "taken off" toast', async ({ browser, request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cash desk (kiosk)');
  const cash = await screen(browser, info.project.use.viewport!);
  const net = await netOf(cash.context);
  const api = await apiSession(request, 'S_MGR', '0123');
  try {
    const page = cash.page;
    await deskOn(page, info);
    await page.waitForTimeout(2_000);
    // the Owner's reads hang in flight (a slow Wi-Fi): a live frame makes the desk read again
    // (the desk's reads only: the switch screen reads its names itself)
    const DESK_READS = ['/queries/open-bills', '/queries/shift', '/queries/fiscal-status', '/queries/my-requests', '/queries/bill'];
    const held = await net.hang((u) => DESK_READS.includes(u.pathname));
    await takeaway(api, 'NETS');
    await expect.poll(() => held.held(), { timeout: 10_000 }).toBeGreaterThan(0);
    // Switch user → Ali (00 HPA §6.9 takeover: the Owner's session ends)
    await page.locator('header.top button.me').click();
    await page.locator('[role="menu"] [role="menuitem"]', { hasText: tr('en', 'shell.me.switch') }).click();
    await page.locator('.who__t', { hasText: 'Ali' }).click();
    const pad = page.locator('.pin__keys');
    for (const digit of '1234') await pad.locator('.btn', { hasText: new RegExp(`^${digit}$`) }).click();
    const landed = landing(page);
    await pad.locator('.btn--primary').click();
    await expect(pad).toHaveCount(0, { timeout: 15_000 });
    // the Owner's reads answer now (401 for an ended session) — they belong to the earlier person
    await held.release();
    await held.remove();
    await landed;
    await page.waitForTimeout(4_000);
    await expect(page.locator('header.top button.me')).toContainText('Ali');
    await expect(page.locator('.pin__keys, .who__t')).toHaveCount(0);
    await expect(page.getByText(tr('en', 'shell.tab_removed'))).toHaveCount(0);
  } finally {
    await net.dispose();
    await api.close();
    await closeAll(info, 'en', cash);
  }
});

test('[00 v1.16 CR-7; 02b §3.12; QA14-4] (c) an order queued, the tab closed while it sends, a new tab: exactly one order', async ({ browser, request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the counter (kiosk)');
  const cash = await screen(browser, info.project.use.viewport!);
  const net = await netOf(cash.context);
  const api = await apiSession(request, 'S_MGR', '0123');
  const sends: Array<{ command_id: string; payload: { order_id: string } }> = [];
  cash.context.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/commands/submit-order')) sends.push(r.postDataJSON() as (typeof sends)[number]);
  });
  let page2: Page | null = null;
  try {
    const page = cash.page;
    await signInOn(page, deviceFor(info), 'en');
    // the hub gets the order; its answer is lost on the way back — the order stays queued on the device
    const drop = await net.dropReply('/commands/submit-order');
    await newOrder(page, 'en', info, 'takeaway');
    await menuTile(page, 'Naan').click();
    await sendCart(page, 'en');
    await expect(page.getByText(tr('en', 't.queued'))).toBeVisible({ timeout: 15_000 });
    // the tab is closed while the order is still waiting to send
    await page.close();
    await drop.remove();
    page2 = await cash.context.newPage();
    await signInOn(page2, deviceFor(info), 'en');
    const card = page2.locator('.tokc');
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card).toContainText(tr('en', 'send.queued_sent'));
    // one order: every send was the same command (the same command_id and order_id), and the hub has it once
    expect(sends.length).toBeGreaterThanOrEqual(2);
    expect(new Set(sends.map((s) => s.command_id)).size).toBe(1);
    expect(new Set(sends.map((s) => s.payload.order_id)).size).toBe(1);
    const bill = await api.query<{ lines: Array<{ order_id: string }> }>(`bill?order_id=${encodeURIComponent(sends[0]!.payload.order_id)}`);
    expect(new Set(bill.lines.map((l) => l.order_id))).toEqual(new Set([sends[0]!.payload.order_id]));
  } finally {
    await net.dispose();
    await api.close();
    await closeAll(info, 'en', ...(page2 === null ? [] : [{ context: cash.context, page: page2 }]));
    await cash.context.close().catch(() => undefined);
  }
});

test('[00 v1.16 CR-3, CR-8; QA14-11] (d) a pay whose answer is lost: Try again → the done screen with the change, one payment', async ({ browser, request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'kiosk', 'the cash desk (kiosk)');
  const cash = await screen(browser, info.project.use.viewport!);
  const net = await netOf(cash.context);
  const api = await apiSession(request, 'S_MGR', '0123');
  try {
    const page = cash.page;
    const t = await takeaway(api, 'NETP');
    await deskOn(page, info);
    await expect(deskRow(page, t.token)).toBeVisible({ timeout: 15_000 });
    await deskRow(page, t.token).click();
    await expect(openHead(page)).toHaveText(tokenRe(t.token), { timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    // a note above the bill: change to give
    await page.locator('.tk-notes button').nth(1).click();
    const drop = await net.dropReply('/commands/close-split', { times: 1 });
    // the hub commits the close, so its "bill closed" frames arrive 20–50 ms after the lost answer: their bill re-read
    // finishes the pay at once (CR-8, the same close, its stored answer) and "Try again" would show for ~100 ms only —
    // the bill reads are held until "Try again" is seen and tapped (lane-05 net-flake: Playwright could miss it)
    // ⚠️ 05 v1.0.110 PC-8: Paid reads the bill itself before the money goes; that read is answered, the ones after the
    // close are held (held too, it waits out its 10 s and leaves "Try again" 5 of the 15 s below)
    const reads = await net.hang((u) => u.pathname.endsWith('/queries/bill') && drop.hits() > 0);
    const closes: string[] = [];
    cash.context.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/commands/close-split')) closes.push((r.postDataJSON() as { command_id: string }).command_id);
    });
    await page.keyboard.press('Enter');
    await expect(page.getByText(/Try again/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.dk-done__hero')).toHaveCount(0);
    expect(drop.hits()).toBe(1);
    // Try again resends the same close; the held re-read lands meanwhile — either way the done screen comes from the
    // pay's own answer
    await page.locator('.dk-paid').click();
    await reads.release();
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.dk-done__change')).toBeVisible();
    await expect(page.getByText(/paid this at/)).toHaveCount(0);
    // the close went again as the SAME command (M19: the hub's stored answer)
    expect(closes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(closes).size).toBe(1);
    const bill = await api.query<{ state: string; splits: Array<{ payments: unknown[] }> }>(`bill?order_id=${encodeURIComponent(t.order_id)}`);
    expect(bill.state).toBe('closed');
    expect(bill.splits.flatMap((s) => s.payments)).toHaveLength(1);
  } finally {
    await net.dispose();
    await api.close();
    await closeAll(info, 'en', cash);
  }
});

test('[00 v1.16 CR-6; QA14-3] (e) the tablet off the network while a table is seated elsewhere, back on: its tile matches the hub', async ({ browser, request }, info) => {
  t1RunsHere(info);
  test.skip(info.project.name !== 'tablet-landscape', 'the tablet');
  const tab = await screen(browser, info.project.use.viewport!);
  const net = await netOf(tab.context);
  const api = await apiSession(request, 'S_OWNER');
  const table = netTable(info.project.name);
  let seating: string | null = null;
  try {
    const page = tab.page;
    await rushOff(page);
    await signInOn(page, hub().device, 'en', 'Owner');
    await page.evaluate(() => (window.location.hash = '#/tables?floor=FL-T1'));
    await expect(tile(page, table)).toBeVisible({ timeout: 15_000 });
    const seated = new RegExp(tr('en', 'tables.state.seated'));
    await expect(tile(page, table)).not.toHaveAttribute('aria-label', seated);
    await net.cut();
    const opened = await api.command('OpenTable', { table_id: table, party_size: 2 });
    expect(opened.status, JSON.stringify(opened.body.error)).toBe(200);
    seating = String(opened.body.data!.result['seating_id']);
    await page.waitForTimeout(2_000);
    await expect(tile(page, table)).not.toHaveAttribute('aria-label', seated);
    await net.restore();
    await expect(tile(page, table)).toHaveAttribute('aria-label', seated, { timeout: 30_000 });
  } finally {
    if (seating !== null) await api.command('CleanTable', { table_id: table, seating_id: seating }).catch(() => undefined);
    await net.dispose();
    await api.close();
    await closeAll(info, 'en', tab);
  }
});
