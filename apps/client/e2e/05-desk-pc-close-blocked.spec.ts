import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { bootGoldenHub, itemId, PEOPLE, tableId, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 05 v1.0.105 PC-1 – PC-3 (02q QA P1-4, MAJOR, money), on one golden hub at the counter (kiosk): the cash is written,
// the close is refused because a void was asked in between, and the desk said "Not paid — nothing was taken · Can't
// close yet: {reasons}" and offered the whole bill as change.
//   PC-1  a void waiting before Paid: no method can be picked, the pay column names the dish; it clears by itself
//   PC-2  the void asked between AddPayment and CloseSplit: "Rs X is taken. The bill can't close yet: …", no amount box
//   PC-3  the void refused by the manager: the OTHER counter closes the bill, one AddPayment over the whole story, the
//         shift's cash = the float + the bill
// A new step: a test of its own at the end, the hub state built through commands (the Person helper).
// Fail-first: `desk-pc-close-blocked.test.tsx` has each row's red run (PC-2 "Not paid — nothing was taken").

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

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
      data: { command_id: `pc-${process.pid}-${seq}`, tenant_id: g.tenant_id, branch_id: g.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: PEOPLE[this.who].staff_id, device_id: this.device.device_id },
    });
    const body = (await res.json()) as { data?: { result?: unknown }; error?: unknown };
    expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
    return (body.data?.result ?? {}) as T;
  }
}

const deskRow = (page: Page, id: RegExp) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: id }) });
async function openOnDesk(page: Page, id: RegExp): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(deskRow(page, id).first()).toBeVisible({ timeout: 15_000 });
  await deskRow(page, id).first().click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(id, { timeout: 15_000 });
  await page.waitForTimeout(700); // DU-14: keys are ignored for 600 ms after a bill opens
}
const payments = () => g.hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'PaymentAdded' ORDER BY seq").all() as Array<{ payload: string }>;

const T3 = /^(Table )?(T)?3$/;
test('[05 v1.0.105 PC-1, PC-2, PC-3] a void asked around Paid: the desk names it, says the cash is in, and another counter closes the bill with no second payment', async ({ browser, request }) => {
  const owais = await new Person('owais', g.tablet).signIn(request);
  const imran = await new Person('imran', g.imranPhone).signIn(request);
  const { seating_id } = await owais.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: tableId('T3'), party_size: 2 });
  const order_id = 'PC-T3';
  await owais.ok(request, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId('T3'), seating_id, lines: ['Paye', 'Chai'].map((n, i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(n), quantity: 1 })) });
  g.cook(order_id, [`${order_id}-L0`]);
  await owais.ok(request, 'RequestBill', { table_id: tableId('T3'), seating_id });
  const askVoid = async (): Promise<string> =>
    (await owais.ok<{ pending: Array<{ alert_id: string }> }>(request, 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: `${order_id}-L0`, disposition: 'wastage' }] })).pending[0]!.alert_id;
  const refuse = (alert_id: string) => imran.ok(request, 'AnswerRequest', { alert_id, decision: 'reject', method: 'pin', pin: PEOPLE.imran.pin, reason_code: 'other', note: 'the guest keeps it' });

  const one = await ui.screenOn(browser, g.baseURL, g.counter1, { viewport: { width: 1568, height: 711 } });
  const two = await ui.screenOn(browser, g.baseURL, g.counter2, { viewport: { width: 1568, height: 711 } });
  try {
    await ui.signIn(one.page, PEOPLE.sana.name, PEOPLE.sana.pin);
    const sana = await new Person('sana', g.counter1).signIn(request);
    await sana.ok(request, 'OpenShift', { float_minor: 500_000, as_drawer: true });
    await one.page.reload();
    if (await one.page.getByText('Who is signing in?').waitFor({ timeout: 3_000 }).then(() => true, () => false)) await ui.signInLanded(one.page, PEOPLE.sana.name, PEOPLE.sana.pin);
    const pay = one.page.locator('.dk-pay');

    // PC-1
    const first = await askVoid();
    await openOnDesk(one.page, T3);
    await expect(pay).toContainText('waiting for void approval: Paye', { timeout: 10_000 });
    await one.page.keyboard.press('/');
    await expect(one.page.locator('.tk-notes')).toHaveCount(0);
    await refuse(first);
    await expect(pay).not.toContainText('waiting for void approval', { timeout: 10_000 });

    // PC-2: the void lands after the money, before the close
    let second = '';
    await one.page.route('**/commands/close-split', async (route) => {
      if (second === '') second = await askVoid();
      await route.continue();
    });
    await one.page.keyboard.press('/');
    await one.page.locator('.tk-notes button').first().click(); // Exact
    await one.page.locator('.dk-paid').click();
    await expect(pay.locator('[data-taken]')).toContainText(/Rs [\d,]+ is taken\. The bill can't close yet: .*Paye/, { timeout: 10_000 });
    await expect(pay).not.toContainText('nothing was taken');
    await expect(pay).not.toContainText(/[{}]/);
    await expect(one.page.locator('.tk-tendered')).toHaveCount(0);
    await expect(one.page.locator('.dk-paid')).toHaveAttribute('aria-disabled', 'true');
    expect(payments()).toHaveLength(1);

    // PC-3: Sana leaves the bill; the manager says no; Ali, at Counter 2, closes it
    await openAway(one.page);
    await refuse(second);
    await ui.signIn(two.page, PEOPLE.ali.name, PEOPLE.ali.pin);
    const ali = await new Person('ali', g.counter2).signIn(request);
    await ali.ok(request, 'OpenShift', { float_minor: 0, as_drawer: true });
    await two.page.reload();
    if (await two.page.getByText('Who is signing in?').waitFor({ timeout: 3_000 }).then(() => true, () => false)) await ui.signInLanded(two.page, PEOPLE.ali.name, PEOPLE.ali.pin);
    await openOnDesk(two.page, T3);
    await expect(two.page.locator('.dk-pay')).toContainText('Nothing left to pay', { timeout: 10_000 });
    const closed = two.page.waitForResponse((r) => r.url().endsWith('/commands/close-split'));
    await two.page.locator('.dk-paid').click();
    expect((await closed).status()).toBe(200);
    expect(payments(), 'one AddPayment over the whole story').toHaveLength(1);
    const paid = JSON.parse(payments()[0]!.payload) as { amount_minor: number; shift_id: string };
    const bill = g.hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'InvoiceIssued' ORDER BY seq DESC").get() as { payload: string };
    expect(bill.payload).toContain(`"total_minor":${paid.amount_minor}`);
    const drawer = g.hub.deps.db.prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').get(paid.shift_id) as { expected_cash_minor: number };
    expect(drawer.expected_cash_minor, "Sana's drawer: the float + the bill, once").toBe(500_000 + paid.amount_minor);
  } finally {
    await one.context.close();
    await two.context.close();
  }
});

/** the cashier leaves the bill (its hold goes with it) */
async function openAway(page: Page): Promise<void> {
  const stopped = page.waitForResponse((r) => r.url().endsWith('/commands/stop-paying'), { timeout: 10_000 }).catch(() => null);
  await page.evaluate(() => (window.location.hash = '#/orders'));
  await stopped;
}
