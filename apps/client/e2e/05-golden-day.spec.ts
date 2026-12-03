import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { bootGoldenHub, itemId, PEOPLE, priceOf, tableId, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';

// ⚠️ 05 v1.0.57 THE GOLDEN DAY (docs/reviews/05-desk-qa6.md, lead triage process (1), binding): QA6's day replayed on
// the RUSH seed (golden-fixture.ts: QA's menu, prices, billing, people and devices) on a hub of its own. Two cashiers
// (Sana on Counter 1, Ali on Counter 2), Owais's tablet and Imran's phone play the day; the test keeps its OWN LEDGER
// (the money it handed over, computed here from the menu prices and the branch rules — never read back from the hub)
// and asserts every screen figure and every slip against it: footers and done screens, the Paid list per invoice,
// "Paid · my shift", the shift close, the day close, the Money trail, receipts, credit notes and the day report.
//
// Ledger rules (the RUSH billing): service charge on the items after the discount; tax on items + service charge at
// the method's rate (cash 16 %, every other method 5 %); every method's total is whole rupees, to the nearest (R-Q1). A bill keeps the service charge % it was OPENED with (R6-1).

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

const RS = 100;
const rs = (minor: number) => `Rs ${Math.round(minor / RS).toLocaleString('en-PK')}`;

// ------------------------------------------------------------------------------------------------ the ledger

type Lines = Array<[string, number]>;
const itemsOf = (lines: Lines) => lines.reduce((a, [name, q]) => a + priceOf(name) * q, 0);
/** the bill's total at a method class, from the menu prices, its opening service charge and its discount */
function priced(items: number, sc_bp: number, cls: 'cash' | 'digital', discount = 0): { service: number; tax: number; exact: number; total: number } {
  const base = items - discount;
  const service = Math.round((base * sc_bp) / 10_000);
  const tax = Math.round(((base + service) * (cls === 'cash' ? 1_600 : 500)) / 10_000);
  const exact = base + service + tax;
  return { service, tax, exact, total: Math.round(exact / RS) * RS };
}

interface LedgerBill {
  label: string;
  lines: Lines;
  sc_bp: number;
  ref: { seating_id: string } | { order_id: string };
  order_ids: string[];
}
const ledger = {
  bills: new Map<string, LedgerBill>(),
  /** each invoice as it was paid: who took the money, how much, when (hub clock) */
  invoices: [] as Array<{ bill: string; by: Who; minor: number; at: number; mode: string }>,
  /** each person's drawer: cash in − change − refunds − drops (approved or pending) ± petty */
  drawer: { sana: 0, ali: 0 } as Record<'sana' | 'ali', number>,
};

// ------------------------------------------------------------------------------------------------ the people

let g: GoldenHub;
let seq = 0;

interface Reply {
  status: number;
  body: { data?: { result?: Record<string, unknown> } & Record<string, unknown>; error?: { code: string; details?: Record<string, unknown> } };
}

/** a person signed in on their own device (POST /auth/pin); a browser sign-in on the same device takes the session over */
class Person {
  token = '';
  constructor(
    readonly who: Who,
    readonly device: GoldenDevice,
  ) {}
  get staff_id() {
    return PEOPLE[this.who].staff_id;
  }
  async signIn(request: APIRequestContext): Promise<this> {
    const r = await request.post(`${g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${this.device.token}` }, data: { staff_id: this.staff_id, pin: PEOPLE[this.who].pin, takeover: true } });
    expect(r.status(), `sign-in ${this.who}: ${await r.text()}`).toBe(200);
    this.token = ((await r.json()) as { data: { session_token: string } }).data.session_token;
    return this;
  }
  private headers() {
    return { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token };
  }
  async command(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<Reply> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: this.headers(),
      data: {
        command_id: `golden-${process.pid}-${seq}`,
        tenant_id: g.tenant_id,
        branch_id: g.branch_id,
        command_type: type,
        payload,
        // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
        occurred_at: Date.now(),
        actor_id: this.staff_id,
        device_id: this.device.device_id,
      },
    });
    return { status: res.status(), body: (await res.json()) as Reply['body'] };
  }
  async ok<T = Record<string, unknown>>(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<T> {
    const r = await this.command(request, type, payload);
    expect(r.status, `${type} (${this.who}): ${JSON.stringify(r.body.error)}`).toBe(200);
    return (r.body.data?.result ?? {}) as T;
  }
  async query<T>(request: APIRequestContext, path: string): Promise<T> {
    const res = await request.get(`${g.baseURL}/queries/${path}`, { headers: this.headers() });
    expect(res.status(), `${path} (${this.who}): ${await res.text()}`).toBe(200);
    return ((await res.json()) as { data: T }).data;
  }
}

let sana: Person;
let ali: Person;
let owais: Person;
let imran: Person;

// ------------------------------------------------------------------------------------------------ hub reads

interface Summary {
  rows: Array<{ kind: string; minor: number; key?: string; rate_bp?: number }>;
  total_minor: number;
  total_key: string;
  paid_minor: number;
  left_minor: number;
  left_key: string;
  after_return_minor: number | null;
}
interface BillView {
  bill_id: string | null;
  state: string;
  service_charge: { rate_bp: number; removed: boolean };
  totals_by_mode: Array<{ mode_id: string; total_minor: number | null }>;
  splits: Array<{ split_no: number; state: string; balance_minor: number; dues?: { cash_due_minor: number }; dues_by_mode?: Array<{ mode_id: string; due_minor: number }>; payments: Array<{ payment_id: string; mode_id: string; direction: string; amount_minor: number }>; invoice: { invoice_id: string; invoice_ref?: string } | null }>;
  lines: Array<{ order_item_id: string; name: string; units: number }>;
  summary: Summary;
  summary_by_mode: Record<string, Summary>;
}
const refQuery = (ref: LedgerBill['ref']) => Object.entries(ref).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const billOf = (request: APIRequestContext, b: LedgerBill, as: Person = sana) => as.query<BillView>(request, `bill?${refQuery(b.ref)}`);
const dueAt = (v: BillView, mode: string) => v.totals_by_mode.find((t) => t.mode_id === mode)?.total_minor ?? null;

// ------------------------------------------------------------------------------------------------ the floor

let oseq = 0;
const oid = (label: string) => `GD-${label.replace(/\W/g, '')}-${++oseq}`;
const lineIds = (order_id: string, lines: Lines) => lines.map(([name, quantity], i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(name), quantity }));

async function dineIn(request: APIRequestContext, label: string, tables: string[], lines: Lines, sc_bp: number, party = 4): Promise<LedgerBill> {
  const [first, ...rest] = tables.map(tableId);
  const opened = await owais.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: first!, party_size: party });
  for (const t of rest) await owais.ok(request, 'MergeTables', { into_table_id: first!, into_seating_id: opened.seating_id, table_id: t, table_seating_id: null });
  const order_id = oid(label);
  await owais.ok(request, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: first!, seating_id: opened.seating_id, lines: lineIds(order_id, lines) });
  g.cook(order_id, lineIds(order_id, lines).map((l) => l.order_item_id));
  const b: LedgerBill = { label, lines, sc_bp, ref: { seating_id: opened.seating_id }, order_ids: [order_id] };
  ledger.bills.set(label, b);
  return b;
}

async function key(request: APIRequestContext, label: string, lines: Lines, sc_bp: number, o: { plate?: string; name?: string } = {}): Promise<LedgerBill & { token: number | null }> {
  const order_id = oid(label);
  const extra = o.plate !== undefined ? { order_type: 'parking', parking: { car_number: o.plate, car_type: 'sedan' } } : { order_type: 'takeaway', takeaway: { customer_name: o.name ?? 'Walk-in' } };
  const r = await sana.ok<{ token?: number }>(request, 'SubmitOrder', { order_id, ...extra, lines: lineIds(order_id, lines) });
  g.cook(order_id, lineIds(order_id, lines).map((l) => l.order_item_id));
  const b = { label, lines, sc_bp, ref: { order_id }, order_ids: [order_id], token: r.token ?? null };
  ledger.bills.set(label, b);
  return b;
}


// ------------------------------------------------------------------------------------------------ money

const minutes = (n: number) => g.hub.clock.advance(n * 60_000);
const now = () => g.hub.clock.branchNow();
let codeNo = 0;
const cardCode = () => `QA${String(++codeNo).padStart(4, '0')}`;

/** `p` takes `amount` (default: the split's whole due at the mode) on a split; cash is tendered exactly. Returns the amount. */
async function take(request: APIRequestContext, p: Person, b: LedgerBill, mode: string, o: { split_no?: number; amount?: number; tendered?: number } = {}): Promise<number> {
  const v = await billOf(request, b, p);
  const s = v.splits.find((x) => x.state === 'open' && (o.split_no === undefined || x.split_no === o.split_no))!;
  const open = v.splits.filter((x) => x.state === 'open').length;
  const due = (open > 1 ? s.dues_by_mode?.find((d) => d.mode_id === mode)?.due_minor : undefined) ?? dueAt(v, mode)!;
  const amount = o.amount ?? due;
  await p.ok(request, 'AddPayment', {
    bill_ref: b.ref,
    split_no: s.split_no,
    mode_id: mode,
    direction: 'in',
    amount_minor: amount,
    expected_due_minor: due,
    ...(mode === 'cash' ? { tendered_minor: o.tendered ?? amount } : { reference: cardCode() }),
  });
  if (mode === 'cash' && (p.who === 'sana' || p.who === 'ali')) ledger.drawer[p.who] += amount;
  // a part payment: the counter lets the bill go (the next person may pay at another counter)
  if (amount < due) await p.ok(request, 'StopPaying', { bill_id: (await billOf(request, b, p)).bill_id! });
  return amount;
}

/** closes the split (its as-paid total); records the invoice in the ledger under each payer's own money */
async function closeSplit(request: APIRequestContext, p: Person, b: LedgerBill, split_no = 1): Promise<{ invoice_id: string; invoice_ref: string }> {
  const v = await billOf(request, b, p);
  const s = v.splits.find((x) => x.split_no === split_no)!;
  const r = await p.ok<{ invoice_id: string; invoice_ref: string; totals?: unknown }>(request, 'CloseSplit', { bill_ref: b.ref, split_no, expected_total_minor: (s as unknown as { totals: { as_paid: { total_minor: number } } }).totals.as_paid.total_minor });
  return r;
}

// ------------------------------------------------------------------------------------------------ screens

async function deviceScreen(browser: Browser, device: GoldenDevice, viewport = { width: 1920, height: 1080 }): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(`${g.baseURL}/staff/?lang=en`);
  await page.evaluate(
    (keys) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pos-device', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('device');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('device', 'readwrite');
          for (const [k, v] of Object.entries(keys)) tx.objectStore('device').put(v, k);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    { token: device.token, device_id: device.device_id, device_type: device.device_type },
  );
  await page.goto(`${g.baseURL}/staff/?lang=en`);
  return { context, page };
}

/** signs `p` in on the page (its own device) and takes the session for the API too */
async function signInScreen(page: Page, p: Person, onKiosk = p.device.device_type !== 'phone'): Promise<void> {
  const pad = page.locator('.pin__keys');
  // a person signs in on another device's screen too (Imran on Counter 2): a kiosk lists the names first
  if (onKiosk) await page.locator('.who__t', { hasText: PEOPLE[p.who].name }).click();
  const enter = async () => {
    const answer = page.waitForResponse((r) => r.url().endsWith('/auth/pin'));
    for (const digit of PEOPLE[p.who].pin) await pad.locator('.btn', { hasText: new RegExp(`^${digit}$`) }).click();
    await pad.locator('.btn--primary').click();
    return answer;
  };
  let res = await enter();
  // someone else is still signed in on this device (Ali on Counter 2 since the day before): the screen says so and the
  // PIN typed again takes the device over (SignIn's takeover)
  if (res.status() === 409 && (await res.text()).includes('DEVICE_SESSION_ACTIVE')) res = await enter();
  expect(res.status(), `${p.who} signs in: ${await res.text()}`).toBe(200);
  p.token = ((await res.json()) as { data: { session_token: string } }).data.session_token;
  await expect(pad).toHaveCount(0);
}

// ------------------------------------------------------------------------------------------------ the day

test.beforeAll(async ({ request }, info) => {
  if (info.project.name !== 'kiosk') return;
  g = await bootGoldenHub();
  sana = await new Person('sana', g.counter1).signIn(request);
  ali = await new Person('ali', g.counter2).signIn(request);
  owais = await new Person('owais', g.tablet).signIn(request);
  imran = await new Person('imran', g.imranPhone).signIn(request);
  await sana.ok(request, 'OpenShift', { float_minor: 5_000 * RS, as_drawer: true });
  await ali.ok(request, 'OpenShift', { float_minor: 5_000 * RS, as_drawer: true });
  ledger.drawer.sana = 5_000 * RS;
  ledger.drawer.ali = 5_000 * RS;
});

test.afterAll(async () => {
  await g?.close();
});

test.beforeEach(({ request }, info) => {
  void request; // Playwright needs a destructured fixture first
  test.skip(info.project.name !== 'kiosk', 'the golden day runs once, at the counter (kiosk)');
  test.setTimeout(240_000);
});

test('[05 v1.0.57 golden day 1 · R6-1 BLOCKER] the service charge 5 % → 10 % → 5 % with bills open: T12 Rs 3,240 and LEB 118 Rs 1,255 stay; Token 11 opened at 10 % stays Rs 332; every view reads the bill\'s own rate', async ({ request, browser }) => {
  // the rush: T12 (Owais), LEB 118 (parking, Sana) — opened at 5 %
  const t12 = await dineIn(request, 'T12', ['T12'], [['Seekh Kabab ×6', 2], ['Naan', 4], ['Soft drink', 2]], 500, 6);
  const leb = await key(request, 'LEB 118', [['Chicken Tikka', 1], ['Soft drink', 2], ['Naan', 2]], 500, { plate: 'LEB 118' });
  expect(priced(itemsOf(t12.lines), 500, 'cash').total).toBe(3_240 * RS);
  expect(priced(itemsOf(leb.lines), 500, 'cash').total).toBe(1_255 * RS);

  // Arsalan sets the service charge to 10 %: only bills opened after it
  await g.setServiceCharge(1_000);
  const tok11 = await key(request, 'Token 11', [['Chai', 1], ['Soft drink', 1]], 1_000, { name: 'Walk-in' });
  expect(priced(itemsOf(tok11.lines), 1_000, 'cash').total).toBe(332 * RS);
  for (const b of [t12, leb, tok11]) {
    const v = await billOf(request, b);
    expect.soft(dueAt(v, 'cash'), `${b.label} cash due after 5 → 10 %`).toBe(priced(itemsOf(b.lines), b.sc_bp, 'cash').total);
    expect.soft(dueAt(v, 'card'), `${b.label} card due after 5 → 10 %`).toBe(priced(itemsOf(b.lines), b.sc_bp, 'digital').total);
    expect.soft(v.service_charge.rate_bp, `${b.label} rate`).toBe(b.sc_bp);
  }
  // and back to 5 %: Token 11 keeps its 10 %
  await g.setServiceCharge(500);
  for (const b of [t12, leb, tok11]) {
    const v = await billOf(request, b);
    expect.soft(dueAt(v, 'cash'), `${b.label} cash due after 10 → 5 %`).toBe(priced(itemsOf(b.lines), b.sc_bp, 'cash').total);
    expect.soft(v.summary_by_mode['cash']?.total_minor, `${b.label} footer total`).toBe(priced(itemsOf(b.lines), b.sc_bp, 'cash').total);
  }
  // the desk's open pane on Counter 1 (Sana): LEB 118 at Rs 1,255 before any method is picked
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    await signInScreen(c1.page, sana);
    await c1.page.evaluate(() => (window.location.hash = '#/bills'));
    await c1.page.locator('.dk-rail').getByText('LEB 118').first().click();
    await expect.soft(c1.page.locator('[data-summary] [data-foot-total]')).toContainText(rs(1_255 * RS));
  } finally {
    await c1.context.close();
  }
});

interface PaidRowRead {
  bill_id: string | null;
  identifier: string;
  state: string;
  total_minor: number;
  invoices: Array<{ invoice_ref: string; total_minor: number; paid_at: number; paid_by_name: string | null; mine: boolean; payers?: Array<{ name: string; amount_minor: number; mine: boolean }> }>;
}

test('[05 v1.0.57 golden day 2 · R6-3] a split paid by two cashiers, a part payment finished by the other cashier, a mixed bill: the Paid list is built from INVOICES (each its payers, amounts, paid time); "Paid · my shift" holds my invoices and my money only', async ({ request, browser }) => {
  // T11: split by items; split 1 (Seekh + Naan) Sana in cash at 1:47; split 2 (Daal + Raita) Ali by card at 1:49
  const t11 = await dineIn(request, 'T11', ['T11'], [['Seekh Kabab ×6', 1], ['Naan', 4], ['Daal Chana', 1], ['Raita', 1]], 500);
  const v11 = await billOf(request, t11);
  const ids = (n: string) => v11.lines.filter((l) => l.name === n).map((l) => ({ order_item_id: l.order_item_id, units: l.units }));
  await sana.ok(request, 'SetSplits', { bill_ref: t11.ref, mode: 'items', splits: [{ split_no: 1, lines: [...ids('Seekh Kabab ×6'), ...ids('Naan')] }, { split_no: 2, lines: [...ids('Daal Chana'), ...ids('Raita')] }] });
  minutes(2);
  const s1 = priced(priceOf('Seekh Kabab ×6') + 4 * priceOf('Naan'), 500, 'cash').total;
  expect(await take(request, sana, t11, 'cash', { split_no: 1 })).toBe(s1);
  const inv1 = await closeSplit(request, sana, t11, 1);
  const at1 = now();
  ledger.invoices.push({ bill: 'T11', by: 'sana', minor: s1, at: at1, mode: 'cash' });
  minutes(2);
  const s2 = priced(priceOf('Daal Chana') + priceOf('Raita'), 500, 'digital').total;
  expect(await take(request, ali, t11, 'card', { split_no: 2 })).toBe(s2);
  const inv2 = await closeSplit(request, ali, t11, 2);
  const at2 = now();
  ledger.invoices.push({ bill: 'T11', by: 'ali', minor: s2, at: at2, mode: 'card' });

  // Token 9: Ali takes Rs 500 cash, Sana finishes it in cash (one invoice, two payers — QAS000026)
  const tok9 = await key(request, 'Token 9', [['Chicken Tikka', 1], ['Chai', 1]], 500, { name: 'Walk-in' });
  minutes(1);
  await take(request, ali, tok9, 'cash', { amount: 500 * RS });
  minutes(3);
  const rest9 = await take(request, sana, tok9, 'cash');
  const inv9 = await closeSplit(request, sana, tok9);
  const at9 = now();
  expect(500 * RS + rest9).toBe(priced(itemsOf(tok9.lines), 500, 'cash').total);
  ledger.invoices.push({ bill: 'Token 9', by: 'ali', minor: 500 * RS, at: at9, mode: 'cash' }, { bill: 'Token 9', by: 'sana', minor: rest9, at: at9, mode: 'cash' });

  // the hub's Paid list: one entry per invoice — its payers with their OWN amounts, its paid time = the receipt's
  const paid = await sana.query<{ bills: PaidRowRead[] }>(request, 'bills-today?state=paid');
  const invoice = (ref: string) => paid.bills.flatMap((b) => b.invoices).find((i) => i.invoice_ref === ref)!;
  const payersOf = (ref: string) => (invoice(ref).payers ?? []).map((x) => `${x.name} ${rs(x.amount_minor)}`);
  expect.soft(payersOf(inv1.invoice_ref), 'T11 split 1 (QAS000015: Sana)').toEqual([`Sana ${rs(s1)}`]);
  expect.soft(invoice(inv1.invoice_ref).paid_at, 'T11 split 1 paid at 1:47').toBe(at1);
  expect.soft(payersOf(inv2.invoice_ref), 'T11 split 2 (Ali)').toEqual([`Ali ${rs(s2)}`]);
  expect.soft(invoice(inv2.invoice_ref).paid_at).toBe(at2);
  expect.soft(payersOf(inv9.invoice_ref), 'Token 9 (QAS000026: Ali Rs 500, Sana the rest)').toEqual([`Ali ${rs(500 * RS)}`, `Sana ${rs(rest9)}`]);
  expect.soft(invoice(inv9.invoice_ref).paid_at).toBe(at9);
  // "Paid · my shift": Sana sees her invoices and her own money only; Ali his
  for (const [p, who] of [[sana, 'sana'], [ali, 'ali']] as const) {
    const mine = await p.query<{ bills: PaidRowRead[] }>(request, 'bills-today?state=paid&shift=mine');
    const got = mine.bills.flatMap((b) => b.invoices.filter((i) => i.mine).map((i) => [i.invoice_ref, (i.payers ?? []).filter((x) => x.mine).reduce((a, x) => a + x.amount_minor, 0)]));
    const want = ledger.invoices
      .filter((x) => x.by === who)
      .map((x) => [x.bill === 'T11' ? (x.by === 'sana' ? inv1.invoice_ref : inv2.invoice_ref) : inv9.invoice_ref, x.minor]);
    expect.soft(got.sort(), `Paid · my shift (${who})`).toEqual(want.sort());
  }
  // the screen: Sana's "Paid · my shift" on Counter 1 — one row per invoice, its payers, her money
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    await signInScreen(c1.page, sana);
    await toDesk(c1.page);
    await c1.page.getByRole('button', { name: /^Paid · my shift/ }).click();
    const row = (ref: string) => c1.page.locator('[data-paid-row]', { hasText: ref });
    await expect.soft(row(inv1.invoice_ref)).toContainText('Sana');
    await expect.soft(row(inv1.invoice_ref)).toContainText(rs(s1));
    await expect.soft(row(inv2.invoice_ref), 'Ali\'s invoice is not in Sana\'s shift').toHaveCount(0);
    await expect.soft(row(inv9.invoice_ref)).toContainText(`Ali ${rs(500 * RS)} · Sana ${rs(rest9)}`);
    await expect.soft(row(inv9.invoice_ref).locator('.dk-row__r .money').first()).toHaveText(rs(rest9));
  } finally {
    await c1.context.close();
  }
});

// ------------------------------------------------------------------------------------------------ the desk screen

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function toDesk(page: Page): Promise<void> {
  await page.evaluate(() => (window.location.hash = '#/bills'));
  await expect(page.locator('.dk-root .dk-rail')).toBeVisible({ timeout: 15_000 });
}
const deskRow = (page: Page, id: string) => page.locator('.dk-row').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(id)}$`) }) });
async function openOnDesk(page: Page, id: string): Promise<void> {
  await toDesk(page);
  await expect(deskRow(page, id)).toBeVisible({ timeout: 15_000 });
  await deskRow(page, id).click();
  await expect(page.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^(#|Token )?${escapeRe(id)}$`), { timeout: 15_000 });
  await page.waitForTimeout(700); // DU-14: keys wait 600 ms after a bill opens
}
/** the footer's rows as the screen shows them: [label, Rs figure] */
async function footer(page: Page): Promise<Array<[string, string]>> {
  return page.locator('[data-summary] .dk-tot__r').evaluateAll((rows) =>
    rows.map((r) => {
      const t = (r.textContent ?? '').replace(/[⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
      const m = /(−|-)?\s*Rs\s?[\d,]+(\.\d+)?$|[+−-][\d,]+(\.\d+)?$/.exec(t);
      return [m === null ? t : t.slice(0, m.index).trim(), m === null ? '' : m[0].replace(/\s+/g, ' ')] as [string, string];
    }),
  );
}
const tokenId = (b: { token: number | null }) => String(b.token);

test('[05 v1.0.57 golden day 3 · R6-4, R6-5, R6-25, R6-26] done screens and part-paid views render the hub summary: "Paid in full" (never "Left"), card tax on a card bill, "Already paid −Rs 500", the rounding line only the real rounding, the tax line with its amount', async ({ request, browser }) => {
  const t9 = await dineIn(request, 'T9', ['T9'], [['Chai', 2], ['Halwa Puri', 1]], 500);
  const t2 = await dineIn(request, 'T2', ['T2'], [['Chicken Karahi — Full', 1], ['Naan', 6], ['Raita', 2], ['Soft drink', 3]], 500);
  const tok12 = await key(request, 'Token 12', [['Chicken Boti', 1], ['Naan', 2], ['Lassi — Sweet', 1]], 500, { name: 'Walk-in' });
  await take(request, ali, tok12, 'cash', { amount: 500 * RS });
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    await signInScreen(c1.page, sana);
    const page = c1.page;
    // R6-25: an untouched open bill (no method picked) shows its tax line WITH its amount; the lines add up
    await openOnDesk(page, 'T9');
    const t9Cash = priced(itemsOf(t9.lines), 500, 'cash');
    const open9 = await footer(page);
    expect.soft(open9.find(([l]) => /tax/i.test(l))?.[1], 'T9 open: the tax line has its amount').toBe(rs(t9Cash.tax));
    expect.soft(open9.at(-1)?.[1], 'T9 open: the total').toBe(rs(t9Cash.total));
    // T9 paid in cash on the desk → the done screen: Paid in full, the total, never "Left"
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    ledger.drawer.sana += t9Cash.total;
    ledger.invoices.push({ bill: 'T9', by: 'sana', minor: t9Cash.total, at: now(), mode: 'cash' });
    await expect.soft(page.locator('[data-summary]')).not.toContainText('Left');
    await expect.soft(page.locator('[data-summary] [data-paid-full]')).toContainText('Paid in full');
    const done9 = await footer(page);
    expect.soft(done9.find(([l]) => /total/i.test(l))?.[1], 'T9 done: the total in cash').toBe(rs(t9Cash.total));
    const round9 = done9.find(([l]) => /round/i.test(l));
    // the rows are whole rupees (R5-17): the rounding row is the bill's own rounding plus the rows' — never more than Re 1
    expect.soft(round9 === undefined || /^[+−-](Rs)?[01]$/.test(round9[1].replace(/\s/g, '')), `T9 done: the rounding line is the real rounding only (${round9?.[1]})`).toBe(true);
    await page.keyboard.press('Escape');

    // T2 paid by card (Card · HBL) on the desk → card tax, "Total by card", never "Total in cash"
    await openOnDesk(page, 'T2');
    await page.keyboard.press('*');
    const methods = page.locator('[data-card-methods]');
    if (await methods.isVisible()) await methods.locator('[data-card-method="card"]').click();
    await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
    await page.keyboard.type(cardCode());
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    const t2Card = priced(itemsOf(t2.lines), 500, 'digital');
    ledger.invoices.push({ bill: 'T2', by: 'sana', minor: t2Card.total, at: now(), mode: 'card' });
    const done2 = await footer(page);
    expect.soft(done2.map(([l]) => l).join(' | '), 'T2 done: no cash wording').not.toMatch(/in cash|16%/);
    expect.soft(done2.find(([l]) => /tax · card 5%/i.test(l))?.[1], 'T2 done: the card tax').toBe(rs(t2Card.tax));
    expect.soft(done2.find(([l]) => /total/i.test(l))?.[1], 'T2 done: the card total').toBe(rs(t2Card.total));
    await expect.soft(page.locator('[data-summary]')).not.toContainText('Left');
    await expect.soft(page.locator('[data-summary] [data-paid-full]')).toContainText('Paid in full');
    await page.keyboard.press('Escape');

    // Token 12: Ali took Rs 500; Sana opens it, no method picked → "Already paid −Rs 500", Left in one method, no fake rounding
    await openOnDesk(page, tokenId(tok12));
    const part = await footer(page);
    expect.soft(part.find(([l]) => /already paid/i.test(l))?.[1], 'Token 12: Already paid −Rs 500').toBe(`−${rs(500 * RS)}`);
    const round12 = part.find(([l]) => /round/i.test(l));
    expect.soft(round12 === undefined || /^[+−-]1?$|^[+−-]0?\.\d+$/.test(round12[1].replace(/\s|Rs/g, '')), `Token 12: no invented rounding line (${round12?.[1]})`).toBe(true);
    const cash12 = priced(itemsOf(tok12.lines), 500, 'cash').total;
    const lefts = part.filter(([l]) => /^left/i.test(l));
    expect.soft(lefts.length, 'Token 12: one Left line').toBe(1);
    expect.soft(lefts[0]?.[1], 'Token 12: Left in cash').toBe(rs(cash12 - 500 * RS));
  } finally {
    await c1.context.close();
  }
});

test('[05 v1.0.57 golden day 4 · R6-6, R6-18] T14: paid in cash, a return (Mix Sabzi, Rs 548), reopened and closed again → Rs 3,812 (the credit note subtracted ONCE); the reopen paper says "Bill reopened"; the receipt adds up (cash given, refund, change)', async ({ request }) => {
  const t14 = await dineIn(request, 'T14', ['T14'], [['Chicken Handi', 1], ['Mix Sabzi', 1], ['Garlic Naan', 4], ['Paye', 2]], 500, 8);
  const total = priced(itemsOf(t14.lines), 500, 'cash').total;
  expect(total).toBe(4_360 * RS);
  const mark = g.mark();
  await take(request, sana, t14, 'cash', { tendered: 5_000 * RS });
  // (take() added the amount kept: Rs 5,000 given, Rs 640 change)
  const sale = await closeSplit(request, sana, t14);
  // the return: 1 Mix Sabzi, a manager answers, Sana gives Rs 548 back from her drawer
  const v = await billOf(request, t14);
  const sabzi = v.lines.find((l) => l.name === 'Mix Sabzi')!;
  const ret = await sana.ok<{ return_id: string; pending: { alert_id: string }; credit_minor: number }>(request, 'ReturnFromInvoice', { invoice_id: sale.invoice_id, lines: [{ order_item_id: sabzi.order_item_id, units: 1 }], reason_code: 'quality' });
  const credit = Math.round((priceOf('Mix Sabzi') * 1.05 * 1.16) / RS) * RS;
  expect(ret.credit_minor).toBe(548 * RS);
  expect(credit).toBe(548 * RS);
  await imran.ok(request, 'AnswerRequest', { alert_id: ret.pending.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  await sana.ok(request, 'RecordReturnRefund', { return_id: ret.return_id });
  ledger.drawer.sana -= credit;
  // the reopen (wrong item billed), a manager answers; the bill closes again at Rs 0 due
  const bill_id = v.bill_id!;
  const asked = await sana.ok<{ pending?: { alert_id: string } }>(request, 'ReopenBill', { bill_id, reason_code: 'wrong_item_billed' });
  if (asked.pending !== undefined) await imran.ok(request, 'AnswerRequest', { alert_id: asked.pending.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  const reopened = await billOf(request, t14);
  expect.soft(reopened.summary.total_minor - reopened.summary.paid_minor, 'T14 reopened: nothing left to pay').toBe(0);
  const again = await closeSplit(request, sana, t14);
  const after = await billOf(request, t14);
  const shown = after.summary.after_return_minor ?? after.summary.total_minor;
  expect.soft(shown, 'T14 after return + reopen = Rs 3,812').toBe(total - credit);
  // the paper: the return's credit note says "Given back in cash Rs 548"; the reopen's says "Bill reopened"; the new
  // receipt adds up: cash given − change − refund = Rs 3,812
  const slips = g.jobs(mark);
  const credits = slips.filter((j) => j.kind_label === 'Credit note');
  expect.soft(credits.length, 'two credit notes (the return, the reopen)').toBe(2);
  expect.soft(credits[0]?.text).toContain('Given back in cash');
  expect.soft(credits[1]?.text ?? '', 'the reopen credit note').toContain('Bill reopened');
  expect.soft(credits[1]?.text ?? '', 'the reopen credit note').not.toContain('Given back in cash');
  await sana.ok(request, 'PrintBillDocument', { doc: 'receipt', ref_id: again.invoice_id });
  const receipt = g.jobs(mark).filter((j) => j.kind_label !== 'Credit note').at(-1)!.text;
  const num = (re: RegExp) => Number((re.exec(receipt)?.[1] ?? 'NaN').replace(/,/g, ''));
  const given = num(/Cash given\s+([\d,]+)/);
  const refund = num(/refund\s+-?−?([\d,]+)/i);
  const change = num(/Change\s+([\d,]+)/);
  expect.soft([given, refund, change], `the receipt's cash lines:\n${receipt}`).toEqual([5_000, 548, 640]);
  expect.soft(given - refund - change, 'the receipt adds up to Rs 3,812').toBe(3_812);
});

test('[05 v1.0.59 golden day 4b · R7-10, R7-21, R7-18] the done screen\'s headline is the BILL total: Token 17 (Ali Rs 500 cash, Sana the rest by card on Counter 1) says "Paid · Rs <total>", never the last part; T14 opened from Paid: Rs 3,812 with its credit note line, the header chip the same; "Paid · my shift" counts its rows', async ({ request, browser }) => {
  const tok17 = await key(request, 'Token 17', [['Chicken Tikka', 1], ['Chai', 1], ['Naan', 2]], 500, { name: 'Walk-in' });
  await take(request, ali, tok17, 'cash', { amount: 500 * RS });
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    await signInScreen(c1.page, sana);
    const page = c1.page;
    await openOnDesk(page, tokenId(tok17));
    const v = await billOf(request, tok17, sana);
    const rest = v.splits[0]!.dues_by_mode?.find((d) => d.mode_id === 'card')?.due_minor ?? dueAt(v, 'card')!;
    await page.keyboard.press('*');
    const methods = page.locator('[data-card-methods]');
    if (await methods.isVisible()) await methods.locator('[data-card-method="card"]').click();
    await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
    await page.keyboard.type(cardCode());
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    ledger.invoices.push({ bill: 'Token 17', by: 'ali', minor: 500 * RS, at: now(), mode: 'cash' }, { bill: 'Token 17', by: 'sana', minor: rest, at: now(), mode: 'card' });
    ledger.drawer.ali += 0; // take() counted Ali's Rs 500
    const total = 500 * RS + rest;
    await expect.soft(page.locator('.dk-done__hero'), `R7-21: the headline is the bill total ${rs(total)}`).toContainText(`Paid · ${rs(total)}`);
    await expect.soft(page.locator('.dk-bh'), 'R7-21: the header chip agrees').toContainText(`Paid · ${rs(total)}`);
    await page.keyboard.press('Escape');
    // R7-10: T14 from the Paid list — Rs 3,812, the credit note line, the header chip the same
    await toDesk(page);
    await page.getByRole('button', { name: /^Paid · my shift/ }).click();
    const t14 = page.locator('[data-paid-row]').filter({ has: page.locator('.dk-id', { hasText: /^T14$/ }) }).first();
    await expect(t14).toBeVisible({ timeout: 10_000 });
    // R7-18: the tab's count = its rows
    const tab = await page.getByRole('button', { name: /^Paid · my shift/ }).textContent();
    const n = Number(/(\d+)\s*$/.exec((tab ?? '').replace(/[\u2066-\u2069]/g, '').trim())?.[1] ?? 'NaN');
    expect.soft(n, `R7-18: "Paid · my shift" counts its rows (${tab})`).toBe(await page.locator('[data-paid-row]').count());
    await t14.click();
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 10_000 });
    await expect.soft(page.locator('.dk-done__hero'), 'R7-10: T14 headline Rs 3,812').toContainText(`Paid · ${rs(3_812 * RS)}`);
    await expect.soft(page.locator('.dk-pay'), 'R7-10: the credit note line').toContainText(`Credit note`);
    await expect.soft(page.locator('.dk-pay'), 'R7-10: the credit note amount').toContainText(`−${rs(548 * RS)}`);
    await expect.soft(page.locator('.dk-bh'), 'R7-10: the header chip agrees (never "Paid · Rs 0")').toContainText(`Paid · ${rs(3_812 * RS)}`);
  } finally {
    await c1.context.close();
  }
});

interface Req {
  alert_id: string;
  kind: string;
  can_answer: boolean;
  state?: string | null;
  card: { kind_label_key: string; requester_name: string | null; details?: Record<string, unknown> };
  money?: { direction?: string; drawer_minor?: number; replaces?: { kind: string; value: number } };
}
const requestsOf = async (request: APIRequestContext, p: Person, kind?: string) => (await p.query<{ requests: Req[] }>(request, 'requests-to-answer')).requests.filter((r) => kind === undefined || r.kind === kind);
const approve = (request: APIRequestContext, p: Person, alert_id: string) => p.ok(request, 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PEOPLE[p.who].pin });

let family2: LedgerBill;

test('[05 v1.0.57 golden day 5 · R6-11] Family 2: a Rs 500 discount approved, then 10 % asked → the preview is the hub\'s real new total; the approver\'s card says "Replaces the Rs 500 discount"', async ({ request, browser }) => {
  family2 = await dineIn(request, 'Family 2', ['Family 2'], [['Mutton Karahi — Full', 1], ['Chicken Karahi — Full', 1], ['Roghni Naan', 10], ['Lassi — Sweet', 6], ['Kheer', 4]], 500, 10);
  const items = itemsOf(family2.lines);
  const first = await sana.ok<{ pending: { alert_id: string } }>(request, 'ApplyDiscount', { bill_ref: family2.ref, kind: 'amount', value: 500 * RS, reason_code: 'regular_customer' });
  await approve(request, imran, first.pending.alert_id);
  const withFirst = await billOf(request, family2);
  expect(dueAt(withFirst, 'cash')).toBe(priced(items, 500, 'cash', 500 * RS).total);
  // the preview of 10 % on the desk (Counter 1): the hub's real new total (the 10 % REPLACES the Rs 500)
  const want = priced(items, 500, 'cash', Math.round(items / 10)).total;
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    await signInScreen(c1.page, sana);
    await openOnDesk(c1.page, 'Family 2');
    await c1.page.locator('.dk-acts .tk-btn', { hasText: 'Discount' }).click();
    await c1.page.getByRole('button', { name: 'Percent', exact: true }).click();
    await c1.page.locator('input[aria-label="Percent"]').fill('10');
    await expect.soft(c1.page.locator('.dk-kv--b', { hasText: 'New total' })).toContainText(rs(want));
    await c1.page.keyboard.press('Escape');
  } finally {
    await c1.context.close();
  }
  const second = await sana.ok<{ pending: { alert_id: string } }>(request, 'ApplyDiscount', { bill_ref: family2.ref, kind: 'percent', value: 1_000, reason_code: 'regular_customer' });
  const card = (await requestsOf(request, imran, 'discount')).find((r) => r.alert_id === second.pending.alert_id)!;
  expect.soft(card.money?.replaces, 'the approver\'s card: replaces the Rs 500 discount').toEqual({ kind: 'amount', value: 500 * RS });
  // left WAITING: the day close must list it (R6-8)
});

test('[05 v1.0.57 golden day 6 · R6-13, R6-14] cash drops: only the approver sees the live drawer; petty and advance cards say In / Out and name the person', async ({ request }) => {
  const d1 = await sana.ok<{ pending: { alert_id: string } }>(request, 'RecordPettyCash', { kind: 'drop', amount_minor: 2_000 * RS, bag_no: 'B-1' });
  // the approver's card shows the drawer as it is NOW (Sana takes Rs 1,000 more cash meanwhile)
  const tok13 = await key(request, 'Token 13', [['Daal Mash', 1], ['Naan', 2], ['Lassi — Salted', 1]], 500, { name: 'Walk-in' });
  const t13 = await take(request, sana, tok13, 'cash');
  await closeSplit(request, sana, tok13);
  ledger.invoices.push({ bill: 'Token 13', by: 'sana', minor: t13, at: now(), mode: 'cash' });
  const card = (await requestsOf(request, imran, 'petty_cash')).find((r) => r.alert_id === d1.pending.alert_id)!;
  expect.soft(card.money?.drawer_minor, 'the drop card: the live drawer').toBe(ledger.drawer.sana);
  await approve(request, imran, d1.pending.alert_id);
  ledger.drawer.sana -= 2_000 * RS;
  // petty: out Rs 300 to the milk man (no request); out Rs 5,500 to the gas supplier (above the limit: a request, answered
  // on Imran's phone in golden day 6c); in Rs 1,500 from the owner
  await sana.ok(request, 'RecordPettyCash', { kind: 'out', amount_minor: 300 * RS, category_id: 'other', paid_to: 'Milk man' });
  ledger.drawer.sana -= 300 * RS;
  const big = await sana.ok<{ pending?: { alert_id: string } }>(request, 'RecordPettyCash', { kind: 'out', amount_minor: 5_500 * RS, category_id: 'other', paid_to: 'Gas supplier' });
  expect(big.pending, 'Rs 5,500 out asks a manager').toBeDefined();
  pettyOut = big.pending!.alert_id;
  await sana.ok(request, 'RecordPettyCash', { kind: 'in', amount_minor: 1_500 * RS, category_id: 'other', paid_to: 'Arsalan' });
  ledger.drawer.sana += 1_500 * RS;
});

let pettyOut = '';
const drops: { first: string; over: string; overMinor: number } = { first: '', over: '', overMinor: 0 };

test('[05 v1.0.59 golden day 6b · R7-5] Cash to safe on Counter 1: Rs 20,000, then more than the drawer holds with the Rs 20,000 still waiting → BOTH "Sent to a manager", never refused at the ask (no oracle)', async ({ request, browser }) => {
  // Family 1 (Sana, cash): the drawer holds more than Rs 20,000 (QA: Rs 28,722)
  const fam1 = await dineIn(request, 'Family 1', ['Family 1'], [['Mutton Karahi — Full', 4], ['Naan', 20]], 500, 10);
  const f1 = await take(request, sana, fam1, 'cash');
  await closeSplit(request, sana, fam1);
  ledger.invoices.push({ bill: 'Family 1', by: 'sana', minor: f1, at: now(), mode: 'cash' });
  expect(ledger.drawer.sana).toBeGreaterThan(20_000 * RS);
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    await signInScreen(c1.page, sana);
    await toDesk(c1.page);
    const drop = async (minor: number, bag: string): Promise<string> => {
      await c1.page.locator('[data-tool="drop"]').click();
      const sheetEl = c1.page.locator('.tk-sheet[role="dialog"]').filter({ hasText: 'Cash drop to the safe' }).last();
      await sheetEl.locator('input.money').fill((minor / RS).toLocaleString('en-US'));
      await sheetEl.locator('input.mono').fill(bag);
      const asked = c1.page.waitForResponse((r) => r.url().endsWith('/commands/record-petty-cash'));
      await sheetEl.locator('.tk-btn--primary').last().click();
      const res = await asked;
      expect.soft(res.status(), `Cash to safe ${rs(minor)} is never refused at the ask`).toBe(200);
      await expect.soft(sheetEl, `Cash to safe ${rs(minor)}: "Sent to a manager"`).toContainText('Sent to a manager', { timeout: 5_000 });
      await expect.soft(sheetEl).not.toContainText('More than this drawer');
      const body = (await res.json()) as { data?: { result?: { pending?: { alert_id: string } } } };
      await sheetEl.getByRole('button', { name: 'Close', exact: true }).first().click().catch(() => undefined);
      await c1.page.keyboard.press('Escape').catch(() => undefined);
      return body.data?.result?.pending?.alert_id ?? '';
    };
    drops.first = await drop(20_000 * RS, 'B-20');
    // QA: Rs 8,722 accepted, Rs 8,723 refused — the drawer to the rupee. Now: the cashier learns nothing.
    drops.overMinor = ledger.drawer.sana - 20_000 * RS + 1 * RS;
    drops.over = await drop(drops.overMinor, 'B-21');
  } finally {
    await c1.context.close();
  }
});

/** Imran's phone at #/approve: the full card of `alert_id` (its mini card opened first) */
async function phoneCard(page: Page, alert_id: string) {
  await page.evaluate(() => (window.location.hash = '#/approve'));
  const any = page.locator(`[data-alert-id="${alert_id}"]`).first();
  await expect(any, `the phone lists ${alert_id}`).toBeAttached({ timeout: 20_000 });
  if ((await any.getAttribute('data-mini')) !== null) await any.click();
  const card = page.locator(`.ph-card[data-alert-id="${alert_id}"]:not([data-mini])`);
  await expect(card).toBeVisible({ timeout: 10_000 });
  return card;
}
/** answers the open card on the phone with Imran's PIN, through the keypad */
async function phoneAnswer(page: Page, alert_id: string, yes: boolean): Promise<void> {
  const card = await phoneCard(page, alert_id);
  await card.locator('.ph-acts .tk-btn').nth(yes ? 1 : 0).click();
  const keys = card.locator('.tk-keypad');
  if (await keys.isVisible().catch(() => false)) {
    for (const d of PEOPLE.imran.pin) await keys.locator('button', { hasText: new RegExp(`^${d}$`) }).click();
    await keys.locator('.dk-u4-pinok').click();
  }
}
const cardText = async (card: ReturnType<Page['locator']>) => ((await card.textContent()) ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ');

test('[05 v1.0.59 golden day 6c · R7-11, R7-12, R7-19, R7-5] every phone approval card carries its facts — the replacing discount ("Replaces the Rs 500 discount", the bill now → after), remove payment (payer + method), advance and petty (In / Out), Cash to safe (the drawer); the over-drawer drop is refused only at the approval', async ({ request, browser }) => {
  // the remove-payment ask: Ali took Rs 500 cash on Token 16; Sana asks to remove it (wrong amount)
  const tok16 = await key(request, 'Token 16', [['Chicken Tikka', 1], ['Naan', 2]], 500, { name: 'Walk-in' });
  await take(request, ali, tok16, 'cash', { amount: 500 * RS });
  const pay16 = (await billOf(request, tok16)).splits[0]!.payments[0]!.payment_id;
  const rm = await sana.ok<{ pending: { alert_id: string } }>(request, 'RemovePayment', { payment_id: pay16, reason_code: 'wrong_amount' });
  // an advance for Owais (always a manager)
  const adv = await sana.ok<{ pending: { alert_id: string } }>(request, 'RecordPettyCash', { kind: 'advance', amount_minor: 1_000 * RS, category_id: 'staff_advance', advance_staff_id: PEOPLE.owais.staff_id });
  const fam2 = ledger.bills.get('Family 2')!;
  const disc = (await requestsOf(request, imran, 'discount')).find((r) => r.state !== 'closed')!;
  const items = itemsOf(fam2.lines);
  const nowTotal = priced(items, 500, 'cash', 500 * RS).total;
  const afterTotal = priced(items, 500, 'cash', Math.round(items / 10)).total;
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    // R7-11: the replacing discount
    const dc = await phoneCard(phone.page, disc.alert_id);
    // the bill now → after is the hub's request note, read per card after the list (wait for it, never a client sum)
    await expect.soft(dc, 'discount card: the hub\'s bill now → after arrives').toContainText('→', { timeout: 10_000 });
    const d = await cardText(dc);
    expect.soft(d, 'discount card: "Replaces the Rs 500 discount"').toContain(`Replaces the ${rs(500 * RS)} discount`);
    expect.soft(d, 'discount card: the bill as it is now → after this discount (the hub\'s real totals)').toContain(`${rs(nowTotal)} → ${rs(afterTotal)}`);
    expect.soft(d, 'discount card: 10 %').toContain('10%');
    // R7-12: remove payment names the payer and the method
    const r = await cardText(await phoneCard(phone.page, rm.pending.alert_id));
    expect.soft(r, 'remove-payment card: the method and the payer').toMatch(/Cash · taken by Ali/);
    expect.soft(r, 'remove-payment card: the amount').toContain(rs(500 * RS));
    expect.soft(r, 'remove-payment card: the bill').toContain(`Token ${tok16.token}`);
    // R7-19: advance and petty say In / Out
    const a = await cardText(await phoneCard(phone.page, adv.pending.alert_id));
    expect.soft(a, 'advance card: Out of the drawer, to Owais').toMatch(/Advance · Owais/);
    expect.soft(a, 'advance card: Out').toMatch(/\bOut\b/);
    const po = await cardText(await phoneCard(phone.page, pettyOut));
    expect.soft(po, 'petty card: Petty cash out · Sana · Rs 5,500').toContain(`Petty cash out · Sana · ${rs(5_500 * RS)}`);
    // R7-5: the drop cards show the drawer (the manager only)
    expect.soft(drops.first !== '' && drops.over !== '', 'R7-5: both drops reached a manager').toBe(true);
    const df = drops.first === '' ? '' : await cardText(await phoneCard(phone.page, drops.first));
    expect.soft(df, 'drop card: Cash to safe · Sana · Rs 20,000').toContain(`Cash to safe · Sana · ${rs(20_000 * RS)}`);
    expect.soft(df, 'drop card: the drawer').toContain(`Drawer has ${rs(ledger.drawer.sana)}`);
    // the answers, through the PIN pad: petty out yes, the advance no, the first drop yes, the over drop yes → refused
    await phoneAnswer(phone.page, pettyOut, true);
    await expect(phone.page.locator(`[data-alert-id="${pettyOut}"]`)).toHaveCount(0, { timeout: 10_000 });
    ledger.drawer.sana -= 5_500 * RS;
    await phoneAnswer(phone.page, adv.pending.alert_id, false);
    await expect(phone.page.locator(`[data-alert-id="${adv.pending.alert_id}"]`)).toHaveCount(0, { timeout: 10_000 });
    if (drops.first !== '') {
      await phoneAnswer(phone.page, drops.first, true);
      await expect(phone.page.locator(`[data-alert-id="${drops.first}"]`)).toHaveCount(0, { timeout: 10_000 });
      ledger.drawer.sana -= 20_000 * RS;
    }
    if (drops.over !== '') {
      await phoneAnswer(phone.page, drops.over, true);
      await expect.soft(phone.page.locator('.ph-card [role="alert"]'), 'the over drop: refused at the approval, the reason without a figure').toContainText('More than this drawer can drop', { timeout: 10_000 });
      await phoneAnswer(phone.page, drops.over, false);
      await expect(phone.page.locator(`[data-alert-id="${drops.over}"]`)).toHaveCount(0, { timeout: 10_000 });
    }
    // the removal: yes — Ali's Rs 500 leaves his drawer
    await phoneAnswer(phone.page, rm.pending.alert_id, true);
    await expect(phone.page.locator(`[data-alert-id="${rm.pending.alert_id}"]`)).toHaveCount(0, { timeout: 10_000 });
    ledger.drawer.ali -= 500 * RS;
  } finally {
    await phone.context.close();
  }
});

test('[05 v1.0.57 golden day 8 · R6-2 (02b)] Owais\'s round queued offline on T4 + T5; the desk pays it meanwhile (a mixed bill: Sana Rs 1,000 cash, Ali the rest by card) → on sync the round is refused and STAYS on the tablet: "This bill was paid — round not added", Discard / Start a new bill; never dropped', async ({ request, browser }) => {
  const t45 = await dineIn(request, 'T4 + T5', ['T4', 'T5'], [['Paye', 1], ['Seekh Kabab ×6', 1], ['Naan', 7], ['Raita', 2], ['Soft drink', 1]], 500, 8);
  const seating_id = (t45.ref as { seating_id: string }).seating_id;
  const tab = await deviceScreen(browser, g.tablet, { width: 1280, height: 800 });
  try {
    const sockets: Array<{ close: (o: { code: number }) => Promise<void> }> = [];
    await tab.page.routeWebSocket(/\/ws$/, (ws) => {
      ws.connectToServer();
      sockets.push(ws);
    });
    await signInScreen(tab.page, owais);
    await tab.page.evaluate((id) => (window.location.hash = `#/order/dine_in/${id}`), seating_id);
    await expect(tab.page.locator('.order').first()).toBeVisible({ timeout: 15_000 });
    await tab.context.setOffline(true);
    for (const ws of sockets) await ws.close({ code: 1006 });
    await tab.page.locator('.mi[aria-label="Halwa Puri"]').click();
    await tab.page.getByRole('button', { name: /^Send/ }).first().click();
    // the desk pays T4 + T5 meanwhile: a mixed bill
    await take(request, sana, t45, 'cash', { amount: 1_000 * RS });
    const rest = await take(request, ali, t45, 'card');
    await closeSplit(request, ali, t45);
    ledger.invoices.push({ bill: 'T4 + T5', by: 'sana', minor: 1_000 * RS, at: now(), mode: 'cash' }, { bill: 'T4 + T5', by: 'ali', minor: rest, at: now(), mode: 'card' });
    // back online: the queue drains, the hub refuses the round — the tablet says so and keeps it
    await tab.context.setOffline(false);
    const notice = tab.page.locator('[data-held-paid], [data-queued-paid]');
    await expect.soft(notice).toContainText('This bill was paid — round not added', { timeout: 30_000 });
    await expect.soft(notice.getByRole('button', { name: 'Discard' })).toBeVisible();
    await expect.soft(notice.getByRole('button', { name: 'Start a new bill' })).toBeVisible();
    const paid = await billOf(request, t45);
    expect.soft(paid.state, 'T4 + T5 stays paid; no round added').toBe('closed');
  } finally {
    await tab.context.setOffline(false);
    await tab.context.close();
  }
});

let sanaShift = '';
let sanaExpected = 0;
let lateWallet: { payment_id: string; minor: number } | null = null;

test('[05 v1.0.59 golden day 7 · R7-3, R6-9, R7-1, R7-22, R6-10] Sana closes on Counter 1 with Rs 62 extra → the close asks a reason FIRST (no reason, no close); Imran\'s phone card says Extra · Rs 62 · the reason; Token 15 marked Not received on Imran\'s phone AFTER her close → "After close on Sana\'s shift", no request, her closed figures never change', async ({ request, browser }) => {
  // two Easypaisa bills Sana takes (both To verify)
  const w1 = await key(request, 'Token 14', [['Chicken Boti', 1], ['Naan', 2]], 500, { name: 'Wallet customer' });
  const a1 = await take(request, sana, w1, 'easypaisa');
  await closeSplit(request, sana, w1);
  const w2 = await key(request, 'Token 15', [['White Karahi', 1], ['Naan', 3]], 500, { name: 'Wallet customer' });
  const a2 = await take(request, sana, w2, 'easypaisa');
  await closeSplit(request, sana, w2);
  ledger.invoices.push({ bill: 'Token 14', by: 'sana', minor: a1, at: now(), mode: 'easypaisa' }, { bill: 'Token 15', by: 'sana', minor: a2, at: now(), mode: 'easypaisa' });
  const pid = async (b: LedgerBill) => (await billOf(request, b)).splits[0]!.payments[0]!.payment_id;
  // Imran: Token 14's money never came — before Sana closes
  await imran.ok(request, 'VerifyPayment', { payment_id: await pid(w1), outcome: 'not_received', reason_code: 'not_in_account' });
  lateWallet = { payment_id: await pid(w2), minor: a2 };
  minutes(1);
  const shift = await sana.query<{ shift_id: string }>(request, 'shift');
  sanaShift = shift.shift_id;
  sanaExpected = ledger.drawer.sana;
  const counted = ledger.drawer.sana + 62 * RS;
  // Sana counts on Counter 1: the coins row takes the whole amount (Rs), Enter = Count done
  const c1 = await deviceScreen(browser, g.counter1);
  let variance: string | null;
  try {
    await signInScreen(c1.page, sana);
    await c1.page.evaluate(() => (window.location.hash = '#/shift'));
    const coins = c1.page.locator('.dk-cnt').filter({ has: c1.page.locator('.dk-u3-coins') });
    await expect(coins).toBeVisible({ timeout: 15_000 });
    await coins.click();
    await c1.page.keyboard.type(String(counted / RS));
    await c1.page.keyboard.press('Enter');
    const dlg = c1.page.locator('.tk-dlg[role="dialog"]');
    await expect(dlg.locator('[data-diff-before-close]')).toContainText(rs(62 * RS), { timeout: 10_000 });
    await expect.soft(dlg.locator('[data-diff-before-close]'), 'the difference reads Extra').toContainText('Extra');
    // R7-3: a difference needs a reason BEFORE the close — "Yes, close shift" is off until one is picked
    const yes = dlg.locator('.tk-dlg__acts .tk-btn--primary');
    const reasons = dlg.locator('[data-diff-reason]');
    await expect.soft(reasons.first(), 'the close asks the reason first').toBeVisible({ timeout: 3_000 });
    await expect.soft(yes, 'no reason → no close').toHaveAttribute('aria-disabled', 'true');
    if ((await reasons.count()) > 0) await reasons.filter({ hasText: 'Wrong change given' }).click();
    const sent = c1.page.waitForResponse((r) => r.url().endsWith('/commands/count-shift'));
    await yes.click();
    const res = await sent;
    expect(res.status()).toBe(200);
    variance = ((await res.json()) as { data: { result: { sign_off: { alert_id: string } | null } } }).data.result.sign_off?.alert_id ?? null;
  } finally {
    await c1.context.close();
  }
  expect.soft(variance, 'Extra Rs 62: a manager sign-off').not.toBeNull();
  const shiftView = () => sana.query<{ state: string; expected_minor: number | null; variance_minor: number | null; not_received_minor: number; after_close?: Array<{ amount_minor: number; by_name?: string | null }> }>(request, `shift?shift_id=${sanaShift}`);
  const viewBefore = await shiftView();
  // Imran's phone: the cash difference card (Extra · Rs 62 · the reason), signed off with his PIN; then, after her close,
  // Token 15's money never came either: To verify → Not received
  minutes(3);
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    if (variance !== null) {
      const v = await cardText(await phoneCard(phone.page, variance));
      expect.soft(v, 'the difference card: Extra (never "− Rs 62")').toMatch(/Extra/);
      expect.soft(v, 'the difference card: never a minus on an extra').not.toMatch(/−\s*Rs 62/);
      expect.soft(v, 'the difference card: the amount').toContain(rs(62 * RS));
      expect.soft(v, 'the difference card: the reason').toContain('Wrong change given');
      expect.soft(v, 'the difference card: Sana').toContain('Sana');
      await phoneAnswer(phone.page, variance, true);
      await expect(phone.page.locator(`[data-alert-id="${variance}"]`)).toHaveCount(0, { timeout: 10_000 });
    }
    const before = (await imran.query<{ requests: Req[] }>(request, 'requests-to-answer')).requests.length;
    await phone.page.evaluate(() => (window.location.hash = '#/to-verify'));
    const row = phone.page.locator('.ph-card', { hasText: `Token ${(w2 as { token: number | null }).token}` });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.getByRole('button', { name: 'Not received' }).click();
    const nr = phone.page.locator('[data-not-received]');
    await expect(nr).toBeVisible();
    await expect.soft(nr, 'R7-22: the copy names the right place').toContainText('After close on Sana\'s shift');
    await expect.soft(nr, 'R7-22: never "a shortage on Sana\'s shift" once she closed').not.toContainText('becomes a shortage');
    await nr.getByRole('button', { name: 'Not in the account' }).click();
    const marked = phone.page.waitForResponse((r) => r.url().endsWith('/commands/verify-payment'));
    await nr.locator('.tk-btn--danger').click();
    expect((await marked).status()).toBe(200);
    await expect(nr).toHaveCount(0, { timeout: 10_000 });
    // R7-1: the manager who marks it IS the sign-off — no request is created
    const after = await imran.query<{ requests: Req[] }>(request, 'requests-to-answer');
    expect.soft(after.requests.length, 'R7-1: Not received after the close raises no request').toBe(before - (variance === null ? 0 : 0));
    expect.soft(after.requests.filter((r) => r.kind === 'shift_variance'), 'R7-1: no after-close sign-off request').toEqual([]);
  } finally {
    await phone.context.close();
  }
  const viewAfter = await shiftView();
  expect.soft([viewAfter.expected_minor, viewAfter.variance_minor, viewAfter.not_received_minor], 'her shift keeps its closed figures').toEqual([viewBefore.expected_minor, viewBefore.variance_minor, viewBefore.not_received_minor]);
  expect.soft(viewAfter.after_close?.map((x) => [x.amount_minor, x.by_name]), 'the After close line names the manager').toEqual([[a2, 'Imran']]);
  await ali.signIn(request);
});

/** Owais's tablet: the table's sheet → Ask for bill → Ask (the 02a confirm), through the map */
async function askForBill(page: Page, table: string, floor: string): Promise<void> {
  await page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floor);
  const t = page.getByRole('button', { name: new RegExp(`^(\\S+ \\+ )?${table}( \\+ \\S+)?(,|$)`) }).first();
  await expect(t).toBeVisible({ timeout: 15_000 });
  await t.click();
  const sh = page.locator('section.tv[role="dialog"]');
  const btn = sh.getByRole('button', { name: 'Ask for bill' });
  if ((await btn.count()) === 0) await sh.getByRole('button', { name: 'More' }).click();
  await btn.click();
  await sh.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Bill asked').first()).toBeVisible({ timeout: 10_000 });
  await sh.getByRole('button', { name: 'Close' }).first().click().catch(() => undefined);
}

test('[05 v1.0.59 golden day 9 · R7-4, R6-15, R6-34] "Ask for bill" never prints: Owais asks on his tablet for T7 while Ali has it open on Counter 2, and for T12 that nobody has open → no print, no "Check bill printed" in the activity log; only Ali\'s Check bill tap prints; T14\'s reopen is not "after bill printed"', async ({ request, browser }) => {
  const t7 = await dineIn(request, 'T7', ['T7'], [['Chicken Karahi — Full', 1], ['Seekh Kabab ×6', 1], ['Naan', 6], ['Raita', 2], ['Paye', 1], ['Soft drink', 4]], 500, 6);
  void t7;
  const from = now();
  const mark = g.mark();
  const c2 = await deviceScreen(browser, g.counter2);
  const tab = await deviceScreen(browser, g.tablet, { width: 1280, height: 800 });
  try {
    await signInScreen(c2.page, ali);
    await openOnDesk(c2.page, 'T7');
    const started = c2.page.waitForResponse((r) => r.url().endsWith('/commands/start-paying') && r.status() === 200);
    await c2.page.keyboard.press('/');
    await started;
    // Owais asks for T7's bill on his tablet while Counter 2 has it open (QA: T2 at 11:32 while C2 had T2 open)
    await signInScreen(tab.page, owais);
    await askForBill(tab.page, 'T7', 'GF_0');
    // and for T12, which nobody has open (QA: Family 1 at 11:01)
    await askForBill(tab.page, 'T12', 'GF_1');
    await c2.page.waitForTimeout(500);
    expect.soft(g.jobs(mark).map((j) => j.kind_label), 'R7-4: "Ask for bill" printed nothing (T7 held, T12 not)').toEqual([]);
    await c2.page.keyboard.press('Escape');
    await c2.page.locator('[data-check-bill]').click();
    await expect.poll(() => g.jobs(mark).length).toBe(1);
  } finally {
    await tab.context.close();
    await c2.context.close();
  }
  minutes(1);
  const log = await imran.query<{ entries: Array<{ action: string; subject_id?: string | null; check_bill_printed?: boolean }> }>(request, `audit-log?from=${from - 1}&to=${now() + 1}`);
  expect.soft(log.entries.filter((e) => e.action === 'bill_requested').length, 'both asks are in the log').toBe(2);
  expect.soft(log.entries.filter((e) => e.check_bill_printed === true), 'R7-4: an ask never logs "Check bill printed"').toEqual([]);
  expect.soft(log.entries.filter((e) => e.action === 'check_bill_printed').length, 'the log names Ali\'s tap, the only print').toBe(1);
  const flags = await imran.query<Array<{ flag: string; identifier: string; bill_id: string }>>(request, 'money-flags');
  const t14 = (await billOf(request, ledger.bills.get('T14')!)).bill_id;
  expect.soft(flags.filter((f) => f.flag === 'after_print' && f.bill_id === t14), `T14 had no check bill: no "after bill printed" (${JSON.stringify(flags)})`).toEqual([]);
});

test('[05 v1.0.59 golden day 10 · R7-1, R6-8, R6-9, R6-10, R6-30] the day close on Imran\'s phone: EVERY open request is listed and blocks the close; Today so far shows petty cash in; every bill paid, Ali counts exact, the card totals typed → Close day (typed CLOSE) → the day report: the ledger to the rupee, DIFFERENCE SIGN-OFFS (Sana +Rs 62), the After close line naming Imran', async ({ request, browser }) => {
  await imran.signIn(request);
  for (const r of await requestsOf(request, imran)) if (r.can_answer && r.kind !== 'petty_cash') await approve(request, imran, r.alert_id);
  for (const r of await requestsOf(request, imran, 'petty_cash')) await imran.command(request, 'AnswerRequest', { alert_id: r.alert_id, decision: 'reject', method: 'pin', pin: PEOPLE.imran.pin });
  // every open bill paid by Ali (cash) on Counter 2
  await ali.signIn(request);
  const open = await ali.query<{ bills: Array<{ bill_id: string | null; seating_id: string | null; order_id: string | null }> }>(request, 'open-bills');
  for (const b of open.bills) {
    const ref = b.bill_id !== null ? { bill_id: b.bill_id } : b.seating_id !== null ? { seating_id: b.seating_id } : { order_id: b.order_id! };
    const lb: LedgerBill = { label: 'open', lines: [], sc_bp: 500, ref, order_ids: [] };
    for (;;) {
      const v = await billOf(request, lb, ali);
      const s = v.splits.find((x) => x.state === 'open');
      if (s === undefined) break;
      const due = s.dues_by_mode?.find((d) => d.mode_id === 'cash')?.due_minor ?? dueAt(v, 'cash')!;
      if (due > 0) await take(request, ali, lb, 'cash', { split_no: s.split_no });
      await closeSplit(request, ali, lb, s.split_no);
    }
  }
  // one request left open on purpose: Ali asks to reopen T9 (paid) — the day close must list it and refuse to close
  await ali.signIn(request);
  const reopen = await ali.ok<{ pending?: { alert_id: string } }>(request, 'ReopenBill', { bill_id: (await billOf(request, ledger.bills.get('T9')!, ali)).bill_id!, reason_code: 'wrong_item_billed' });
  expect(reopen.pending, 'a cashier\'s reopen asks a manager').toBeDefined();
  // Ali counts exactly what his drawer should hold
  const aliShift = await ali.query<{ shift_id: string }>(request, 'shift');
  const counted = await ali.ok<{ variance_minor: number }>(request, 'CountShift', { shift_id: aliShift.shift_id, counted_minor: ledger.drawer.ali });
  expect.soft(counted.variance_minor, 'Ali: expected = the ledger (0 difference)').toBe(0);
  // the card totals, typed per card method
  const x = await imran.query<{ report: { payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number }> } }>(request, 'x-report');
  for (const [mode_id, name] of [['card', 'Card · HBL'], ['card_meezan', 'Card · Meezan']] as const) {
    const m = x.report.payments_by_mode.find((p) => p.mode_name === name);
    await imran.ok(request, 'RecordCardSettlement', { mode_id, typed_total_minor: m === undefined ? 0 : m.in_minor - m.out_minor });
  }
  // R7-1: the hub refuses the close while any request is open; the phone's checklist lists it and offers no Close
  const early = await imran.command(request, 'CloseBusinessDay', {});
  expect.soft(early.status, 'R7-1: an open request blocks the close').toBe(409);
  expect.soft(early.body.error?.details?.['reason'], 'R7-1: the reason names the open requests').toBe('requests_open');
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
    await expect.soft(phone.page.locator('main'), 'R7-1: the open reopen request is listed').toContainText(/T9[^\n]*Reopen|Reopen[^\n]*T9/, { timeout: 15_000 });
    await expect.soft(phone.page.locator('#dk-close-word'), 'R7-1: an open request blocks the close').toHaveCount(0);
    await phone.page.evaluate(() => (window.location.hash = '#/reports'));
    await expect.soft(phone.page.locator('main'), 'Today so far: petty cash in').toContainText(/cash in[^\n]*Rs 1,500/i, { timeout: 15_000 });
  } finally {
    await phone.context.close();
  }
  await imran.command(request, 'AnswerRequest', { alert_id: reopen.pending!.alert_id, decision: 'reject', method: 'pin', pin: PEOPLE.imran.pin });
  const mark = g.mark();
  // the close itself on Imran's phone: every row green → type CLOSE → Close day
  const phone2 = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone2.page, imran);
    await phone2.page.evaluate(() => (window.location.hash = '#/day-close'));
    const word = phone2.page.locator('#dk-close-word');
    await expect(word).toBeVisible({ timeout: 20_000 });
    await word.fill('CLOSE');
    await phone2.page.locator('.dk-zone .tk-btn--danger').click();
    await expect(phone2.page.locator('.tk-empty b').first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await phone2.context.close();
  }
  await expect.poll(() => g.jobs(mark).some((j) => /Day report/.test(j.kind_label ?? ''))).toBe(true);
  const report = g.jobs(mark).find((j) => /Day report/.test(j.kind_label ?? ''))!.text;
  const sec = (title: string) => report.slice(report.indexOf(title));
  const signoffs = sec('DIFFERENCE SIGN-OFFS').slice(0, sec('DIFFERENCE SIGN-OFFS').indexOf('PENDING SIGN-OFFS'));
  expect.soft(signoffs, 'DIFFERENCE SIGN-OFFS lists Sana\'s extra Rs 62').toMatch(/Sana approved[\s\S]{0,80}\+62/);
  expect.soft(signoffs, 'R7-1: the After close line names the manager who marked it').toMatch(new RegExp(`After close Sana Easypaisa marked by Imran\\s+-${(lateWallet!.minor / RS).toLocaleString('en-PK')}`));
  expect.soft(sec('PETTY'), 'petty cash in').toMatch(/in\s+1,500/i);
  // the drawers: the ledger to the rupee (expected = what the ledger handed over, cash only)
  const shifts = sec('SHIFTS');
  expect.soft(shifts, 'Sana: expected and counted as the ledger').toMatch(new RegExp(`Sana\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${(sanaExpected / RS).toLocaleString('en-PK')}\\s+Counted\\s+${((sanaExpected + 62 * RS) / RS).toLocaleString('en-PK')}\\s+Difference\\s+\\+62`));
  expect.soft(shifts, 'Ali: expected = counted = the ledger').toMatch(new RegExp(`Ali\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${(ledger.drawer.ali / RS).toLocaleString('en-PK')}\\s+Counted\\s+${(ledger.drawer.ali / RS).toLocaleString('en-PK')}\\s+Difference\\s+0`));
});

// ------------------------------------------------------------------------------------------------ day 2

test('[05 v1.0.59 golden day 11 · DAY 2 · R7-8, R7-3, R6-9] the next day, all through the screens: Imran starts the day on Counter 2 → Sana opens her shift with Rs 5,000 on Counter 1 — no Day-1 tokens in Ready / hand over, no Day-1 alerts or toasts → T3 paid in cash, Token 21 by card → Sana closes Rs 10 SHORT (a reason first; Imran signs off on his phone: Short · Rs 10 · the reason) → Imran closes the day on his phone: the card totals start EMPTY → DR-0002 to the rupee', async ({ request, browser }) => {
  minutes(60);
  const day1Tokens = [...ledger.bills.values()].filter((b) => 'order_id' in b.ref && (b as { token?: number | null }).token != null).map((b) => (b as unknown as { token: number }).token);
  // Imran starts the day on Counter 2, from the shell's banner
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    await signInScreen(c2.page, imran, true);
    const banner = c2.page.locator('.tk-banner--warn', { hasText: 'Day not started' });
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await banner.getByRole('button', { name: 'Start day' }).click();
    await expect(banner).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await c2.context.close();
  }
  await sana.signIn(request);
  await owais.signIn(request);
  minutes(1);
  const day2 = { cash: 0, card: 0 };
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    await signInScreen(c1.page, sana);
    const page = c1.page;
    // R7-8: no Day-1 alert or toast greets the new day
    await toDesk(page);
    await expect.soft(page.locator('[data-strip]'), 'R7-8: no Day-1 requests or alerts on the strip').toContainText('No new requests', { timeout: 10_000 });
    await page.waitForTimeout(1_000);
    // a toast the cashier sees (the strip's toast slot stays in the page, empty and hidden, when there is none)
    expect.soft(await page.locator('[data-strip-toast]:visible, .tk-toast:visible').allTextContents(), 'R7-8: no Day-1 toast (Running late …)').toEqual([]);
    await expect.soft(page.locator('body'), 'R7-8: no Day-1 Running late').not.toContainText(/Running late/i);
    // her shift: Rs 5,000 (the open-shift card on the desk)
    const card = page.locator('.dk-pay').filter({ hasText: 'Open your shift' });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.locator('.dk-chips button', { hasText: '5,000' }).click();
    await card.locator('.tk-btn--primary.tk-btn--block').click();
    await expect(card).toHaveCount(0, { timeout: 15_000 });
    ledger.drawer.sana = 5_000 * RS;
    // R7-8: the takeaway screen's Ready / hand over has none of Day 1's tokens
    await page.evaluate(() => (window.location.hash = '#/takeaway'));
    await page.waitForTimeout(1_500);
    const ready = page.locator('[role="region"][aria-label="Ready — hand over"], .tk-ready');
    for (const tok of day1Tokens) await expect.soft(ready.filter({ hasText: new RegExp(`\\b${tok}\\b`) }), `R7-8: Day-1 Token ${tok} is not in Ready / hand over`).toHaveCount(0);
    await expect.soft(page.locator('body'), 'R7-8: the takeaway screen knows the day started').not.toContainText("The day hasn't started");
    // the day's two bills: T3 (Owais) in cash, Token 21 (Sana) by card — on the desk, with the keys
    const t3 = await dineIn(request, 'T3 (day 2)', ['T3'], [['Chicken Karahi — Half', 1], ['Naan', 4], ['Soft drink', 2]], 500);
    const tok21 = await key(request, 'Token 21 (day 2)', [['Chicken Tikka', 1], ['Naan', 2]], 500, { name: 'Walk-in' });
    await openOnDesk(page, 'T3');
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    day2.cash = priced(itemsOf(t3.lines), 500, 'cash').total;
    ledger.drawer.sana += day2.cash;
    await expect.soft(page.locator('.dk-done__hero')).toContainText(`Paid · ${rs(day2.cash)}`);
    await page.keyboard.press('Escape');
    await openOnDesk(page, tokenId(tok21));
    await page.keyboard.press('*');
    const methods = page.locator('[data-card-methods]');
    if (await methods.isVisible()) await methods.locator('[data-card-method="card"]').click();
    await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
    await page.keyboard.type(cardCode());
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    day2.card = priced(itemsOf(tok21.lines), 500, 'digital').total;
    await expect.soft(page.locator('.dk-done__hero')).toContainText(`Paid · ${rs(day2.card)}`);
    await page.keyboard.press('Escape');
  } finally {
    await c1.context.close();
  }
  // Sana closes Rs 10 short: a reason first, then the close
  minutes(5);
  const c1b = await deviceScreen(browser, g.counter1);
  let variance: string | null;
  try {
    await signInScreen(c1b.page, sana);
    await c1b.page.evaluate(() => (window.location.hash = '#/shift'));
    const coins = c1b.page.locator('.dk-cnt').filter({ has: c1b.page.locator('.dk-u3-coins') });
    await expect(coins).toBeVisible({ timeout: 15_000 });
    await coins.click();
    await c1b.page.keyboard.type(String((ledger.drawer.sana - 10 * RS) / RS));
    await c1b.page.keyboard.press('Enter');
    const dlg = c1b.page.locator('.tk-dlg[role="dialog"]');
    await expect(dlg.locator('[data-diff-before-close]')).toContainText(rs(10 * RS), { timeout: 10_000 });
    await expect.soft(dlg.locator('[data-diff-before-close]'), 'Short').toContainText('Short');
    const yes = dlg.locator('.tk-dlg__acts .tk-btn--primary');
    const reasons = dlg.locator('[data-diff-reason]');
    await expect.soft(reasons.first(), 'R7-3: the close asks the reason first').toBeVisible({ timeout: 3_000 });
    await expect.soft(yes, 'R7-3: no reason → no close').toHaveAttribute('aria-disabled', 'true');
    if ((await reasons.count()) > 0) await reasons.filter({ hasText: 'Wrong change given' }).click();
    const sent = c1b.page.waitForResponse((r) => r.url().endsWith('/commands/count-shift'));
    await yes.click();
    const res = await sent;
    expect(res.status()).toBe(200);
    variance = ((await res.json()) as { data: { result: { sign_off: { alert_id: string } | null } } }).data.result.sign_off?.alert_id ?? null;
  } finally {
    await c1b.context.close();
  }
  expect(variance, 'Short Rs 10: a manager sign-off').not.toBeNull();
  // Imran: the sign-off card, then the day close — the card totals start empty, typed on the phone, CLOSE
  const mark = g.mark();
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    const v = await cardText(await phoneCard(phone.page, variance!));
    expect.soft(v, 'the difference card: Short').toMatch(/Short/);
    expect.soft(v, 'the difference card: the amount').toContain(rs(10 * RS));
    expect.soft(v, 'the difference card: the reason').toContain('Wrong change given');
    await phoneAnswer(phone.page, variance!, true);
    await expect(phone.page.locator(`[data-alert-id="${variance}"]`)).toHaveCount(0, { timeout: 10_000 });
    await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
    const hbl = phone.page.locator('[data-card-method="card"]');
    await expect(hbl).toBeVisible({ timeout: 20_000 });
    await expect.soft(hbl.locator('input'), 'R7-8: Day 2 starts with no card total typed').toHaveValue('');
    await expect.soft(phone.page.locator('main'), 'R7-8: never "All card totals entered" before typing').not.toContainText('All card totals entered');
    await expect.soft(hbl, 'R7-8: the POS total is Day 2\'s card money only').toContainText(rs(day2.card));
    await hbl.locator('input').fill(String(day2.card / RS));
    await hbl.locator('input').press('Enter');
    const meezan = phone.page.locator('[data-card-method="card_meezan"]');
    if ((await meezan.count()) > 0) {
      await expect.soft(meezan.locator('input'), 'R7-8: Meezan starts empty too').toHaveValue('');
      await meezan.locator('input').fill('0');
      await meezan.locator('input').press('Enter');
    }
    const word = phone.page.locator('#dk-close-word');
    await expect(word).toBeVisible({ timeout: 20_000 });
    await word.fill('CLOSE');
    await phone.page.locator('.dk-zone .tk-btn--danger').click();
    await expect(phone.page.locator('.tk-empty b').first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await phone.context.close();
  }
  await expect.poll(() => g.jobs(mark).some((j) => /Day report/.test(j.kind_label ?? ''))).toBe(true);
  const report = g.jobs(mark).find((j) => /Day report/.test(j.kind_label ?? ''))!.text;
  expect.soft(report, 'Day 2 is DR-0002').toContain('DAY REPORT DR-0002');
  const n = (m: number) => (m / RS).toLocaleString('en-PK');
  expect.soft(report, `DR-0002 sales = Rs ${n(day2.cash)} cash + Rs ${n(day2.card)} card`).toMatch(new RegExp(`SALES[\\s\\S]*?\\nTotal\\s+${n(day2.cash + day2.card)}\\b`));
  const shifts = report.slice(report.indexOf('SHIFTS'));
  expect.soft(shifts, 'Sana: Rs 10 short against the ledger').toMatch(new RegExp(`Sana\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${n(ledger.drawer.sana)}\\s+Counted\\s+${n(ledger.drawer.sana - 10 * RS)}\\s+Difference\\s+-10`));
  expect.soft(shifts, 'Day 2 lists Sana only (no Day-1 shift)').not.toMatch(/Ali\s+Opening cash/);
  for (const tok of day1Tokens) expect.soft(report, `no Day-1 token ${tok} in DR-0002`).not.toMatch(new RegExp(`#${tok}\\b`));
});
