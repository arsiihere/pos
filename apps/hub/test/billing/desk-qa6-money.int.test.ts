// ⚠️ 05 v1.0.57 DESK QA round 6 money lane (lead triage docs/reviews/05-desk-qa6.md, binding): the hub rows of the
// findings, each replayed through the hub's real commands and folds (the golden day e2e plays the whole day).
//   P1 (R6-1 BLOCKER) a bill keeps the service charge and the tax rates it was OPENED with (its first order's config)
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import type { BillView } from '../../src/billing/queries/bill';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { configPoller } from '../../src/sync/config-poller';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import type { StubConfigCloud } from '../helpers/stub-config-cloud';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, post, signInOn, STAFF, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  resetPricingCache();
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

/** The QA kit (qa-local RUSH): Cash 16 %, Card 5 %; Rs 1 nearest on cash; the service charge ON at `sc_bp`. */
function billingDoc(sc_bp: number, cash_bp = 1_600): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card · HBL', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: cash_bp }, card],
    service_charge_on: true,
    service_charge_scope: 'every_bill', // ⚠️ 05 v1.0.67 SM-1: these amounts are "Every bill" (set explicitly)
    service_charge_bp: sc_bp,
    service_charge_tax_profile_id: 'tc-food',
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'cash' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

function menu(): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })),
    billing: billingDoc(500),
    day_min_gap_hours: 0,
  };
}

/** a config apply as the cloud's next snapshot (the poller: BranchConfigApplied + the stored snapshot) */
async function apply(change: (cur: BranchConfig) => Partial<BranchConfig>): Promise<void> {
  const cloud = hub.deps.configClient as StubConfigCloud;
  const provisioned = hub.deps.config.provisioned!;
  provisioned.confirmed_at = hub.clock.branchNow();
  const cur = branchConfig()!;
  cloud.respondWithSnapshot({ ...cur, config_version: cur.config_version + 1, ...change(cur) } as unknown as Record<string, unknown>);
  const r = await configPoller(hub.app).pollOnce();
  expect(r.outcome).toBe('applied');
  cloud.next = { kind: 'offline' };
  hub.clock.advance(1_000);
}

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
  await apply(() => ({})); // the day's config, applied as the cloud does
  const counter = drawerDevice(hub, 'Counter 1');
  cashier = signInOn(hub, STAFF.cashier, counter);
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true }));
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function view(order_id: string): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}
async function openBillsDue(order_id: string): Promise<number> {
  const res = await hub.app.inject({ method: 'GET', url: '/queries/open-bills', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  const rows = (res.json() as { data: { bills: Array<{ order_id: string | null; due_minor: number }> } }).data.bills;
  return rows.find((r) => r.order_id === order_id)!.due_minor;
}
const cashDue = (v: BillView) => v.totals_by_mode.find((t) => t.mode_id === 'cash')!.total_minor!;
const takeaway = (prefix: string) => appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${prefix}_N`, item_id: FX.naan, quantity: 10 }] }).order_id;

describe('[05 v1.0.57 P1 R6-1 BLOCKER] a bill keeps the service charge and the tax rates it was opened with', () => {
  it('QA: the service charge 5 % → 10 % with bills open — a bill not yet opened at the hub (LEB 118) and one opened (T12) keep 5 %; a bill opened after it takes 10 %; back to 5 %, that one keeps 10 % (Token 11)', async () => {
    await start();
    const leb = takeaway('LEB');
    const t12 = takeaway('T12');
    ok(await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { order_id: t12 } })); // opened at the hub
    const leb5 = cashDue(await view(leb));
    const t12at5 = cashDue(await view(t12));
    expect((await view(leb)).service_charge.rate_bp).toBe(500);

    await apply((cur) => ({ billing: { ...cur.billing!, service_charge_bp: 1_000 } }));
    expect(cashDue(await view(leb)), 'LEB 118 (projected) keeps its 5 %').toBe(leb5);
    expect((await view(leb)).service_charge.rate_bp).toBe(500);
    expect(await openBillsDue(leb), 'the desk rail too').toBe(leb5);
    expect(cashDue(await view(t12)), 'T12 keeps its 5 %').toBe(t12at5);
    const tok11 = takeaway('TOK11');
    const tok11at10 = cashDue(await view(tok11));
    expect((await view(tok11)).service_charge.rate_bp).toBe(1_000);
    expect(tok11at10).toBeGreaterThan(leb5);

    await apply((cur) => ({ billing: { ...cur.billing!, service_charge_bp: 500 } }));
    expect(cashDue(await view(tok11)), 'Token 11 keeps its 10 %').toBe(tok11at10);
    expect(await openBillsDue(tok11)).toBe(tok11at10);
    // opening LEB 118 at the hub now (a payment) keeps its 5 %: the service charge it opens with is the first order's
    const paid = ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id: leb }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: leb5, expected_due_minor: leb5, tendered_minor: leb5 }));
    expect(paid.events.find((e) => e.event_type === 'ChargeApplied')?.payload).toMatchObject({ rate_bp: 500 });
  });

  it('a tax rate change (cash 16 % → 15 %) touches only bills opened after it; the payment on an older bill records its own 16 %', async () => {
    await start();
    const before = takeaway('OLD');
    const due = cashDue(await view(before));
    await apply((cur) => ({ billing: { ...cur.billing!, payment_modes: cur.billing!.payment_modes.map((m) => (m.mode_id === 'cash' ? { ...m, tax_rate_bp: 1_500 } : m)) } }));
    expect(cashDue(await view(before))).toBe(due);
    const after = takeaway('NEW');
    expect(cashDue(await view(after))).toBeLessThan(due);
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id: before }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due }));
    expect(hub.deps.db.prepare(`SELECT tax_rate_bp FROM bill_payments WHERE removed_at IS NULL`).pluck().get()).toBe(1_600);
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id: before }, split_no: 1, expected_total_minor: due }));
    expect(closed.events.find((e) => e.event_type === 'InvoiceIssued')?.payload).toMatchObject({ total_minor: due });
  });
});

describe('[05 v1.0.57 P2 R6-3] the Paid list is built from invoices: each its payers, their own amounts, its paid time', () => {
  it('QA QAS000026: the manager takes Rs 500 of a takeaway, the cashier the rest and closes → the invoice\'s payers are both, each at their own amount; paid_at = the invoice\'s time; "mine" per payer', async () => {
    await start();
    const counter2 = drawerDevice(hub, 'Counter 2');
    const manager = signInOn(hub, STAFF.manager, counter2);
    ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
    const order_id = takeaway('TOK9');
    const due = cashDue(await view(order_id));
    ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 10_000, expected_due_minor: due, tendered_minor: 10_000 }));
    const bill_id = (await view(order_id)).bill_id!;
    ok(await post(hub, manager, 'stop-paying', 'StopPaying', { bill_id }));
    hub.clock.advance(60_000);
    const rest = due - 10_000;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: rest, expected_due_minor: rest, tendered_minor: rest }));
    hub.clock.advance(60_000);
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due }));
    const issued = closed.events.find((e) => e.event_type === 'InvoiceIssued')!;
    const res = await hub.app.inject({ method: 'GET', url: '/queries/bills-today?state=paid&shift=mine', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    const inv = (res.json() as { data: { bills: Array<{ invoices: Array<{ paid_at: number; paid_by_name: string; payers: Array<{ staff_id: string; amount_minor: number; mine: boolean }> }> }> } }).data.bills[0]!.invoices[0]!;
    expect(inv.payers).toEqual([
      { staff_id: STAFF.manager, name: 'Manager', amount_minor: 10_000, mine: false },
      { staff_id: STAFF.cashier, name: 'Cashier', amount_minor: rest, mine: true },
    ]);
    expect(inv.paid_by_name).toBe('Manager · Cashier');
    expect(inv.paid_at).toBe(hub.deps.db.prepare("SELECT issued_at FROM invoices WHERE invoice_id = ?").pluck().get((issued.payload as { invoice_id: string }).invoice_id));
  });
});

describe('[05 v1.0.57 P9 R6-11] discount-preview: the real new total, the asked discount REPLACING the bill\'s', () => {
  it('QA Family 2: Rs 100 approved, then 10 % asked → the preview = the bill\'s cash total with 10 % alone (never minus both); it names what it replaces', async () => {
    await start();
    const order_id = takeaway('FAM2');
    const full = cashDue(await view(order_id));
    const get = async (q: string) => {
      const res = await hub.app.inject({ method: 'GET', url: `/queries/discount-preview?order_id=${order_id}&${q}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as { data: { total_minor: number; discount_minor: number; replaces: unknown } }).data;
    };
    const tenPct = await get('kind=percent&value=1000');
    expect(tenPct.replaces).toBeNull();
    expect(tenPct.total_minor).toBeLessThan(full);
    // a Rs 100 discount, approved (the manager applies it directly)
    const manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    ok(await post(hub, manager, 'apply-discount', 'ApplyDiscount', { bill_ref: { order_id }, kind: 'amount', value: 10_000, reason_code: 'regular_customer' }));
    const withHundred = cashDue(await view(order_id));
    expect(withHundred).toBeLessThan(full);
    const again = await get('kind=percent&value=1000');
    expect(again.total_minor, 'the 10 % replaces the Rs 100: the same total as 10 % on the bill alone').toBe(tenPct.total_minor);
    expect(again.replaces).toEqual({ kind: 'amount', value: 10_000 });
    const res = await hub.app.inject({ method: 'GET', url: `/queries/discount-preview?order_id=${order_id}&kind=percent&value=20000`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode).toBe(400);
  });
});

describe('[05 v1.0.57 P10 R6-13, lead ruling 2026-12-02; ⚠️ 05 v1.0.59 QA7-5] blind count guard: the cashier never sees the drawer; only the approver does', () => {
  // ⚠️ 05 v1.0.59 QA7-5 (R7-5): a drop is never refused at the ask (waiting drops not counted); the approval refuses one
  // over the drawer's expected cash then (DROP_OVER_DRAWER {}); the card's drawer_minor = the expected cash now
  it('the shift view and a drop refusal carry no drawer figure; a drop over the drawer is accepted at the ask and refused at the approval; the manager\'s card shows the expected cash', async () => {
    await start();
    const order_id = takeaway('BLIND');
    const due = cashDue(await view(order_id));
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due }));
    const expected = 500_000 + due;
    const shiftRes = await hub.app.inject({ method: 'GET', url: '/queries/shift', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(shiftRes.statusCode).toBe(200);
    for (const hidden of [expected, expected - 100_000]) expect(shiftRes.body.includes(String(hidden)), `shift view shows ${hidden}`).toBe(false);
    expect(shiftRes.body).not.toContain('drop_available');
    // two drops, together more than the drawer: both go to a manager (no figure to the cashier either way)
    const first = ok(await post(hub, cashier, 'record-petty-cash', 'RecordPettyCash', { kind: 'drop', amount_minor: 400_000, bag_no: 'B1' }));
    const over = ok(await post(hub, cashier, 'record-petty-cash', 'RecordPettyCash', { kind: 'drop', amount_minor: expected - 300_000, bag_no: 'B2' }));
    for (const r of [first, over]) for (const hidden of [expected, expected - 400_000]) expect(JSON.stringify(r.result).includes(String(hidden))).toBe(false);
    const firstId = (first.result!['pending'] as { alert_id: string }).alert_id;
    const overId = (over.result!['pending'] as { alert_id: string }).alert_id;
    // the manager's card: the drawer's expected cash (the other drops waiting NOT subtracted)
    const manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    const cards = async () => {
      const res = await hub.app.inject({ method: 'GET', url: '/queries/requests-to-answer', headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
      return (res.json() as { data: { requests: Array<{ alert_id: string; money?: { drawer_minor?: number } }> } }).data.requests;
    };
    const before = await cards();
    expect(before.find((r) => r.alert_id === firstId)!.money?.drawer_minor).toBe(expected);
    expect(before.find((r) => r.alert_id === overId)!.money?.drawer_minor).toBe(expected);
    // the first approved; the over one is refused at its approval, no figure, the card stays open
    ok(await answer(hub, manager, firstId, 'approve'));
    const refused = await answer(hub, manager, overId, 'approve');
    expect(refused.status).toBe(409);
    expect(refused.error).toEqual(expect.objectContaining({ code: 'DROP_OVER_DRAWER', details: {} }));
    expect(hub.deps.db.prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(overId)).toBe('open');
    expect((await cards()).find((r) => r.alert_id === overId)!.money?.drawer_minor).toBe(expected - 400_000);
  });
});
