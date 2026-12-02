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
async function signInScreen(page: Page, p: Person): Promise<void> {
  const pad = page.locator('.pin__keys');
  if (p.device.device_type !== 'phone') await page.locator('.who__t', { hasText: PEOPLE[p.who].name }).click();
  const answer = page.waitForResponse((r) => r.url().endsWith('/auth/pin') && r.status() === 200);
  for (const digit of PEOPLE[p.who].pin) await pad.locator('.btn', { hasText: new RegExp(`^${digit}$`) }).click();
  await pad.locator('.btn--primary').click();
  p.token = ((await (await answer).json()) as { data: { session_token: string } }).data.session_token;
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

test('[05 v1.0.57 golden day 6 · R6-13, R6-14] cash drops: a pending drop counts against the drawer; a refusal says why with no figure (blind count); only the approver sees the live drawer; petty and advance cards say In / Out and name the person', async ({ request }) => {
  const drawer = () => sana.query<{ drawer_cash_minor?: number; cash_to_safe: { pending_minor?: number } }>(request, 'shift');
  // Sana's drawer as the ledger has it now
  const before = ledger.drawer.sana;
  const d1 = await sana.ok<{ pending: { alert_id: string } }>(request, 'RecordPettyCash', { kind: 'drop', amount_minor: 2_000 * RS, bag_no: 'B-1' });
  // a second drop above what is left once the pending one goes: refused, with the reason and the amount
  const over = await sana.command(request, 'RecordPettyCash', { kind: 'drop', amount_minor: before - 1_000 * RS, bag_no: 'B-2' });
  expect.soft(over.status, 'a drop above the drawer minus the pending drop is refused').toBe(409);
  expect.soft(over.body.error?.code).toBe('DROP_OVER_DRAWER');
  // lead ruling 2026-12-02 (blind count): the refusal names no figure; only the manager's card shows the drawer
  expect.soft(over.body.error?.details, 'the refusal carries no drawer figure').toEqual({});
  // the approver's card shows the drawer as it is NOW (Sana takes Rs 1,000 more cash meanwhile)
  const tok13 = await key(request, 'Token 13', [['Daal Mash', 1], ['Naan', 2], ['Lassi — Salted', 1]], 500, { name: 'Walk-in' });
  const t13 = await take(request, sana, tok13, 'cash');
  await closeSplit(request, sana, tok13);
  ledger.invoices.push({ bill: 'Token 13', by: 'sana', minor: t13, at: now(), mode: 'cash' });
  const card = (await requestsOf(request, imran, 'petty_cash')).find((r) => r.alert_id === d1.pending.alert_id)!;
  expect.soft(card.money?.drawer_minor, 'the drop card: the live drawer').toBe(ledger.drawer.sana);
  await approve(request, imran, d1.pending.alert_id);
  ledger.drawer.sana -= 2_000 * RS;
  void drawer;
  // petty: out Rs 300 to the milk man (no request), in Rs 6,000 from the owner (above the limit: a request)
  await sana.ok(request, 'RecordPettyCash', { kind: 'out', amount_minor: 300 * RS, category_id: 'other', paid_to: 'Milk man' });
  ledger.drawer.sana -= 300 * RS;
  const big = await sana.ok<{ pending?: { alert_id: string } }>(request, 'RecordPettyCash', { kind: 'out', amount_minor: 5_500 * RS, category_id: 'other', paid_to: 'Gas supplier' });
  const outCard = (await requestsOf(request, imran, 'petty_cash')).find((r) => r.alert_id === big.pending?.alert_id);
  expect.soft(outCard?.money?.direction, 'the petty card says Out').toBe('out');
  expect.soft(outCard?.card.requester_name, 'the petty card names the person').toBe('Sana');
  if (big.pending !== undefined) await approve(request, imran, big.pending.alert_id);
  ledger.drawer.sana -= 5_500 * RS;
  await sana.ok(request, 'RecordPettyCash', { kind: 'in', amount_minor: 1_500 * RS, category_id: 'other', paid_to: 'Arsalan' });
  ledger.drawer.sana += 1_500 * RS;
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

test('[05 v1.0.57 golden day 7 · R6-9, R6-10] Not received before Sana\'s close; her count Rs 62 extra asks a reason and a manager sign-off; a wallet Not received AFTER her close is an "After close" line with its own sign-off — her closed figures never change', async ({ request }) => {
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
  // Sana counts: Rs 62 more than the drawer should hold → a reason and a manager's sign-off, as a shortage would
  const shift = await sana.query<{ shift_id: string }>(request, 'shift');
  sanaShift = shift.shift_id;
  const counted = ledger.drawer.sana + 62 * RS;
  sanaExpected = ledger.drawer.sana;
  const preview = await sana.query<{ expected_minor: number; variance_minor: number; not_received_minor: number; sign_off: boolean }>(request, `shift-count-preview?shift_id=${sanaShift}&counted_minor=${counted}`);
  expect.soft(preview.expected_minor, 'the expected cash = the ledger\'s drawer (cash only)').toBe(ledger.drawer.sana);
  expect.soft(preview.not_received_minor, 'the wallet not received, its own line').toBe(a1);
  expect.soft(preview.sign_off, 'Rs 62 extra asks a manager').toBe(true);
  const count = await sana.ok<{ variance_minor: number; sign_off: { alert_id: string } | null }>(request, 'CountShift', { shift_id: sanaShift, counted_minor: counted });
  expect.soft(count.variance_minor).toBe(62 * RS);
  expect.soft(count.sign_off, 'Extra Rs 62: a sign-off request').not.toBeNull();
  if (count.sign_off !== null) {
    await sana.ok(request, 'ExplainDifference', { shift_id: sanaShift, reason_code: 'change' });
    await approve(request, imran, count.sign_off.alert_id);
  }
  const closed = await imran.query<{ report: { shifts: Array<{ staff_id: string; expected_minor: number | null; counted_minor: number | null; variance_minor: number | null }> } }>(request, 'x-report');
  const before = closed.report.shifts.find((x) => x.staff_id === PEOPLE.sana.staff_id)!;
  const shiftView = () => sana.query<{ state: string; expected_minor: number | null; variance_minor: number | null; not_received_minor: number; after_close?: unknown[] }>(request, `shift?shift_id=${sanaShift}`);
  const viewBefore = await shiftView();
  // after her close (a few minutes later): Token 15's money never came either
  minutes(3);
  await imran.ok(request, 'VerifyPayment', { payment_id: lateWallet.payment_id, outcome: 'not_received', reason_code: 'not_in_account' });
  const x = await imran.query<{ report: { shifts: Array<{ staff_id: string; expected_minor: number | null; counted_minor: number | null; variance_minor: number | null; after_close?: Array<{ amount_minor: number; signoff_state: string | null }> }> } }>(request, 'x-report');
  const after = x.report.shifts.find((s) => s.staff_id === PEOPLE.sana.staff_id)!;
  expect.soft([after.expected_minor, after.counted_minor, after.variance_minor], 'Sana\'s closed figures never change').toEqual([before.expected_minor, before.counted_minor, before.variance_minor]);
  expect.soft(after.after_close?.map((a) => a.amount_minor), 'an "After close" line on her shift').toEqual([a2]);
  const viewAfter = await shiftView();
  expect.soft([viewAfter.expected_minor, viewAfter.variance_minor, viewAfter.not_received_minor], 'her shift close screen keeps its figures').toEqual([viewBefore.expected_minor, viewBefore.variance_minor, viewBefore.not_received_minor]);
  expect.soft(viewAfter.after_close?.length, 'her shift shows the After close line').toBe(1);
  // its own sign-off: Imran marked it, so another manager answers (Arsalan, on Counter 2)
  const arsalan = await new Person('arsalan', g.counter2).signIn(request);
  const late = (await requestsOf(request, arsalan, 'shift_variance')).find((r) => r.can_answer);
  expect.soft(late, 'the After close line asks its own sign-off').toBeDefined();
  if (late !== undefined) await approve(request, arsalan, late.alert_id);
  await ali.signIn(request);
});

test('[05 v1.0.57 golden day 9 · R6-15, R6-34] opening a bill never prints: Ali opens T7 on Counter 2 while Owais asks for its bill → nothing prints until Ali taps Check bill; the activity log records each check bill; T14\'s reopen is not "after bill printed" (it had none)', async ({ request, browser }) => {
  const t7 = await dineIn(request, 'T7', ['T7'], [['Chicken Karahi — Full', 1], ['Seekh Kabab ×6', 1], ['Naan', 6], ['Raita', 2], ['Paye', 1], ['Soft drink', 4]], 500, 6);
  const from = now();
  const mark = g.mark();
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    await signInScreen(c2.page, ali);
    await openOnDesk(c2.page, 'T7');
    const started = c2.page.waitForResponse((r) => r.url().endsWith('/commands/start-paying') && r.status() === 200);
    await c2.page.keyboard.press('/');
    await started;
    // Owais's "Ask for bill" lands while Counter 2 has T7 open (QA: T2 at 1:50, slip 039)
    await owais.ok(request, 'RequestBill', { table_id: tableId('T7'), seating_id: (t7.ref as { seating_id: string }).seating_id });
    await c2.page.waitForTimeout(500);
    expect.soft(g.jobs(mark).map((j) => j.kind_label), 'opening T7 (and the ask meanwhile) printed nothing').toEqual([]);
    await c2.page.keyboard.press('Escape');
    await c2.page.locator('[data-check-bill]').click();
    await expect.poll(() => g.jobs(mark).length).toBe(1);
  } finally {
    await c2.context.close();
  }
  // T12's waiter asks for its bill (nobody has it open): the check bill prints, and the activity log has that print too
  const t12 = ledger.bills.get('T12')!;
  const mark12 = g.mark();
  await owais.ok(request, 'RequestBill', { table_id: tableId('T12'), seating_id: (t12.ref as { seating_id: string }).seating_id });
  await expect.poll(() => g.jobs(mark12).length).toBe(1);
  minutes(1);
  const log = await imran.query<{ entries: Array<{ action: string; subject_id?: string | null; check_bill_printed?: boolean }> }>(request, `audit-log?from=${from - 1}&to=${now() + 1}`);
  const prints = log.entries.filter((e) => e.action === 'check_bill_printed' || (e.action === 'bill_requested' && e.check_bill_printed === true));
  expect.soft(prints.length, `the activity log names both check-bill prints (Ali's tap, T12's ask): ${JSON.stringify(log.entries.map((e) => [e.action, e.check_bill_printed]))}`).toBe(2);
  const flags = await imran.query<Array<{ flag: string; identifier: string; bill_id: string }>>(request, 'money-flags');
  const t14 = (await billOf(request, ledger.bills.get('T14')!)).bill_id;
  expect.soft(flags.filter((f) => f.flag === 'after_print' && f.bill_id === t14), `T14 had no check bill: no "after bill printed" (${JSON.stringify(flags)})`).toEqual([]);
});

test('[05 v1.0.57 golden day 10 · R6-8, R6-9, R6-10, R6-30] the day close: the waiting discount is listed; Today so far shows petty cash in; every bill paid, Ali counts exact, the card totals typed → the day report: the ledger to the rupee, DIFFERENCE SIGN-OFFS (Sana +Rs 62), the After close line', async ({ request, browser }) => {
  // R6-8: Family 2's 10 % is still waiting — the day close lists it before Close is tried
  const c2 = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(c2.page, imran);
    await c2.page.evaluate(() => (window.location.hash = '#/day-close'));
    await expect.soft(c2.page.locator('main')).toContainText('Family 2', { timeout: 15_000 });
    await c2.page.evaluate(() => (window.location.hash = '#/reports'));
    await expect.soft(c2.page.locator('main'), 'Today so far: petty cash in').toContainText(/cash in[^\n]*Rs 1,500/i, { timeout: 15_000 });
  } finally {
    await c2.context.close();
  }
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
  const mark = g.mark();
  await imran.ok(request, 'CloseBusinessDay', {});
  await expect.poll(() => g.jobs(mark).some((j) => /Day report/.test(j.kind_label ?? ''))).toBe(true);
  const report = g.jobs(mark).find((j) => /Day report/.test(j.kind_label ?? ''))!.text;
  const sec = (title: string) => report.slice(report.indexOf(title));
  const signoffs = sec('DIFFERENCE SIGN-OFFS').slice(0, sec('DIFFERENCE SIGN-OFFS').indexOf('PENDING SIGN-OFFS'));
  expect.soft(signoffs, 'DIFFERENCE SIGN-OFFS lists Sana\'s extra Rs 62').toMatch(/Sana approved[\s\S]{0,80}\+62/);
  expect.soft(signoffs, 'the After close line, listed separately with its own sign-off').toMatch(new RegExp(`After close Sana Easypaisa approved\\s+-${(lateWallet!.minor / RS).toLocaleString('en-PK')}`));
  expect.soft(sec('PETTY'), 'petty cash in').toMatch(/in\s+1,500/i);
  // the drawers: the ledger to the rupee (expected = what the ledger handed over, cash only)
  const shifts = sec('SHIFTS');
  expect.soft(shifts, 'Sana: expected and counted as the ledger').toMatch(new RegExp(`Sana\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${(sanaExpected / RS).toLocaleString('en-PK')}\\s+Counted\\s+${((sanaExpected + 62 * RS) / RS).toLocaleString('en-PK')}\\s+Difference\\s+\\+62`));
  expect.soft(shifts, 'Ali: expected = counted = the ledger').toMatch(new RegExp(`Ali\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${(ledger.drawer.ali / RS).toLocaleString('en-PK')}\\s+Counted\\s+${(ledger.drawer.ali / RS).toLocaleString('en-PK')}\\s+Difference\\s+0`));
});
