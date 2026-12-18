import { expect, test, type APIRequestContext } from '@playwright/test';
import { bootGoldenHub, itemId, PEOPLE, tableId, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 05 v1.0.88 QA24 desk rows (docs/reviews/00-qa24.md), each replayed on its own golden hub at the counter (kiosk):
//   QA24-16 a comped dish on an equal split: every share's receipt prints it "Free" (was person 1 "Paye 0", person 2 nothing)
//   QA24-14 a Kheer-only token (a counter station, "Ready at once"): the tile, the token sheet and the receipt read "Ready now"
//   QA23-8  after a return's approval the counter's give-back reads "Why? Other · <the note>"
// A new step: a test of its own below, the hub state built through commands (the Person helper). Serial: one shift.

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

let g: GoldenHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'kiosk') return;
  g = await bootGoldenHub();
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'kiosk', 'its own golden hub, at the counter');
});

let seq = 0;
class Person {
  token = '';
  constructor(
    readonly who: Who,
    readonly device: GoldenDevice,
  ) {}
  async signIn(request: APIRequestContext): Promise<this> {
    const r = await request.post(`${g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${this.device.token}` }, data: { staff_id: PEOPLE[this.who].staff_id, pin: PEOPLE[this.who].pin, takeover: true } });
    expect(r.status(), await r.text()).toBe(200);
    this.token = ((await r.json()) as { data: { session_token: string } }).data.session_token;
    return this;
  }
  async ok<T = Record<string, unknown>>(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<T> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token },
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `qa24-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    const body = (await res.json()) as { data?: { result?: unknown }; error?: unknown };
    expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
    return (body.data?.result ?? {}) as T;
  }
  async query<T>(request: APIRequestContext, path: string): Promise<T> {
    const res = await request.get(`${g.baseURL}/queries/${path}`, { headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token } });
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { data: T }).data;
  }
}

type BillView = { splits: Array<{ split_no: number; dues_by_mode?: Array<{ mode_id: string; due_minor: number }>; totals: { as_paid: { total_minor: number } } }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> };

/** a takeaway of `items`, paid in cash and closed; its token and receipt */
async function paidToken(request: APIRequestContext, sana: Person, order_id: string, items: string[]): Promise<{ token: number; invoice_id: string }> {
  const r = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: items.map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 })) });
  const v = await sana.query<BillView>(request, `bill?order_id=${order_id}`);
  const due = v.totals_by_mode.find((t) => t.mode_id === 'cash')!.total_minor;
  await sana.ok(request, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  const inv = await sana.ok<{ invoice_id: string }>(request, 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due });
  return { token: r.token, invoice_id: inv.invoice_id };
}

test('open the shift', async ({ request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});

test('[05 v1.0.88 QA24-16] T1 Paye and Halwa Puri comped, Karahi paid, 2 equal shares: BOTH receipts list "1 Paye Free" and "1 Halwa Puri Free"; no bare "0"', async ({ request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const owais = await new Person('owais', g.tablet).signIn(request);
  const imran = await new Person('imran', g.imranPhone).signIn(request);
  const opened = await owais.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: tableId('T1'), party_size: 2 });
  const order_id = 'QA24-T1';
  const lines = ['Paye', 'Halwa Puri', 'Chicken Karahi — Half'];
  await owais.ok(request, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId('T1'), seating_id: opened.seating_id, lines: lines.map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 })) });
  for (const i of [0, 1]) {
    const c = await imran.ok<{ pending?: boolean; alert_id?: string }>(request, 'CompLine', { order_item_id: `${order_id}-L${i}`, units: 1, reason_code: 'quality' });
    if (c.pending === true) await imran.ok(request, 'AnswerRequest', { alert_id: c.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  }
  const ref = { seating_id: opened.seating_id };
  await sana.ok(request, 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 });
  const mark = g.mark();
  const refs: string[] = [];
  for (const split_no of [1, 2]) {
    const v = await sana.query<BillView>(request, `bill?seating_id=${opened.seating_id}`);
    const due = v.splits.find((x) => x.split_no === split_no)!.dues_by_mode!.find((d) => d.mode_id === 'cash')!.due_minor;
    await sana.ok(request, 'AddPayment', { bill_ref: ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
    const v2 = await sana.query<BillView>(request, `bill?seating_id=${opened.seating_id}`);
    const inv = await sana.ok<{ invoice_id: string; invoice_ref?: string }>(request, 'CloseSplit', { bill_ref: ref, split_no, expected_total_minor: v2.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
    refs.push(inv.invoice_id);
    await sana.ok(request, 'PrintBillDocument', { doc: 'receipt', ref_id: inv.invoice_id });
  }
  const papers = g.jobs(mark).filter((j) => j.text.includes('Chicken Karahi'));
  expect(papers.length, papers.map((j) => j.text).join('\n----\n')).toBeGreaterThanOrEqual(2);
  for (const p of papers) {
    expect(p.text, `QA24-16: the comped Paye\n${p.text}`).toMatch(/^ ?1 Paye\s+Free$/m);
    expect(p.text, `QA24-16: the comped Halwa Puri\n${p.text}`).toMatch(/^ ?1 Halwa Puri\s+Free$/m);
    expect(p.text, `QA24-16: never a bare 0 beside a dish\n${p.text}`).not.toMatch(/^ ?\d+ [A-Za-z].*\s0$/m);
  }
});

test('[05 v1.0.88 QA24-14] a Kheer-only token: its cooking tile, its sheet ("Ready by", the Kheer\'s line) and its receipt read "Ready now", never a time', async ({ browser, request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const mark = g.mark();
  const { token } = await paidToken(request, sana, 'QA24-TK', ['Kheer']);
  const receipt = g.jobs(mark).find((j) => j.text.includes('Kheer'));
  expect(receipt?.text, 'the receipt (QA21-11)').toMatch(/Ready now/);
  const open = await sana.query<{ orders: Array<{ token: number | null; ready_now?: boolean }> }>(request, 'open-orders?order_type=takeaway');
  expect(open.orders.find((o) => o.token === token)?.ready_now, 'the hub: the same rule as the receipt').toBe(true);
  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1568, height: 711 } });
  try {
    await ui.signIn(s.page, PEOPLE.sana.name, PEOPLE.sana.pin);
    await s.page.evaluate(() => (window.location.hash = '#/takeaway'));
    const tile = s.page.locator('[data-token]', { hasText: String(token) }).first();
    await expect(tile.locator('[data-ready-now]'), 'QA24-14: the cooking tile').toHaveText('Ready now', { timeout: 15_000 });
    await expect(tile, 'QA24-14: no time on the tile').not.toContainText(/\d:\d\d [AP]M/);
    await tile.click();
    const sheet = s.page.locator('.tk-drawer');
    await expect(sheet.locator('.tk-facts .tk-fact').first(), 'QA24-14: "Ready by" reads Ready now').toContainText('Ready now');
    await expect(sheet, 'QA24-14: no "Ready by <time>" anywhere on the sheet').not.toContainText(/Ready by \d/);
  } finally {
    await s.context.close();
  }
});

test('[05 v1.0.88 QA23-8] a return with reason Other and a note: after approval the counter\'s give-back reads "Other · Guest changed mind before cooking"', async ({ browser, request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const imran = await new Person('imran', g.imranPhone).signIn(request);
  const { token, invoice_id } = await paidToken(request, sana, 'QA24-RT', ['Halwa Puri']);
  const ret = await sana.ok<{ pending: { alert_id: string } }>(request, 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: 'QA24-RT-L0', units: 1 }], reason_code: 'other', note: 'Guest changed mind before cooking' });
  await imran.ok(request, 'AnswerRequest', { alert_id: ret.pending.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1920, height: 1080 } });
  try {
    await ui.signIn(s.page, PEOPLE.sana.name, PEOPLE.sana.pin);
    await s.page.evaluate(() => (window.location.hash = '#/bills'));
    await expect(s.page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
    await s.page.getByRole('button', { name: /^Paid · my shift/ }).click();
    const row = s.page.locator('[data-paid-row]').filter({ has: s.page.locator('.dk-id', { hasText: new RegExp(`(^|\\D)${token}$`) }) }).first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.click();
    await expect(s.page.locator('[data-ret-why]'), 'QA23-8: the give-back names the note').toHaveText('Other · Guest changed mind before cooking · 1 × Halwa Puri', { timeout: 10_000 });
  } finally {
    await s.context.close();
  }
});
