import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { itemId, PEOPLE, tableId, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ QA24 manager lane (docs/reviews/00-qa24.md; 01d v1.3.37 QA24-3 / QA24-5, 05 v1.0.88 QA24-13 / -17, QA23-8): the
// helpers of the 05-manager-qa24-*.spec.ts files. Every request is raised through the hub (the requester's own device
// and session, as the screens send it); Imran answers on his own phone in a real browser.

export const FLOOR = 'GF_0';
/** the tester's phone tab (QA24: every device was a tab of one Chrome, 1568 × 665) */
export const WIDE = { width: 1568, height: 665 };
export const PHONE = { width: 390, height: 844 };

/** where Imran's phone is when the card arrives (QA24-3: the answer must open from every one of them) */
export const ROUTES = [
  { name: 'floor', hash: '#/tables' },
  { name: 'open table sheet', hash: 'sheet' },
  { name: 'Manager tools', hash: '#/manager' },
  { name: 'Money trail', hash: '#/trail' },
  { name: 'Today so far', hash: '#/reports' },
  { name: 'Close the day', hash: '#/day-close' },
  { name: 'Closed days', hash: '#/days' },
  { name: 'To verify', hash: '#/to-verify' },
] as const;
export type RouteName = (typeof ROUTES)[number]['name'];

let seq = 0;
/** a person signed in through POST /auth/pin on a device (the API side of a screen) */
export class Person {
  token = '';
  constructor(
    readonly g: GoldenHub,
    readonly who: Who,
    readonly device: GoldenDevice,
  ) {}
  async signIn(request: APIRequestContext): Promise<this> {
    const r = await request.post(`${this.g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${this.device.token}` }, data: { staff_id: PEOPLE[this.who].staff_id, pin: PEOPLE[this.who].pin, takeover: true } });
    expect(r.status(), `sign-in ${this.who}: ${await r.text()}`).toBe(200);
    this.token = ((await r.json()) as { data: { session_token: string } }).data.session_token;
    return this;
  }
  headers() {
    return { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token };
  }
  async ok<T = Record<string, unknown>>(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<T> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${this.g.baseURL}/commands/${kebab}`, {
      headers: this.headers(),
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `qa24-${process.pid}-${seq}`, tenant_id: this.g.tenant_id, branch_id: this.g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    const body = (await res.json()) as { data?: { result?: T }; error?: unknown };
    expect(res.status(), `${type} (${this.who}): ${JSON.stringify(body.error)}`).toBe(200);
    return (body.data?.result ?? {}) as T;
  }
  async query<T>(request: APIRequestContext, path: string): Promise<T> {
    const res = await request.get(`${this.g.baseURL}/queries/${path}`, { headers: this.headers() });
    expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
    return ((await res.json()) as { data: T }).data;
  }
}

let oseq = 0;
export const lineIds = (order_id: string, lines: Array<[string, number]>) => lines.map(([name, quantity], i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(name), quantity }));

/** Owais seats `table` and sends `lines` (made by the kitchen: a void needs a made line) */
export async function dineIn(g: GoldenHub, request: APIRequestContext, owais: Person, table: string, lines: Array<[string, number]>): Promise<{ order_id: string; seating_id: string }> {
  const opened = await owais.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: tableId(table), party_size: 2 });
  const order_id = `QA24-${table}-${process.pid}-${++oseq}`;
  await owais.ok(request, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId(table), seating_id: opened.seating_id, lines: lineIds(order_id, lines) });
  g.cook(order_id, lineIds(order_id, lines).map((l) => l.order_item_id));
  return { order_id, seating_id: opened.seating_id };
}

/** Sana keys a takeaway and pays it in cash (exact): its invoice */
export async function paidTakeaway(g: GoldenHub, request: APIRequestContext, sana: Person, lines: Array<[string, number]>, mode = 'cash'): Promise<{ order_id: string; invoice_id: string }> {
  const order_id = `QA24-TK-${process.pid}-${++oseq}`;
  await sana.ok(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  g.cook(order_id, lineIds(order_id, lines).map((l) => l.order_item_id));
  const bill = await sana.query<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?order_id=${order_id}`);
  const due = bill.totals_by_mode.find((m) => m.mode_id === mode)!.total_minor;
  await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: mode, direction: 'in', amount_minor: due, expected_due_minor: due, ...(mode === 'cash' ? { tendered_minor: due } : { reference: `QA24${oseq}` }) });
  const after = await sana.query<{ splits: Array<{ totals: { as_paid: { total_minor: number } } }> }>(request, `bill?order_id=${order_id}`);
  const closed = await sana.ok<{ invoice_id: string }>(request, 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: after.splits[0]!.totals.as_paid.total_minor });
  return { order_id, invoice_id: closed.invoice_id };
}

/** Imran's phone goes to `route` (the open sheet: `sheetTable`'s) */
export async function goTo(phone: Page, route: (typeof ROUTES)[number], sheetTable: string): Promise<void> {
  if (route.hash === 'sheet') {
    await phone.evaluate(() => (window.location.hash = '#/tables'));
    await ui.openTable(phone, sheetTable, FLOOR);
    return;
  }
  await phone.evaluate((h) => (window.location.hash = h), route.hash);
  await expect.poll(() => phone.evaluate(() => window.location.hash)).toBe(route.hash);
}

/** the request card that reached the phone (a banner, ACTION) — its Open */
export async function openCard(phone: Page, alert_id: string, what: string): Promise<void> {
  const card = phone.locator(`.abns .abn[data-alert="${alert_id}"]`);
  await expect(card, `${what}: the card reaches the phone`).toBeVisible({ timeout: 20_000 });
  await card.locator('> .btn').click();
}

/** the Approve / Reject dialog of the request is on top and stays; `how` with Imran's PIN answers it (the hub says 200) */
export async function answerDialog(phone: Page, text: string | RegExp, how: 'Approve' | 'Reject', what: string): Promise<void> {
  const dialog = phone.locator('.dlg[role="dialog"]').filter({ hasText: text }).filter({ has: phone.getByRole('button', { name: 'Reject' }) });
  await expect(dialog, `${what}: the Approve / Reject dialog opens`).toBeVisible({ timeout: 10_000 });
  await phone.waitForTimeout(1_000);
  await expect(dialog, `${what}: the dialog stays`).toBeVisible();
  const answered = phone.waitForResponse((r) => r.url().endsWith('/commands/answer-request'));
  await dialog.getByRole('button', { name: how, exact: true }).click();
  const keys = phone.locator('.pin__keys');
  await phone.waitForTimeout(450);
  for (const d of PEOPLE.imran.pin) await keys.locator('.btn', { hasText: new RegExp(`^${d}$`) }).click();
  await keys.getByRole('button', { name: how }).click();
  expect((await answered).status(), `${what}: the answer reaches the hub`).toBe(200);
  // the result card ("Approved" / "Rejected") closes by itself or on Escape
  await phone.keyboard.press('Escape');
  await expect(phone.locator('.dlg[role="dialog"]').filter({ has: phone.getByRole('button', { name: 'Reject' }) })).toHaveCount(0, { timeout: 10_000 });
}

/** Imran's phone, signed in */
export async function imranPhone(browser: Browser, g: GoldenHub, viewport: { width: number; height: number }) {
  const phone = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport });
  await ui.signInLanded(phone.page, PEOPLE.imran.name, PEOPLE.imran.pin, viewport.width < 600); // lane-05 flaky-01: callers go to a screen next
  return phone;
}
