import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { paperKindOf, paperProblems, shiftCashLines } from '@pos/domain';
import { backupService } from '../../hub/src/backup/service';
import { bootGoldenHub, itemId, KITCHEN_PRINTER, NADIA, optionOf, PEOPLE, priceOf, tableId, type GoldenDevice, type GoldenHub, type Who } from './golden-fixture';

// ⚠️ 05 v1.0.57 THE GOLDEN DAY (docs/reviews/05-desk-qa6.md, lead triage process (1), binding): QA6's day replayed on
// the RUSH seed (golden-fixture.ts: QA's menu, prices, billing, people and devices) on a hub of its own. Two cashiers
// (Sana on Counter 1, Ali on Counter 2), Owais's tablet and Imran's phone play the day; the test keeps its OWN LEDGER
// (the money it handed over, computed here from the menu prices and the branch rules — never read back from the hub)
// and asserts every screen figure and every slip against it: footers and done screens, the Paid list per invoice,
// "Paid · my shift", the shift close, the day close, the Money trail, receipts, credit notes and the day report.
//
// Ledger rules (the RUSH billing): service charge on the items after the discount, ONCE per bill, half up to WHOLE
// rupees (⚠️ 05 v1.0.63 SC-1, owner 2026-12-05: Rs 1,730 × 5 % = 86.50 → Rs 87); tax on items + that charged amount at
// the method's rate (cash 16 %, every other method 5 %); every method's total is whole rupees, to the nearest (R-Q1). A bill keeps the service charge % it was OPENED with (R6-1).

// ⚠️ owner 2026-12-09 (CI speed, lane-05/ci-speed-2): the golden SERVICE is split into chunks of ~2–3 min that run in
// parallel CI shards (02-golden-service-a … -f); the golden DAY stays ONE file. It is one serial money day: its ledger, the
// shift closes, the day close (step 10, DR-0001), Day 2, Day 3 and the guards (16, 37) read every Day-1 step, so a chunk on a
// hub of its own would close a smaller day. It runs ~4 min on CI, on the kiosk (not the long pole), in a shard of its own
// (tools/ci/e2e-timings.json).
// HOW TO ADD A GOLDEN STEP: add it HERE; a step that takes money, opens / pays / closes a bill or a shift, or prints a money
// paper feeds the day: before step 10 (the day close).
// Only when this file passes ~5 min in CI (owner 2026-12-09), start 05-golden-day-b.spec.ts for the steps that only check a
// screen and leave no money behind: its own fresh hub (bootGoldenHub in its beforeAll), the helpers it needs moved from here
// into 05-golden-day-shared.ts (exported; the ledger and every other module-level state reset in each chunk's beforeAll), the
// same fail-first flags, under ~3 min on CI, added to tools/ci/e2e-timings.json after its first CI run (05- is in the lane
// set of tools/ci/e2e-shard.mjs).
// - fail first (QA10 process below): the round's flag next to the others (`const QA18_FAIL_FIRST =
//   process.env['GD_QA18_FAIL_FIRST'] === '1';`) and `test.fail(QA18_FAIL_FIRST, '<ids>: fails on the base (fail first)')`
//   as the step's first line; run once with GD_QA18_FAIL_FIRST=1 on the lane's base, then plain (the gate).
test.describe.configure({ mode: 'serial' });
// ⚠️ 05 v1.0.65 QA10 process ("fail first, then pass plain", binding): GD_FAIL_FIRST=1 marks every step of the CURRENT
// QA round test.fail (⚠️ 05 v1.0.68: QA11, its R11 ids) — run on the lane's base it shows each one failing without stopping the serial day; the plain run
// (no variable) is the gate.
const FAIL_FIRST = process.env['GD_FAIL_FIRST'] === '1';
// ⚠️ 05 v1.0.67 (system map r1 desk lane, same process): GD_SM_FAIL_FIRST=1 marks this lane's SM steps test.fail
const SM_FAIL_FIRST = process.env['GD_SM_FAIL_FIRST'] === '1';
// ⚠️ 05 v1.0.74 (QA round 16, desk lane, same process): GD_QA16_FAIL_FIRST=1 marks this lane's QA16 steps test.fail
const QA16_FAIL_FIRST = process.env['GD_QA16_FAIL_FIRST'] === '1';
// ⚠️ 05 v1.0.76 (QA round 17, desk lane, same process): GD_QA17_FAIL_FIRST=1 marks this lane's QA17 steps test.fail
const QA17_FAIL_FIRST = process.env['GD_QA17_FAIL_FIRST'] === '1';
// ⚠️ 05 v1.0.79 (QA round 18, desk lane, same process): GD_QA18_FAIL_FIRST=1 marks this lane's QA18 steps test.fail
const QA18_FAIL_FIRST = process.env['GD_QA18_FAIL_FIRST'] === '1';
// 05 v1.0.97 B-2 (10 row B-2, lane-10/day-close-backup, same process): GD_B2_FAIL_FIRST=1 marks step 10 test.fail (the
// day-close result's backup state is new there)
const B2_FAIL_FIRST = process.env['GD_B2_FAIL_FIRST'] === '1';
test.use({ actionTimeout: 15_000 });

const RS = 100;
const rs = (minor: number) => `Rs ${Math.round(minor / RS).toLocaleString('en-PK')}`;

// ------------------------------------------------------------------------------------------------ the ledger

type Lines = Array<[string, number]>;
const itemsOf = (lines: Lines) => lines.reduce((a, [name, q]) => a + priceOf(name) * q, 0);
/** the bill's total at a method class, from the menu prices, its opening service charge and its discount */
function priced(items: number, sc_bp: number, cls: 'cash' | 'digital', discount = 0): { service: number; tax: number; exact: number; total: number } {
  const base = items - discount;
  const service = Math.round((base * sc_bp) / 10_000 / RS) * RS; // ⚠️ 05 v1.0.63 SC-1: whole rupees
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

test('[05 v1.0.57 golden day 4 · R6-6, R6-18 · QA15-19] T14: paid in cash, a return (Mix Sabzi, Rs 548; ONE credit note, printed at the give-back), reopened and closed again → Rs 3,812 (the credit note subtracted ONCE); the reopen paper says "Bill reopened"; the re-close receipt adds up and prints no cash it did not take (⚠️ 05 v1.0.61 R8-22: "Already paid", no Cash given / refund / Change)', async ({ request }) => {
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
  // the paper: the return's credit note names the give-back ("Return by Sana, paid out by Sana"; ⚠️ 05 v1.0.73 QA15-19:
  // printed ONCE, at the give-back, its wording final — was "Given back in cash" printed at the approval, then a second
  // original); the reopen's says "Bill reopened"; the new receipt adds up — ⚠️ 05 v1.0.61 QA8-22 (R8-22; supersedes
  // R6-18's cash lines): no cash was taken at the re-close, so the payments of the first close and the refund are one
  // "Already paid Rs 3,812"; no Cash given, refund or Change
  const slips = g.jobs(mark);
  const credits = slips.filter((j) => j.kind_label === 'Credit note');
  expect.soft(credits.length, 'two credit notes (the return, the reopen) — QA15-19: one per return').toBe(2);
  expect.soft(credits.filter((j) => !/Bill reopened/.test(j.text)).length, 'QA15-19: the return + give-back printed exactly ONE credit note').toBe(1);
  expect.soft(credits[0]?.text, 'QA15-19: the wording after the give-back').toContain('Return by Sana, paid out by Sana');
  expect.soft(credits[0]?.text, 'QA15-19: an original, never a DUPLICATE').not.toContain('DUPLICATE');
  expect.soft(credits[1]?.text ?? '', 'the reopen credit note').toContain('Bill reopened');
  expect.soft(credits[1]?.text ?? '', 'the reopen credit note').not.toContain('Given back in cash');
  await sana.ok(request, 'PrintBillDocument', { doc: 'receipt', ref_id: again.invoice_id });
  const receipt = g.jobs(mark).filter((j) => j.kind_label !== 'Credit note').at(-1)!.text;
  const num = (re: RegExp) => Number((re.exec(receipt)?.[1] ?? 'NaN').replace(/,/g, ''));
  expect.soft(num(/Already paid\s+([\d,]+)/), `R8-22: the re-close receipt's "Already paid":\n${receipt}`).toBe(3_812);
  expect.soft(receipt, 'R8-22: no cash was taken at the re-close').not.toMatch(/^(Cash given|\S+ refund|Change)\b/m);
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
    // ⚠️ 05 v1.0.62 QA9-10 (R9-10): a mixed bill's done screen names BOTH methods (was "Paid · Rs 2,808 · Card · HBL")
    await expect.soft(page.locator('.dk-done__hero'), 'R9-10: the headline names both methods').toContainText(/Cash \+ Card/);
    await expect.soft(page.locator('[data-paid-by]'), 'R9-10: "Paid by" names each part with its amount').toContainText(`Cash ${rs(500 * RS)}`);
    await expect.soft(page.locator('[data-paid-by]'), 'R9-10: "Paid by" names each part with its amount').toContainText(rs(rest));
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
    // ⚠️ 05 v1.0.62 QA9-16 (R9-16): "Print again (DUPLICATE #n)" always carries its number
    await expect.soft(page.getByRole('button', { name: /Print again/ }).first(), 'R9-16: the DUPLICATE number').toHaveText(/DUPLICATE #\d+\)/);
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
/**
 * ⚠️ 05 v1.0.65 QA10-3 / QA10-4 (lead ruling "Phone = desk", binding): the same request on the phone's OTHER surfaces —
 * the inbox card (#/inbox) and Manager home's request list (#/manager) — says the same facts as the approval card
 * (alerts/request-facts: one place). Run before the answer (an answered request leaves every list).
 */
async function phoneEverywhere(page: Page, alert_id: string, facts: Array<string | RegExp>, id: string): Promise<void> {
  for (const [hash, sel] of [['#/inbox', `[data-alert="${alert_id}"]`], ['#/manager', `[data-req="${alert_id}"]`]] as const) {
    await page.evaluate((h) => (window.location.hash = h), hash);
    const el = page.locator(sel).first();
    await expect.soft(el, `${id}: the phone's ${hash} lists the request`).toBeVisible({ timeout: 15_000 });
    for (const f of facts) await expect.soft(el, `${id}: the phone's ${hash} says ${String(f)}`).toContainText(f, { timeout: 10_000 });
  }
}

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

const R8_3_NOTE = 'Recounted twice, still over';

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
    // ⚠️ 05 v1.0.61 R8-3: "Don't know" is a reason only WITH a typed note — the note is stored and shown
    if ((await reasons.count()) > 0) await reasons.filter({ hasText: /Don.t know/ }).click();
    await expect.soft(yes, 'R8-3: "Don\'t know" alone never unlocks the close').toHaveAttribute('aria-disabled', 'true');
    await dlg.locator('input.dk-u3-note').fill(R8_3_NOTE);
    await expect(yes).not.toHaveAttribute('aria-disabled', 'true');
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
      expect.soft(v, 'R8-3: the difference card: the reason').toMatch(/Don.t know/);
      expect.soft(v, 'R8-3: the difference card: the typed note').toContain(R8_3_NOTE);
      expect.soft(v, 'the difference card: Sana').toContain('Sana');
      // ⚠️ 05 v1.0.65 QA10-3 (R10-3): the phone's inbox and Manager home say it too — Extra + amount + reason + note
      await phoneEverywhere(phone.page, variance, [/Extra Rs 62/, /Don.t know/, R8_3_NOTE], 'R10-3');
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
    await nr.locator('#dk-nr-note').fill(R11_4_NOTE); // ⚠️ 05 v1.0.68 QA11-4: the typed note is kept on the trail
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

/** Owais's tablet: the table's sheet → the Bill slot → Ask for bill (⚠️ 02a v1.1.15 §3.13 DN-19c: no confirm, a 5 s
 * Undo toast; RequestBill when the 5 s end), through the map */
async function askForBill(page: Page, table: string, floor: string): Promise<void> {
  await page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floor);
  const t = page.getByRole('button', { name: new RegExp(`^(\\S+ \\+ )?${table}( \\+ \\S+)?(,|$)`) }).first();
  await expect(t).toBeVisible({ timeout: 15_000 });
  await t.click();
  const sh = page.locator('section.tv[role="dialog"]');
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/request-bill'), { timeout: 20_000 });
  await sh.locator('button[data-slot="bill"]').click();
  await sh.locator('[data-ask-bill]').click();
  await expect(page.getByText(`Bill asked for ${table}`).first()).toBeVisible({ timeout: 10_000 });
  expect((await sent).status()).toBe(200);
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

// ------------------------------------------------------------------------------------------------ QA8 (05 v1.0.61)
// ⚠️ 05 v1.0.61 DESK QA round 8 (docs/reviews/05-desk-qa8.md, lead rulings + process binding): QA8's paths replayed on
// the same day, through the screens, BEFORE the day close (golden day 10). Ali on Counter 2 (Sana closed in 7).

/** the text of a locator, isolates and runs of spaces flattened */
const flat = (s: string | null) => (s ?? '').replace(/[⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
/** the Paid list on the desk: `id`'s row opened (its done screen) */
async function openPaid(page: Page, id: string): Promise<void> {
  await toDesk(page);
  await page.getByRole('button', { name: /^Paid · my shift/ }).click();
  const row = page.locator('[data-paid-row]').filter({ has: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(id)}$`) }) }).first();
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.click();
  await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 10_000 });
}

let tok7: LedgerBill & { token: number | null };
const qa8 = { reopen7: '', creditNotes: [] as string[] };

test('[05 v1.0.61 golden day 12 · R8-2 BLOCKER, R8-1 BLOCKER, R8-16, R8-17, R8-5] a CARD · HBL bill: 1 Naan returned twice → each credit note Rs 44 (its rounding line), the cash given back Rs 44, Ali\'s drawer whole rupees; reopen asked on Counter 2 (the waiting state stays on THIS bill), Imran approves on his phone → reopened (never a 500), closed again', async ({ request, browser }) => {
  // Token 7 (QA: Card · HBL): Chicken Tikka, Daal Mash, 2 Naan → Rs 1,301 by card (1,180 + 59 service + 62 tax)
  tok7 = await key(request, 'Token 7 card', [['Chicken Tikka', 1], ['Daal Mash', 1], ['Naan', 2]], 500, { name: 'Card customer' });
  const total = priced(itemsOf(tok7.lines), 500, 'digital').total;
  expect(total).toBe(1_301 * RS);
  const paid = await take(request, ali, tok7, 'card');
  const sale = await closeSplit(request, ali, tok7);
  ledger.invoices.push({ bill: 'Token 7 card', by: 'ali', minor: paid, at: now(), mode: 'card' });
  // 1 Naan at the card rate: 40 + 2 service + 2.10 tax = 44.10 → Rs 44 (R8-2: whole rupees, every method)
  const naanCredit = Math.round((priceOf('Naan') * 1.05 * 1.05) / RS) * RS;
  expect(naanCredit).toBe(44 * RS);
  const mark = g.mark();
  const c2 = await deviceScreen(browser, g.counter2);
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await signInScreen(phone.page, imran);
    // the first return through the desk: Paid → Token 7 → Return an item → + Naan → Cold → Ask a manager
    await openPaid(page, tokenId(tok7));
    await page.getByRole('button', { name: /Return an item/ }).click();
    const sheet = page.locator('.tk-sheet[role="dialog"]').filter({ hasText: 'Return from bill' }).last();
    await expect(sheet).toBeVisible();
    // R8-16: the dialog names the card as paid ("Card · HBL"), never just "Card"
    await expect.soft(sheet, 'R8-16: the return dialog names the card').toContainText('Card · HBL');
    await sheet.locator('.dk-u2-ret', { hasText: 'Naan' }).getByRole('button', { name: '+' }).click();
    await sheet.getByRole('button', { name: 'Cold / not fresh' }).click();
    await expect.soft(sheet.locator('.dk-kv--b'), 'R8-2: the preview is Rs 44').toContainText(rs(naanCredit), { timeout: 5_000 });
    const asked = page.waitForResponse((r) => r.url().endsWith('/commands/return-from-invoice'));
    await sheet.locator('[data-ret-ask]').click();
    const r1 = (await (await asked).json()) as { data: { result: { pending: { alert_id: string }; return_id: string; credit_minor: number } } };
    expect.soft(r1.data.result.credit_minor, 'R8-2: the request is Rs 44').toBe(naanCredit);
    // Imran's phone: the return card — Rs 44 (never 44.10), the card named (R8-16)
    const rc = await cardText(await phoneCard(phone.page, r1.data.result.pending.alert_id));
    expect.soft(rc, 'R8-2: the phone card says Rs 44').toContain(rs(naanCredit));
    expect.soft(rc, 'R8-2: never paise on the card').not.toMatch(/44\.10/);
    expect.soft(rc, 'R8-16: the phone card names the card').toContain('Card · HBL');
    // ⚠️ 05 v1.0.65 QA10-4 (R10-4): the return names the card on every phone surface
    await phoneEverywhere(phone.page, r1.data.result.pending.alert_id, ['Card · HBL', rs(naanCredit)], 'R10-4 return');
    await phoneAnswer(phone.page, r1.data.result.pending.alert_id, true);
    await expect(phone.page.locator(`[data-alert-id="${r1.data.result.pending.alert_id}"]`)).toHaveCount(0, { timeout: 10_000 });
    // the desk: give back Rs 44 · print the credit note
    const give = page.getByRole('button', { name: /Gave back .* print credit note/ });
    await expect(give).toBeVisible({ timeout: 15_000 });
    await expect.soft(give, 'R8-2: the give-back is Rs 44').toContainText(rs(naanCredit));
    // ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21): no forced default — the cashier picks how it goes back; the day's
    // ledger gives it from Ali's drawer, so Cash (a card pick would leave the drawer and reduce Card · HBL instead)
    await page.locator('[data-refund-mode="cash"]').click();
    const refunded = page.waitForResponse((r) => r.url().endsWith('/commands/record-return-refund'));
    await give.click();
    expect((await refunded).status()).toBe(200);
    ledger.drawer.ali -= naanCredit;
    // the second return (QA: 1 more Naan), by the hub's commands
    const v = await billOf(request, tok7, ali);
    // a line's units can be parts of their own (one row on the screen): the part with a unit left
    const naan = (v.lines as Array<BillView['lines'][number] & { returned_units?: number }>).find((l) => l.name === 'Naan' && l.units - (l.returned_units ?? 0) > 0)!;
    const r2 = await ali.ok<{ return_id: string; pending: { alert_id: string }; credit_minor: number }>(request, 'ReturnFromInvoice', { invoice_id: sale.invoice_id, lines: [{ order_item_id: naan.order_item_id, units: 1 }], reason_code: 'cold' });
    expect.soft(r2.credit_minor, 'R8-2: the second credit is Rs 44 too').toBe(naanCredit);
    await approve(request, imran, r2.pending.alert_id);
    await ali.ok(request, 'RecordReturnRefund', { return_id: r2.return_id });
    ledger.drawer.ali -= naanCredit;
    // the credit notes: TOTAL CREDIT 44, a rounding line (−0.10), as a cash bill's
    await expect.poll(() => g.jobs(mark).filter((j) => j.kind_label === 'Credit note').length).toBe(2);
    for (const cn of g.jobs(mark).filter((j) => j.kind_label === 'Credit note')) {
      qa8.creditNotes.push(cn.text);
      expect.soft(cn.text, `R8-2: TOTAL CREDIT 44 (never 44.10):\n${cn.text}`).toMatch(/TOTAL CREDIT\s+(Rs\s?)?44(?![.\d])/);
      expect.soft(cn.text, `R8-2: the rounding line:\n${cn.text}`).toMatch(/Rounding\s+-?−?0\.10/);
    }
    // (Ali's drawer = the ledger to the rupee: his count in golden day 10 has no difference; the money guard scans paise)
    // R8-17: the done screen labels both amounts — the bill after returns and each credit note
    await page.keyboard.press('Escape').catch(() => undefined);
    await openPaid(page, tokenId(tok7));
    const done = flat(await page.locator('.dk-pay').textContent());
    expect.soft(done, 'R8-17: the bill total is labelled').toContain(`Bill ${rs(total)}`);
    expect.soft(done, 'R8-17: each credit note line').toMatch(new RegExp(`Credit note QAC\\d+ −${escapeRe(rs(naanCredit))}`));
    expect.soft(done, 'R8-17: the amount after returns is labelled').toContain(`After returns ${rs(total - 2 * naanCredit)}`);
    // the reopen, asked on Counter 2 (QA: "Wrong item billed")
    await page.getByRole('button', { name: /^Reopen/ }).click();
    const ro = page.locator('.tk-sheet[role="dialog"]').filter({ hasText: 'Reopen bill' }).last();
    await ro.getByRole('button', { name: 'Wrong item billed' }).click();
    const reopenAsked = page.waitForResponse((r) => r.url().endsWith('/commands/reopen-bill'));
    await ro.getByRole('button', { name: /Ask a manager to reopen/ }).click();
    const ra = (await (await reopenAsked).json()) as { data: { result: { pending?: { alert_id: string } } } };
    qa8.reopen7 = ra.data.result.pending?.alert_id ?? '';
    expect(qa8.reopen7, 'a cashier\'s reopen asks a manager').not.toBe('');
    await expect(ro).toContainText(/Waiting/i);
    await page.keyboard.press('Escape').catch(() => undefined);
    // R8-5: another paid bill's Reopen is a FRESH dialog; the waiting list names the bill
    await toDesk(page);
    await page.getByRole('button', { name: /^Paid · my shift/ }).click();
    const other = page.locator('[data-paid-row]').filter({ hasNot: page.locator('.dk-id', { hasText: new RegExp(`^(#|Token )?${escapeRe(tokenId(tok7))}$`) }) }).first();
    await other.click();
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Reopen/ }).click();
    const fresh = page.locator('.tk-sheet[role="dialog"]').filter({ hasText: 'Reopen bill' }).last();
    await expect(fresh).toBeVisible();
    await expect.soft(fresh, 'R8-5: another bill\'s reopen is a fresh dialog').not.toContainText(/Waiting for manager|Sent to/);
    await expect.soft(fresh.getByRole('button', { name: /Ask a manager to reopen/ }), 'R8-5: it can be asked').toBeVisible();
    await page.keyboard.press('Escape').catch(() => undefined);
    // R8-1: Imran approves on his phone → 200, reopened, never "Something went wrong"
    // ⚠️ 05 v1.0.65 QA10-4 (R10-4): the reopen card names the card the bill was paid by — the approval card, the inbox, Manager home
    expect.soft(await cardText(await phoneCard(phone.page, qa8.reopen7)), 'R10-4: the phone\'s reopen card names the card').toContain('Card · HBL');
    await phoneEverywhere(phone.page, qa8.reopen7, ['Card · HBL'], 'R10-4 reopen');
    const answered = phone.page.waitForResponse((r) => r.url().endsWith('/commands/answer-request'));
    await phoneAnswer(phone.page, qa8.reopen7, true);
    const res = await answered;
    expect.soft(res.status(), `R8-1: the reopen approval is not a 500: ${await res.text()}`).toBe(200);
    await expect.soft(phone.page.getByText('Something went wrong')).toHaveCount(0);
    await expect(phone.page.locator(`[data-alert-id="${qa8.reopen7}"]`)).toHaveCount(0, { timeout: 10_000 });
  } finally {
    await phone.context.close();
    await c2.context.close();
    // a reopen left open by a failed answer (R8-1: QA withdrew it) never holds the rest of the day
    if (qa8.reopen7 !== '' && (await requestsOf(request, imran)).some((r) => r.alert_id === qa8.reopen7)) await ali.command(request, 'WithdrawRequest', { alert_id: qa8.reopen7 });
  }
  // reopened, then closed again: nothing to pay (the card stays, the Rs 88 given back is on the bill)
  const reopened = await billOf(request, tok7, ali);
  expect(reopened.state, 'R8-1: Token 7 is open again').toBe('open');
  expect.soft(reopened.summary.total_minor - reopened.summary.paid_minor, 'nothing left to pay').toBe(0);
  // ⚠️ 05 v1.0.62 QA9-6 (R9-6): closed again on Counter 2 through the screen — ONE button "Close bill · already paid":
  // no method to pick, no card code, no "Customer gave"; the done screen says "Already paid", never "Cash · Customer gave Rs 0"
  {
    const c2b = await deviceScreen(browser, g.counter2);
    try {
      const page = c2b.page;
      await signInScreen(page, ali);
      await openOnDesk(page, tokenId(tok7));
      await expect(page.locator('[data-summary]')).toBeVisible({ timeout: 10_000 });
      // ⚠️ 05 v1.0.62 QA9-2 (R9-2): the reopened bill's tax line is the stored figure its close keeps (as paid, after the
      // two returns: 57.75 → Rs 58), never the first sale's tax (Rs 62) with a made-up "Rounding −Rs 4"
      await expect.soft(page.locator('[data-summary] [data-sum-row="tax"]'), 'R9-2: the tax line as stored').toContainText(rs(58 * RS));
      await expect.soft(page.locator('[data-summary] [data-sum-row="rounding"]'), 'R9-2: no made-up rounding').toHaveCount(0);
      const close = page.getByRole('button', { name: /Close bill · already paid/ });
      await expect.soft(close, 'R9-6: one button closes a bill already paid').toBeVisible({ timeout: 10_000 });
      await expect.soft(page.locator('.dk-pay .dk-method'), 'R9-6: no method to pick').toHaveCount(0);
      if (await close.isVisible()) await close.click();
      else await closeSplit(request, ali, tok7);
      await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
      await expect.soft(page.locator('.dk-done__hero'), 'R9-6: the done screen says Already paid').toContainText('Already paid');
      await expect.soft(page.locator('.dk-pay'), 'R9-6: no "Customer gave"').not.toContainText(/Customer gave|Card · HBL ·.*code/);
    } finally {
      await c2b.context.close();
    }
  }
  const after = await billOf(request, tok7, ali);
  expect.soft(after.summary.after_return_minor ?? after.summary.total_minor, 'Token 7 after two returns: Rs 1,213').toBe(total - 2 * naanCredit);
});

test('[05 v1.0.61 golden day 13 · R8-4] Ali asks Cash to safe Rs 400 on Counter 2; Imran says no on his phone → Counter 2 says "Rejected by Imran" (never a silent "Drop · open drawer" again); the bell history names it "Cash to safe", never "Petty cash"', async ({ browser }) => {
  const c2 = await deviceScreen(browser, g.counter2);
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await signInScreen(phone.page, imran);
    await toDesk(page);
    await page.locator('[data-tool="drop"]').click();
    const sheetEl = page.locator('.tk-sheet[role="dialog"]').filter({ hasText: 'Cash drop to the safe' }).last();
    await sheetEl.locator('input.money').fill('400');
    await sheetEl.locator('input.mono').fill('B-40');
    const asked = page.waitForResponse((r) => r.url().endsWith('/commands/record-petty-cash'));
    await sheetEl.locator('.tk-btn--primary').last().click();
    const body = (await (await asked).json()) as { data?: { result?: { pending?: { alert_id: string } } } };
    const alert_id = body.data?.result?.pending?.alert_id ?? '';
    expect(alert_id, 'the drop asks a manager').not.toBe('');
    qa9.rejectedDrop = alert_id;
    await expect(sheetEl).toContainText('Sent to a manager', { timeout: 5_000 });
    // Imran says no
    await phoneAnswer(phone.page, alert_id, false);
    await expect(phone.page.locator(`[data-alert-id="${alert_id}"]`)).toHaveCount(0, { timeout: 10_000 });
    // R8-4: the cashier is told, on the dialog that asked (it does not reset to the ask)
    await expect.soft(sheetEl, 'R8-4: "Rejected by Imran" on Counter 2').toContainText('Rejected by Imran', { timeout: 15_000 });
    await expect.soft(sheetEl, 'R8-4: never the ask again, silently').not.toContainText(/open drawer/i);
    await page.keyboard.press('Escape').catch(() => undefined);
    // R8-4: the bell's history names a drop "Cash to safe"
    await page.locator('[data-bell], .tk-bell, button[aria-label*="lert" i]').first().click().catch(() => undefined);
    const hist = page.locator(`[data-alert-id="${alert_id}"]`).first();
    if ((await hist.count()) > 0) {
      await expect.soft(hist, 'R8-4: the bell history says Cash to safe').toContainText('Cash to safe');
      await expect.soft(hist, 'R8-4: never "Petty cash" for a drop').not.toContainText('Petty cash');
    }
  } finally {
    await phone.context.close();
    await c2.context.close();
  }
});

test('[05 v1.0.61 golden day 14 · R8-9, R4-4] the kitchen printer is offline; T10 has Owais\'s HELD 2 × Paye; Ali takes Card · Meezan on Counter 2 → the Paye fires (the KDS has it), the done screen and the tablet say "Not printed · Kitchen printer"; the printer comes back → the queued ticket prints, marked PAID', async ({ request, browser }) => {
  const t10 = await dineIn(request, 'T10', ['T10'], [['Chicken Karahi — Half', 1], ['Naan', 4]], 500, 4);
  // Owais holds Round 2 (2 × Paye) on T10: on the bill, not sent to the kitchen (S6b)
  const held = oid('T10 held');
  const seating_id = (t10.ref as { seating_id: string }).seating_id;
  await owais.ok(request, 'SubmitOrder', { order_id: held, order_type: 'dine_in', table_id: tableId('T10'), seating_id, hold: true, lines: lineIds(held, [['Paye', 2]]) });
  t10.lines = [...t10.lines, ['Paye', 2]];
  t10.order_ids.push(held);
  const printer = g.printing();
  try {
    // the kitchen printer goes offline. ⚠️ 02b v1.0.52 DN-B61 (QA17-39): paying no longer fires lines planned to finish
    // together, so no earlier round's ticket need be queued here (every earlier one is cooked: empty); if one is, it fails
    // first. The Paye's ticket, fired by the pay prompt's Send now, is the one that fails below (R8-9).
    printer.down();
    printer.pass();
    const queued = () => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs j WHERE COALESCE(j.printer_id, (SELECT o.printer_id FROM station_outputs o WHERE o.station_id = j.station_id)) = ? AND j.acked_at IS NULL AND j.cancelled_at IS NULL`).pluck().get(KITCHEN_PRINTER) as number;
    const failing = () => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs j WHERE COALESCE(j.printer_id, (SELECT o.printer_id FROM station_outputs o WHERE o.station_id = j.station_id)) = ? AND j.attempts > 0 AND j.acked_at IS NULL`).pluck().get(KITCHEN_PRINTER) as number;
    if (queued() > 0) await expect.poll(failing, { timeout: 20_000 }).toBeGreaterThan(0);
    minutes(1);
    printer.pass();
    const c2 = await deviceScreen(browser, g.counter2);
    const tab = await deviceScreen(browser, g.tablet, { width: 1280, height: 800 });
    try {
      const page = c2.page;
      await signInScreen(page, ali);
      await openOnDesk(page, 'T10');
      const v = await billOf(request, t10, ali);
      const due = dueAt(v, 'card_meezan')!;
      await page.keyboard.press('*');
      // ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): a bill with held lines asks first — Send now fires the Paye (R4-4: the KDS
      // has it, never silently), then the card is taken as before
      const heldDlg = page.locator('[data-held-dlg]');
      await expect(heldDlg, 'QA14-12: T10\'s held Paye is asked about before the card').toBeVisible({ timeout: 10_000 });
      await expect.soft(heldDlg.locator('h2')).toHaveText('2 items held, not sent yet.');
      await heldDlg.locator('[data-held-send]').click();
      await expect(heldDlg).toHaveCount(0, { timeout: 15_000 });
      await expect(page.locator('[data-held-banner]'), 'QA14-12: the bill is read again — nothing held').toHaveCount(0, { timeout: 15_000 });
      // ⚠️ 02b v1.0.52 DN-B61: the pay prompt's Send now fired the Paye at once; its ticket is the kitchen queue's head and
      // fails (the printer is off) before the card is taken
      printer.pass();
      await expect.poll(failing, { timeout: 20_000 }).toBeGreaterThan(0);
      await page.keyboard.press('*');
      const methods = page.locator('[data-card-methods]');
      await expect(methods.or(page.locator('.dk-pay .dk-ref')).first()).toBeVisible({ timeout: 10_000 });
      if (await methods.isVisible()) await methods.locator('[data-card-method="card_meezan"]').click();
      await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
      await page.keyboard.type(cardCode());
      await page.keyboard.press('Enter');
      await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press('Escape'); // "Stay here": the done screen stays (no jump to the next bill)
      ledger.invoices.push({ bill: 'T10', by: 'ali', minor: due, at: now(), mode: 'card_meezan' });
      // R4-4: the Paye fired at Paid (the KDS has it: fired lines are the station's)
      const order = await owais.query<{ orders: Array<{ order_id: string; lines: Array<{ name?: string; fired: boolean }> }> }>(request, `seating-orders?seating_id=${encodeURIComponent(seating_id)}`);
      const paye = order.orders.find((o) => o.order_id === held)?.lines ?? [];
      expect.soft(paye.length > 0 && paye.every((l) => l.fired), `R4-4: the held Paye fired at Paid (${JSON.stringify(paye)})`).toBe(true);
      // R8-9: the counter is told at Paid
      printer.pass();
      await expect.soft(page.locator('.dk-pay'), 'R8-9: the done screen says the kitchen ticket did not print').toContainText('Not printed · Kitchen printer', { timeout: 15_000 });
      // R8-9: the tablet's "Sent to kitchen" becomes "Not printed · Kitchen printer"
      await signInScreen(tab.page, owais);
      await tab.page.evaluate(() => (window.location.hash = '#/tables?floor=GF_1'));
      const tile = tab.page.getByRole('button', { name: /^T10(,|$)/ }).first();
      await expect(tile).toBeVisible({ timeout: 15_000 });
      await tile.click();
      const sh = tab.page.locator('section.tv[role="dialog"]');
      await expect.soft(sh, 'R8-9: the tablet says Not printed').toContainText('Not printed · Kitchen printer', { timeout: 15_000 });
    } finally {
      await tab.context.close();
      await c2.context.close();
    }
    // the printer comes back: the queued ticket prints, marked PAID, with the Paye
    printer.up();
    minutes(1);
    printer.pass();
    await expect.poll(() => printer.printed.some((t) => /PAID/.test(t) && /PAYE/i.test(t)) /* kitchen tickets print names in capitals */, { timeout: 30_000, message: 'R8-9: the Paye ticket prints PAID once the printer is back' }).toBe(true);
  } finally {
    printer.stop();
  }
});

test('[05 v1.0.61 golden day 15 · R8-7, R8-12, R8-18] Counter 2, T12 in cash: "70" then "-", "/", "*" typed into Customer gave → ignored, still Cash, Rs 70 kept; a method switch empties the box (never Rs 700,070); "AB" then "-" in the card code keeps "AB"', async ({ browser }) => {
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await openOnDesk(page, 'T12');
    const sel = (m: string) => page.locator(`.dk-method.is-sel[data-method="${m}"]`);
    const gave = page.locator('.dk-pay .tk-tendered');
    await page.keyboard.press('/');
    await expect(sel('cash')).toBeVisible();
    await page.keyboard.type('70', { delay: 120 });
    await expect(gave).toContainText('Rs 70');
    for (const k of ['-', '/', '*']) {
      await page.keyboard.press(k);
      await page.waitForTimeout(250);
      await expect.soft(sel('cash'), `R8-7: "${k}" in Customer gave keeps Cash`).toBeVisible();
      await expect.soft(page.locator('.dk-method.is-sel[data-method="qr"], .dk-method.is-sel[data-method="card"]'), `R8-7: "${k}" never switches`).toHaveCount(0);
      await expect.soft(gave, `R8-7: "${k}" keeps the digits`).toContainText('Rs 70');
    }
    await page.keyboard.type('0', { delay: 120 });
    await expect.soft(gave, 'the digits go on after a refused key').toContainText('Rs 700');
    // R8-18: a method switch (a tap on Card, then back to Cash) empties the box
    await page.locator('.dk-method[data-method="card"]').first().click();
    await expect(sel('card')).toBeVisible();
    // R8-12: "AB" then "-" keeps "AB"
    await page.keyboard.type('AB', { delay: 120 });
    await page.keyboard.press('-');
    await page.waitForTimeout(250);
    await expect.soft(page.locator('.dk-pay [data-code]'), 'R8-12: a refused character never wipes the code').toHaveText('AB');
    await expect.soft(sel('card'), 'R8-12: still Card').toBeVisible();
    await page.locator('.dk-method[data-method="cash"]').first().click();
    await expect(sel('cash')).toBeVisible();
    await expect.soft(gave, 'R8-18: back on Cash, the box is empty').toContainText('Rs 0');
    await page.keyboard.type('70', { delay: 120 });
    await expect.soft(gave, 'R8-18: new digits start afresh (never Rs 700,070)').toContainText('Rs 70');
    await expect.soft(gave).not.toContainText('700');
    await page.keyboard.press('Escape');
  } finally {
    await c2.context.close();
  }
});

// ------------------------------------------------------------------------------------------------ QA8 guards
// ⚠️ 05 v1.0.61 QA8 STEP 2 (lead process, binding): guards that fail on any NEW leak of the kinds QA8 found next to a
// fixed path. They scan what the golden day itself produced, so every new path the day plays is covered.

/** money keys that may carry paise: tax rows and their bases, the rounding, the exact (pre-rounding) amounts */
const PAISE_OK = /(^|_)(tax|taxes|base|rounding|exact|rate|service_charge|discount|subtotal|weight|bp|ms|at|count|units|seq|no)(_|$)|^(at|n)$/;
/** every number under a money key (`*_minor`, `amount`) of `json` that is not whole rupees, with its path */
function paiseIn(json: unknown, path = ''): string[] {
  if (Array.isArray(json)) return json.flatMap((x, i) => paiseIn(x, `${path}[${i}]`));
  if (json === null || typeof json !== 'object') return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
    const at = path === '' ? k : `${path}.${k}`;
    if (typeof v === 'number' && (/_minor$/.test(k) || k === 'amount') && !PAISE_OK.test(k.replace(/_minor$/, '')) && !/taxes|tax_rows|lines\[\d+\]\.(base|tax)/.test(at) && v % RS !== 0) out.push(`${at} = ${v}`);
    else if (typeof v === 'object') out.push(...paiseIn(v, at));
  }
  return out;
}
/** a slip's lines with paise that are not a tax, rounding or incl. memo line */
const slipPaise = (text: string) => text.split('\n').filter((l) => /\d\.\d{2}\b/.test(l) && !/tax|rounding|incl\.|%|\d{1,2}:\d{2}|\d{2}\/\d{2}/i.test(l));
/** a raw code (snake_case), a "#<n>" token, or a drop named "Petty cash" in a text a person reads */
const rawCodes = (text: string) => [...new Set(text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])];
const hashTokens = (text: string) => [...new Set(text.match(/#\s?\d+\b/g) ?? [])];

test('[05 v1.0.61 golden day 15b · R8-13] a takeaway Ali placed is ready: his inbox on Counter 2 lists its "Ready to serve" while it is to pay; once paid it is gone (never a paid bill in Ready)', async ({ request, browser }) => {
  const order_id = oid('Token R813');
  const lines: Lines = [['Chai', 1]];
  const r = await ali.ok<{ token?: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  const token = r.token!;
  const b: LedgerBill & { token: number | null } = { label: `Token ${token}`, lines, sc_bp: 500, ref: { order_id }, order_ids: [order_id], token };
  ledger.bills.set(b.label, b);
  g.ready(order_id);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await page.evaluate(() => (window.location.hash = '#/inbox'));
    // the Open section's cards: the identifier chip reads exactly "Token N"
    const card = page.locator('main .lcard').first().locator('.ac').filter({ hasText: 'Ready to serve' }).filter({ has: page.locator('.tcode', { hasText: new RegExp(`^Token ${token}$`) }) });
    // to pay: the Ready card is listed (the inbox knows the bill is still to pay without the desk on screen)
    await expect(card, `Token ${token} to pay: its Ready card is in the inbox`).toHaveCount(1, { timeout: 15_000 });
    await take(request, ali, b, 'cash');
    await closeSplit(request, ali, b);
    // paid: the card leaves the counter's inbox (the hand-over list keeps it)
    await expect(card, `R8-13: Token ${token} paid — no Ready card in the inbox`).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await c2.context.close();
  }
  // ⚠️ 05 v1.0.65 QA10-5 (R10-5, REGRESSION of R8-13; lead ruling "Phone = desk"): the MANAGER PHONE's Ready to serve
  // follows the same rule (alerts/Inbox toPay, one place): Imran's own takeaway is ready and to pay → listed; paid → gone
  const own = oid('Token R105');
  const r2 = await imran.ok<{ token?: number }>(request, 'SubmitOrder', { order_id: own, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(own, [['Chai', 1]]) });
  const b2: LedgerBill & { token: number | null } = { label: `Token ${r2.token}`, lines: [['Chai', 1]], sc_bp: 500, ref: { order_id: own }, order_ids: [own], token: r2.token ?? null };
  ledger.bills.set(b2.label, b2);
  g.ready(own);
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/inbox'));
    const ready = phone.page.locator('.ac').filter({ hasText: 'Ready to serve' }).filter({ has: phone.page.locator('.tcode', { hasText: new RegExp(`^Token ${r2.token}$`) }) });
    await expect.soft(ready, `R10-5: Token ${r2.token} to pay — the phone lists its Ready card`).toHaveCount(1, { timeout: 15_000 });
    const paid = await take(request, ali, b2, 'cash');
    await closeSplit(request, ali, b2);
    ledger.invoices.push({ bill: b2.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
    await expect.soft(ready, `R10-5: Token ${r2.token} paid — no Ready card on the PHONE`).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await phone.context.close();
  }
});

test('[05 v1.0.61 golden day 15c · R8-15] the customer display shows a card method only once it is picked: Counter 2, a takeaway, "*" → the chooser is open, the display shows no method; Card · HBL picked → "Card · HBL"', async ({ request, browser }) => {
  const order_id = oid('Token R815');
  const lines: Lines = [['Chai', 2]];
  const r = await ali.ok<{ token?: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  const b: LedgerBill & { token: number | null } = { label: `Token ${r.token}`, lines, sc_bp: 500, ref: { order_id }, order_ids: [order_id], token: r.token ?? null };
  ledger.bills.set(b.label, b);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    const display = await c2.context.newPage();
    await display.goto(`${g.baseURL}/staff/#/customer-display`);
    await signInScreen(page, ali);
    await openOnDesk(page, String(r.token));
    await page.keyboard.press('*');
    await expect(page.locator('[data-card-methods]'), 'several card methods: the chooser').toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(display.locator('[data-cd-pay]'), 'R8-15: nothing picked → no method on the display').toHaveCount(0);
    await page.locator('[data-card-methods] [data-card-method="card"]').click();
    await expect(display.locator('[data-cd-pay]'), 'picked → the method on the display').toContainText('HBL', { timeout: 5_000 });
    await page.keyboard.press('Escape');
    if (await page.locator('.dk-method.is-sel').isVisible().catch(() => false)) await page.keyboard.press('Escape');
  } finally {
    await c2.context.close();
  }
  minutes(1); // the closed tab's hold lapses (HOLD_TTL 10 s on the hub clock); the bill is paid and closed for the day
  await take(request, ali, b, 'card');
  await closeSplit(request, ali, b);
});

test('[05 v1.0.62 golden day 15d · QA9 R9-7 (R8-19)] the next bill never swaps under a hand: Counter 2 pays a takeaway by card; the mouse moving over the done screen holds the jump (still there after 4 s); a tap then keeps it for good', async ({ request, browser }) => {
  const order_id = oid('Token R97');
  const lines: Lines = [['Chai', 1]];
  const r = await ali.ok<{ token?: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  const b: LedgerBill & { token: number | null } = { label: `Token ${r.token}`, lines, sc_bp: 500, ref: { order_id }, order_ids: [order_id], token: r.token ?? null };
  ledger.bills.set(b.label, b);
  const due = dueAt(await billOf(request, b, ali), 'card')!;
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await openOnDesk(page, String(r.token));
    await page.keyboard.press('*');
    const methods = page.locator('[data-card-methods]');
    if (await methods.isVisible()) await methods.locator('[data-card-method="card"]').click();
    await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
    await page.keyboard.type(cardCode());
    await page.keyboard.press('Enter');
    const hero = page.locator('.dk-done__hero');
    await expect(hero).toBeVisible({ timeout: 15_000 });
    ledger.invoices.push({ bill: b.label, by: 'ali', minor: due, at: now(), mode: 'card' });
    // the hand on its way (QA: to the banner's "Cash drop"): the pointer moves for 4 s, never pressed
    const box = (await page.locator('.dk-pay').boundingBox())!;
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(box.x + 20 + (i % 2) * 30, box.y + 40 + i * 4);
      await page.waitForTimeout(200);
    }
    await expect.soft(hero, 'R9-7: a moving pointer holds the jump — the done screen is still there').toBeVisible();
    // a tap keeps it (R8-19's press rule)
    await page.mouse.click(box.x + 20, box.y + 20);
    await page.waitForTimeout(4_000);
    await expect.soft(hero, 'R9-7: a tap cancels the jump').toBeVisible();
  } finally {
    await c2.context.close();
  }
});

test('[05 v1.0.68 golden day 15e · QA11 R11-3, R11-1] Counter 2 pays a takeaway by card; a tap on the BILL area of the done screen stops the jump; then the desk search: a PART of a receipt number + Enter opens nothing (the text stays, no hold); the whole receipt number / the token + Enter opens that bill, never a hold', async ({ request, browser }) => {
  test.fail(FAIL_FIRST, 'R11-3, R11-1: fails on the base (fail first, QA11 process)');
  const order_id = oid('Token R113');
  const lines: Lines = [['Chai', 1]];
  const r = await ali.ok<{ token?: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  const b: LedgerBill & { token: number | null } = { label: `Token ${r.token}`, lines, sc_bp: 500, ref: { order_id }, order_ids: [order_id], token: r.token ?? null };
  ledger.bills.set(b.label, b);
  const due = dueAt(await billOf(request, b, ali), 'card')!;
  const holds = () => g.hub.deps.db.prepare('SELECT COUNT(*) FROM bill_holds').pluck().get() as number;
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await openOnDesk(page, String(r.token));
    await page.keyboard.press('*');
    const methods = page.locator('[data-card-methods]');
    if (await methods.isVisible()) await methods.locator('[data-card-method="card"]').click();
    await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
    await page.keyboard.type(cardCode());
    await page.keyboard.press('Enter');
    const hero = page.locator('.dk-done__hero');
    await expect(hero).toBeVisible({ timeout: 15_000 });
    ledger.invoices.push({ bill: b.label, by: 'ali', minor: due, at: now(), mode: 'card' });
    // R11-3: a tap on the bill area (the middle of the bill column), never on the pay panel
    const bill = (await page.locator('.dk-bill').boundingBox())!;
    await page.mouse.click(bill.x + bill.width / 2, bill.y + bill.height / 2);
    await page.waitForTimeout(4_500);
    await expect.soft(hero, 'R11-3: a tap on the bill area stops the jump').toBeVisible();
    await expect.soft(page.locator('.dk-bh .dk-id'), 'R11-3: still the paid token').toHaveText(new RegExp(`^(Token )?${r.token}$`));
    // R11-1: a part of the receipt number + Enter → nothing opens, the text stays, no hold
    const ref = g.hub.deps.db.prepare(`SELECT i.invoice_ref FROM invoices i JOIN bills bl ON bl.bill_id = i.bill_id JOIN bill_orders bo ON bo.bill_id = bl.bill_id WHERE bo.order_id = ? AND i.series = 'sale'`).pluck().get(order_id) as string;
    const holdsBefore = holds();
    await page.keyboard.press('Escape');
    await toDesk(page);
    const input = page.locator('.dk-rail input').first();
    const part = ref.slice(0, -1);
    const shown = async () => ((await page.locator('.dk-bh .dk-id').count()) === 0 ? null : await page.locator('.dk-bh .dk-id').textContent());
    const before = await shown();
    await input.fill(part);
    await input.press('Enter');
    await page.waitForTimeout(1_500);
    await expect.soft(input, 'R11-1: the search text never vanishes on its own').toHaveValue(part);
    expect.soft(await shown(), 'R11-1: a part match opens no bill').toBe(before);
    expect.soft(holds(), 'R11-1: no hold from a search').toBe(holdsBefore);
    // the whole receipt number → that bill (paid), never a pay screen, never a hold
    await input.fill(ref);
    await input.press('Enter');
    await expect.soft(page.locator('.dk-bh .dk-id'), 'R11-1: the exact receipt number opens its bill').toHaveText(new RegExp(`^(Token )?${r.token}$`), { timeout: 10_000 });
    // keys typed after opening from search never start paying (QA: "S" then held T11)
    await page.keyboard.type('QAS');
    await page.waitForTimeout(1_000);
    expect.soft(holds(), 'R11-1: opening from search never starts a hold').toBe(holdsBefore);
  } finally {
    await c2.context.close();
  }
});

// ⚠️ 05 v1.0.73 QA15 (lead 2026-12-08, docs/reviews/00-qa15.md): GD_QA15_FAIL_FIRST=1 marks this lane's steps test.fail
const QA15_FAIL_FIRST = process.env['GD_QA15_FAIL_FIRST'] === '1';

// ⚠️ 05 v1.0.73 QA15-1 (BLOCKER): the done screen's auto "Next bill" ignored Esc, "/" and the typed text, and Enter ran
// Next bill — QA typed "T8" + Enter and T9 opened (a fast cashier takes T8's money against T9). Any key stops the jump;
// letters / digits type into the search; Enter with text opens the SEARCH result; Enter alone = Next bill.
test('[05 v1.0.73 golden day 15f · QA15-1 BLOCKER] Counter 2 pays a token by card → Esc → "/" → another token\'s number → Enter → THAT token opens (never the next bill), also after the 3 s; again without Esc and at once', async ({ request, browser }) => {
  test.fail(QA15_FAIL_FIRST, 'QA15-1: fails on the base (fail first)');
  await ali.signIn(request);
  const paidA = await key(request, 'Token QA15 A1', [['Chai', 1]], 500);
  const paidB = await key(request, 'Token QA15 A2', [['Chai', 1]], 500);
  const findA = await key(request, 'Token QA15 B', [['Chai', 2]], 500);
  const findB = await key(request, 'Token QA15 C', [['Chai', 3]], 500);
  const paidC = await key(request, 'Token QA15 A3', [['Chai', 1]], 500);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    const payByCard = async (b: LedgerBill & { token: number | null }) => {
      const due = dueAt(await billOf(request, b, ali), 'card')!;
      await openOnDesk(page, tokenId(b));
      await page.keyboard.press('*');
      const methods = page.locator('[data-card-methods]');
      if (await methods.isVisible()) await methods.locator('[data-card-method="card"]').click();
      await expect(page.locator('.dk-pay .dk-ref')).toBeVisible();
      await page.keyboard.type(cardCode());
      await page.keyboard.press('Enter');
      await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
      ledger.invoices.push({ bill: b.label, by: 'ali', minor: due, at: now(), mode: 'card' });
    };
    const shown = (b: { token: number | null }) => new RegExp(`^(Token )?${tokenId(b)}$`);
    // 1) Esc → "/" → the number → wait past the 3 s → Enter
    await payByCard(paidA);
    await page.keyboard.press('Escape');
    await page.keyboard.press('/');
    await page.keyboard.type(tokenId(findA));
    await expect.soft(page.locator('.dk-rail input').first(), 'QA15-1: what is typed on the done screen goes into the search').toHaveValue(tokenId(findA));
    await page.waitForTimeout(3_500);
    await expect.soft(page.locator('.dk-done__hero'), 'QA15-1: typing stopped the jump').toBeVisible();
    await page.keyboard.press('Enter');
    await expect.soft(page.locator('.dk-bh .dk-id'), 'QA15-1: Enter opens the searched token, never the next bill').toHaveText(shown(findA), { timeout: 10_000 });
    // 2) no Esc: "/" → the number → Enter at once
    await payByCard(paidB);
    await page.keyboard.press('/');
    await page.keyboard.type(tokenId(findB));
    await page.keyboard.press('Enter');
    await expect.soft(page.locator('.dk-bh .dk-id'), 'QA15-1: "/" + number + Enter (no Esc) opens the searched token').toHaveText(shown(findB), { timeout: 10_000 });
    await page.waitForTimeout(1_500);
    await expect.soft(page.locator('.dk-bh .dk-id'), 'QA15-1: and stays there').toHaveText(shown(findB));
    // ⚠️ 05 v1.0.73 QA15-10 (MINOR): on the done screen the user menu opens ABOVE the pay / done panel — Switch user is
    // the element under its own centre (it opened behind the panel: unreachable)
    await payByCard(paidC);
    await page.locator('header.top button.me').click();
    const sw = page.locator('[role="menu"] [role="menuitem"]', { hasText: 'Switch user' });
    await expect(sw).toBeVisible();
    const onTop = await sw.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && el.contains(hit);
    });
    expect.soft(onTop, 'QA15-10: Switch user is on top of the done panel (reachable)').toBe(true);
    await page.keyboard.press('Escape');
  } finally {
    await c2.context.close();
  }
  // the searched tokens are paid too (the ledger has them)
  for (const b of [findA, findB]) {
    const paid = await take(request, ali, b, 'cash');
    await closeSplit(request, ali, b);
    ledger.invoices.push({ bill: b.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
  }
});

test('[05 v1.0.61 golden day 16 · GUARDS R8-2 R8-8 R8-20 R8-7] money: no paise in any hub read or slip of the day (outside tax / rounding lines); labels: no raw code, no "#<n>", no drop called "Petty cash" in the log, the request cards and the kitchen tickets; keys: no shortcut changes the method from any box of the pay panel', async ({ request, browser }) => {
  // ---- money: the hub reads the day played
  const leaks: string[] = [];
  const read = async (who: Person, path: string) => leaks.push(...paiseIn(await who.query<unknown>(request, path)).map((x) => `${path}: ${x}`));
  for (const b of ledger.bills.values()) await read(ali, `bill?${refQuery(b.ref)}`);
  for (const path of ['open-bills', 'bills-today', 'shift', 'x-report', 'requests-to-answer', 'my-requests', `audit-log?from=${now() - 86_400_000}&to=${now() + 1}&limit=200`]) await read(path === 'shift' || path === 'my-requests' ? ali : imran, path);
  await read(sana, `shift?shift_id=${sanaShift}`);
  for (const r of await requestsOf(request, imran)) await read(imran, `request-note?alert_id=${r.alert_id}`);
  expect.soft(leaks, 'R8-2 GUARD: whole rupees in every hub read (paise only in tax / rounding / exact fields)').toEqual([]);
  // ---- money: every slip of the day
  const slips = g.jobs(0);
  const paperLeaks = slips.flatMap((j) => slipPaise(j.text).map((l) => `${j.kind_label}: ${l.trim()}`));
  expect.soft(paperLeaks, 'R8-2 GUARD: paise on a slip only on its tax and rounding lines').toEqual([]);
  // ---- labels: kitchen tickets
  for (const t of g.kitchenTickets()) {
    expect.soft(hashTokens(t), `R8-20 GUARD: a kitchen ticket names a token "TOKEN n", never "#n":\n${t}`).toEqual([]);
    expect.soft(rawCodes(t), `R8-20 GUARD: no raw code on a kitchen ticket:\n${t}`).toEqual([]);
  }
  // ---- labels: the activity log and the request cards on Imran's phone
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/audit'));
    const rows = phone.page.locator('.aur:not(.th):not(.aur--sk)');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    const more = phone.page.getByRole('button', { name: /more/i });
    for (let i = 0; i < 10 && (await more.isVisible().catch(() => false)); i += 1) await more.click();
    const texts = (await rows.allTextContents()).map(flat);
    expect.soft(texts.flatMap(rawCodes), 'R8-8 GUARD: no raw code in the activity log').toEqual([]);
    expect.soft(texts.flatMap(hashTokens), 'R8-8 GUARD: no "#n" token in the activity log').toEqual([]);
    expect.soft(texts.filter((t) => /Petty cash/.test(t) && /B-\d+|safe/i.test(t)), 'R8-8 GUARD: a drop is "Cash to safe", never "Petty cash"').toEqual([]);
    expect.soft(texts.filter((t) => /T\d+[A-Z][a-z]/.test(t)), 'R8-8 GUARD: targets are spaced ("T7 · Cash", never "T7Cash")').toEqual([]);
    await phone.page.evaluate(() => (window.location.hash = '#/approve'));
    await phone.page.waitForTimeout(1_000);
    const cards = (await phone.page.locator('.ph-card').allTextContents()).map(flat);
    expect.soft(cards.flatMap(rawCodes), 'R8-8 GUARD: no raw code on a request card').toEqual([]);
    expect.soft(cards.filter((t) => /Petty cash/.test(t) && /safe|bag/i.test(t)), 'R8-4 GUARD: a drop card never says "Petty cash"').toEqual([]);
  } finally {
    await phone.context.close();
  }
  // ---- keys: every box of the pay panel, every method (Counter 2, T12)
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await openOnDesk(page, 'T12');
    const sel = (m: string) => page.locator(`.dk-method.is-sel[data-method="${m}"]`);
    for (const [key, m] of [['/', 'cash'], ['*', 'card'], ['-', 'qr']] as const) {
      await page.keyboard.press(key);
      if (m === 'card' && (await page.locator('[data-card-methods]').isVisible())) await page.locator('[data-card-method="card"]').click();
      await expect(sel(m)).toBeVisible();
      await page.keyboard.type(m === 'cash' ? '12' : 'AB', { delay: 80 });
      const before = flat(await page.locator('.dk-pay').textContent());
      for (const ch of ['-', '/', '*', '+']) {
        await page.keyboard.press(ch);
        await page.waitForTimeout(150);
        await expect.soft(sel(m), `R8-7 GUARD: "${ch}" in the ${m} box keeps ${m}`).toBeVisible();
      }
      const after = flat(await page.locator('.dk-pay').textContent());
      expect.soft(after.replace('Only letters and digits', ''), `R8-12 GUARD: the ${m} box keeps what was typed`).toContain(m === 'cash' ? 'Rs 12' : 'AB');
      void before;
      // every real input on the panel: a shortcut character typed there never switches the method
      for (const input of await page.locator('.dk-pay input:visible').all()) {
        await input.focus();
        for (const ch of ['-', '/', '*']) await page.keyboard.press(ch);
        await expect.soft(sel(m), `R8-7 GUARD: a shortcut typed into a ${m} panel box keeps ${m}`).toBeVisible();
      }
      await page.keyboard.press('Escape');
      if (await sel(m).isVisible().catch(() => false)) await page.keyboard.press('Escape');
    }
  } finally {
    await c2.context.close();
  }
});

// ------------------------------------------------------------------------------------------------ QA9 (05 v1.0.62)

const qa9 = { rejectedDrop: '' };
/** the desk rail's group of a row: the section heading above it ("Waiting to pay" / "Still eating" / …) */
const groupOf = (page: Page, id: string) =>
  deskRow(page, id)
    .first()
    .evaluate((el) => {
      let e: Element | null = el.previousElementSibling;
      while (e !== null && !e.classList.contains('tk-sec')) e = e.previousElementSibling;
      return (e?.textContent ?? '').replace(/\d+/g, '').trim();
    });
/** the hub's open-bills row of a bill (asked_at, hold) */
const openRow = async (request: APIRequestContext, b: LedgerBill) =>
  (await ali.query<{ bills: Array<{ bill_id: string | null; seating_id: string | null; order_id: string | null; asked_at: number | null; hold: unknown }> }>(request, 'open-bills')).bills.find((r) =>
    'order_id' in b.ref ? r.order_id === (b.ref as { order_id: string }).order_id : r.seating_id === (b.ref as { seating_id: string }).seating_id,
  );

test('[05 v1.0.62 golden day 17 · QA9 RESTART · R9-4, R9-5, R9-8] a hub restart mid-day changes nothing: Counter 2 has a ready takeaway (at counter) and an asked table on the desk, T6 held on its pay panel; the hub restarts → the token is still at the counter, the table still asked, the hold still Ali\'s, the clock where it was (header = hub time), and the bell history still says "Cash to safe · Rejected by Imran"', async ({ request, browser }) => {
  const tok = await key(request, 'Token R94', [['Chai', 1]], 500);
  const r94 = (tok.ref as { order_id: string }).order_id;
  // the kitchen marks it ready at the counter (03b bag ready)
  await g.bagReady(r94);
  await expect.poll(async () => (await openRow(request, tok))?.asked_at ?? null, { timeout: 15_000, message: 'the token is ready at the counter' }).not.toBeNull();
  const t9 = await dineIn(request, 'T6', ['T6'], [['Chai', 2]], 500, 2);
  await owais.ok(request, 'RequestBill', { table_id: tableId('T6'), seating_id: (t9.ref as { seating_id: string }).seating_id });
  const before = { tok: (await openRow(request, tok))!.asked_at, t9: (await openRow(request, t9))?.asked_at ?? null };
  expect(before.t9, 'T6 asked for its bill').not.toBeNull();
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await toDesk(page);
    await expect(deskRow(page, String(tok.token))).toBeVisible({ timeout: 15_000 });
    const groupsBefore = { tok: await groupOf(page, String(tok.token)), t9: await groupOf(page, 'T6') };
    // Ali opens T6's pay panel: the bill is held for Counter 2
    await openOnDesk(page, 'T6');
    await page.keyboard.press('/'); // Cash: this counter starts paying — the hold is taken
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    const holdOf = () => g.hub.deps.db.prepare('SELECT device_id FROM bill_holds h JOIN bills b ON b.bill_id = h.bill_id WHERE b.seating_id = ?').pluck().get((t9.ref as { seating_id: string }).seating_id) ?? null;
    await expect.poll(holdOf, { timeout: 10_000, message: 'T6 is held by Counter 2' }).toBe(g.counter2.device_id);
    const at = now();
    // ---- THE RESTART (the page stays open, as a counter during a power cut of the hub)
    await g.restart();
    // sessions are hub records: every device (and these API persons) is still signed in after the restart
    // R9-5: one clock — the hub did not move
    expect(Math.abs(now() - at), 'R9-5: the hub clock is where it was').toBeLessThan(5_000);
    // R9-4: ready / asked never change
    expect.soft((await openRow(request, tok))?.asked_at ?? null, 'R9-4: the token is still at the counter').toBe(before.tok);
    expect.soft((await openRow(request, t9))?.asked_at ?? null, 'R9-4: T6 is still asked').toBe(before.t9);
    // the hold survives: Sana cannot pay T6 meanwhile
    const sanaPay = await sana.command(request, 'StartPaying', { bill_ref: t9.ref });
    expect.soft(sanaPay.body.error?.code, 'the hold is still Counter 2\'s after the restart').toBe('BILL_HELD_ELSEWHERE');
    expect.soft(holdOf(), 'the hold row is Counter 2\'s').toBe(g.counter2.device_id);
    // the counter reconnects by itself: the desk is the same
    await page.reload();
    await signInScreen(page, ali).catch(() => undefined);
    await toDesk(page);
    await expect(deskRow(page, String(tok.token))).toBeVisible({ timeout: 20_000 });
    expect.soft(await groupOf(page, String(tok.token)), 'R9-4: the token keeps its group on the desk').toBe(groupsBefore.tok);
    expect.soft(await groupOf(page, 'T6'), 'R9-4: T6 keeps its group on the desk').toBe(groupsBefore.t9);
    // R9-5: the screen's clock is the hub's
    const hubMin = new Date(now()).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' });
    await expect.soft(page.locator('body'), `R9-5: the header reads the hub time ${hubMin}`).toContainText(hubMin);
    // R9-8: the bell's history still names the rejected drop
    await page.evaluate(() => (window.location.hash = '#/inbox'));
    const hist = page.locator(`.ar[data-alert]`).filter({ hasText: 'Cash to safe' });
    await expect.soft(hist.first(), 'R9-8: the history names the drop "Cash to safe"').toBeVisible({ timeout: 15_000 });
    await expect.soft(hist.first(), 'R9-8: … and who said no').toContainText('Rejected by Imran');
  } finally {
    await c2.context.close();
  }
  minutes(1);
  await take(request, ali, tok, 'cash');
  await closeSplit(request, ali, tok);
  await take(request, ali, t9, 'cash');
  await closeSplit(request, ali, t9);
});

test('[05 v1.0.62 golden day 18 · QA9 PRINTERS DOWN · R9-17 BLOCKER, R9-1] the kitchen AND the counter printer are unreachable (off, or the forwarder not running): Ali takes a Chicken Karahi takeaway and pays it in cash on Counter 2 → within 10 s the done screen says "Not printed · Counter printer" and "Not printed · Kitchen printer"; the Karahi screen has the line; nothing is marked printed; the printer alert stays open while they are off; back on → everything prints, the alert closes', async ({ request, browser }) => {
  const { counter, kitchen } = g.printers;
  await kitchen.down();
  await counter.down();
  const kitchenBefore = kitchen.printed.length;
  const counterBefore = counter.printed.length;
  const order_id = oid('Token R917');
  const lines: Lines = [['Chicken Karahi — Half', 1]];
  const r = await ali.ok<{ token?: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  const b: LedgerBill & { token: number | null } = { label: `Token ${r.token}`, lines, sc_bp: 500, ref: { order_id }, order_ids: [order_id], token: r.token ?? null };
  ledger.bills.set(b.label, b);
  const ids = lineIds(order_id, lines).map((l) => l.order_item_id);
  // the kitchen gets the line on its screen when it fires (S6b / 03a), printer or not
  minutes(30);
  await expect.poll(() => ids.every((id) => ((g.hub.deps.state.get() as { lines: Record<string, { fired_at: number | null }> }).lines[id]?.fired_at ?? null) !== null), { timeout: 20_000, message: 'R9-17: the line fired (the Karahi screen has it)' }).toBe(true);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await openOnDesk(page, String(b.token));
    const v = await billOf(request, b, ali);
    const due = dueAt(v, 'cash')!;
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape'); // stay on the done screen
    ledger.drawer.ali += due;
    ledger.invoices.push({ bill: b.label, by: 'ali', minor: due, at: now(), mode: 'cash' });
    // R9-1: the receipt did not print — said within 10 s, never "Receipt printing"
    await expect.soft(page.locator('.dk-pay'), 'R9-1: the receipt says Not printed · Counter printer').toContainText('Not printed · Counter printer', { timeout: 10_000 });
    await expect.soft(page.locator('.dk-pay'), 'R9-1: never "Receipt printing" while the printer is off').not.toContainText('Receipt printing');
    // R9-17: the kitchen ticket did not print — said within 10 s
    await expect.soft(page.locator('.dk-pay'), 'R9-17: Not printed · Kitchen printer').toContainText('Not printed · Kitchen printer', { timeout: 10_000 });
    // nothing is printed: no ack, no paper
    const acked = g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE order_id = ? AND acked_at IS NOT NULL`).pluck().get(order_id) as number;
    expect.soft(acked, 'R9-1: no job of the token is marked printed').toBe(0);
    expect.soft(kitchen.printed.length - kitchenBefore, 'no kitchen paper while off').toBe(0);
    // the printer alert: raised after 30 s of failing, and it STAYS while the printers are off
    for (let i = 0; i < 4; i += 1) {
      minutes(1);
      await page.waitForTimeout(1_500);
    }
    const openProblem = () => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM alerts WHERE kind = 'printer_problem' AND state = 'open'`).pluck().get() as number;
    await expect.poll(openProblem, { timeout: 15_000, message: 'R9-1: a printer alert is open' }).toBeGreaterThan(0);
    minutes(5);
    await page.waitForTimeout(3_000);
    expect.soft(openProblem(), 'R9-1: the alert never auto-resolves while the printers are off').toBeGreaterThan(0);
    // the Paid list: the receipt is not "printed"
  } finally {
    await c2.context.close();
  }
  // back on: everything prints, the alert closes
  await kitchen.up();
  await counter.up();
  minutes(1);
  await expect.poll(() => kitchen.printed.length > kitchenBefore && counter.printed.length > counterBefore, { timeout: 40_000, message: 'back on: the queued kitchen ticket and the receipt print' }).toBe(true);
  await expect.poll(() => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE order_id = ? AND acked_at IS NULL AND cancelled_at IS NULL`).pluck().get(order_id) as number, { timeout: 40_000, message: 'every job of the token printed' }).toBe(0);
});

// ------------------------------------------------------------------------------------------------ QA10 (05 v1.0.65)
// ⚠️ 05 v1.0.65 DESK QA round 10 (docs/reviews/05-desk-qa10.md, lead rulings + process binding): the printer-off paths
// through the screens, on the booted hub (its real print worker and the fake LAN printers): every surface that shows a
// print state reads it from the printer's answer, and changes LIVE when the answer changes.

/** the Karahi screen (the station's paired KDS), as the kitchen sees it */
async function kdsScreen(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  await page.goto(`${g.baseURL}/kds/?lang=en`);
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
    { token: g.kds.token, device_id: g.kds.device_id, device_type: 'kds' },
  );
  await page.goto(`${g.baseURL}/kds/?lang=en`);
  return { context, page };
}

test('[05 v1.0.65 golden day 19 · QA10 R10-1 (REGRESSION R9-19), H6-9] the counter printer is OFF at Check bill: Ali taps Check bill for T1 on Counter 2 → the desk says "Not printed · Counter printer"; no "Check bill printed" anywhere (the desk row, the tablet tile, open-bills, tile marks); the printer comes back → it prints and every surface shows the chip with the PRINT time, live', async ({ request, browser }) => {
  test.fail(FAIL_FIRST, 'R11-9: fails on the base (fail first, QA11 process)');
  const { counter } = g.printers;
  await ali.signIn(request);
  await owais.signIn(request);
  const t1 = await dineIn(request, 'T1', ['T1'], [['Chicken Tikka', 1], ['Naan', 2], ['Soft drink', 1]], 500, 2);
  const seating_id = (t1.ref as { seating_id: string }).seating_id;
  const checkAt = async () => (await ali.query<{ bills: Array<{ seating_id: string | null; check_printed_at: number | null }> }>(request, 'open-bills')).bills.find((b) => b.seating_id === seating_id)?.check_printed_at ?? null;
  await counter.down();
  const c2 = await deviceScreen(browser, g.counter2);
  const tab = await deviceScreen(browser, g.tablet, { width: 1280, height: 800 });
  try {
    await signInScreen(c2.page, ali);
    await openOnDesk(c2.page, 'T1');
    await c2.page.locator('[data-check-bill]').click();
    // the counter says what happened: not printed, on which printer (never a silent tap)
    await expect.soft(c2.page.locator('[data-check-print]'), 'R10-1: the desk says Not printed · Counter printer').toContainText('Not printed · Counter printer', { timeout: 20_000 });
    await expect.soft(c2.page.locator('.dk-bh'), 'R10-1: no "Check bill printed" on the desk while nothing printed').not.toContainText('Check bill printed');
    expect.soft(await checkAt(), 'R10-1 / H6-9: open-bills has no check_printed_at for a tap that did not print').toBeNull();
    // the tablet: no chip on T1's tile
    await signInScreen(tab.page, owais);
    await tab.page.evaluate(() => (window.location.hash = '#/tables?floor=GF_0'));
    const tile = tab.page.locator(`[data-table="${tableId('T1')}"]`).first();
    await expect(tile).toBeVisible({ timeout: 15_000 });
    await tab.page.waitForTimeout(1_500);
    expect.soft(await tile.getAttribute('aria-label'), 'R10-1: no "Check bill printed" chip on the tablet').not.toMatch(/Check bill printed/);
    // ⚠️ 05 v1.0.68 QA11-9 (R11-9): while the check bill waits on the printer, T1 orders another round (the bill grows)
    minutes(1);
    const round2 = oid('T1');
    await owais.ok(request, 'SubmitOrder', { order_id: round2, order_type: 'dine_in', table_id: tableId('T1'), seating_id, lines: lineIds(round2, [['Soft drink', 1]]) });
    g.cook(round2, lineIds(round2, [['Soft drink', 1]]).map((l) => l.order_item_id));
    t1.lines = [...t1.lines, ['Soft drink', 1]];
    t1.order_ids.push(round2);
    // the printer comes back: the check bill prints; the chip appears — live — with the print time
    minutes(1);
    await counter.up();
    minutes(1);
    await expect.poll(checkAt, { timeout: 45_000, message: 'R10-1: open-bills has the print time once the printer acked' }).not.toBeNull();
    const ackedAt = g.hub.deps.db.prepare(`SELECT MAX(j.acked_at) FROM bill_print_jobs p JOIN print_jobs j ON j.job_id = p.job_id JOIN bills b ON b.bill_id = p.bill_id WHERE p.doc_kind = 'check' AND b.seating_id = ?`).pluck().get(seating_id) as number | null;
    expect.soft(await checkAt(), 'R10-1: the stamp is the printer\'s ack time, never the tap').toBe(ackedAt);
    // R11-9: the paper is the tap-time amount, the bill has grown since → the desk AND the tablet say "Old amount — print
    // again" (never a plain "Check bill printed" for an out-of-date paper), live
    await expect.soft(c2.page.locator('[data-check-print="old"]'), 'R11-9: the desk says Old amount — print again').toContainText('Old amount — print again', { timeout: 20_000 });
    await expect.soft(c2.page.locator('[data-check-print="printed"]'), 'R11-9: never "Check bill printed" for the old amount').toHaveCount(0);
    await expect.poll(async () => (await tile.getAttribute('aria-label')) ?? '', { timeout: 20_000, message: 'R11-9: the tablet chip says Old amount — print again, live' }).toMatch(/Old amount — print again/);
    // printed again (the counter printer is up): the current amount is on paper → "Check bill printed", both
    minutes(1);
    await c2.page.locator('[data-check-bill]').click();
    await expect.soft(c2.page.locator('[data-check-print="printed"]'), 'R10-1: the desk shows Check bill printed, live').toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await tile.getAttribute('aria-label')) ?? '', { timeout: 20_000, message: 'R10-1: the tablet chip appears, live' }).toMatch(/Check bill printed/);
  } finally {
    await counter.up();
    await tab.context.close();
    await c2.context.close();
  }
  // T1 is paid (the day's ledger): Ali in cash
  const paid = await take(request, ali, t1, 'cash');
  await closeSplit(request, ali, t1);
  ledger.invoices.push({ bill: 'T1', by: 'ali', minor: paid, at: now(), mode: 'cash' });
});

test('[05 v1.0.65 golden day 20 · QA10 R10-2, R10-9, R10-10, R10-16] the kitchen printer is OFF at Send: Ali sends a Naan takeaway from Counter 2 (Send · pay later) → the counter\'s "Slip printing" toast ends with a final state; the Karahi screen\'s card says "Not printed · Kitchen printer" (never "Printed"); the printer comes back → the card turns "Printed" live, without a reload', async ({ request, browser }) => {
  test.fail(FAIL_FIRST, 'R11-2: fails on the base (fail first, QA11 process)');
  const { kitchen } = g.printers;
  await kitchen.down();
  const c2 = await deviceScreen(browser, g.counter2);
  const kds = await kdsScreen(browser);
  let order_id = '';
  let line_id = '';
  try {
    const page = c2.page;
    await page.addInitScript(() => window.localStorage.setItem('pos.tk.rush', 'off'));
    await signInScreen(page, ali);
    await recordToasts(page);
    await page.evaluate(() => (window.location.hash = '#/takeaway'));
    await expect(page.locator('.osc--tk, .order--tk-phone')).toBeVisible({ timeout: 15_000 });
    // the menu opens on its first category: Tandoor holds the Naan (a kitchen line)
    const naan = page.locator('.mi[aria-label="Naan"]').first();
    if (!(await naan.isVisible().catch(() => false))) await page.getByRole('button', { name: /^Tandoor\b/ }).first().click();
    await naan.click();
    const submit = page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
    await page.getByRole('button', { name: /^Send · pay later/ }).click();
    const res = await submit;
    expect(res.status(), await res.text()).toBe(200);
    const sent = res.request().postDataJSON() as { payload: { order_id: string; lines: Array<{ order_item_id: string }> } };
    order_id = sent.payload.order_id;
    line_id = sent.payload.lines[0]!.order_item_id;
    const result = ((await res.json()) as { data: { result: { token: number; slip?: { printed: boolean } } } }).data.result;
    ledger.bills.set(`Token ${result.token}`, { label: `Token ${result.token}`, lines: [['Naan', 1]], sc_bp: 500, ref: { order_id }, order_ids: [order_id] });
    // R10-9: the toast never just disappears — "Slip printing" ends "Slip printed" (or "Slip not printed · <printer>")
    if (result.slip?.printed === true) await expect.soft(page.locator('.toast', { hasText: /Slip printed|Slip not printed/ }).first(), 'R10-9: the slip toast ends with a final state').toBeVisible({ timeout: 30_000 });
    // the line fires (the kitchen screen has it); its ticket fails on the kitchen printer
    minutes(30);
    await expect.poll(() => ((g.hub.deps.state.get() as { lines: Record<string, { fired_at: number | null }> }).lines[line_id]?.fired_at ?? null) !== null, { timeout: 20_000, message: 'the Naan fired' }).toBe(true);
    const card = kds.page.locator(`[data-id="${line_id}"]`).first();
    await expect(card, 'the Karahi screen has the Naan').toBeVisible({ timeout: 30_000 });
    // R10-2: the card says the paper is missing
    await expect.soft(card.locator('[data-tag]'), 'R10-2: the KDS card says Not printed · Kitchen printer').toHaveText('Not printed · Kitchen printer', { timeout: 30_000 });
    // ⚠️ 05 v1.0.68 QA11-2 (R11-2): the counter's toast ends in a final state by the KDS card's rule — Not printed first
    await expect.poll(async () => (await toastsOf(page)).some((x) => x.includes(`Token ${result.token} · Not printed · Kitchen printer`)), { timeout: 30_000, message: 'R11-2: the counter toast says "Token N · Not printed · Kitchen printer"' }).toBe(true);
    // R10-10: the printer is back → the card turns Printed on the open screen (no reload)
    minutes(1);
    await kitchen.up();
    minutes(1);
    await expect.poll(() => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE order_id = ? AND kind = 'kitchen' AND acked_at IS NOT NULL`).pluck().get(order_id) as number, { timeout: 45_000, message: 'the queued ticket printed' }).toBeGreaterThan(0);
    await expect.soft(card.locator('[data-tag]'), 'R10-10: the KDS card turns Printed, live').toHaveText('Printed', { timeout: 20_000 });
    // R11-2: … then "Printed" once the ticket is on paper (no toast just disappears)
    await expect.poll(async () => (await toastsOf(page)).some((x) => x.includes(`Token ${result.token} · Printed`)), { timeout: 30_000, message: 'R11-2: the counter toast ends "Token N · Printed"' }).toBe(true);
  } finally {
    await kitchen.up();
    await kds.context.close();
    await c2.context.close();
  }
  // the token is paid (the day's ledger)
  const b = [...ledger.bills.values()].find((x) => 'order_id' in x.ref && x.ref.order_id === order_id)!;
  await ali.signIn(request);
  const paid = await take(request, ali, b, 'cash');
  await closeSplit(request, ali, b);
  ledger.invoices.push({ bill: b.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
});

const R11_4_NOTE = 'No SMS from the bank';
/** ⚠️ 05 v1.0.68 QA11-8: Day 1 as a later day names it — its DR number when Day 2 shares its date, else the date */
const day1From = (): string => ((g.hub.deps.db.prepare('SELECT business_date FROM billing_day WHERE k = 1').pluck().get() as string | undefined) === carry.day1 ? 'DR-0001' : carry.day1);
/** ⚠️ 05 v1.0.68 QA11-6: the money still due on carried bills (the cash due, as the day report counts it) */
async function carriedDue(request: APIRequestContext, bills: LedgerBill[]): Promise<number> {
  let sum = 0;
  for (const b of bills) sum += dueAt(await billOf(request, b, imran), 'cash') ?? 0;
  return sum;
}
/** ⚠️ 05 v1.0.68 QA11-2: every toast text the page shows (a toast lasts 4 s; the test reads them all afterwards) */
async function recordToasts(page: Page): Promise<void> {
  const install = () => {
    const w = window as unknown as { __toasts?: string[] };
    if (w.__toasts !== undefined) return;
    const seen: string[] = [];
    w.__toasts = seen;
    const look = () => {
      for (const el of document.querySelectorAll('.toast')) {
        const text = (el.textContent ?? '').trim();
        if (text !== '' && !seen.includes(text)) seen.push(text);
      }
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
    look();
  };
  await page.addInitScript(install);
  await page.evaluate(install).catch(() => undefined);
}
const toastsOf = (page: Page): Promise<string[]> => page.evaluate(() => [...((window as unknown as { __toasts?: string[] }).__toasts ?? [])]);

// ⚠️ 05 v1.0.62 QA9-20 (R9-20): a shift on the day report is its name and its times — "Ali 9:00 AM-1:30 PM"
const shiftWho = (name: string): string => `${name} \\d{1,2}:\\d{2} [AP]M-\\d{1,2}:\\d{2} [AP]M`;

/** ⚠️ 05 v1.0.63 SC-1: a printed paper's money line ("Service charge  87", "Sales tax 16% (Cash)  290.72"), null when absent */
const paperLine = (text: string, label: RegExp): number | null => {
  const m = new RegExp(`^${label.source}\\s+([+-]?[\\d,]+(?:\\.\\d+)?)\\s*$`, 'mi').exec(text);
  return m === null ? null : Math.round(Number(m[1]!.replace(/,/g, '')) * RS);
};

test('[05 v1.0.63 golden day 25 · R9-18 SC-1] the service charge is charged ONCE per bill in whole rupees and taxed as charged: T13 Rs 1,730 → service charge Rs 87, cash tax on Rs 1,817; T8 (Rs 2,420) split in two → Rs 121 shared 61 + 60, never 61 + 61; every receipt\'s lines recompute', async ({ request }) => {
  await ali.signIn(request);
  // T13: White Karahi + 2 Naan = Rs 1,730 → 5 % = 86.50 → Rs 87; 16 % of 1,817 = 290.72; 2,107.72 → Rs 2,108
  const t13 = await dineIn(request, 'T13', ['T13'], [['White Karahi', 1], ['Naan', 2]], 500);
  expect(itemsOf(t13.lines)).toBe(1_730 * RS);
  const p13 = priced(itemsOf(t13.lines), 500, 'cash');
  expect(p13.service).toBe(87 * RS);
  expect(p13.tax).toBe(29_072);
  expect(p13.total).toBe(2_108 * RS);
  const v13 = await billOf(request, t13, ali);
  expect.soft(dueAt(v13, 'cash'), 'T13: the cash total on the bill view').toBe(p13.total);
  const mark = g.mark();
  const paid13 = await take(request, ali, t13, 'cash');
  expect.soft(paid13, 'T13: Ali takes Rs 2,108').toBe(p13.total);
  const inv13 = await closeSplit(request, ali, t13);
  ledger.invoices.push({ bill: 'T13', by: 'ali', minor: paid13, at: now(), mode: 'cash' });
  await ali.ok(request, 'PrintBillDocument', { doc: 'receipt', ref_id: inv13.invoice_id });
  const r13 = g.jobs(mark).filter((j) => j.kind_label !== 'Credit note').at(-1)!.text;
  expect.soft(paperLine(r13, /Service charge/), `R9-18: the receipt's service charge is Rs 87 (never 86.50):\n${r13}`).toBe(87 * RS);
  expect.soft(paperLine(r13, /.*\(cash\)/), `R9-18: the tax on the CHARGED service charge, 16 % of 1,817:\n${r13}`).toBe(29_072);
  expect.soft(paperLine(r13, /Rounding/), `the rounding line is only the real rounding (+0.28):\n${r13}`).toBe(28);

  // T8: the T4 + T5 order (Rs 2,420 → service charge Rs 121.00) split equally in two, both halves in cash
  const t8 = await dineIn(request, 'T8', ['T8'], [['Paye', 1], ['Seekh Kabab ×6', 1], ['Naan', 7], ['Raita', 2], ['Soft drink', 1]], 500);
  expect(priced(itemsOf(t8.lines), 500, 'cash').service).toBe(121 * RS);
  await ali.ok(request, 'SetSplits', { bill_ref: t8.ref, mode: 'equal', n: 2 });
  const mark8 = g.mark();
  const shares: number[] = [];
  for (const split_no of [1, 2]) {
    const amount = await take(request, ali, t8, 'cash', { split_no });
    const inv = await closeSplit(request, ali, t8, split_no);
    ledger.invoices.push({ bill: 'T8', by: 'ali', minor: amount, at: now(), mode: 'cash' });
    await ali.ok(request, 'PrintBillDocument', { doc: 'receipt', ref_id: inv.invoice_id });
    const paper = g.jobs(mark8).filter((j) => j.kind_label !== 'Credit note').at(-1)!.text;
    // ⚠️ 05 v1.0.79 QA18-24: a split part's paper names its charge a share ("Service charge (share)  61")
    const sc = paperLine(paper, /Service charge \(share\)/);
    expect.soft(sc !== null && sc % RS === 0, `R9-18: half ${split_no}'s service charge is whole rupees:\n${paper}`).toBe(true);
    shares.push(sc ?? 0);
  }
  expect.soft(shares, 'R9-18: the two halves share the bill\'s Rs 121 (61 + 60), never 61 + 61').toEqual([61 * RS, 60 * RS]);
  expect.soft(shares[0]! + shares[1]!, 'R9-18: Σ halves = the bill\'s one service charge').toBe(121 * RS);
});

// ------------------------------------------------------------------------------------------------ ⚠️ 05 v1.0.67 system map r1 (desk lane)

/**
 * ⚠️ 05 v1.0.79 QA18-20 (QA17 NIT 37 failed in use): the own-PIN field showed the desk's dots plus a grey bar. Focused,
 * with its digits selected, the input itself draws nothing: no caret (the dots are the mark), no text, no selection —
 * the field beside the dots is the same picture with the input hidden.
 */
async function ownPinFieldDrawsDotsOnly(page: Page): Promise<void> {
  const input = page.locator('[data-disc-pin]');
  await input.focus();
  await input.evaluate((el: HTMLInputElement) => el.select());
  const style = await input.evaluate((el) => {
    const s = getComputedStyle(el);
    const sel = getComputedStyle(el, '::selection');
    return { caret: s.caretColor, color: s.color, selection: sel.backgroundColor };
  });
  expect.soft(style, 'QA18-20: the own-PIN input draws no caret, text or selection').toEqual({ caret: 'rgba(0, 0, 0, 0)', color: 'rgba(0, 0, 0, 0)', selection: 'rgba(0, 0, 0, 0)' });
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(el.value.length, el.value.length)); // the caret's place
  const box = await input.boundingBox();
  if (box === null) throw new Error('QA18-20: no own-PIN input');
  const shot = () => page.screenshot({ clip: box, caret: 'initial', animations: 'disabled' });
  const drawn = await shot();
  await input.evaluate((el) => (el.style.visibility = 'hidden'));
  const bare = await shot();
  await input.evaluate((el) => (el.style.visibility = ''));
  expect.soft(drawn.equals(bare), 'QA18-20: beside the dots the field is empty (no bar)').toBe(true);
}

/** ⚠️ 05 v1.0.67 SM-5: Nadia on the SHARED Counter 3 — a Person whose staff and PIN are NADIA's ('owais' only types the
 *  base: she is never one of the ledger's two drawers; her own drawer is `sm.nadiaDrawer`) */
class SharedPerson extends Person {
  constructor(device: GoldenDevice) {
    super('owais', device);
  }
  override get staff_id() {
    return NADIA.staff_id;
  }
  override async signIn(request: APIRequestContext): Promise<this> {
    const r = await request.post(`${g.baseURL}/auth/pin`, { headers: { Authorization: `Bearer ${this.device.token}` }, data: { staff_id: NADIA.staff_id, pin: NADIA.pin, takeover: true } });
    expect(r.status(), `sign-in Nadia: ${await r.text()}`).toBe(200);
    this.token = ((await r.json()) as { data: { session_token: string } }).data.session_token;
    return this;
  }
}
/** Nadia signs in on the shared Counter 3's screen (the API session follows it) */
async function signInShared(page: Page, p: SharedPerson): Promise<void> {
  const pad = page.locator('.pin__keys');
  await page.locator('.who__t', { hasText: NADIA.name }).click();
  const answer = page.waitForResponse((r) => r.url().endsWith('/auth/pin'));
  for (const digit of NADIA.pin) await pad.locator('.btn', { hasText: new RegExp(`^${digit}$`) }).click();
  await pad.locator('.btn--primary').click();
  const res = await answer;
  expect(res.status(), `Nadia signs in: ${await res.text()}`).toBe(200);
  p.token = ((await res.json()) as { data: { session_token: string } }).data.session_token;
  await expect(pad).toHaveCount(0);
}
const sm = { nadiaDrawer: 0, nadia: null as SharedPerson | null };

test('[05 v1.0.67 golden day 26 · SM-1 (owner B2.5 / A3.2)] "Service charge on: Dine-in only": a takeaway and a parking bill open with NO service charge, a dine-in bill with it (the desk footer, the bill, the cash taken); back to "Every bill" for the rest of the day', async ({ request, browser }) => {
  await g.setBilling({ service_charge_scope: 'dine_in' });
  try {
    await ali.signIn(request);
    const tw = await key(request, 'Token SM1 (takeaway)', [['Chicken Tikka', 1], ['Naan', 2]], 0, { name: 'Walk-in' });
    const pk = await key(request, 'LEB 671 (parking)', [['Seekh Kabab ×6', 1]], 0, { plate: 'LEB 671' });
    // T13 was paid in step 25: the manager clears it (its food never marked served)
    await imran.signIn(request);
    // ⚠️ 02a v1.1.18 DN-49: its food was never marked served — the manager says "Clean anyway" (unserved_ok)
    await imran.ok(request, 'CleanTable', { table_id: tableId('T13'), seating_id: (ledger.bills.get('T13')!.ref as { seating_id: string }).seating_id, unserved_ok: true });
    const t13 = await dineIn(request, 'T13 (dine-in only)', ['T13'], [['White Karahi', 1], ['Naan', 2]], 500);
    const bills: Array<[string, LedgerBill]> = [
      [tokenId(tw), tw],
      ['LEB 671', pk],
      ['T13', t13],
    ];
    for (const [id, b] of bills) {
      const v = await billOf(request, b, ali);
      expect.soft(v.service_charge.rate_bp, `SM-1: ${id} opens with ${b.sc_bp === 0 ? 'no' : 'the 5 %'} service charge`).toBe(b.sc_bp);
      expect.soft(dueAt(v, 'cash'), `SM-1: ${id}'s cash total from the ledger`).toBe(priced(itemsOf(b.lines), b.sc_bp, 'cash').total);
    }
    const c2 = await deviceScreen(browser, g.counter2);
    try {
      await signInScreen(c2.page, ali);
      for (const [id, b] of bills) {
        await openOnDesk(c2.page, id);
        const f = await footer(c2.page);
        const line = f.find(([l]) => /service charge/i.test(l));
        if (b.sc_bp === 0) expect.soft(line, `SM-1: ${id}: no service-charge line on the desk (${JSON.stringify(f)})`).toBeUndefined();
        else expect.soft(line?.[1], `SM-1: ${id}: the service charge on the desk`).toBe(rs(priced(itemsOf(b.lines), b.sc_bp, 'cash').service));
      }
    } finally {
      await c2.context.close();
    }
    minutes(1); // the desk's hold lapses
    await ali.signIn(request);
    for (const [id, b] of bills) {
      const paid = await take(request, ali, b, 'cash');
      expect.soft(paid, `SM-1: ${id} paid in cash = the ledger`).toBe(priced(itemsOf(b.lines), b.sc_bp, 'cash').total);
      await closeSplit(request, ali, b);
      ledger.invoices.push({ bill: b.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
    }
  } finally {
    await g.setBilling({ service_charge_scope: 'every_bill' });
  }
  // "Every bill" again: a takeaway opens with the 5 %
  const after = await key(request, 'Token SM1b (every bill)', [['Kheer', 1]], 500, { name: 'Walk-in' });
  expect.soft((await billOf(request, after, ali)).service_charge.rate_bp, 'SM-1: back on Every bill, a takeaway has the 5 %').toBe(500);
  const paid = await take(request, ali, after, 'cash');
  await closeSplit(request, ali, after);
  ledger.invoices.push({ bill: after.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
});

test('[05 v1.0.67 golden day 27 · SM-5 (lead B5.2)] Nadia — the custom role "Senior cashier" (discount Allowed) — on the SHARED Counter 3, the cap set to 20 %: 25 % with her own PIN → refused "The most you can give is Rs 540"; a wrong PIN → no discount; 15 % with her own PIN → applied at once, no manager, the trail names Nadia; her void on the same bill still asks a manager', async ({ request, browser }) => {
  await g.setBilling({ max_discount_pct: 20 });
  const nadia = (sm.nadia = await new SharedPerson(g.counter3).signIn(request));
  await nadia.ok(request, 'OpenShift', { float_minor: 5_000 * RS, as_drawer: true });
  sm.nadiaDrawer = 5_000 * RS;
  const b = await key(request, 'Token SM5', [['Chicken Karahi — Full', 1]], 500, { name: 'Walk-in' });
  const items = itemsOf(b.lines); // Rs 2,700 → the cap 20 % = Rs 540
  const c3 = await deviceScreen(browser, g.counter3);
  try {
    const page = c3.page;
    await signInShared(page, nadia);
    await openOnDesk(page, tokenId(b));
    await page.locator('.dk-acts .tk-btn', { hasText: 'Discount' }).click();
    const give = page.locator('[data-disc-ask]');
    await expect.soft(give, 'SM-5: the role allows it — "Give discount", never "Ask a manager"').toHaveText(/Give discount/);
    await expect(page.locator('[data-disc-pin]'), 'SM-5: a shared counter asks for her own PIN').toBeVisible();
    await page.getByRole('button', { name: 'Percent', exact: true }).click();
    await page.locator('input[aria-label="Percent"]').fill('25');
    await page.getByRole('button', { name: 'Regular customer' }).click();
    await page.locator('[data-disc-pin]').fill(NADIA.pin);
    await ownPinFieldDrawsDotsOnly(page); // ⚠️ 05 v1.0.79 QA18-20
    // ⚠️ 05 v1.0.73 QA15-15: the cap is checked as you type — the max shows before any Give, and Give stays off
    await expect.soft(page.locator('.dk-why--danger'), 'SM-5 / QA15-15: over the cap → the max, as you type').toContainText(`The most you can give is ${rs(items / 5)}`, { timeout: 10_000 });
    await expect.soft(give, 'QA15-15: over the cap Give stays off').toHaveAttribute('aria-disabled', 'true');
    // a wrong PIN: no discount
    await page.locator('input[aria-label="Percent"]').fill('15');
    await page.locator('[data-disc-pin]').fill('1234');
    // ⚠️ 05 v1.0.68: wait for THIS answer — the over-cap error is still on screen, so a wait on it alone passed at once and
    // the next waitForResponse caught this late 401 (PIN_INVALID, attempts_remaining 3) instead of the own-PIN answer
    const wrong = page.waitForResponse((r) => r.url().endsWith('/commands/apply-discount'));
    await give.click();
    expect.soft((await wrong).status(), 'SM-5: a wrong PIN → refused').toBe(401);
    await expect.soft(page.locator('.dk-why--danger'), 'SM-5: a wrong PIN → no discount').toBeVisible({ timeout: 10_000 });
    expect.soft((await billOf(request, b, imran)).summary.rows.some((r) => r.kind === 'discount'), 'SM-5: no discount after a wrong PIN').toBe(false);
    // her own PIN, 15 %: applied at once
    await page.locator('[data-disc-pin]').fill(NADIA.pin);
    const sent = page.waitForResponse((r) => r.url().endsWith('/commands/apply-discount'));
    await give.click();
    const res = await sent;
    expect(res.status(), await res.text()).toBe(200);
    expect.soft(((await res.json()) as { data: { result: Record<string, unknown> } }).data.result['pending'], 'SM-5: no request for a manager').toBeUndefined();
    await expect(page.locator('[data-disc-ask]')).toHaveCount(0, { timeout: 10_000 });
    const disc = Math.round((items * 15) / 100);
    await expect.soft(page.locator('[data-summary]'), 'SM-5: the desk shows the new total').toContainText(rs(priced(items, 500, 'cash', disc).total), { timeout: 10_000 });
    await page.keyboard.press('Escape');
  } finally {
    await c3.context.close();
  }
  const applied = g.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'DiscountApplied' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
  expect.soft(JSON.parse(applied), 'SM-5: the trail names Nadia, no approver').toMatchObject({ requester_staff_id: NADIA.staff_id, approver_staff_id: null, alert_id: null });
  expect.soft((await requestsOf(request, imran, 'discount')).filter((r) => r.card.requester_name === NADIA.name), 'SM-5: nothing waits for a manager').toEqual([]);
  // the same role's void: still a request (05a M-1 unchanged for voids)
  await nadia.signIn(request);
  const v = await nadia.command(request, 'VoidItems', { order_id: b.order_ids[0]!, reason_code: 'customer_changed_mind', lines: [{ order_item_id: `${b.order_ids[0]!}-L0`, disposition: 'wastage' }] });
  expect(v.status, JSON.stringify(v.body.error)).toBe(200);
  const pending = (v.body.data?.result?.['pending'] ?? []) as Array<{ alert_id: string }>;
  expect.soft(pending.length, 'SM-5: her void still asks a manager').toBe(1);
  for (const x of pending) await imran.command(request, 'AnswerRequest', { alert_id: x.alert_id, decision: 'reject', method: 'pin', pin: PEOPLE.imran.pin });
  await g.setBilling({ max_discount_pct: 100 });
  // Nadia takes the cash (her own drawer)
  minutes(1);
  const paid = await take(request, nadia, b, 'cash');
  expect.soft(paid, 'SM-5: the bill after 15 % = the ledger').toBe(priced(items, 500, 'cash', Math.round((items * 15) / 100)).total);
  await closeSplit(request, nadia, b);
  sm.nadiaDrawer += paid;
});

test('[05 v1.0.67 golden day 28 · SM-6 (system map B5.4) · QA15-6, QA15-14] Ali asks a 10 % discount on Counter 2 and the bill stays open (nothing else opens); Imran says no on his phone → "Can\'t close yet: discount waiting for a manager" clears on the open bill at once (no reopen, no reload), the notice names the token, the same bill stays open, and the cash pays it', async ({ request, browser }) => {
  test.fail(SM_FAIL_FIRST, 'SM-6: fails on the base (fail first)');
  await ali.signIn(request);
  const b = await key(request, 'Token SM6', [['Chicken Tikka', 1], ['Raita', 1]], 500, { name: 'Walk-in' });
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await openOnDesk(page, tokenId(b));
    await page.locator('.dk-acts .tk-btn', { hasText: 'Discount' }).click();
    await expect.soft(page.locator('[data-disc-ask]'), 'a listed counter, a cashier: "Ask a manager"').toHaveText(/Ask a manager/);
    await page.getByRole('button', { name: 'Percent', exact: true }).click();
    await page.locator('input[aria-label="Percent"]').fill('10');
    await page.getByRole('button', { name: 'Regular customer' }).click();
    const asked = page.waitForResponse((r) => r.url().endsWith('/commands/apply-discount'));
    await page.locator('[data-disc-ask]').click();
    const alert_id = ((await (await asked).json()) as { data: { result: { pending: { alert_id: string } } } }).data.result.pending.alert_id;
    // ⚠️ 05 v1.0.73 QA15-6 (MAJOR): asking keeps THIS bill open — nothing opens by itself (was: the next bill opened)
    const shownToken = new RegExp(`^(Token )?${tokenId(b)}$`);
    await page.waitForTimeout(1_500);
    await expect.soft(page.locator('.dk-bh .dk-id'), 'QA15-6: the asked bill stays open').toHaveText(shownToken);
    await expect(page.locator('.dk-pay'), 'the bill waits for the manager').toContainText('discount waiting for a manager', { timeout: 15_000 });
    await imran.signIn(request);
    await imran.ok(request, 'AnswerRequest', { alert_id, decision: 'reject', method: 'pin', pin: PEOPLE.imran.pin });
    await expect.soft(page.locator('.dk-pay'), 'SM-6: the no clears the wait on the open bill at once').not.toContainText('discount waiting for a manager', { timeout: 6_000 });
    // ⚠️ 05 v1.0.73 QA15-14 / QA15-6: the no names its bill, and the same bill is still open (nothing opened by itself)
    await expect.soft(page.locator('.tk-toast'), 'QA15-14: the rejection names its bill').toContainText(new RegExp(`Discount rejected · (Token )?${tokenId(b)}`), { timeout: 10_000 });
    await expect.soft(page.locator('.dk-bh .dk-id'), 'QA15-6: after the answer the same bill is open').toHaveText(shownToken);
    await expect.soft(page.locator('.dk-method[data-method="cash"]'), 'SM-6: the bill can be paid').not.toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
  } finally {
    await c2.context.close();
  }
  minutes(1);
  await ali.signIn(request);
  const paid = await take(request, ali, b, 'cash');
  expect.soft(paid, 'SM-6: no discount (rejected) — the ledger').toBe(priced(itemsOf(b.lines), 500, 'cash').total);
  await closeSplit(request, ali, b);
  ledger.invoices.push({ bill: b.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
});

test('[05 v1.0.67 golden day 29 · SM-3 (system map B2.7)] the customer display follows a CASH and a CARD payment on Counter 2\'s takeaway pay panel: Exact on the shown Cash → "To pay · Rs X" → Paid → "Thank you · Rs X"; Card · HBL picked → its total → "Thank you"', async ({ browser }) => {
  test.fail(SM_FAIL_FIRST, 'SM-3: fails on the base (fail first)');
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await page.addInitScript(() => window.localStorage.setItem('pos.tk.rush', 'off'));
    const display = await c2.context.newPage();
    await display.goto(`${g.baseURL}/staff/#/customer-display`);
    await signInScreen(page, ali);
    for (const how of ['cash', 'card'] as const) {
      await page.evaluate(() => (window.location.hash = '#/takeaway'));
      await expect(page.locator('.osc--tk, .order--tk-phone')).toBeVisible({ timeout: 15_000 });
      const naan = page.locator('.mi[aria-label="Naan"]').first();
      if (!(await naan.isVisible().catch(() => false))) await page.getByRole('button', { name: /^Tandoor\b/ }).first().click();
      await naan.click();
      const submit = page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
      await page.getByRole('button', { name: /^Send & pay/ }).click();
      const res = await submit;
      expect(res.status(), await res.text()).toBe(200);
      const order_id = (res.request().postDataJSON() as { payload: { order_id: string } }).payload.order_id;
      const token = ((await res.json()) as { data: { result: { token: number } } }).data.result.token;
      const lb: LedgerBill = { label: `Token ${token}`, lines: [['Naan', 1]], sc_bp: 500, ref: { order_id }, order_ids: [order_id] };
      ledger.bills.set(lb.label, lb);
      const panel = page.locator('.tk-paypanel').first();
      await expect(panel).toBeVisible({ timeout: 15_000 });
      const total = priced(priceOf('Naan'), 500, how === 'cash' ? 'cash' : 'digital').total;
      if (how === 'cash') {
        await panel.getByRole('button', { name: /^Exact/ }).click();
        await expect.soft(display.locator('[data-cd-pay]'), 'SM-3: cash on the display once the cashier works the shown Cash').toContainText('Cash', { timeout: 5_000 });
      } else {
        await panel.locator('.tk-modes').getByRole('button', { name: /HBL/ }).click();
        await expect.soft(display.locator('[data-cd-pay]'), 'SM-3: the picked card on the display').toContainText('HBL', { timeout: 5_000 });
        await panel.locator('input').last().fill(cardCode());
      }
      await expect.soft(display.locator('.cd-u4-big'), 'SM-3: the total at the method').toHaveText(rs(total), { timeout: 5_000 });
      await panel.getByRole('button', { name: /^Final bill/ }).click(); // ⚠️ owner D-12 2026-12-21 (QA R3-16): no adapter → 'Final bill' (was 'Paid · print receipt')
      await expect.soft(display.locator('[data-cd-thanks]'), 'SM-3: Thank you').toContainText('Thank you', { timeout: 10_000 });
      await expect.soft(display.locator('[data-cd-thanks]'), 'SM-3: Thank you · the amount').toContainText(rs(total));
      // ⚠️ 05 v1.0.73 QA15-9: the method with the amount ("Thank you · Cash · Rs X", "… · Card · HBL · …")
      await expect.soft(display.locator('[data-cd-method]'), 'QA15-9: the thanks names the method').toContainText(how === 'cash' ? 'Cash' : 'HBL');
      ledger.invoices.push({ bill: lb.label, by: 'ali', minor: total, at: now(), mode: how === 'cash' ? 'cash' : 'card' });
      if (how === 'cash') ledger.drawer.ali += total;
      await panel.getByRole('button', { name: 'Next customer' }).click();
    }
  } finally {
    await c2.context.close();
  }
});

test('[05 v1.0.67 golden day 30 · SM-4 (system map B7.2)] Nadia closes her shift on Counter 3, exact → the shift report on screen (opening cash, cash taken, expected, counted, difference) and printed as a slip "Shift report"', async ({ browser }) => {
  test.fail(SM_FAIL_FIRST, 'SM-4: fails on the base (fail first)');
  const nadia = sm.nadia!;
  const mark = g.mark();
  const c3 = await deviceScreen(browser, g.counter3);
  try {
    const page = c3.page;
    await signInShared(page, nadia);
    await page.evaluate(() => (window.location.hash = '#/shift'));
    const coins = page.locator('.dk-cnt').filter({ has: page.locator('.dk-u3-coins') });
    await expect(coins).toBeVisible({ timeout: 15_000 });
    await coins.click();
    await page.keyboard.type(String(sm.nadiaDrawer / RS));
    await page.keyboard.press('Enter');
    const dlg = page.locator('.tk-dlg[role="dialog"]');
    if (await dlg.isVisible({ timeout: 3_000 }).catch(() => false)) await dlg.locator('.tk-dlg__acts .tk-btn--primary').click();
    const report = page.locator('[data-shift-report]');
    await expect(report, 'SM-4: the shift report on screen').toBeVisible({ timeout: 15_000 });
    const n = (m: number) => (m / RS).toLocaleString('en-PK');
    await expect.soft(report, 'SM-4: her name').toContainText(NADIA.name);
    await expect.soft(report, 'SM-4: the opening cash').toContainText(/Opening cash[^\n]*Rs 5,000/);
    await expect.soft(report, 'SM-4: the cash taken').toContainText(new RegExp(`Cash taken[^\\n]*Rs ${n(sm.nadiaDrawer - 5_000 * RS)}`));
    await expect.soft(report, 'SM-4: expected').toContainText(new RegExp(`Expected cash[^\\n]*Rs ${n(sm.nadiaDrawer)}`));
    await expect.soft(report, 'SM-4: counted').toContainText(new RegExp(`Counted[^\\n]*Rs ${n(sm.nadiaDrawer)}`));
  } finally {
    await c3.context.close();
  }
  await expect.poll(() => g.jobs(mark).some((j) => j.kind_label === 'Shift report'), { timeout: 15_000, message: 'SM-4: the shift report slip' }).toBe(true);
  const slip = g.jobs(mark).find((j) => j.kind_label === 'Shift report')!.text;
  expect.soft(slip, 'SM-4: the slip names her').toContain(NADIA.name);
  expect.soft(slip, `SM-4: the slip's expected cash:\n${slip}`).toMatch(new RegExp(`Expected cash\\s+${(sm.nadiaDrawer / RS).toLocaleString('en-PK')}`));
  expect.soft(slip, 'SM-4: difference 0').toMatch(/Difference\s+0\b/);
});

// ⚠️ 05 v1.0.65 QA10-6 / QA10-7 (R10-6, R10-7): what Day 1 hands to Day 2 — a Bank / Raast payment still to verify
// (Ali's Token W) and two tokens unpaid at the close, carried to tomorrow (Token CA is paid on Day 2, Token CB is not)
const carry: { wallet: (LedgerBill & { token: number | null }) | null; walletMinor: number; a: (LedgerBill & { token: number | null }) | null; b: (LedgerBill & { token: number | null }) | null; day1: string; /** ⚠️ 05 v1.0.68 QA11-6: DR-0001's Carried forward money */ forwardMinor: number } = { wallet: null, walletMinor: 0, a: null, b: null, day1: '', forwardMinor: 0 };

// ------------------------------------------------------------------------------------------------ ⚠️ 05 v1.0.69 dine-in QA2 (desk lane)

// ⚠️ 05 v1.0.69 (dine2-desk lane, same "fail first" process): GD_DQ2_FAIL_FIRST=1 marks step 32 test.fail
const DQ2_FAIL_FIRST = process.env['GD_DQ2_FAIL_FIRST'] === '1';
/** a paper's text rows, trimmed (the rendered slip pads every row to the paper width) */
const paperRows = (text: string) => text.split('\n').map((l) => l.trim());
/** the option rows printed under the row that names `item` (the rows that start with "+ " right after it) */
function optionsUnder(text: string, item: RegExp): string[] {
  const rows = paperRows(text);
  const i = rows.findIndex((r) => item.test(r));
  if (i < 0) return [];
  const out: string[] = [];
  for (const r of rows.slice(i + 1)) {
    if (!r.startsWith('+ ')) break;
    out.push(r);
  }
  return out;
}
/** the lines of a check bill / receipt add up: Items + service charge + tax + rounding = the method's total (SC-2) */
const linesSum = (text: string) => (paperLine(text, /Items/) ?? 0) + (paperLine(text, /Service charge(?: \(share\))?/) ?? 0) + (paperLine(text, /Sales tax 16% \(cash\)/) ?? 0) + (paperLine(text, /Rounding/) ?? 0);

test('[05 v1.0.69 golden day 32 · DQ2-1 (D2-18, D1-7), DQ2-2, DQ2-3 (D2-42, D1-36)] modifiers on every paper and the desk, name only: T3 has 4 Roghni Naan + Add butter (priced, Rs 20) and a Chicken Karahi Half Hot (free); Owais asks for the bill on his tablet; Ali opens T3 on Counter 2 (the options under their lines), prints the check bill, takes cash → the receipt and its DUPLICATE; a takeaway with the same options paid on the desk; 1 buttered naan returned → the credit note. Whole rupees everywhere (paise only on the tax / rounding lines, D2-42 by design); every paper adds up; no amount changes', async ({ request, browser }) => {
  test.fail(DQ2_FAIL_FIRST, 'DQ2-1: fails on the base (fail first)');
  await owais.signIn(request);
  await ali.signIn(request);
  await imran.signIn(request);
  const naanB = priceOf('Roghni Naan') + optionOf('Add butter').price_minor; // Rs 100: the butter is IN the line
  const karahi = priceOf('Chicken Karahi — Half');
  const opt = (name: 'Hot' | 'Add butter') => [{ option_id: optionOf(name).option_id, quantity: 1 }];
  const withOptions = (order_id: string, naans: number) => [
    { order_item_id: `${order_id}-K`, item_id: itemId('Chicken Karahi — Half'), quantity: 1, options: opt('Hot') },
    { order_item_id: `${order_id}-N`, item_id: itemId('Roghni Naan'), quantity: naans, options: opt('Add butter') },
  ];

  // ---- T3, dine-in: Rs 1,850 of items → service charge Rs 93 (92.50 half up) → 16 % of 1,943 = 310.88 → CASH Rs 2,254
  const opened = await owais.ok<{ seating_id: string }>(request, 'OpenTable', { table_id: tableId('T3'), party_size: 4 });
  const t3order = oid('T3');
  await owais.ok(request, 'SubmitOrder', { order_id: t3order, order_type: 'dine_in', table_id: tableId('T3'), seating_id: opened.seating_id, lines: withOptions(t3order, 4) });
  g.cook(t3order, [`${t3order}-K`, `${t3order}-N`]);
  const t3: LedgerBill = { label: 'T3 (options)', lines: [], sc_bp: 500, ref: { seating_id: opened.seating_id }, order_ids: [t3order] };
  ledger.bills.set(t3.label, t3);
  const items3 = karahi + 4 * naanB;
  expect(items3).toBe(1_850 * RS);
  const p3 = priced(items3, 500, 'cash');
  expect(p3.service).toBe(93 * RS);
  expect(p3.tax).toBe(31_088);
  expect(p3.total).toBe(2_254 * RS);
  // the money was always charged (D2-18 is display only): the hub's cash total = the ledger's, butter included
  expect(dueAt(await billOf(request, t3, ali), 'cash'), 'DQ2-1: the butter is in the bill total').toBe(p3.total);

  const tab = await deviceScreen(browser, g.tablet, { width: 1280, height: 800 });
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    await signInScreen(tab.page, owais);
    await askForBill(tab.page, 'T3', 'GF_0');
    const page = c2.page;
    const display = await c2.context.newPage();
    await display.goto(`${g.baseURL}/staff/#/customer-display`);
    await signInScreen(page, ali);
    await openOnDesk(page, 'T3');
    // the desk bill column: each option under its line, name only; the line amounts as before
    const row = (name: string) => page.locator('.dk-ln').filter({ has: page.locator('.dk-ln__name', { hasText: name }) });
    await expect.soft(row('Roghni Naan').locator('[data-ln-option]'), 'DQ2-1: "+ Add butter" under 4× Roghni Naan on the desk').toHaveText(['+ Add butter']);
    await expect.soft(row('Chicken Karahi').locator('[data-ln-option]'), 'DQ2-1: "+ Hot" under the karahi on the desk').toHaveText(['+ Hot']);
    await expect.soft(row('Roghni Naan').locator('.money'), 'the naan line is Rs 400 (4 × 100, butter in it)').toHaveText(/400$/);
    const open3 = await footer(page);
    expect.soft(open3.at(-1)?.[1], 'T3 on the desk: the cash total').toBe(rs(p3.total));

    // the check bill (Ali's tap): options under their lines; CASH Rs 2,254; paise only on tax / rounding; adds up
    const mark = g.mark();
    await page.locator('[data-check-bill]').click();
    await expect.poll(() => g.jobs(mark).filter((j) => j.kind_label === 'Check bill').length, { timeout: 20_000 }).toBe(1);
    const check = g.jobs(mark).find((j) => j.kind_label === 'Check bill')!.text;
    expect.soft(optionsUnder(check, /^4 Roghni Naan\b/), `DQ2-1: the check bill:\n${check}`).toEqual(['+ Add butter']);
    expect.soft(optionsUnder(check, /^1 Chicken Karahi/), `DQ2-1: the check bill:\n${check}`).toEqual(['+ Hot']);
    expect.soft(paperLine(check, /\s*4 Roghni Naan/), 'the check bill naan line: Rs 400').toBe(400 * RS);
    expect.soft(slipPaise(check), `DQ2-3: paise only on the tax / rounding lines:\n${check}`).toEqual([]);
    expect.soft(paperLine(check, /Sales tax 16% \(cash\)/), 'DQ2-3: the tax line keeps its paise (QA5-17, P14)').toBe(31_088);
    expect.soft(linesSum(check), `DQ2-3 / SC-2: the check bill adds up to CASH Rs 2,254:\n${check}`).toBe(p3.total);

    // pay in cash on the desk: the customer display shows the method and amount only (DQ2-2), never a line or option
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await expect.soft(display.locator('[data-cd-pay]'), 'the display shows the cash to pay').toContainText('Cash', { timeout: 10_000 });
    await expect.soft(display.locator('main'), 'DQ2-2: no line, no option on the customer display').not.toContainText(/Add butter|Hot|Roghni/);
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    ledger.drawer.ali += p3.total;
    ledger.invoices.push({ bill: t3.label, by: 'ali', minor: p3.total, at: now(), mode: 'cash' });
    await expect.poll(() => g.jobs(mark).filter((j) => j.kind_label === 'Receipt').length, { timeout: 20_000 }).toBe(1);
    const receipt = g.jobs(mark).find((j) => j.kind_label === 'Receipt')!.text;
    expect.soft(optionsUnder(receipt, /^4 Roghni Naan\b/), `DQ2-1: the receipt:\n${receipt}`).toEqual(['+ Add butter']);
    expect.soft(optionsUnder(receipt, /^1 Chicken Karahi/), `DQ2-1: the receipt:\n${receipt}`).toEqual(['+ Hot']);
    expect.soft(slipPaise(receipt), `DQ2-3: the receipt:\n${receipt}`).toEqual([]);
    expect.soft(linesSum(receipt), `DQ2-3 / SC-2: the receipt adds up:\n${receipt}`).toBe(p3.total);
    // the DUPLICATE reprint shows the same options as the original
    const inv3 = (await billOf(request, t3, ali)).splits[0]!.invoice!;
    await ali.ok(request, 'PrintBillDocument', { doc: 'receipt', ref_id: inv3.invoice_id });
    const dup = g.jobs(mark).filter((j) => j.kind_label === 'Receipt').at(-1)!.text;
    expect.soft(dup, 'the reprint is a DUPLICATE').toMatch(/DUPLICATE/);
    expect.soft(optionsUnder(dup, /^4 Roghni Naan\b/), `DQ2-1: the DUPLICATE:\n${dup}`).toEqual(['+ Add butter']);
    expect.soft(optionsUnder(dup, /^1 Chicken Karahi/), `DQ2-1: the DUPLICATE:\n${dup}`).toEqual(['+ Hot']);
    await page.keyboard.press('Escape');

    // ---- a takeaway with the same options (Rs 1,650 → service charge Rs 83 → CASH Rs 2,010), paid on the desk
    const tkOrder = oid('Token DQ2');
    const tk = await ali.ok<{ token: number }>(request, 'SubmitOrder', { order_id: tkOrder, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: withOptions(tkOrder, 2) });
    g.cook(tkOrder, [`${tkOrder}-K`, `${tkOrder}-N`]);
    const tkBill: LedgerBill & { token: number } = { label: `Token ${tk.token}`, lines: [], sc_bp: 500, ref: { order_id: tkOrder }, order_ids: [tkOrder], token: tk.token };
    ledger.bills.set(tkBill.label, tkBill);
    const pTk = priced(karahi + 2 * naanB, 500, 'cash');
    expect(pTk.total).toBe(2_010 * RS);
    const markTk = g.mark();
    await openOnDesk(page, tokenId(tkBill));
    await expect.soft(row('Roghni Naan').locator('[data-ln-option]'), 'DQ2-1: the takeaway on the desk').toHaveText(['+ Add butter']);
    await expect.soft(row('Chicken Karahi').locator('[data-ln-option]'), 'DQ2-1: the takeaway on the desk').toHaveText(['+ Hot']);
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    ledger.drawer.ali += pTk.total;
    ledger.invoices.push({ bill: tkBill.label, by: 'ali', minor: pTk.total, at: now(), mode: 'cash' });
    await expect.poll(() => g.jobs(markTk).filter((j) => j.kind_label === 'Receipt').length, { timeout: 20_000 }).toBe(1);
    const tkReceipt = g.jobs(markTk).find((j) => j.kind_label === 'Receipt')!.text;
    expect.soft(optionsUnder(tkReceipt, /^2 Roghni Naan\b/), `DQ2-1: the takeaway receipt:\n${tkReceipt}`).toEqual(['+ Add butter']);
    expect.soft(optionsUnder(tkReceipt, /^1 Chicken Karahi/), `DQ2-1: the takeaway receipt:\n${tkReceipt}`).toEqual(['+ Hot']);
    expect.soft(slipPaise(tkReceipt), `DQ2-3: the takeaway receipt:\n${tkReceipt}`).toEqual([]);
    expect.soft(linesSum(tkReceipt), `DQ2-3 / SC-2: the takeaway receipt adds up:\n${tkReceipt}`).toBe(pTk.total);
    await page.keyboard.press('Escape');

    // ---- 1 buttered Roghni Naan returned (cold): Imran approves, Ali gives it back → the credit note shows the option.
    // Credit = the naan (Rs 100, butter in it) + its service charge share (83 − 78 = Rs 5) + 16 % of 105 (16.80) = 121.80 → Rs 122
    const tkView = await billOf(request, tkBill, ali);
    const ret = await ali.ok<{ return_id: string; pending: { alert_id: string }; credit_minor: number }>(request, 'ReturnFromInvoice', { invoice_id: tkView.splits[0]!.invoice!.invoice_id, lines: [{ order_item_id: `${tkOrder}-N`, units: 1 }], reason_code: 'quality' });
    expect.soft(ret.credit_minor, 'the credit for 1 buttered naan (no amount change: the butter was always in it)').toBe(122 * RS);
    await imran.ok(request, 'AnswerRequest', { alert_id: ret.pending.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
    await ali.ok(request, 'RecordReturnRefund', { return_id: ret.return_id });
    ledger.drawer.ali -= 122 * RS;
    await expect.poll(() => g.jobs(markTk).filter((j) => j.kind_label === 'Credit note').length, { timeout: 20_000 }).toBeGreaterThan(0);
    const creditNote = g.jobs(markTk).filter((j) => j.kind_label === 'Credit note').at(-1)!.text;
    expect.soft(optionsUnder(creditNote, /^1 Roghni Naan\b/), `DQ2-1: the credit note:\n${creditNote}`).toEqual(['+ Add butter']);
    expect.soft(slipPaise(creditNote), `DQ2-3: the credit note:\n${creditNote}`).toEqual([]);
  } finally {
    await tab.context.close();
    await c2.context.close();
  }
  // T3 is paid: the manager clears it (day 2 seats T3 again)
  // ⚠️ 02a v1.1.18 DN-49: its food was never marked served — the manager says "Clean anyway" (unserved_ok)
  await imran.ok(request, 'CleanTable', { table_id: tableId('T3'), seating_id: opened.seating_id, unserved_ok: true });
});

// ------------------------------------------------------------------------------------------------ ⚠️ 05 v1.0.70 QA round 12 (desk lane)

// ⚠️ 05 v1.0.70 (desk-qa12-fix lane, same "fail first" process): GD_QA12_FAIL_FIRST=1 marks this lane's steps test.fail
const QA12_FAIL_FIRST = process.env['GD_QA12_FAIL_FIRST'] === '1';

const qa12 = { paidA: '' };

/** Counter 2's takeaway: one Naan, Send & pay, cash Exact, Paid → the pay panel's done screen (the ledger gets it) */
async function takeawayNaanCash(page: Page): Promise<{ panel: ReturnType<Page['locator']>; label: string }> {
  await page.evaluate(() => (window.location.hash = '#/takeaway'));
  await expect(page.locator('.osc--tk, .order--tk-phone')).toBeVisible({ timeout: 15_000 });
  const naan = page.locator('.mi[aria-label="Naan"]').first();
  if (!(await naan.isVisible().catch(() => false))) await page.getByRole('button', { name: /^Tandoor\b/ }).first().click();
  await naan.click();
  const submit = page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
  await page.getByRole('button', { name: /^Send & pay/ }).click();
  const res = await submit;
  expect(res.status(), await res.text()).toBe(200);
  const order_id = (res.request().postDataJSON() as { payload: { order_id: string } }).payload.order_id;
  const token = ((await res.json()) as { data: { result: { token: number } } }).data.result.token;
  const lb: LedgerBill = { label: `Token ${token}`, lines: [['Naan', 1]], sc_bp: 500, ref: { order_id }, order_ids: [order_id] };
  ledger.bills.set(lb.label, lb);
  const panel = page.locator('.tk-paypanel').first();
  await expect(panel).toBeVisible({ timeout: 15_000 });
  const total = priced(priceOf('Naan'), 500, 'cash').total;
  await panel.getByRole('button', { name: /^Exact/ }).click();
  await panel.getByRole('button', { name: /^Final bill/ }).click(); // ⚠️ owner D-12 2026-12-21 (QA R3-16): no adapter → 'Final bill' (was 'Paid · print receipt')
  await expect(panel.locator('.tk-pay__done')).toBeVisible({ timeout: 15_000 });
  ledger.invoices.push({ bill: lb.label, by: 'ali', minor: total, at: now(), mode: 'cash' });
  ledger.drawer.ali += total;
  return { panel, label: lb.label };
}

test('[05 v1.0.70 golden day 33 · QA12-2 MAJOR (R11-2 / R10-2)] the takeaway pay panel\'s receipt line ends in the printer\'s answer: a cash token on Counter 2 → "Printed on Counter printer" from the ack (never "Receipt is printing" left standing); the counter printer OFF → "Not printed · Counter printer", back ON → "Printed on Counter printer", live', async ({ browser }) => {
  test.fail(QA12_FAIL_FIRST, 'QA12-2: fails on the base (fail first)');
  const { counter } = g.printers;
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await page.addInitScript(() => window.localStorage.setItem('pos.tk.rush', 'off'));
    await signInScreen(page, ali);
    // 1. printer on: the ack → Printed
    const a = await takeawayNaanCash(page);
    qa12.paidA = a.label;
    const lineA = a.panel.locator('.tk-pay__receipt');
    await expect(lineA, 'QA12-2: the receipt line ends Printed (the printer acked)').toHaveAttribute('data-receipt-state', 'printed', { timeout: 15_000 });
    await expect.soft(lineA).toHaveText('Printed on Counter printer');
    await a.panel.getByRole('button', { name: 'Next customer' }).click();
    // 2. printer off → Not printed · Counter printer; back on → Printed, without a reload
    await counter.down();
    try {
      const b = await takeawayNaanCash(page);
      const lineB = b.panel.locator('.tk-pay__receipt');
      await expect(lineB, 'QA12-2: off → Not printed · Counter printer (within 10 s)').toHaveText('Not printed · Counter printer', { timeout: 10_000 });
      await counter.up();
      minutes(1);
      await expect(lineB, 'QA12-2: back on → Printed, live').toHaveText('Printed on Counter printer', { timeout: 40_000 });
      await b.panel.getByRole('button', { name: 'Next customer' }).click();
    } finally {
      await counter.up();
    }
  } finally {
    await c2.context.close();
  }
});

test('[05 v1.0.70 golden day 34 · QA12-3 MAJOR] an approved return\'s cash back is never hidden: Nadia (no shift: closed in step 30) returns the Naan of step 33\'s token; Imran approves on his phone → Ali on Counter 2 sees "Give back Rs N · <credit note>" first on To pay (found by the token and the credit note number), opens it and gives it back from his drawer → gone from To pay', async ({ request, browser }) => {
  test.fail(QA12_FAIL_FIRST, 'QA12-3: fails on the base (fail first)');
  const tk = ledger.bills.get(qa12.paidA)!;
  expect(tk, 'step 33 paid a token').toBeDefined();
  const view = await billOf(request, tk, ali);
  const invoice_id = view.splits[0]!.invoice!.invoice_id;
  const naanLine = (view as unknown as { lines: Array<{ order_item_id: string }> }).lines[0]!.order_item_id;
  const nadia = await new SharedPerson(g.counter3).signIn(request);
  const ret = await nadia.ok<{ return_id: string; pending: { alert_id: string }; credit_minor: number }>(request, 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: naanLine, units: 1 }], reason_code: 'quality' });
  await imran.ok(request, 'AnswerRequest', { alert_id: ret.pending.alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  const credit = g.hub.deps.db.prepare(`SELECT ci.invoice_ref FROM bill_returns r JOIN invoices ci ON ci.invoice_id = r.credit_invoice_id WHERE r.return_id = ?`).pluck().get(ret.return_id) as string;
  const token = tk.label.replace(/^Token /, '');
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await toDesk(page);
    const row = page.locator(`[data-give-back="${ret.return_id}"]`);
    await expect(row, 'QA12-3: the give-back is on To pay for a cashier who did not ask it').toBeVisible({ timeout: 15_000 });
    await expect.soft(row).toContainText(`Give back ${rs(ret.credit_minor)} · ${credit}`);
    await expect.soft(page.locator('.dk-list').locator('> *').first(), 'QA12-3: first on To pay').toHaveAttribute('data-give-backs', '');
    // searchable by the token and by the credit note number
    const q = page.locator('input[data-q]');
    for (const typed of [`token ${token}`, credit]) {
      await q.fill(typed);
      await expect.soft(row, `QA12-3: found by "${typed}"`).toBeVisible({ timeout: 5_000 });
    }
    await q.fill('');
    await row.click();
    const give = page.locator('.dk-paid[data-paid]');
    await expect(give, 'QA12-3: the give-back panel').toBeVisible({ timeout: 15_000 });
    await expect.soft(give).toContainText(rs(ret.credit_minor));
    // ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21): no forced default — the ledger gives it from Ali's drawer, so Cash
    await page.locator('[data-refund-mode="cash"]').click();
    const refund = page.waitForResponse((r) => r.url().endsWith('/commands/record-return-refund'));
    await give.click();
    expect((await refund).status(), 'QA12-3: Ali gives it back from his shift').toBe(200);
    ledger.drawer.ali -= ret.credit_minor;
    await expect(row, 'QA12-3: gone once given back').toHaveCount(0, { timeout: 15_000 });
  } finally {
    await c2.context.close();
  }
});

// ⚠️ 05 v1.0.71 (desk-qa13-fix lane, same "fail first" process): GD_QA13_FAIL_FIRST=1 marks this lane's steps test.fail
const QA13_FAIL_FIRST = process.env['GD_QA13_FAIL_FIRST'] === '1';

test('[05 v1.0.71 golden day 35 · QA13-11 BLOCKER] Ali takes a cash bill with change given (Rs 1,000 for a token), in the shift where he gave cash back (step 34): his shift report slip (step 10) takes the change off ONCE and adds up', async ({ request }) => {
  const tk = await key(request, 'Token Q13 (change)', [['Chicken Tikka', 1], ['Naan', 2]], 500, { name: 'Walk-in' });
  await ali.signIn(request);
  const due = dueAt(await billOf(request, tk, ali), 'cash')!;
  const tendered = Math.ceil(due / (1_000 * RS)) * 1_000 * RS + (due % (1_000 * RS) === 0 ? 1_000 * RS : 0);
  const paid = await take(request, ali, tk, 'cash', { tendered });
  expect(tendered - paid, 'QA13-11: change was given').toBeGreaterThan(0);
  await closeSplit(request, ali, tk);
  ledger.invoices.push({ bill: tk.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
  // take() counted what was applied to the bill (tendered − change) in Ali's drawer, never the tendered
});

test('[05 v1.0.71 golden day 36 · QA13-7 / QA13-12 MAJOR, QA13-10] the counter printer OFF: Owais prints T1\'s check bill from his tablet → the tablet and Counter 2 both say "Not printed · Counter printer" and the bill is asked on both; the printer back → both "Printed"; a round added → "Old amount — print again" on both; Counter 2\'s exact search + Enter opens another bill over T1', async ({ request, browser }) => {
  test.fail(QA13_FAIL_FIRST, 'QA13-7 / QA13-12 / QA13-10: fails on the base (fail first)');
  const { counter } = g.printers;
  await owais.signIn(request);
  await ali.signIn(request);
  // T1 was paid in step 19: cleaned, then seated again
  await owais.ok(request, 'CleanTable', { table_id: tableId('T1'), seating_id: (ledger.bills.get('T1')!.ref as { seating_id: string }).seating_id, unserved_ok: true });
  const t1 = await dineIn(request, 'T1 (QA13)', ['T1'], [['Chicken Tikka', 1], ['Naan', 2]], 500, 2);
  const seating_id = (t1.ref as { seating_id: string }).seating_id;
  // ⚠️ 02a v1.1.32 DN-98 (QA24-4): food done at the Pass is Food ready, which leads the tile's face before Bill asked
  // (DN-60); the guests ate before asking for the check bill — T1's food is served, so the tile reads the ask
  const t1Order = t1.order_ids[0]!;
  await owais.ok(request, 'MarkServed', { lines: [{ order_id: t1Order, order_item_ids: lineIds(t1Order, t1.lines).map((l) => l.order_item_id) }] });
  const askedAt = async () => (await ali.query<{ bills: Array<{ seating_id: string | null; asked_at: number | null }> }>(request, 'open-bills')).bills.find((b) => b.seating_id === seating_id)?.asked_at ?? null;
  expect(await askedAt(), 'T1 not asked yet').toBeNull();
  await counter.down();
  const c2 = await deviceScreen(browser, g.counter2);
  const tab = await deviceScreen(browser, g.tablet, { width: 1280, height: 800 });
  try {
    await signInScreen(c2.page, ali);
    await openOnDesk(c2.page, 'T1');
    await signInScreen(tab.page, owais);
    await tab.page.evaluate(() => (window.location.hash = '#/tables?floor=GF_0'));
    const tile = tab.page.locator(`[data-table="${tableId('T1')}"]`).first();
    await expect(tile).toBeVisible({ timeout: 15_000 });
    await tile.click();
    const sh = tab.page.locator('section.tv[role="dialog"]');
    await sh.locator('button[data-slot="bill"]').click();
    // every text the tablet ever shows from here (the "sent" line lasts only until the job's frame: no visibility poll can catch it)
    await tab.page.evaluate(() => {
      const w = window as unknown as { __seen: string[] };
      w.__seen = [];
      new MutationObserver(() => w.__seen.push(document.body.innerText)).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    const printed = tab.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/print-check-bill'), { timeout: 20_000 });
    await sh.locator('[data-print-check]').click();
    expect((await printed).status()).toBe(200);
    // QA13-7: the tablet never says printed while the printer is off — "sent", then Not printed · Counter printer
    await expect(tab.page.getByText('Not printed · Counter printer').first(), 'QA13-7: the tablet says Not printed · Counter printer').toBeVisible({ timeout: 20_000 });
    const seen = await tab.page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
    expect.soft(seen.some((t) => t.includes('Check bill sent to Counter printer')), 'QA13-7: the tablet said sent first (a reply is queued, never printed)').toBe(true);
    expect.soft(seen.some((t) => /Printed at Counter printer/.test(t)), 'QA13-7: never "Printed at", not even for a moment').toBe(false);
    await expect.soft(tab.page.getByText(/Printed at Counter printer/), 'QA13-7: never "Printed at" while off').toHaveCount(0);
    await expect(c2.page.locator('[data-check-print]'), 'QA13-7: the desk says Not printed · Counter printer').toContainText('Not printed · Counter printer', { timeout: 20_000 });
    // QA13-12: one ask rule — printing a check bill from any device asks the bill everywhere
    await expect.poll(askedAt, { timeout: 15_000, message: 'QA13-12: the desk\'s open-bills has the ask' }).not.toBeNull();
    await sh.getByRole('button', { name: 'Close' }).first().click().catch(() => undefined);
    await expect.poll(async () => (await tile.getAttribute('aria-label')) ?? '', { timeout: 20_000, message: 'QA13-12: the tablet tile says Bill asked' }).toMatch(/Bill asked/);
    // the printer comes back: both say printed, live
    minutes(1);
    await counter.up();
    minutes(1);
    await expect(tab.page.getByText('Check bill printed').first(), 'QA13-7: the tablet follows the late print to "Check bill printed"').toBeVisible({ timeout: 45_000 });
    await expect(c2.page.locator('[data-check-print="printed"]'), 'QA13-7: the desk follows the late print to Printed').toBeVisible({ timeout: 30_000 });
    // a round added after the print → Old amount — print again, on both
    minutes(1);
    const round2 = oid('T1 (QA13)');
    await owais.ok(request, 'SubmitOrder', { order_id: round2, order_type: 'dine_in', table_id: tableId('T1'), seating_id, lines: lineIds(round2, [['Soft drink', 1]]) });
    g.cook(round2, lineIds(round2, [['Soft drink', 1]]).map((l) => l.order_item_id));
    t1.lines = [...t1.lines, ['Soft drink', 1]];
    t1.order_ids.push(round2);
    await expect.soft(c2.page.locator('[data-check-print="old"]'), 'QA13-7: the desk says Old amount — print again').toContainText('Old amount — print again', { timeout: 20_000 });
    await expect.poll(async () => (await tile.getAttribute('aria-label')) ?? '', { timeout: 20_000, message: 'QA13-7: the tablet says Old amount — print again' }).toMatch(/Old amount — print again/);
    // QA13-10: T1 open on Counter 2; the exact search of another open bill + Enter opens THAT bill
    const other = await key(request, 'Token Q13 (search)', [['Naan', 1]], 500, { name: 'Walk-in' });
    const q = c2.page.locator('input[data-q]');
    await q.fill(`token ${other.token}`);
    await expect(deskRow(c2.page, String(other.token))).toBeVisible({ timeout: 15_000 });
    await q.press('Enter');
    await expect(c2.page.locator('.dk-bh .dk-id'), 'QA13-10: Enter opened the exact match over the open T1').toHaveText(new RegExp(`^(#|Token )?${other.token}$`), { timeout: 15_000 });
    const paidOther = await take(request, ali, other, 'cash');
    await closeSplit(request, ali, other);
    ledger.invoices.push({ bill: other.label, by: 'ali', minor: paidOther, at: now(), mode: 'cash' });
  } finally {
    await counter.up();
    await tab.context.close();
    await c2.context.close();
  }
  const paid = await take(request, ali, t1, 'cash');
  await closeSplit(request, ali, t1);
  ledger.invoices.push({ bill: t1.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
});

// ------------------------------------------------------------------------------------------------ ⚠️ 05 v1.0.72 QA round 14 (desk lane)

// ⚠️ 05 v1.0.72 QA14-12 (MAJOR, owner ruling A; lead Q1): T8's 4 Naan were held ("not sent to the kitchen") yet charged
// by card with no prompt. Paying a bill with held lines asks first: Send now fires them (never silent); Remove from bill
// takes them off (02b's own removal, only by this counter's pay hold, only still-held lines): the bill's amount drops by
// exactly their value (by design), the Money trail says so and the waiter's tablet is told. A held round is never carried.
test('[05 v1.0.72 golden day 38 · QA14-12 MAJOR (owner ruling A, lead Q1)] held lines at pay: T3 has 4 Naan HELD and T1 2 Soft drinks HELD; the day close refuses to carry T3 and names the held Naan; Ali on Counter 2: T3 Cash → "4 items held, not sent yet." → Send now (fired, a toast) → paid; T1 Cash → "2 items held" → Remove from bill → T1 back to its amount without them; the Money trail "Held items removed at pay"; Owais\'s tablet "2 items removed at the counter"', async ({ request, browser }) => {
  await owais.signIn(request);
  await imran.signIn(request);
  await ali.signIn(request);
  // T3 (cleared in step 32): a sent round, then Owais HOLDS 4 Naan
  const t3 = await dineIn(request, 'T3 (QA14 send)', ['T3'], [['Chicken Tikka', 1]], 500, 2);
  const s3 = (t3.ref as { seating_id: string }).seating_id;
  const h3 = oid('T3 QA14 held');
  await owais.ok(request, 'SubmitOrder', { order_id: h3, order_type: 'dine_in', table_id: tableId('T3'), seating_id: s3, hold: true, lines: lineIds(h3, [['Naan', 4]]) });
  t3.lines = [...t3.lines, ['Naan', 4]];
  t3.order_ids.push(h3);
  // T1 (paid in step 36): cleared, seated again; a sent round, then 2 Soft drinks HELD
  await owais.ok(request, 'CleanTable', { table_id: tableId('T1'), seating_id: (ledger.bills.get('T1 (QA13)')!.ref as { seating_id: string }).seating_id, unserved_ok: true });
  const t1 = await dineIn(request, 'T1 (QA14 remove)', ['T1'], [['Chicken Tikka', 1], ['Naan', 2]], 500, 2);
  const s1 = (t1.ref as { seating_id: string }).seating_id;
  const dueBase = dueAt(await billOf(request, t1, ali), 'cash')!;
  const h1 = oid('T1 QA14 held');
  await owais.ok(request, 'SubmitOrder', { order_id: h1, order_type: 'dine_in', table_id: tableId('T1'), seating_id: s1, hold: true, lines: lineIds(h1, [['Soft drink', 2]]) });
  const dueWith = dueAt(await billOf(request, t1, ali), 'cash')!;
  expect(dueWith, 'T1: the held drinks are on the bill').toBeGreaterThan(dueBase);
  // the day close never carries a held round: refused, naming it (nothing carried)
  const carried = await imran.command(request, 'CarryOverOrders', { order_ids: t3.order_ids, reason_code: 'customer_will_pay_later' });
  expect.soft(carried.status, 'QA14-12: a bill with held lines is never carried').toBe(409);
  expect.soft(carried.body.error?.code).toBe('DAY_CLOSE_BLOCKED');
  expect.soft(carried.body.error?.details?.['reason'], 'QA14-12: the reason is the held lines').toBe('held_items');
  const listed = (carried.body.error?.details?.['orders'] ?? []) as Array<{ order_id: string; lines: Array<{ name: string; units: number }> }>;
  expect.soft(listed.map((o) => [o.order_id, o.lines.map((l) => `${l.units} × ${l.name}`)]), 'QA14-12: the held Naan are listed').toEqual([[h3, ['4 × Naan']]]);
  const seatingOrders = (seating_id: string) => owais.query<{ orders: Array<{ order_id: string; held: boolean; held_removed?: number }> }>(request, `seating-orders?seating_id=${encodeURIComponent(seating_id)}`);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    const dlg = page.locator('[data-held-dlg]');
    // T3: Cash → the question first; Send now → the Naan fire (the toast says so); the bill keeps its amount
    await openOnDesk(page, 'T3');
    await page.locator('[data-method="cash"]').click();
    await expect(dlg, 'QA14-12: Cash on T3 asks first').toBeVisible({ timeout: 10_000 });
    await expect.soft(dlg.locator('h2')).toHaveText('4 items held, not sent yet.');
    await expect.soft(dlg.locator('[data-held-send]')).toContainText('Send now');
    await expect.soft(dlg.locator('[data-held-remove]')).toContainText('Remove from bill');
    await dlg.locator('[data-held-send]').click();
    await expect(dlg).toHaveCount(0, { timeout: 15_000 });
    await expect.soft(page.locator('body'), 'QA14-12: Send now is never silent').toContainText('Held items sent to the kitchen (4)', { timeout: 10_000 });
    // sent: no longer held (the kitchen fires it on its own plan, 03a)
    expect.soft((await seatingOrders(s3)).orders.find((o) => o.order_id === h3)?.held, 'QA14-12: Send now sent the held Naan').toBe(false);
    // T1: Cash → the question; Remove from bill → the drinks are gone; the bill is back to its amount without them
    await openOnDesk(page, 'T1');
    await page.locator('[data-method="cash"]').click();
    await expect(dlg, 'QA14-12: Cash on T1 asks first').toBeVisible({ timeout: 10_000 });
    await expect.soft(dlg.locator('h2')).toHaveText('2 items held, not sent yet.');
    const removed = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/remove-items'), { timeout: 20_000 });
    await dlg.locator('[data-held-remove]').click();
    expect((await removed).status(), 'QA14-12: Remove from bill (lead Q1: the pay-hold holder, still-held lines)').toBe(200);
    await expect(dlg).toHaveCount(0, { timeout: 15_000 });
    const after = await billOf(request, t1, ali);
    expect.soft(JSON.stringify(after).includes(`${h1}-L0`), 'QA14-12: the held drinks are off the bill').toBe(false);
    expect.soft(dueAt(after, 'cash'), 'QA14-12: T1 is back to its amount without the drinks (an amount change by design)').toBe(dueBase);
  } finally {
    await c2.context.close();
  }
  // both bills paid in cash; the ledger has them
  for (const b of [t3, t1]) {
    const paid = await take(request, ali, b, 'cash');
    await closeSplit(request, ali, b);
    ledger.invoices.push({ bill: b.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
  }
  expect.soft((await seatingOrders(s1)).orders.some((o) => o.held_removed === 2), 'QA14-12: the tablet\'s read names the 2 removed items').toBe(true);
  // the waiter's tablet: "2 items removed at the counter" on T1; Imran's Money trail: the removal, who and how much
  const tab = await deviceScreen(browser, g.tablet, { width: 1280, height: 800 });
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(tab.page, owais);
    await tab.page.evaluate(() => (window.location.hash = '#/tables?floor=GF_0'));
    const tile = tab.page.locator(`[data-table="${tableId('T1')}"]`).first();
    await expect(tile).toBeVisible({ timeout: 15_000 });
    await tile.click();
    await expect.soft(tab.page.locator('section.tv[role="dialog"]'), 'QA14-12: the waiter is told').toContainText('2 items removed at the counter', { timeout: 15_000 });
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/trail'));
    await expect.soft(phone.page.locator('main'), 'QA14-12: the Money trail row').toContainText('Held items removed at pay', { timeout: 15_000 });
  } finally {
    await tab.context.close();
    await phone.context.close();
  }
  // T3 is cleared again (day 2 seats T3)
  await imran.signIn(request);
  await imran.ok(request, 'CleanTable', { table_id: tableId('T3'), seating_id: s3, unserved_ok: true });
});

// ⚠️ 05 v1.0.77 QA17-F1 (lead 9 Dec, desk bug): a held round fired by a PART payment read held = 1 until the whole bill
// was paid — the desk asked "N items held, not sent yet · Send now" for food already in the kitchen and the day close
// listed it as held. Once fired by any path it is held nowhere.
test('[05 v1.0.77 golden day 38b · QA17-F1] T3 split by item: Owais\'s HELD 2 Naan alone on Person 1, the Tikka on Person 2; Ali takes Person 1 in cash → the Naan fire (PAID); the round is held nowhere — the seating\'s orders, the day close\'s held list, and Counter 2 asks nothing at Cash for Person 2 (never "Send now" for food in the kitchen)', async ({ request, browser }) => {
  await owais.signIn(request);
  await imran.signIn(request);
  await ali.signIn(request);
  const t3 = await dineIn(request, 'T3 (QA17-F1)', ['T3'], [['Chicken Tikka', 1]], 500, 2);
  const s3 = (t3.ref as { seating_id: string }).seating_id;
  const h = oid('T3 QA17-F1 held');
  await owais.ok(request, 'SubmitOrder', { order_id: h, order_type: 'dine_in', table_id: tableId('T3'), seating_id: s3, hold: true, lines: lineIds(h, [['Naan', 2]]) });
  t3.lines = [...t3.lines, ['Naan', 2]];
  t3.order_ids.push(h);
  const v = await billOf(request, t3, ali);
  const ids = (n: string) => v.lines.filter((l) => l.name === n).map((l) => ({ order_item_id: l.order_item_id, units: l.units }));
  await ali.ok(request, 'SetSplits', { bill_ref: t3.ref, mode: 'items', splits: [{ split_no: 1, lines: ids('Naan') }, { split_no: 2, lines: ids('Chicken Tikka') }] });
  // Person 1 in cash (the hub's own path: the payment completing the split fires the held round, DN-B61)
  const p1 = await take(request, ali, t3, 'cash', { split_no: 1 });
  await closeSplit(request, ali, t3, 1);
  ledger.invoices.push({ bill: t3.label, by: 'ali', minor: p1, at: now(), mode: 'cash' });
  const seatingOrders = await owais.query<{ orders: Array<{ order_id: string; held: boolean; held_paid?: string | null }> }>(request, `seating-orders?seating_id=${encodeURIComponent(s3)}`);
  const round = seatingOrders.orders.find((o) => o.order_id === h);
  expect.soft(round?.held, 'QA17-F1: the fired round is not held (the bill is still open)').toBe(false);
  expect.soft(round?.held_paid, 'DN-B49: it reads as sent at pay, never silently').toBe('plain');
  const x = await imran.query<{ held_orders?: Array<{ order_id: string }> }>(request, 'x-report');
  expect.soft((x.held_orders ?? []).map((o) => o.order_id), 'QA17-F1: the day close does not list it as held').not.toContain(h);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await openOnDesk(page, 'T3');
    await expect.soft(page.locator('.dk-ln').filter({ hasText: 'Naan' }).filter({ hasText: /Held/ }), 'QA17-F1: no "Held" on the fired Naan').toHaveCount(0);
    await page.locator('[data-method="cash"]').click();
    await expect.soft(page.locator('.tk-notes button').first(), 'QA17-F1: Cash opens the pay panel').toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-held-dlg]'), 'QA17-F1: never "Send now" for food already in the kitchen').toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  } finally {
    await c2.context.close();
  }
  // Person 2 paid; T3 cleared again (day 2 seats T3)
  const p2 = await take(request, ali, t3, 'cash', { split_no: 2 });
  await closeSplit(request, ali, t3, 2);
  ledger.invoices.push({ bill: t3.label, by: 'ali', minor: p2, at: now(), mode: 'cash' });
  await imran.ok(request, 'CleanTable', { table_id: tableId('T3'), seating_id: s3, unserved_ok: true });
});

// ⚠️ 05 v1.0.74 (QA round 16, the desk rows): the MAJOR rows played on the golden day. GD_QA16_FAIL_FIRST=1 marks them
// test.fail (run on the lane's base they fail without stopping the serial day; the plain run is the gate).
/** the desk's name of an open-bills identifier ("#12" is "Token 12" on the rail) */
const railName = (identifier: string) => identifier.replace(/^#(\d+)$/, 'Token $1');

test('[05 v1.0.74 golden day 40 · QA16-6 MAJOR, QA16-5 MAJOR] Sana (Counter 1) is taking payment for every waiting bill; Ali pays a token in cash on Counter 2 → the automatic pick never opens a bill Counter 1 is paying (the next free one, or "All waiting bills are open at another counter"); opened by hand it still says "Counter 1 (Sana) is taking payment". Owais asks for T3\'s bill while Counter 2 has T3 open → T3 moves to Waiting to pay at once on BOTH counters and their To pay counts are equal', async ({ request, browser }) => {
  test.fail(QA16_FAIL_FIRST, 'QA16-6, QA16-5: fail on the base (fail first, QA16 process)');
  await owais.signIn(request);
  await sana.signIn(request);
  await ali.signIn(request);
  // B: the token Ali pays; X: T3 (cleared in step 38), its bill asked — Counter 1 will be paying it
  const b = await key(request, 'Token QA16-6 B', [['Chai', 1]], 500);
  const x = await dineIn(request, 'T3 (QA16-6)', ['T3'], [['Chai', 2]], 500, 2);
  const sx = (x.ref as { seating_id: string }).seating_id;
  await owais.ok(request, 'RequestBill', { table_id: tableId('T3'), seating_id: sx });
  await expect.poll(async () => (await openRow(request, x))?.asked_at ?? null, { timeout: 15_000, message: 'X is asked' }).not.toBeNull();
  // Counter 1 starts paying EVERY waiting bill but B (X among them)
  type Open = { bill_id: string | null; seating_id: string | null; order_id: string | null; asked_at: number | null; hold: unknown; identifier: string };
  const open = (await ali.query<{ bills: Open[] }>(request, 'open-bills')).bills;
  const held: Array<{ name: string; ref: LedgerBill['ref'] }> = [];
  for (const r of open) {
    if (r.asked_at === null || r.hold !== null || r.order_id === (b.ref as { order_id: string }).order_id) continue;
    const ref = r.seating_id !== null ? { seating_id: r.seating_id } : { order_id: r.order_id! };
    if ((await sana.command(request, 'StartPaying', { bill_ref: ref })).status === 200) held.push({ name: railName(r.identifier), ref });
  }
  expect(held.map((h) => h.name), 'Counter 1 is paying X').toContain('T3');
  const heldNames = new Set(held.map((h) => h.name));
  const c2 = await deviceScreen(browser, g.counter2);
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    const page = c2.page;
    await signInScreen(page, ali);
    await recordToasts(page);
    // Ali pays B in cash, exact (the automatic pick follows after 3 s)
    await openOnDesk(page, tokenId(b));
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    const paidB = priced(itemsOf(b.lines), 500, 'cash').total;
    ledger.drawer.ali += paidB;
    ledger.invoices.push({ bill: b.label, by: 'ali', minor: paidB, at: now(), mode: 'cash' });
    // QA16-6: the done screen never offers a bill Counter 1 is paying
    const offered = flat(await page.locator('[data-next]').first().textContent({ timeout: 2_000 }).catch(() => null));
    for (const n of heldNames) expect.soft(new RegExp(`${escapeRe(n)}(?!\\d)`).test(offered), `QA16-6: "Next bill" never names ${n} (Counter 1 is paying it): "${offered}"`).toBe(false);
    // the jump (3 s): the next FREE bill, or nothing and the words
    await expect(page.locator('.dk-done__hero')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
    const opened = (await page.locator('.dk-bh .dk-id').count()) > 0 ? flat(await page.locator('.dk-bh .dk-id').first().textContent()) : null;
    if (opened !== null) expect.soft(heldNames.has(opened), `QA16-6: the automatic pick opened ${opened}, a bill Counter 1 is paying`).toBe(false);
    else await expect.soft(page.locator('body'), 'QA16-6: nothing free → the words').toContainText('All waiting bills are open at another counter');
    // opened by hand: it opens, and says who is paying it
    await openOnDesk(page, 'T3');
    await expect.soft(page.locator('[data-hold="other"]'), 'QA16-6: by hand → the "X is paying" notice').toContainText(`Counter 1 (${PEOPLE.sana.name}) is taking payment`, { timeout: 10_000 });
    // Counter 1 lets them all go
    for (const h of held) {
      const id = (await sana.query<BillView>(request, `bill?${refQuery(h.ref)}`)).bill_id;
      if (id !== null) await sana.command(request, 'StopPaying', { bill_id: id });
    }
    // X (T3) paid in cash by Ali (the screen's session) and cleared
    const paidX = await take(request, ali, x, 'cash');
    await closeSplit(request, ali, x);
    ledger.invoices.push({ bill: x.label, by: 'ali', minor: paidX, at: now(), mode: 'cash' });
    await owais.ok(request, 'CleanTable', { table_id: tableId('T3'), seating_id: sx, unserved_ok: true });

    // ---- QA16-5: T3 (cleared in step 38), still eating; Counter 2 has it open; Owais asks for the bill on his tablet
    const t3 = await dineIn(request, 'T3 (QA16-5)', ['T3'], [['Chai', 2]], 500, 2);
    const s3 = (t3.ref as { seating_id: string }).seating_id;
    try {
      await signInScreen(c1.page, sana);
      await toDesk(c1.page);
      await openOnDesk(page, 'T3');
      for (const p of [page, c1.page]) await expect(deskRow(p, 'T3').first(), 'T3 is still eating (not asked)').toHaveClass(/dk-row--quiet/, { timeout: 15_000 });
      await owais.ok(request, 'RequestBill', { table_id: tableId('T3'), seating_id: s3 });
      for (const [p, name] of [[page, 'Counter 2 (T3 open on it)'], [c1.page, 'Counter 1']] as const) await expect.soft(deskRow(p, 'T3').first(), `QA16-5: ${name} moves T3 to Waiting to pay at once`).not.toHaveClass(/dk-row--quiet/, { timeout: 10_000 });
      const toPay = (p: Page) => p.locator('.dk-seg button:first-child .tk-chip').first().textContent();
      await expect.poll(async () => [await toPay(page), await toPay(c1.page)].map((s) => flat(s)).join(' = '), { timeout: 10_000, message: 'QA16-5: both counters\' To pay counts are equal' }).toMatch(/^(\d+) = \1$/);
    } finally {
      // T3 paid in cash (the ledger has it) and cleared (day 2 seats T3)
      await ali.signIn(request);
      const paid = await take(request, ali, t3, 'cash');
      await closeSplit(request, ali, t3);
      ledger.invoices.push({ bill: t3.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
      await owais.ok(request, 'CleanTable', { table_id: tableId('T3'), seating_id: s3, unserved_ok: true });
    }
  } finally {
    await c2.context.close();
    await c1.context.close();
  }
});

test('[05 v1.0.74 golden day 41 · QA16-3 MAJOR] Counter 2\'s takeaway: Chicken Karahi — Half, Hot tapped, then Enter → added WITH Hot (Enter = Add to order, never the focused chip); Send · pay later → the order, the Karahi screen and the kitchen ticket say Hot; paid on the desk → the receipt "+ Hot"', async ({ request, browser }) => {
  test.fail(QA16_FAIL_FIRST, 'QA16-3: fails on the base (fail first, QA16 process)');
  await ali.signIn(request);
  const ticketsBefore = g.kitchenTickets().length;
  const kds = await kdsScreen(browser);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await page.addInitScript(() => window.localStorage.setItem('pos.tk.rush', 'off'));
    await signInScreen(page, ali);
    await page.evaluate(() => (window.location.hash = '#/takeaway'));
    await expect(page.locator('.osc--tk, .order--tk-phone')).toBeVisible({ timeout: 15_000 });
    const karahi = page.locator('.mi[aria-label="Chicken Karahi — Half"]').first();
    if (!(await karahi.isVisible().catch(() => false))) await page.getByRole('button', { name: /^Karahi\b/ }).first().click();
    await karahi.click();
    const hot = page.locator('.tk-chc', { hasText: /^Hot$/ }).first();
    await expect(hot, 'the item sheet offers the spice').toBeVisible({ timeout: 10_000 });
    await hot.click();
    await expect(hot).toHaveAttribute('aria-pressed', 'true');
    await hot.focus();
    await page.keyboard.press('Enter'); // QA16-3: Enter = Add to order, the focused Hot chip never takes it
    await expect(hot, 'the sheet closed: added').toHaveCount(0, { timeout: 10_000 });
    const submit = page.waitForResponse((r) => r.url().endsWith('/commands/submit-order'));
    await page.getByRole('button', { name: /^Send · pay later/ }).click();
    const res = await submit;
    expect(res.status(), await res.text()).toBe(200);
    const sent = res.request().postDataJSON() as { payload: { order_id: string; lines: Array<{ order_item_id: string; item_id: string }> } };
    const order_id = sent.payload.order_id;
    const line = sent.payload.lines.find((l) => l.item_id === itemId('Chicken Karahi — Half'))!;
    expect.soft(JSON.stringify(line), 'QA16-3: the line carries Hot').toContain(optionOf('Hot').option_id);
    const token = ((await res.json()) as { data: { result: { token: number } } }).data.result.token;
    const tk: LedgerBill & { token: number } = { label: `Token ${token}`, lines: [['Chicken Karahi — Half', 1]], sc_bp: 500, ref: { order_id }, order_ids: [order_id], token };
    ledger.bills.set(tk.label, tk);
    // the kitchen: the line fires; the Karahi screen's card and the kitchen ticket say Hot
    minutes(30);
    await expect.poll(() => ((g.hub.deps.state.get() as { lines: Record<string, { fired_at: number | null }> }).lines[line.order_item_id]?.fired_at ?? null) !== null, { timeout: 20_000, message: 'the Karahi fired' }).toBe(true);
    await expect.soft(kds.page.locator(`[data-id="${line.order_item_id}"]`).first(), 'QA16-3: the Karahi screen says Hot').toContainText('Hot', { timeout: 30_000 });
    await expect.poll(() => g.kitchenTickets().slice(ticketsBefore).join('\n'), { timeout: 30_000, message: 'QA16-3: the kitchen ticket says Hot' }).toMatch(/Karahi[\s\S]*\bHot\b/i);
    // paid on the desk in cash, exact → the receipt "+ Hot"
    g.cook(order_id, [line.order_item_id]);
    const markR = g.mark();
    await openOnDesk(page, String(token));
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    const total = priced(priceOf('Chicken Karahi — Half'), 500, 'cash').total;
    ledger.drawer.ali += total;
    ledger.invoices.push({ bill: tk.label, by: 'ali', minor: total, at: now(), mode: 'cash' });
    await expect.poll(() => g.jobs(markR).filter((j) => j.kind_label === 'Receipt').length, { timeout: 20_000 }).toBeGreaterThan(0);
    const receipt = g.jobs(markR).find((j) => j.kind_label === 'Receipt')!.text;
    expect.soft(optionsUnder(receipt, /^1 Chicken Karahi/), `QA16-3: the receipt:\n${receipt}`).toEqual(['+ Hot']);
  } finally {
    await c2.context.close();
    await kds.context.close();
  }
});

test('[05 v1.0.74 golden day 42 · QA16-10 MAJOR, QA16-27, QA16-8 MAJOR] Imran on Counter 2: a token with a free Gulab Jamun → More › Undo a free item › Comped by mistake › Charge it again → the bill at full price (paid); Ali prints Token 7\'s credit note again from its paid bill → DUPLICATE; Imran\'s Today so far counts the held round removed at pay (step 38) under Voids, as the X', async ({ request, browser }) => {
  test.fail(QA16_FAIL_FIRST, 'QA16-10, QA16-27, QA16-8: fail on the base (fail first, QA16 process)');
  await imran.signIn(request);
  await ali.signIn(request);
  const tok = await key(request, 'Token QA16-10', [['Gulab Jamun ×2', 1], ['Chai', 1]], 500);
  const jamun = `${(tok.ref as { order_id: string }).order_id}-L0`;
  const comp = await imran.ok<{ pending?: { alert_id: string } }>(request, 'CompLine', { order_item_id: jamun, units: 1, reason_code: 'quality' });
  if (comp.pending !== undefined) await approve(request, imran, comp.pending.alert_id);
  const full = priced(itemsOf(tok.lines), 500, 'cash').total;
  expect(dueAt(await billOf(request, tok, ali), 'cash'), 'the Gulab Jamun is free').toBeLessThan(full);
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    // ---- QA16-10: Imran (a manager) on Counter 2 (a kiosk: the names first)
    await signInScreen(page, imran, true);
    await openOnDesk(page, tokenId(tok));
    await page.locator('.dk-acts .tk-btn', { hasText: 'More' }).click();
    const item = page.locator('[data-more-comp]');
    await expect(item, 'QA16-10: Undo a free item is offered').toBeVisible({ timeout: 10_000 });
    await expect.soft(item, 'QA16-10: it works (never off with no reason)').not.toHaveAttribute('aria-disabled', 'true');
    await item.click();
    const dlg = page.locator('[data-comp-undo]');
    await expect(dlg).toBeVisible({ timeout: 10_000 });
    await expect.soft(dlg.locator('[data-comp-line]')).toHaveText('1 × Gulab Jamun ×2');
    await dlg.getByRole('button', { name: 'Comped by mistake' }).click();
    const removed = page.waitForResponse((r) => r.url().endsWith('/commands/remove-comp'), { timeout: 20_000 });
    await dlg.getByRole('button', { name: 'Charge it again' }).click();
    expect.soft((await removed).status(), 'QA16-10: RemoveComp taken (a manager: at once)').toBe(200);
    await expect(dlg).toHaveCount(0, { timeout: 10_000 });
    await expect.poll(async () => dueAt(await billOf(request, tok), 'cash'), { timeout: 10_000, message: 'QA16-10: the bill is back at full price' }).toBe(full);
  } finally {
    await c2.context.close();
  }
  // ---- QA16-27: Ali on Counter 2, Token 7's paid bill → each credit note can be printed again (DUPLICATE)
  const c2b = await deviceScreen(browser, g.counter2);
  try {
    const page = c2b.page;
    await signInScreen(page, ali);
    const mark = g.mark();
    await openPaid(page, tokenId(tok7));
    const again = page.locator('[data-credit-reprint]');
    await expect.soft(again, 'QA16-27: one button per credit note (two Naan returns)').toHaveCount(2, { timeout: 10_000 });
    await again.first().click();
    await expect.poll(() => g.jobs(mark).filter((j) => j.kind_label === 'Credit note').map((j) => j.text).join('\n'), { timeout: 20_000, message: 'QA16-27: the credit note printed again, marked DUPLICATE' }).toMatch(/DUPLICATE/);
  } finally {
    await c2b.context.close();
  }
  // the token paid (full price) in cash by Ali
  await ali.signIn(request);
  const paid = await take(request, ali, tok, 'cash');
  expect.soft(paid, 'QA16-10: paid at full price').toBe(full);
  await closeSplit(request, ali, tok);
  ledger.invoices.push({ bill: tok.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
  // ---- QA16-8: Today so far's Voids = the X's voids + the held rounds removed at pay (step 38: 2 Soft drinks)
  await imran.signIn(request);
  const xr = (await imran.query<{ report: { voids: Array<{ count: number; value_minor: number }>; held_removed?: { count: number; value_minor: number } } }>(request, 'x-report')).report;
  expect(xr.held_removed?.count ?? 0, 'step 38 removed a held round at pay').toBeGreaterThan(0);
  const voids = { count: xr.voids.reduce((a, v) => a + v.count, 0) + (xr.held_removed?.count ?? 0), value: xr.voids.reduce((a, v) => a + v.value_minor, 0) + (xr.held_removed?.value_minor ?? 0) };
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/reports'));
    const row = phone.page.locator('.dk-kv', { hasText: /^Voids/ }).first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => flat(await row.textContent()), { timeout: 10_000, message: `QA16-8: Voids · ${voids.count} · ${rs(voids.value)} (the held round removed at pay included)` }).toMatch(new RegExp(`^Voids\\s*·\\s*${voids.count}\\s*${escapeRe(rs(voids.value))}$`));
  } finally {
    await phone.context.close();
  }
});

// ⚠️ 05 v1.0.76 (QA round 17, the desk rows): the MAJOR rows played on the golden day. GD_QA17_FAIL_FIRST=1 marks them
// test.fail (run on the lane's base they fail without stopping the serial day; the plain run is the gate).
/** both pages' (fake) clocks and the hub clock on by `ms` together, in 3 s steps (the heartbeat's period) */
async function runPagesOn(pages: Page[], ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 3_000) {
    for (const p of pages) await p.clock.runFor(3_000);
    g.hub.clock.advance(3_000);
    await pages[0]!.waitForTimeout(200);
  }
}
/** ⚠️ 05 v1.0.76 QA17-19: at the close the manager carries paid food the kitchen has not got yet (a confirm; the golden
 * kitchen never finishes the day) and ticks "Kitchen still working" (cooking, not handed over, not served or late) */
async function tickKitchen(page: Page): Promise<void> {
  const carry = page.locator('[data-kitchen-carry]');
  if ((await carry.count()) > 0) {
    await carry.click();
    await page.locator('[data-kitchen-carry-dlg] [data-kitchen-carry-yes]').click();
    await expect(page.locator('[data-check-row="kitchen_unfired"]')).toContainText('Carried by the manager');
  }
  const tick = page.locator('[data-kitchen-tick] input');
  if ((await tick.count()) > 0) await tick.check();
}

test('[05 v1.0.76 golden day 43 · QA17-2 MAJOR, QA17-1 MAJOR] Counter 2 with nothing open: Enter opens the bill waiting longest (the top of Waiting to pay); Ali opens Token QA17-1 and picks Cash, then leaves it (the tester\'s case, past 1 min): the other counters\' open bills show it held by Counter 2 (Ali) the whole time; 3 min with no input → "Still taking payment?"; no answer in 30 s → "Payment let go · nothing was charged here" and the bill is free', async ({ request, browser }) => {
  test.fail(QA17_FAIL_FIRST, 'QA17-1, QA17-2: fail on the base (fail first, QA17 process)');
  await sana.signIn(request);
  await ali.signIn(request);
  // a token asked (its check bill printed, DB-13)
  const q = await key(request, 'Token QA17-1', [['Chai', 1]], 500);
  await sana.ok(request, 'PrintCheckBill', { bill_ref: q.ref });
  /** what another counter sees: the token's hold on the open-bills read (Counter 1 has no shift open at this hour) */
  const holdOf = async () => {
    const rows = (await sana.query<{ bills: Array<{ order_id: string | null; hold: { device_name?: string; staff_name?: string } | null }> }>(request, 'open-bills')).bills;
    return rows.find((r) => r.order_id === (q.ref as { order_id: string }).order_id)?.hold ?? null;
  };
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await page.clock.install();
    await signInScreen(page, ali);
    // ---- QA17-2: nothing open, Enter (after Esc) → the bill waiting longest
    await toDesk(page);
    const top = page.locator('.dk-rail .dk-row .dk-id').first();
    await expect(top).toBeVisible({ timeout: 15_000 });
    const opened = page.locator('.dk-bh .dk-id');
    await expect(opened, 'nothing open').toHaveCount(0);
    const topText = flat(await top.textContent());
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await expect.soft(opened, 'QA17-2: Enter with nothing open opens the bill waiting longest').toHaveText(topText, { timeout: 10_000 });
    // ---- QA17-1: Ali picks Cash on the token and leaves it
    await openOnDesk(page, tokenId(q));
    await page.keyboard.press('/');
    const cashOn = page.locator('.dk-method.is-sel[data-method="cash"]');
    await expect(cashOn).toBeVisible();
    await expect.poll(holdOf, { timeout: 10_000, message: 'QA17-1: the token is held by Counter 2' }).not.toBeNull();
    // eslint-disable-next-line no-restricted-syntax -- the page's own (fake) clock, read to pause it
    const at = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(at + 1_000);
    for (let m = 0; m < 3; m += 1) {
      await runPagesOn([page], m < 2 ? 60_000 : 57_000);
      await expect.soft(cashOn, `QA17-1: Counter 2 still on Cash (${m + 1} min untouched)`).toBeVisible();
      expect.soft(await holdOf(), `QA17-1: still held by Counter 2 (${m + 1} min)`).not.toBeNull();
    }
    const ask = page.locator('[data-still-paying]');
    await expect.soft(ask, 'QA17-1: not asked before 3 min').toHaveCount(0);
    for (let i = 0; i < 10 && (await ask.count()) === 0; i += 1) await runPagesOn([page], 3_000);
    await expect(ask, 'QA17-1: 3 min with no input → the ask').toContainText('Still taking payment?');
    await runPagesOn([page], 24_000);
    await expect.soft(cashOn, 'QA17-1: within the 30 s answer time the panel stays').toBeVisible();
    expect.soft(await holdOf(), 'QA17-1: still held while asking').not.toBeNull();
    await runPagesOn([page], 9_000);
    await expect.soft(cashOn, 'QA17-1: no answer in 30 s → the panel closed').toHaveCount(0);
    await expect.soft(page.locator('[data-let-go]'), 'QA17-1: the notice').toContainText('Payment let go · nothing was charged here');
    await expect.poll(holdOf, { timeout: 5_000, message: 'QA17-1: let go → the bill is free' }).toBeNull();
  } finally {
    await c2.context.close();
    // the token paid in cash by Ali (the ledger has it); any hold left lapses first
    minutes(1);
    const paid = await take(request, ali, q, 'cash');
    await closeSplit(request, ali, q);
    ledger.invoices.push({ bill: q.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
  }
});

test('[05 v1.0.76 golden day 44 · QA17-19 MAJOR] Token QA17-19 (Beef Nihari, 2 Chai) is paid; one of its lines waits to fire (not due yet: timed to finish with the other, as the tester\'s karahi) — paid food the kitchen never got; Imran\'s day close on his phone lists it under "Paid food the kitchen never got" and blocks the close; Carry asks "Close the day with paid food not made?" → Yes, carry it → "Carried by the manager"; "Kitchen still working" lists the food still cooking / not handed over and waits for the tick', async ({ request, browser }) => {
  test.fail(QA17_FAIL_FIRST, 'QA17-19: fails on the base (fail first, QA17 process)');
  await sana.signIn(request);
  await ali.signIn(request);
  await imran.signIn(request);
  // the token is sent (one line fires, the other waits to finish with it: not fired yet) and paid in cash by Ali
  const order_id = oid('Token QA17-19');
  const lines: Lines = [['Beef Nihari', 1], ['Chai', 2]];
  const r = await sana.ok<{ token?: number }>(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines: lineIds(order_id, lines) });
  const u = { label: 'Token QA17-19', lines, sc_bp: 500, ref: { order_id }, order_ids: [order_id], token: r.token ?? null };
  ledger.bills.set(u.label, u);
  const paid = await take(request, ali, u, 'cash');
  await closeSplit(request, ali, u);
  ledger.invoices.push({ bill: u.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    const x = await imran.query<{ kitchen_open?: { unfired_paid: Array<{ order_id: string }> } }>(request, 'x-report');
    expect.soft(x.kitchen_open?.unfired_paid.map((o) => o.order_id) ?? [], 'QA17-19: the hub reads the paid food the kitchen never got').toContain(order_id);
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
    const unfired = phone.page.locator('[data-check-row="kitchen_unfired"]');
    await expect(unfired, 'QA17-19: the row').toContainText('Paid food the kitchen never got', { timeout: 20_000 });
    await expect.soft(unfired, 'QA17-19: it blocks the close').toHaveClass(/dk-check--bad/);
    await expect.soft(phone.page.locator('[data-kitchen-unfired]'), 'QA17-19: it names the token and its food').toContainText(new RegExp(`Token ${tokenId(u)} \\d+ × (Beef Nihari|Chai)`));
    await expect.soft(phone.page.locator('#dk-close-word'), 'QA17-19: no Close zone').toHaveCount(0);
    // "Kitchen still working": a warning the manager ticks
    const working = phone.page.locator('[data-check-row="kitchen"]');
    await expect.soft(working, 'QA17-19: the Kitchen still working row').toContainText('Kitchen still working');
    await expect.soft(phone.page.locator('[data-kitchen-item]').first(), 'QA17-19: it lists the food still cooking or waiting').toBeVisible();
    await phone.page.locator('[data-kitchen-tick] input').check();
    await expect.soft(working, 'QA17-19: ticked').toContainText('Checked with the kitchen');
    // the carry, with a confirm
    await phone.page.locator('[data-kitchen-carry]').click();
    const dlg = phone.page.locator('[data-kitchen-carry-dlg]');
    await expect.soft(dlg, 'QA17-19: the confirm').toContainText('Close the day with paid food not made?');
    await expect.soft(dlg, 'QA17-19: the confirm names the token').toContainText(`Token ${tokenId(u)}`);
    await dlg.locator('[data-kitchen-carry-yes]').click();
    await expect.soft(unfired, 'QA17-19: carried by the manager').toContainText('Carried by the manager');
  } finally {
    await phone.context.close();
    // the kitchen makes it (the close in step 10 sees it done, not handed over)
    g.cook(order_id, lineIds(order_id, lines).map((l) => l.order_item_id));
  }
});

/** ⚠️ 05 v1.0.79 QA18-2: a page hidden (a background tab) or shown again — the desk reads its hold when it is shown */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}
/** ⚠️ 05 v1.0.79 QA18-2 / QA18-3: a hidden, throttled tab — the page clock (and the hub's) jumps `step` at a time and
 *  the desk's timers fire at most once per jump (Playwright's fastForward), as a background tab's do */
async function throttledOn(page: Page, ms: number, step: number): Promise<void> {
  for (let t = 0; t < ms; t += step) {
    await page.clock.fastForward(step);
    g.hub.clock.advance(step);
    await page.waitForTimeout(200);
  }
}

test('[05 v1.0.79 golden day 45 · QA18-2 MAJOR, QA18-3] Ali types a Card · HBL code for Token QA18-2 on Counter 2, then the network goes: (visible page) 12 s → the pay panel closes by 10 s, back → the hold is taken again and the panel returns with the code, "check it"; (hidden, throttled tab: no timer runs through the outage) 25 s → shown again with the hub back → never the old live panel: the hold is taken again first, back with "check it"; 3 min with no input on a hidden, throttled tab → "Still taking payment?" when shown, not 5½ min later', async ({ request, browser }) => {
  test.fail(QA18_FAIL_FIRST, 'QA18-2, QA18-3: fail on the base (fail first, QA18 process)');
  await sana.signIn(request);
  await ali.signIn(request);
  const q = await key(request, 'Token QA18-2', [['Chai', 1]], 500);
  await sana.ok(request, 'PrintCheckBill', { bill_ref: q.ref });
  const c2 = await deviceScreen(browser, g.counter2);
  try {
    const page = c2.page;
    await page.clock.install();
    await signInScreen(page, ali);
    await openOnDesk(page, tokenId(q));
    await page.keyboard.press('*');
    await page.locator('[data-card-methods] [data-card-method="card"]').click();
    await page.keyboard.type('HB4501');
    const cardOn = page.locator('.dk-method.is-sel[data-method="card"]');
    const code = page.locator('[data-code]');
    await expect(code).toHaveText('HB4501');
    const checkIt = 'The code typed before the hub came back is shown — check it, or type the code again.';
    // eslint-disable-next-line no-restricted-syntax -- the page's own (fake) clock, read to pause it
    const at = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(at + 1_000);
    await runPagesOn([page], 3_000); // a heartbeat taken
    // ---- QA18-2 (visible page): 12 s with no hub → closed by 10 s; back → taken again, "check it"
    await c2.context.setOffline(true);
    await runPagesOn([page], 6_000);
    await expect.soft(cardOn, 'QA18-2: under 10 s the panel stays').toBeVisible();
    await runPagesOn([page], 6_000);
    await expect.soft(cardOn, 'QA18-2: 10 s or more with no hub → the panel is closed (visible page)').toHaveCount(0);
    await c2.context.setOffline(false);
    for (let i = 0; i < 15 && !(await page.locator('.dk-pay').textContent())?.includes(checkIt); i += 1) await runPagesOn([page], 3_000);
    await expect.soft(cardOn, 'QA18-2: back, the bill still free → the panel returns').toBeVisible();
    await expect.soft(code, 'QA18-2: with the code typed').toHaveText('HB4501');
    await expect.soft(page.locator('.dk-pay'), 'QA18-2: and "check it"').toContainText(checkIt);
    // ---- QA18-2 (hidden, throttled tab): 25 s with no hub and no timer in between; shown again with the hub back
    await page.keyboard.press('Backspace'); // the code checked and typed again: the notice goes, the 3 min count starts again
    await page.keyboard.type('1');
    await expect(code).toHaveText('HB4501');
    await runPagesOn([page], 3_000);
    await expect(page.locator('.dk-pay')).not.toContainText(checkIt);
    await setHidden(page, true);
    await c2.context.setOffline(true);
    await page.clock.fastForward(25_000);
    g.hub.clock.advance(25_000);
    await page.waitForTimeout(300);
    await c2.context.setOffline(false);
    await setHidden(page, false);
    for (let i = 0; i < 15 && !(await page.locator('.dk-pay').textContent())?.includes(checkIt); i += 1) await runPagesOn([page], 3_000);
    await expect.soft(page.locator('.dk-pay'), 'QA18-2: after 25 s in a hidden tab the old panel never goes live again — the hold is taken again, "check it"').toContainText(checkIt);
    await expect.soft(cardOn, 'QA18-2: the bill still free → back').toBeVisible();
    await expect.soft(code).toHaveText('HB4501');
    // ---- QA18-3: 3 min with no input on a hidden, throttled tab (its timers fire every 5 s) → asked when shown
    const ask = page.locator('[data-still-paying]');
    await setHidden(page, true);
    await throttledOn(page, 170_000, 5_000);
    await expect.soft(ask, 'QA18-3: not asked before 3 min').toHaveCount(0);
    await expect.soft(cardOn, 'QA18-3: the heartbeat (every throttled tick) keeps the hold').toBeVisible();
    await throttledOn(page, 15_000, 5_000);
    await setHidden(page, false);
    await expect.soft(ask, 'QA18-3: 3 min with no input → "Still taking payment?" (asked at 3 min by wall clock)').toContainText('Still taking payment?', { timeout: 3_000 });
    await page.locator('[data-still-letgo]').click();
    await expect.soft(cardOn, 'Let go: the panel closes').toHaveCount(0);
  } finally {
    await c2.context.close();
    minutes(1);
    const paid = await take(request, ali, q, 'cash');
    await closeSplit(request, ali, q);
    ledger.invoices.push({ bill: q.label, by: 'ali', minor: paid, at: now(), mode: 'cash' });
  }
});

test('[05 v1.0.59 golden day 10 · R7-1, R6-8, R6-9, R6-10, R6-30 · QA10 R10-8, R10-7] the day close on Imran\'s phone (two tokens unpaid: "1 to fix" from the start, carried to tomorrow; DR-0001 lists them carried over): EVERY open request is listed and blocks the close; Today so far shows petty cash in; every bill paid, Ali counts exact, the card totals typed → Close day (typed CLOSE) → the day report: the ledger to the rupee, DIFFERENCE SIGN-OFFS (Sana +Rs 62), the After close line naming Imran', async ({ request, browser }) => {
  test.fail(FAIL_FIRST, 'R11-4, R11-5, R11-6: fails on the base (fail first, QA11 process)');
  test.fail(B2_FAIL_FIRST, 'B-2: fails on the base (fail first)');
  await imran.signIn(request);
  // ⚠️ 03a v1.2.24 LN-10 (owner ruling 17): the day's counter drinks are never tapped Ready here, so they run late like a
  // dish; "Running late" is a notice the holder answers (Send what's ready / Wait), never a request a manager approves
  // (R8-6) — it expires at the day close
  for (const r of await requestsOf(request, imran)) if (r.can_answer && r.kind !== 'petty_cash' && r.kind !== 'slip_warning') await approve(request, imran, r.alert_id);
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
  // ⚠️ 05 v1.0.61 R8-6: two "Running late" notices are open (QA: Token 10, LED 909); paid while Ali's shift is open (his count includes them) — notices, never requests a manager answers
  const late10 = await key(request, 'Token 10 late', [['Seekh Kabab ×6', 1]], 500, { name: 'Walk-in' });
  const lateIds = [g.slip(late10.order_ids[0]!, `takeaway:${late10.order_ids[0]!}`, `Token ${late10.token}`)];
  const late909 = await key(request, 'Token 909 late', [['Seekh Kabab ×6', 1]], 500, { name: 'Walk-in' });
  lateIds.push(g.slip(late909.order_ids[0]!, `takeaway:${late909.order_ids[0]!}`, `Token ${late909.token}`));
  for (const b of [late10, late909]) {
    const paidLate = await take(request, ali, b, 'cash');
    await closeSplit(request, ali, b);
    ledger.invoices.push({ bill: b.label, by: 'ali', minor: paidLate, at: now(), mode: 'cash' });
  }
  // ⚠️ 05 v1.0.65 QA10-6 / QA10-7: Token W paid by Bank / Raast (to verify, never verified today); Tokens CA and CB unpaid
  carry.wallet = await key(request, 'Token W (raast)', [['Chicken Tikka', 1], ['Naan', 1]], 500, { name: 'Walk-in' });
  carry.walletMinor = await take(request, ali, carry.wallet, 'raast');
  await closeSplit(request, ali, carry.wallet);
  ledger.invoices.push({ bill: carry.wallet.label, by: 'ali', minor: carry.walletMinor, at: now(), mode: 'raast' });
  carry.a = await key(request, 'Token CA (carried)', [['Daal Mash', 1], ['Naan', 2]], 500, { name: 'Walk-in' });
  carry.b = await key(request, 'Token CB (carried)', [['Kheer', 1]], 500, { name: 'Walk-in' });
  carry.day1 = (g.hub.deps.db.prepare('SELECT business_date FROM billing_day WHERE k = 1').pluck().get() as string | undefined) ?? '';
  // one request left open on purpose: Ali asks to reopen T9 (paid) — the day close must list it and refuse to close
  await ali.signIn(request);
  const reopen = await ali.ok<{ pending?: { alert_id: string } }>(request, 'ReopenBill', { bill_id: (await billOf(request, ledger.bills.get('T9')!, ali)).bill_id!, reason_code: 'wrong_item_billed' });
  expect(reopen.pending, 'a cashier\'s reopen asks a manager').toBeDefined();
  // Ali counts exactly what his drawer should hold
  const aliShift = await ali.query<{ shift_id: string }>(request, 'shift');
  const counted = await ali.ok<{ variance_minor: number }>(request, 'CountShift', { shift_id: aliShift.shift_id, counted_minor: ledger.drawer.ali });
  expect.soft(counted.variance_minor, 'Ali: expected = the ledger (0 difference)').toBe(0);
  // ⚠️ 05 v1.0.70 QA12-11: Ali gave cash back today (steps 32, 34) → his shift report shows cash in and cash back apart,
  // then the net (labels only: Cash taken − Cash back = Net cash, the figure the report always printed)
  {
    const mark12 = g.mark();
    await ali.ok(request, 'PrintShiftReport', { shift_id: aliShift.shift_id });
    await expect.poll(() => g.jobs(mark12).some((j) => j.kind_label === 'Shift report'), { timeout: 15_000, message: 'QA12-11: Ali\'s shift report slip' }).toBe(true);
    const slip = g.jobs(mark12).find((j) => j.kind_label === 'Shift report')!.text;
    const m = /Cash taken\s+([\d,]+)\s*\n\s*Cash back \(returns\)\s+-([\d,]+)\s*\n\s*Net cash\s+([\d,]+)/.exec(slip);
    expect.soft(m, `QA12-11: three lines on the slip:\n${slip}`).not.toBeNull();
    if (m !== null) {
      const n = (x: string) => Number(x.replace(/,/g, ''));
      expect.soft(n(m[1]!) - n(m[2]!), 'QA12-11: Cash taken − Cash back = Net cash').toBe(n(m[3]!));
      // ⚠️ 05 v1.0.71 QA13-11 BLOCKER: Ali gave change (step 35) and cash back (step 34) — the slip's three lines are the
      // shift's own (THE rule of the close screen: shiftCashLines over the counted shift's read), the change taken off ONCE
      const after = await ali.query<{ takings: Array<{ payment_class: 'cash' | 'digital'; in_minor: number | null; out_minor: number | null }>; float_minor: number; expected_minor: number; petty: Array<{ kind: string; amount_minor: number }>; cash_to_safe: { amount_minor: number } }>(request, `shift?shift_id=${aliShift.shift_id}`);
      const lines = shiftCashLines({
        takings: after.takings,
        float_minor: after.float_minor,
        petty_in_minor: after.petty.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount_minor, 0),
        petty_out_minor: after.petty.filter((x) => x.kind !== 'in').reduce((a, x) => a + x.amount_minor, 0),
        cash_to_safe_minor: after.cash_to_safe.amount_minor,
        expected_minor: after.expected_minor,
      });
      expect.soft([n(m[1]!) * RS, -n(m[2]!) * RS, n(m[3]!) * RS], 'QA13-11: the slip\'s Cash taken / Cash back / Net cash = the screen\'s (shiftCashLines)').toEqual([lines.cash_taken_minor, -lines.cash_back_minor, lines.net_cash_minor]);
    }
    const doc = g.jobs(mark12).find((j) => j.kind_label === 'Shift report')!.doc;
    expect.soft(paperProblems('shift_report', doc), `QA13-11: Ali's shift report adds up on its own:\n${slip}`).toEqual([]);
  }
  // the card totals, typed per card method
  const x = await imran.query<{ report: { payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number }> } }>(request, 'x-report');
  for (const [mode_id, name] of [['card', 'Card · HBL'], ['card_meezan', 'Card · Meezan']] as const) {
    const m = x.report.payments_by_mode.find((p) => p.mode_name === name);
    await imran.ok(request, 'RecordCardSettlement', { mode_id, typed_total_minor: m === undefined ? 0 : m.in_minor - m.out_minor });
  }
  // R7-1: the hub refuses the close while any request is open; the phone's checklist lists it and offers no Close
  const early = await imran.command(request, 'CloseBusinessDay', {});
  const blocking = (early.body.error?.details?.['requests'] ?? []) as Array<{ alert_id: string; kind: string }>;
  void lateIds;
  expect.soft(blocking.map((r) => r.kind), 'R8-6: only requests a manager answers block the close (never Running late)').toEqual(['reopen_bill']);
  expect.soft(early.status, 'R7-1: an open request blocks the close').toBe(409);
  expect.soft(early.body.error?.details?.['reason'], 'R7-1: the reason names the open requests').toBe('requests_open');
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
    await expect.soft(phone.page.locator('main'), 'R7-1: the open reopen request is listed').toContainText(/T9[^\n]*Reopen|Reopen[^\n]*T9/, { timeout: 15_000 });
    await expect.soft(phone.page.locator('#dk-close-word'), 'R7-1: an open request blocks the close').toHaveCount(0);
    await expect.soft(phone.page.locator('main'), 'R8-6: one request waits (never the Running late notices)').toContainText(/1 waiting for a manager/i);
    await expect.soft(phone.page.locator('main'), 'R8-6: never a raw code on screen').not.toContainText(/\b[a-z]+_[a-z_]+\b/);
    await phone.page.evaluate(() => (window.location.hash = '#/reports'));
    await expect.soft(phone.page.locator('main'), 'Today so far: petty cash in').toContainText(/cash in[^\n]*Rs 1,500/i, { timeout: 15_000 });
    // ⚠️ 05 v1.0.62 QA9-3 (R9-3): the Money trail's sign-off row names the difference it signed (was the amount and "approved")
    await phone.page.evaluate(() => (window.location.hash = '#/trail'));
    await expect.soft(phone.page.locator('main'), 'R9-3: the sign-off row — Extra Rs 62 · the reason · the note').toContainText(new RegExp(`Extra Rs 62 · Don.t know · ${R8_3_NOTE}`), { timeout: 15_000 });
    // ⚠️ 05 v1.0.68 QA11-4 (R11-4): the after-close Not received row says After close and keeps the typed note
    await expect.soft(phone.page.locator('main'), 'R11-4: the Not received row — After close · the reason · the note').toContainText(`After close · Not in the account · ${R11_4_NOTE}`);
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
    // ⚠️ 05 v1.0.65 QA10-8 (R10-8): the two unpaid tokens block the close FROM THE START — "1 to fix", never an enabled
    // Close first — until they are carried to tomorrow
    const unbilledRow = phone2.page.locator('[data-check-row="unbilled"]');
    await expect(unbilledRow).toBeVisible({ timeout: 20_000 });
    // ⚠️ 05 v1.0.76 QA17-19: Imran ticks "Kitchen still working" first — the "1 to fix" is the unpaid tokens
    if (!QA17_FAIL_FIRST) await expect.soft(phone2.page.locator('[data-check-row="kitchen"]'), 'QA17-19: the kitchen still working is listed at the close').toBeVisible();
    await tickKitchen(phone2.page);
    await expect.soft(phone2.page.locator('main'), 'R10-8: "1 to fix" from the start').toContainText(/Close the day · 1 to fix/, { timeout: 10_000 });
    await expect.soft(phone2.page.locator('#dk-close-word'), 'R10-8: no Close zone while a token is unpaid').toHaveCount(0);
    const carryBtn = phone2.page.getByRole('button', { name: 'Carry to tomorrow' }).first();
    await expect(carryBtn).toBeVisible({ timeout: 15_000 });
    await carryBtn.click();
    const dlg = phone2.page.locator('.tk-dlg[role="dialog"]');
    await dlg.getByRole('button', { name: 'Customer will pay later' }).click();
    const carried = phone2.page.waitForResponse((r) => r.url().endsWith('/commands/carry-over-orders'));
    await dlg.locator('.tk-btn--primary').click();
    expect((await carried).status(), 'the tokens are carried to tomorrow').toBe(200);
    const word = phone2.page.locator('#dk-close-word');
    await expect(word).toBeVisible({ timeout: 20_000 });
    await word.fill('CLOSE');
    await phone2.page.locator('.dk-zone .tk-btn--danger').click();
    await expect(phone2.page.locator('.tk-empty b').first()).toBeVisible({ timeout: 20_000 });
    // 05 v1.0.97 B-2 (10 row B-2, A19): the day-close result reads GET /backup/status — the backup the close started (the
    // hub booted at step 17, so boot step 8 armed it) — and shows B-2's text for the hub's own state; "running" ends
    const backupLine = phone2.page.locator('[data-backup]');
    await expect.soft(backupLine, 'B-2: the day-close result shows the backup state').toBeVisible({ timeout: 20_000 });
    await expect.soft(backupLine, 'B-2: "Backup running" ends (the backup finishes; the screen reads it again)').not.toHaveAttribute('data-backup', 'running', { timeout: 60_000 });
    await backupService(g.hub.app).idle();
    const hubBackup = backupService(g.hub.app).status();
    const usbWords: Record<string, string> = { not_found: 'no USB stick found', disk_full: 'the USB stick is full', read_only: 'the USB stick cannot be written to', hash_mismatch: 'the copy did not check out', local_failed: 'the copy on this PC failed', never: 'no backup on the USB stick yet' };
    const b2 = {
      running: 'Backup running — do not switch off the PC',
      done: 'Backup done: you may switch off',
      local_only: `Backup saved on this PC. USB failed: ${usbWords[hubBackup.reason ?? ''] ?? hubBackup.reason}. You may switch off and tell the manager`,
      failed: 'Backup failed: do not switch off, call support',
    }[hubBackup.state];
    await expect.soft(backupLine, `B-2: the screen's state is the hub's (${JSON.stringify(hubBackup)})`).toHaveAttribute('data-backup', hubBackup.state, { timeout: 10_000 });
    await expect.soft(backupLine, 'B-2: in B-2\'s words').toHaveText(b2);
    // A19 (1): the run the close started tried the PC copy (a local BackupCompleted / BackupFailed after BusinessDayClosed)
    const closedSeq = g.hub.deps.db.prepare(`SELECT MAX(seq) FROM events WHERE event_type = 'BusinessDayClosed'`).pluck().get() as number;
    const runs = g.hub.deps.db.prepare(`SELECT event_type FROM events WHERE seq > ? AND event_type IN ('BackupCompleted', 'BackupFailed') AND json_extract(payload, '$.destination') = 'local'`).pluck().all(closedSeq);
    expect.soft(runs.length, 'A19 (1): a backup right after the close').toBeGreaterThan(0);
  } finally {
    await phone2.context.close();
  }
  await expect.poll(() => g.jobs(mark).some((j) => /Day report/.test(j.kind_label ?? ''))).toBe(true);
  const report = g.jobs(mark).find((j) => /Day report/.test(j.kind_label ?? ''))!.text;
  const sec = (title: string) => report.slice(report.indexOf(title));
  // ⚠️ 05 v1.0.63 SC-1 (R9-18): the day report SUMS the stored, charged figures — its service charge = Σ the day's receipts'
  // service-charge lines (each whole rupees, as printed), its rounding = Σ their rounding lines; nothing recomputes the 5 %
  const stored = g.hub.deps.db.prepare(`SELECT invoice_ref AS ref, service_charge_minor AS sc, rounding_minor AS r FROM invoices WHERE series = 'sale'`).all() as Array<{ ref: string; sc: number; r: number }>;
  expect.soft(stored.filter((x) => x.sc % RS !== 0).map((x) => x.ref), 'SC-1: every receipt\'s service charge is whole rupees').toEqual([]);
  expect.soft(paperLine(report, /Service charge/), `R9-18: DR-0001 service charge = Σ the receipts (${stored.length} invoices):\n${report}`).toBe(stored.reduce((a, x) => a + x.sc, 0));
  // the day report prints every line in whole rupees (R5-17): the SUM of the stored rounding lines, shown whole
  const sumR = stored.reduce((a, x) => a + x.r, 0);
  expect.soft(paperLine(report, /Rounding/), `R9-18: DR-0001 rounding = Σ the receipts' rounding lines (${sumR}), printed whole`).toBe(Math.sign(sumR) * Math.round(Math.abs(sumR) / RS) * RS);
  const signoffs = sec('DIFFERENCE SIGN-OFFS').slice(0, sec('DIFFERENCE SIGN-OFFS').indexOf('PENDING SIGN-OFFS'));
  // ⚠️ 05 v1.0.62 QA9-3 (R9-3): the sign-off says Extra and the counter's reason (the note's text stays off the Z, H3-5)
  expect.soft(signoffs, 'DIFFERENCE SIGN-OFFS lists Sana\'s extra Rs 62').toMatch(/Sana Extra\s+\+62/);
  expect.soft(signoffs, 'R9-3: the reason and who signed it').toMatch(/Don't know - approved Imran/);
  expect.soft(signoffs, 'R7-1: the After close line names the manager who marked it').toMatch(new RegExp(`After close Sana Easypaisa marked by Imran\\s+-${(lateWallet!.minor / RS).toLocaleString('en-PK')}`));
  // ⚠️ 05 v1.0.68 QA11-5 (R11-5): the wallet not received says who MARKED it — never "asked …, approved …"
  expect.soft(report, 'R11-5: DR-0001 Wallet not received … marked by Imran').toMatch(/Wallet not received \(\d+\) marked by Imran\s/);
  expect.soft(report, "R11-5: never \"asked …, approved …\" on the not received line").not.toMatch(/Wallet not received[^\n]*(asked|approved)/);
  expect.soft(sec('PETTY'), 'petty cash in').toMatch(/in\s+1,500/i);
  // the drawers: the ledger to the rupee (expected = what the ledger handed over, cash only)
  const shifts = sec('SHIFTS');
  // ⚠️ 05 v1.0.62 QA9-20 (R9-20): each shift's name with its times ("Sana 9:00 AM-6:15 PM")
  expect.soft(shifts, 'Sana: expected and counted as the ledger').toMatch(new RegExp(`${shiftWho('Sana')}\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${(sanaExpected / RS).toLocaleString('en-PK')}\\s+Counted\\s+${((sanaExpected + 62 * RS) / RS).toLocaleString('en-PK')}\\s+Difference\\s+\\+62`));
  // ⚠️ 05 v1.0.65 QA10-7: DR-0001 lists the two tokens unpaid at ITS close
  for (const c of [carry.a!, carry.b!]) expect.soft(report, `R10-7: DR-0001 lists Token ${c.token} carried over`).toMatch(new RegExp(`(#|Token )${c.token} carried over`));
  // ⚠️ 05 v1.0.68 QA11-6 (R11-6): Carried forward = the count and the money of those bills (never 0 when bills were carried)
  const carriedMoney = await carriedDue(request, [carry.a!, carry.b!]);
  carry.forwardMinor = carriedMoney;
  expect.soft(paperLine(report, /Carried forward \(2 bills\)/), `R11-6: DR-0001 Carried forward (2 bills) = their money:\n${report}`).toBe(carriedMoney);
  // ⚠️ NIT (QA11): the carried list names a token "Token N", never "#N"
  for (const c of [carry.a!, carry.b!]) expect.soft(report, `NIT: never "#${c.token}" in the carried list`).not.toMatch(new RegExp(`#${c.token} carried over`));
  expect.soft(shifts, 'Ali: expected = counted = the ledger').toMatch(new RegExp(`${shiftWho('Ali')}\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${(ledger.drawer.ali / RS).toLocaleString('en-PK')}\\s+Counted\\s+${(ledger.drawer.ali / RS).toLocaleString('en-PK')}\\s+Difference\\s+0`));
});

// ------------------------------------------------------------------------------------------------ day 2

test('[05 v1.0.59 golden day 11 · DAY 2 · R7-8, R7-3, R6-9 · QA10 R10-6, R10-7, R10-3] the next day, all through the screens (Day 1 carried Token CA and CB unpaid and Ali\'s Bank / Raast payment still to verify: the desk lists the tokens "From yesterday", Token CA is paid; the day close lists "To verify · from <day 1>" and is never green on it; DR-0002 carries Token CB only and lists the payment to verify): Imran starts the day on Counter 2 → Sana opens her shift with Rs 5,000 on Counter 1 — no Day-1 tokens in Ready / hand over, no Day-1 alerts or toasts → T3 paid in cash, Token 21 by card → Sana closes Rs 10 SHORT (a reason first; Imran signs off on his phone: Short · Rs 10 · the reason) → Imran closes the day on his phone: the card totals start EMPTY → DR-0002 to the rupee', async ({ request, browser }) => {
  test.fail(FAIL_FIRST, 'R11-8, R11-6: fails on the base (fail first, QA11 process)');
  // (QA16-9: this day's DR-0002 adds up on the base too — the Rs 1 case fails first in domain paper-check.test.ts; here it is a guard)
  minutes(60);
  // the carried tokens are Day 2's business ("From yesterday"), never in Ready / hand over
  const day1Tokens = [...ledger.bills.values()].filter((b) => 'order_id' in b.ref && (b as { token?: number | null }).token != null).map((b) => (b as unknown as { token: number }).token);
  const carriedTokens = [carry.a!.token!, carry.b!.token!];
  // ⚠️ 05 v1.0.68 QA11-8 (R11-8): BETWEEN the days (Day 1 closed, Day 2 not started) Imran's phone manager tools never
  // say "Bills didn't load"
  const between = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(between.page, imran);
    for (const hash of ['#/manager', '#/day-close', '#/reports', '#/days', '#/to-verify', '#/trail']) {
      await between.page.evaluate((h) => (window.location.hash = h), hash);
      await between.page.waitForTimeout(1_500);
      await expect.soft(between.page.locator('body'), `R11-8: never "Bills didn't load" between days (${hash})`).not.toContainText(/didn.t load/);
    }
  } finally {
    await between.context.close();
  }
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
  const day2 = { cash: 0, card: 0, wallet: 0 };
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
    // ⚠️ 05 v1.0.65 QA10-6 (R10-6): the desk lists Day 1's unpaid tokens apart — "From yesterday" — and its bills load
    await toDesk(page);
    const yesterday = page.locator('[data-from-yesterday]');
    // ⚠️ 05 v1.0.72 QA14-21: the golden Day 2 has Day 1's date — the group names Day 1's report ("From DR-0001"), never
    // "From yesterday" on the same date (was: 'From yesterday')
    await expect.soft(yesterday, 'R10-6 / QA14-21: Day 1\'s tokens apart, named by DR-0001 (same date)').toContainText('From DR-0001', { timeout: 15_000 });
    for (const tok of carriedTokens) await expect.soft(yesterday, `R10-6: Token ${tok} is under From yesterday`).toContainText(new RegExp(`\\b${tok}\\b`));
    await expect.soft(page.locator('body'), 'R10-6: never "Bills didn\'t load"').not.toContainText(/Bills didn.t load/);
    // Token CA is paid today, in cash, on the desk
    // ⚠️ 05 v1.0.114 TR-1 (QA P9-57): Day 2 has Day 1's date, so a carried token says its date beside its number (was: '43')
    await openOnDesk(page, `${carry.a!.token} · 21 Oct`);
    await page.keyboard.press('/');
    await expect(page.locator('.dk-method.is-sel[data-method="cash"]')).toBeVisible();
    await page.locator('.tk-notes button').first().click(); // Exact
    await page.keyboard.press('Enter');
    await expect(page.locator('.dk-done__hero')).toBeVisible({ timeout: 15_000 });
    day2.cash += priced(itemsOf(carry.a!.lines), 500, 'cash').total;
    ledger.drawer.sana += priced(itemsOf(carry.a!.lines), 500, 'cash').total;
    await page.keyboard.press('Escape');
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
    const t3cash = priced(itemsOf(t3.lines), 500, 'cash').total;
    day2.cash += t3cash;
    ledger.drawer.sana += t3cash;
    await expect.soft(page.locator('.dk-done__hero')).toContainText(`Paid · ${rs(t3cash)}`);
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
    // ⚠️ 05 v1.0.74 QA16-9 (MAJOR): DR-0002's case — a day whose payments mix cash, card, a wallet and a carried bill
    // (Token CA): Token 22 by Easypaisa (Sana), verified by Imran; the paper guard reads DR-0002 exactly (below, step 37)
    const tok22 = await key(request, 'Token 22 (day 2, wallet)', [['Kheer', 1], ['Chicken Tikka', 1]], 500, { name: 'Wallet customer' });
    day2.wallet = await take(request, sana, tok22, 'easypaisa');
    await closeSplit(request, sana, tok22);
    ledger.invoices.push({ bill: 'Token 22 (day 2, wallet)', by: 'sana', minor: day2.wallet, at: now(), mode: 'easypaisa' });
    await imran.signIn(request);
    await imran.ok(request, 'VerifyPayment', { payment_id: (await billOf(request, tok22)).splits[0]!.payments[0]!.payment_id, outcome: 'verified' });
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
    const vc = await phoneCard(phone.page, variance!);
    // the reason comes from the card's own facts read (variance-reason), after the card itself: wait for it
    await expect.poll(() => cardText(vc), { message: 'the difference card: the reason', timeout: 10_000 }).toContain('Wrong change given');
    const v = await cardText(vc);
    expect.soft(v, 'the difference card: Short').toMatch(/Short/);
    expect.soft(v, 'the difference card: the amount').toContain(rs(10 * RS));
    // ⚠️ 05 v1.0.65 QA10-3 (R10-3): Short + amount + reason on the phone's inbox and Manager home too
    await phoneEverywhere(phone.page, variance!, [/Short Rs 10/, 'Wrong change given'], 'R10-3 (day 2)');
    await phoneAnswer(phone.page, variance!, true);
    await expect(phone.page.locator(`[data-alert-id="${variance}"]`)).toHaveCount(0, { timeout: 10_000 });
    await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
    // ⚠️ 05 v1.0.65 QA10-6 (R10-6): Day 1's Bank / Raast payment is still to verify — listed "To verify · from <day>", and the
    // wallet row is not green while it is open
    const verifyRow = phone.page.locator('[data-check-row="verify"]');
    await expect(verifyRow).toBeVisible({ timeout: 20_000 });
    await expect.soft(verifyRow, 'R10-6: the wallet row is not green while Day 1\'s payment is open').not.toHaveClass(/dk-check--ok/);
    await expect.soft(phone.page.locator('[data-verify-from]').first(), 'R10-6: "To verify · from <day>" · Bank / Raast · Ali').toContainText(/To verify · from .*Bank \/ Raast · Ali/, { timeout: 10_000 });
    await expect.soft(phone.page.locator('[data-verify-from]').first(), 'R10-6: its amount').toContainText(rs(carry.walletMinor));
    // ⚠️ 05 v1.0.68 QA11-8 (R11-8): the day it comes from — the DR number when both days share a date
    await expect.soft(phone.page.locator('[data-verify-from]').first(), 'R11-8: "from DR-0001" (or the day)').toContainText(`from ${day1From()}`);
    await expect.soft(phone.page.locator('main'), 'R10-6: never "Bills didn\'t load"').not.toContainText(/Bills didn.t load/);
    // Token CB is still unpaid: carried again
    const carryBtn = phone.page.getByRole('button', { name: 'Carry to tomorrow' }).first();
    await expect(carryBtn).toBeVisible({ timeout: 15_000 });
    await carryBtn.click();
    const dlg = phone.page.locator('.tk-dlg[role="dialog"]');
    await dlg.getByRole('button', { name: 'Customer will pay later' }).click();
    const carried = phone.page.waitForResponse((r) => r.url().endsWith('/commands/carry-over-orders'));
    await dlg.locator('.tk-btn--primary').click();
    expect((await carried).status(), 'Token CB is carried again').toBe(200);
    const hbl = phone.page.locator('[data-card-method="card"]');
    await expect(hbl).toBeVisible({ timeout: 20_000 });
    await expect.soft(hbl.locator('input'), 'R7-8: Day 2 starts with no card total typed').toHaveValue('');
    await expect.soft(phone.page.locator('main'), 'R7-8: never "All card totals entered" before typing').not.toContainText('All card totals entered');
    await expect.soft(hbl, 'R7-8: the POS total is Day 2\'s card money only').toContainText(rs(day2.card));
    await hbl.locator('input').fill(String(day2.card / RS));
    await hbl.locator('input').press('Enter');
    const meezan = phone.page.locator('[data-card-method="card_meezan"]');
    if ((await meezan.count()) > 0) {
      // ⚠️ 05 v1.0.72 QA14-28: Meezan's POS total today is Rs 0 — pre-filled 0 (Save records it), never Day 1's figure (was: '')
      await expect.soft(meezan.locator('input'), 'R7-8 / QA14-28: Meezan (POS Rs 0) starts at 0, never Day 1\'s total').toHaveValue('0');
      await meezan.locator('input').fill('0');
      await meezan.locator('input').press('Enter');
    }
    await tickKitchen(phone.page); // ⚠️ 05 v1.0.76 QA17-19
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
  expect.soft(report, `DR-0002 sales = Rs ${n(day2.cash)} cash + Rs ${n(day2.card)} card + Rs ${n(day2.wallet)} wallet`).toMatch(new RegExp(`SALES[\\s\\S]*?\\nTotal\\s+${n(day2.cash + day2.card + day2.wallet)}\\b`));
  // ⚠️ 05 v1.0.74 QA16-9: DR-0002 (cash + card + wallet + a carried bill) adds up from its printed lines, exactly
  const dr2 = g.jobs(mark).find((j) => /Day report/.test(j.kind_label ?? ''))!;
  expect.soft(paperProblems('day_report', dr2.doc), `QA16-9: DR-0002's lines add up to its Total:\n${report}`).toEqual([]);
  const shifts = report.slice(report.indexOf('SHIFTS'));
  expect.soft(shifts, 'Sana: Rs 10 short against the ledger').toMatch(new RegExp(`${shiftWho('Sana')}\\s+Opening cash\\s+5,000\\s+Expected cash\\s+${n(ledger.drawer.sana)}\\s+Counted\\s+${n(ledger.drawer.sana - 10 * RS)}\\s+Difference\\s+-10`));
  expect.soft(shifts, 'Day 2 lists Sana only (no Day-1 shift)').not.toMatch(/^Ali\b/m);
  for (const tok of day1Tokens.filter((x) => !carriedTokens.includes(x))) expect.soft(report, `no Day-1 token ${tok} in DR-0002`).not.toMatch(new RegExp(`#${tok}\\b`));
  // ⚠️ 05 v1.0.65 QA10-7 (R10-7): DR-0002's carried list = the bills unpaid at DAY 2's close — Token CB, never Token CA (paid today)
  expect.soft(report, `R10-7: DR-0002 lists Token ${carry.b!.token} (still unpaid)`).toMatch(new RegExp(`(#|Token )${carry.b!.token} carried`));
  expect.soft(report, `R10-7: DR-0002 never lists Token ${carry.a!.token} (paid on Day 2)`).not.toMatch(new RegExp(`(#|Token )${carry.a!.token} carried`));
  // ⚠️ 05 v1.0.65 QA10-6 (R10-6): Day 1's wallet payment still to verify is on DR-0002 ("To verify … from <day 1>")
  // ⚠️ 05 v1.0.68 QA11-6 (R11-6): DR-0002 brings forward DR-0001's two bills (their money) and carries Token CB out
  expect.soft(paperLine(report, /Brought forward \(2 bills\)/), `R11-6: DR-0002 Brought forward (2 bills) = DR-0001's carried money:\n${report}`).toBe(carry.forwardMinor);
  expect.soft(paperLine(report, /Carried forward \(1 bill\)/), 'R11-6: DR-0002 Carried forward (1 bill) = Token CB\'s money').toBe(await carriedDue(request, [carry.b!]));
  expect.soft(report, 'R10-6: DR-0002 lists Day 1\'s Bank / Raast still to verify').toMatch(new RegExp(`To verify Bank / Raast Ali from ${day1From()}\\s+${(carry.walletMinor / RS).toLocaleString('en-PK')}`));
});

// ⚠️ 05 v1.0.72 QA14-10 (MAJOR; lead Q2): QA marked a wallet payment Not received on the phone at 06:10, between the days;
// it was never recorded (the POST never reached the hub: NET's request layer). The hub takes a mark between days; the
// next day's Money trail starts at the previous close (it shows there) and its day report names who marked it.
const QA14_10_NOTE = 'Bank says no such transfer';
test('[05 v1.0.72 golden day 39 · QA14-10 MAJOR] between Day 2 and Day 3 (no day open) Imran marks Day 1\'s Bank / Raast payment (still to verify) Not received on his phone, with a reason and a note → the hub takes it (200)', async ({ browser }) => {
  minutes(10); // some time after DR-0002 (QA marked at 06:10)
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/to-verify'));
    const row = phone.page.locator('.ph-card', { hasText: `Token ${carry.wallet!.token}` });
    await expect(row, 'QA14-10: Day 1\'s Raast payment is still to verify between the days').toBeVisible({ timeout: 15_000 });
    await row.getByRole('button', { name: 'Not received' }).click();
    const nr = phone.page.locator('[data-not-received]');
    await expect(nr).toBeVisible();
    await nr.getByRole('button', { name: 'Not in the account' }).click();
    await nr.locator('#dk-nr-note').fill(QA14_10_NOTE);
    const marked = phone.page.waitForResponse((r) => r.url().endsWith('/commands/verify-payment'), { timeout: 20_000 });
    await nr.locator('.tk-btn--danger').click();
    expect((await marked).status(), 'QA14-10: the hub takes a mark made between the days').toBe(200);
    await expect(nr).toHaveCount(0, { timeout: 10_000 });
  } finally {
    await phone.context.close();
  }
});

test('[05 v1.0.74 golden day 40b · QA16-1 MAJOR] Closed days on Imran\'s phone (DR-0001 and DR-0002 closed): the tapped row opens ITS report — DR-0001 tapped → DR-0001, DR-0002 tapped → DR-0002 (by the DR number, never by the date)', async ({ browser }) => {
  test.fail(QA16_FAIL_FIRST, 'QA16-1: fails on the base (fail first, QA16 process)');
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/days'));
    for (const no of [1, 2]) {
      const dr = `DR-${String(no).padStart(4, '0')}`;
      const row = phone.page.locator('tr', { hasText: dr }).first();
      await expect(row, `${dr} is listed`).toBeVisible({ timeout: 15_000 });
      await row.click();
      await expect.soft(phone.page.locator(`[data-day-report-no="${no}"]`), `QA16-1: ${dr} tapped → ${dr}'s report`).toBeVisible({ timeout: 10_000 });
      await expect.soft(phone.page.locator('[data-day-report-no]'), `QA16-1: one report, ${dr}'s`).toHaveCount(1);
    }
  } finally {
    await phone.context.close();
  }
});

test('[05 v1.0.67 golden day 31 · DAY 3 · SM-2 (system map B1.2), SM-7 (B7.5)] Sana has a Naan in the takeaway cart on Counter 1 while the day is not started; Imran starts Day 3 on Counter 2 → Counter 1 drops "The day hasn\'t started" LIVE (no reload) and can Send; T2 (dine-in) is still unpaid at the close → the phone\'s day close offers "Carry to tomorrow" for it (with Token CB) → DR-0003 lists T2 carried; QA15-7 DR-0003 on screen names who marked the wallet money', async ({ request, browser }) => {
  minutes(60);
  const c1 = await deviceScreen(browser, g.counter1);
  try {
    const page = c1.page;
    await signInScreen(page, sana);
    await page.evaluate(() => (window.location.hash = '#/takeaway'));
    await expect(page.locator('.osc--tk, .order--tk-phone')).toBeVisible({ timeout: 15_000 });
    const naan = page.locator('.mi[aria-label="Naan"]').first();
    if (!(await naan.isVisible().catch(() => false))) await page.getByRole('button', { name: /^Tandoor\b/ }).first().click();
    await naan.click();
    await expect(page.locator('body'), 'Day 3 is not started yet').toContainText("The day hasn't started", { timeout: 15_000 });
    // Imran starts the day on Counter 2 (Counter 1 stays open, untouched)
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
    await expect.soft(page.locator('body'), 'SM-2: the open counter hears "Day started" live').not.toContainText("The day hasn't started", { timeout: 10_000 });
    await expect.soft(page.locator('body'), 'SM-2: no "Your order is kept" left once the day started').not.toContainText('Your order is kept', { timeout: 5_000 });
  } finally {
    await c1.context.close();
  }
  // ⚠️ 05 v1.0.72 QA14-10 (lead Q2): the mark made between the days is on Day 3's Money trail (it starts at the previous
  // day's close): "After close · reason · note"; the Money trail badge = its list; Day 3's X names who marked it
  const ph = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(ph.page, imran);
    await ph.page.evaluate(() => (window.location.hash = '#/trail'));
    await expect.soft(ph.page.locator('main'), 'QA14-10: the between-days mark on the next day\'s Money trail').toContainText(`After close · Not in the account · ${QA14_10_NOTE}`, { timeout: 15_000 });
    const rows = await ph.page.locator('.dk-tbl tbody tr').count();
    await ph.page.evaluate(() => (window.location.hash = '#/manager'));
    await expect.soft(ph.page.locator('button.dk-tool', { hasText: 'Money trail' }).locator('.tk-chip'), 'QA14-10: the Money trail badge = its list').toHaveText(String(rows), { timeout: 15_000 });
  } finally {
    await ph.context.close();
  }
  await owais.signIn(request);
  await imran.signIn(request);
  const x3 = await imran.query<{ report: { not_received?: { count: number; amount_minor: number } } }>(request, 'x-report');
  expect.soft(x3.report.not_received, 'QA14-10: Day 3\'s X carries the mark').toMatchObject({ count: 1, amount_minor: carry.walletMinor });
  // ⚠️ 02a v1.1.18 DN-49: its food was never marked served — the manager says "Clean anyway" (unserved_ok)
  await imran.ok(request, 'CleanTable', { table_id: tableId('T2'), seating_id: (ledger.bills.get('T2')!.ref as { seating_id: string }).seating_id, unserved_ok: true });
  await dineIn(request, 'T2 (day 3)', ['T2'], [['Daal Mash', 1], ['Naan', 2]], 500);
  const mark = g.mark();
  await imran.signIn(request);
  const phone = await deviceScreen(browser, g.imranPhone, { width: 390, height: 844 });
  try {
    await signInScreen(phone.page, imran);
    await phone.page.evaluate(() => (window.location.hash = '#/day-close'));
    const unbilledRow = phone.page.locator('[data-check-row="unbilled"]');
    await expect(unbilledRow).toBeVisible({ timeout: 20_000 });
    await expect.soft(phone.page.locator('main'), 'SM-7: the unpaid dine-in table is listed').toContainText('T2', { timeout: 10_000 });
    const carryBtn = phone.page.getByRole('button', { name: 'Carry to tomorrow' }).first();
    await expect(carryBtn, 'SM-7: "Carry to tomorrow" for a dine-in bill too').toBeVisible({ timeout: 15_000 });
    await carryBtn.click();
    const dlg = phone.page.locator('.tk-dlg[role="dialog"]');
    await dlg.getByRole('button', { name: 'Customer will pay later' }).click();
    const carried = phone.page.waitForResponse((r) => r.url().endsWith('/commands/carry-over-orders'));
    await dlg.locator('.tk-btn--primary').click();
    expect((await carried).status(), 'SM-7: T2 and Token CB are carried').toBe(200);
    for (const id of ['card', 'card_meezan']) {
      const row = phone.page.locator(`[data-card-method="${id}"]`);
      if ((await row.count()) === 0) continue;
      await row.locator('input').fill('0');
      await row.locator('input').press('Enter');
    }
    await tickKitchen(phone.page); // ⚠️ 05 v1.0.76 QA17-19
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
  expect.soft(report, 'Day 3 is DR-0003').toContain('DAY REPORT DR-0003');
  expect.soft(report, `SM-7: DR-0003 lists T2 carried:\n${report}`).toMatch(/T2[^\n]*carried/);
  expect.soft(report, `SM-7: DR-0003 lists Token ${carry.b!.token} carried`).toMatch(new RegExp(`(#|Token )${carry.b!.token} carried`));
  // ⚠️ 05 v1.0.72 QA14-10: the day after the mark names it and who marked it
  expect.soft(report, `QA14-10: DR-0003 — Wallet not received (1) marked by Imran:\n${report}`).toMatch(/Wallet not received \(1\) marked by Imran/);
  // ⚠️ 05 v1.0.73 QA15-7 (MAJOR): the day report on the SCREEN (the Z list) names the marker too — never "marked by —"
  await imran.signIn(request);
  const zl = await imran.query<{ reports: Array<{ z_no: number; report: { not_received?: { marked_by?: string[] } }; staff_names: Record<string, string> }> }>(request, 'z-reports');
  const dr3 = zl.reports.find((r) => r.z_no === 3);
  expect.soft((dr3?.report.not_received?.marked_by ?? []).map((id) => dr3!.staff_names[id] ?? '—'), 'QA15-7: DR-0003 on screen — Wallet not received · marked by Imran').toEqual(['Imran']);
});

// ⚠️ 05 v1.0.71 QA13-11 (lead, required): THE PAPER GUARD over the golden days — every money document the hub printed
// (receipts, check bills, credit notes, shift reports, Today so far, day reports, all three days) adds up to its own totals
test('[05 v1.0.71 golden day 37 · QA13-11 GUARD] every printed money document of the golden days adds up to its own totals', async () => {
  const papers = g.jobs(0).flatMap((j) => {
    const kind = paperKindOf(j.kind_label, j.doc);
    return kind === null ? [] : [{ kind, label: j.kind_label, text: j.text, problems: paperProblems(kind, j.doc) }];
  });
  expect(papers.length, 'the golden days printed money papers').toBeGreaterThan(20);
  for (const k of ['receipt', 'check_bill', 'credit_note', 'shift_report', 'day_report'] as const) expect.soft(papers.some((x) => x.kind === k), `the guard read a ${k}`).toBe(true);
  const bad = papers.filter((x) => x.problems.length > 0);
  expect(bad.map((x) => `${x.label}: ${x.problems.map((p) => p.rule).join('; ')}\n${x.text}`), 'QA13-11 GUARD: every paper adds up').toEqual([]);
});
