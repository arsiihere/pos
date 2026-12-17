import { expect, test, type APIRequestContext } from '@playwright/test';
import { bootGoldenHub, itemId, PEOPLE, tableId, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';
import { menuTile, railEntry, readyTile, sendCart, takeawayTab } from './02b-support';

// ⚠️ QA28 desk lane (docs/reviews/00-qa27.md, owner rulings 12 and 14 of 17 Dec 2026; 05 v1.0.95, 02b v1.0.66, 01d
// v1.3.42, 01a v2.19), each replayed on one golden hub at the counter (kiosk project; the QA's 1568 × 711 window):
//   QA28-1  the Parking screen starts a parking order itself (New car order → plate, car type → the order screen)
//   QA28-2  a takeaway token is comped from its drawer as a dine-in line is (same sheet, the owner app's reasons, the
//           approval card naming the token, LineComped)
//   QA28-4  #52 a dine-in table's counter lines after the table is paid and cleared are not "Not served" at the day close
// A new step: a test of its own at the end, the hub state built through commands (the Person helper); one shift.

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

const QA = { width: 1568, height: 711 };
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
      data: { command_id: `qa28-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    const body = (await res.json()) as { data?: { result?: unknown }; error?: unknown };
    expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
    return (body.data?.result ?? {}) as T;
  }
  /** a command whose refusal is the point: the status and the body, never an expect */
  async command(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token },
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      data: { command_id: `qa28-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    return { status: res.status(), body: await res.json() };
  }
  async query<T>(request: APIRequestContext, path: string): Promise<T> {
    const res = await request.get(`${g.baseURL}/queries/${path}`, { headers: { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token } });
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { data: T }).data;
  }
}


type BillView = { splits: Array<{ split_no: number; dues_by_mode?: Array<{ mode_id: string; due_minor: number }>; totals: { as_paid: { total_minor: number } } }> };
type KitchenOpen = { unfired_paid: Array<{ order_id: string }>; cooking: Array<{ order_id: string }>; waiting: Array<{ order_id: string; lines: Array<{ name: string }> }>; late: Array<{ order_id: string }> };

/** pays a bill in cash through the hub, split by split (the desk's own commands) */
async function payCash(request: APIRequestContext, p: Person, ref: { seating_id: string } | { order_id: string }): Promise<void> {
  const q = 'seating_id' in ref ? `bill?seating_id=${ref.seating_id}` : `bill?order_id=${ref.order_id}`;
  const v = await p.query<BillView>(request, q);
  for (const s of v.splits) {
    const due = s.dues_by_mode!.find((d) => d.mode_id === 'cash')!.due_minor;
    await p.ok(request, 'AddPayment', { bill_ref: ref, split_no: s.split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
    const v2 = await p.query<BillView>(request, q);
    await p.ok(request, 'CloseSplit', { bill_ref: ref, split_no: s.split_no, expected_total_minor: v2.splits.find((x) => x.split_no === s.split_no)!.totals.as_paid.total_minor });
  }
}

test('open the shift', async ({ request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
});

test('[05 v1.0.95 QA28-4c] #52: T7 with counter items (Raita, Salad): "Not served" while paid and waiting for cleaning, none once the table is cleared', async ({ request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const owais = await new Person('owais', g.tablet).signIn(request);
  const imran = await new Person('imran', g.imranPhone).signIn(request);
  const opened = await owais.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: tableId('T7'), party_size: 2 });
  const order_id = 'QA28-T7';
  const lines = ['Chicken Karahi — Half', 'Raita', 'Salad'];
  await owais.ok(request, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId('T7'), seating_id: opened.seating_id, lines: lines.map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 })) });
  // the kitchen makes all three (the counter's Raita and Salad are ready at once); the waiter serves only the karahi
  g.cook(order_id, lines.map((_, i) => `${order_id}-L${i}`));
  await owais.ok(request, 'MarkServed', { lines: [{ order_id, order_item_ids: [`${order_id}-L0`] }] });
  const before = (await imran.query<{ kitchen_open: KitchenOpen }>(request, 'x-report')).kitchen_open;
  await payCash(request, sana, { seating_id: opened.seating_id });
  const paid = (await imran.query<{ kitchen_open: KitchenOpen }>(request, 'x-report')).kitchen_open;
  const cleaned = await owais.command(request, 'CleanTable', { table_id: tableId('T7'), seating_id: opened.seating_id, unserved_ok: true });
  const after = (await imran.query<{ kitchen_open: KitchenOpen }>(request, 'x-report')).kitchen_open;
  // before the pay and while "Bill paid, waiting for cleaning": the counter lines are done and not served (a warning to tick)
  expect(before.waiting.find((o) => o.order_id === order_id)?.lines.map((l) => l.name)).toEqual(['Raita', 'Salad']);
  expect(paid.waiting.find((o) => o.order_id === order_id)?.lines.map((l) => l.name)).toEqual(['Raita', 'Salad']);
  expect(cleaned.status, JSON.stringify(cleaned.body)).toBe(200);
  // QA27 #52: once the table is cleared, none of its lines is "Not served" (nor cooking, late or paid-not-fired)
  expect(after, 'QA28-4c: a paid, cleared table is not "Not served"').toEqual({ unfired_paid: [], cooking: [], waiting: [], late: [] });
});

test('[02b v1.0.66 QA28-1] #29: the Parking screen starts a parking order itself (New car order → plate → the order screen → Paye → Send)', async ({ browser }) => {
  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: QA });
  try {
    const page = s.page;
    await ui.signIn(page, PEOPLE.sana.name, PEOPLE.sana.pin);
    // the Parking screen (05a §3.6: the open-orders list) — never through Dine in
    await page.evaluate(() => (window.location.hash = '#/orders'));
    const newCar = page.locator('[data-new-car]');
    await expect(newCar, 'QA28-1: New car order on the Parking screen').toBeVisible({ timeout: 15_000 });
    await expect(newCar).toHaveText('New car order');
    await newCar.click();
    const dlg = page.locator('[role="dialog"]').last();
    // the sheet opens on Parking: the plate and the car type, then Next
    await dlg.locator('input.inp--plate').fill('QA 2801');
    await dlg.locator('.bchip', { hasText: 'Sedan' }).click();
    await dlg.getByRole('button', { name: 'Next' }).click();
    await expect(page, 'QA28-1: the parking order screen').toHaveURL(/#\/order\/parking\//, { timeout: 15_000 });
    await menuTile(page, 'Paye').click();
    await sendCart(page, 'en');
    await expect(page.locator('.token .plate'), 'QA28-1: the car\'s order is sent').toHaveText('QA 2801', { timeout: 15_000 });
  } finally {
    await s.context.close();
  }
});

test('[02b v1.0.66 QA28-2, QA28-3] #39, #47: a takeaway token comped from its drawer — the owner app\'s reasons, the approval card names the token, then LineComped', async ({ browser, request }) => {
  const sana = await new Person('sana', g.counter1).signIn(request);
  const order_id = 'QA28-TK';
  const lines = ['Naan', 'Chai'].map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 }));
  const { token } = await sana.ok<{ token: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines });
  const s = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: QA });
  try {
    const page = s.page;
    await ui.signIn(page, PEOPLE.sana.name, PEOPLE.sana.pin);
    await takeawayTab(page);
    const strip = page.locator('.tk-rstrip');
    if ((await strip.count()) > 0 && (await readyTile(page, String(token)).count()) === 0 && (await railEntry(page, String(token)).count()) === 0) await strip.locator('.tk-rstrip__q').click();
    await railEntry(page, String(token)).first().click();
    const drawer = page.locator('section.tk-drawer');
    await expect(drawer).toBeVisible();
    // QA28-2: Comp on the token, then the line
    await drawer.locator('[data-comp]').click();
    await drawer.locator(`[data-comp-line="${order_id}-L0"]`).click();
    const sheet = page.locator('[role="dialog"]').last();
    await expect(sheet).toContainText('Give Naan free?');
    // QA28-3: the owner app's reasons, never the built-in Late / Wrong item / Quality
    const chips = await sheet.locator('.chips').first().locator('button.chip').allTextContents();
    expect(chips.slice(0, 4), 'QA28-3: the owner app list').toEqual(['Guest (free)', 'Remake / quality', 'Staff meal', 'Owner meal']);
    expect(chips).not.toContain('Late');
    await sheet.locator('button.chip', { hasText: 'Remake / quality' }).click();
    const sent = page.waitForResponse((r) => r.url().endsWith('/commands/comp-line'));
    await sheet.locator('.btn--primary').click();
    const body = (await (await sent).json()) as { data?: { result?: { alert_id?: string; pending?: boolean } } };
    const result = body.data?.result ?? {};
    if (result.pending === true) {
      // the request card names the token and the owner app's reason (one rule with the void card)
      const imran = await new Person('imran', g.imranPhone).signIn(request);
      const inbox = await imran.query<{ alerts: Array<{ alert_id: string; card: { details: Record<string, unknown> | null } | null }> }>(request, 'alerts-inbox?state=open');
      const card = inbox.alerts.find((a) => a.alert_id === result.alert_id)?.card;
      expect(card?.details?.['identifier'], 'QA28-2: the comp card names the token').toBe(`#${token}`);
      expect(card?.details?.['reason'], 'QA28-3: the owner app reason').toBe('Remake / quality');
      const ok = await imran.command(request, 'AnswerRequest', { alert_id: result.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    }
    // done: the Naan is comped on the hub (LineComped), as a dine-in comp
    await sana.signIn(request); // the screen's sign-in took Sana's API session on Counter 1
    const comped = async () => (await sana.query<{ lines: Array<{ order_item_id: string; comped_units: number }> }>(request, `order-view?order_id=${order_id}`)).lines.find((l) => l.order_item_id === `${order_id}-L0`)?.comped_units ?? 0;
    await expect.poll(comped, { timeout: 15_000, message: 'QA28-2: LineComped' }).toBe(1);
  } finally {
    await s.context.close();
  }
});
