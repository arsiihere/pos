// ⚠️ 05 v1.0.88 QA24 desk rows (docs/reviews/00-qa24.md), each replayed through the hub's real commands and queries:
//   QA23-8 (counter) the bill view carries a return's and a discount's typed note (what the counter shows after approval)
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;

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

const PAYE = 'I_PAYE';
const HALWA = 'I_HALWA';

/** The QA kit: Cash 16 %, Card · HBL 5 %, service charge 5 % (taxed as food), Re 1 nearest on every class. */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card · HBL', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, card],
    service_charge_on: true,
    service_charge_scope: 'every_bill',
    service_charge_bp: 500,
    service_charge_tax_profile_id: 'tc-food',
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

/** voidsMenu + Paye Rs 650 and Halwa Puri Rs 450 (QA23's T7) */
function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [
      ...m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })),
      { ...naan, item_id: PAYE, name: 'Paye', price_minor: 65_000, sort_order: 40, tax_class_id: 'tc-food' },
      { ...naan, item_id: HALWA, name: 'Halwa Puri', price_minor: 45_000, sort_order: 41, tax_class_id: 'tc-food' },
    ],
    billing: billingDoc(),
    day_min_gap_hours: 0,
  };
}

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function get<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
type View = { bill_id: string; splits: Array<{ split_no: number; state: string; totals: { cash: { total_minor: number }; digital: { total_minor: number } } }> };

/** T7: Paye + Halwa Puri on a seated table */
function t7(seating_id = 'SEAT_T7', table_id: string = VX.tables.T7): { seating_id: string; paye: string; halwa: string } {
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_P`, item_id: PAYE }, { order_item_id: `${seating_id}_H`, item_id: HALWA }] });
  return { seating_id, paye: `${seating_id}_P`, halwa: `${seating_id}_H` };
}

// ------------------------------------------------------------------------------------------------ returns

/** a seating split by items (Paye on receipt 1, Halwa Puri on receipt 2), each paid in cash and closed */
async function t9Items(): Promise<{ seating_id: string; invoices: string[]; paye: string; halwa: string }> {
  const { seating_id, paye, halwa } = t7('SEAT_T9', VX.tables.T8);
  ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: paye, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: halwa, units: 1 }] }] }));
  const v = await get<View>(cashier, `/queries/bill?seating_id=${seating_id}`);
  const invoices: string[] = [];
  for (const sp of v.splits) {
    const total = sp.totals.cash.total_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: sp.split_no, mode_id: 'cash', direction: 'in', amount_minor: total }));
    invoices.push(ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: sp.split_no, expected_total_minor: total })).result!['invoice_id'] as string);
  }
  return { seating_id, invoices, paye, halwa };
}
const ask = async (invoice_id: string, lines: unknown, extra: Record<string, unknown> = {}) => ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines, reason_code: 'cold', ...extra }));
const approveAndRefund = async (asked: Reply) => {
  ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
  ok(await post(hub, cashier, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] as string }));
};

describe('[05 v1.0.88 QA23-8] the bill view carries the typed note of a return and of a discount (the counter shows it after approval)', () => {
  type Returns = { returns: Array<{ reason_code: string; note: string | null }> };
  it('QA23 T9 Paye returned, reason Other, note "Guest changed mind before cooking": returns[].note after approval; a return with no note → null', async () => {
    await start();
    const b = await t9Items();
    await approveAndRefund(await ask(b.invoices[0]!, [{ order_item_id: b.paye, units: 1 }], { reason_code: 'other', note: 'Guest changed mind before cooking' }));
    await approveAndRefund(await ask(b.invoices[1]!, [{ order_item_id: b.halwa, units: 1 }]));
    const v = await get<Returns>(cashier, `/queries/bill?seating_id=${b.seating_id}`);
    expect(v.returns.map((r) => [r.reason_code, r.note])).toEqual([
      ['other', 'Guest changed mind before cooking'],
      ['cold', null],
    ]);
  });

  it('the whole class: an approved discount\'s note is on the bill view\'s discount; a replaced one shows the new note; none → null', async () => {
    await start();
    const { seating_id } = t7();
    const give = async (value: number, extra: Record<string, unknown>) => {
      const asked = ok(await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { seating_id }, kind: 'amount', value, ...extra }));
      ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    };
    type D = { discount: { reason_code: string; note: string | null } | null };
    await give(10_000, { reason_code: 'other', note: 'Regular guest' });
    expect((await get<D>(cashier, `/queries/bill?seating_id=${seating_id}`)).discount).toMatchObject({ reason_code: 'other', note: 'Regular guest' });
    await give(5_000, { reason_code: 'other', note: 'Owner said so' });
    expect((await get<D>(cashier, `/queries/bill?seating_id=${seating_id}`)).discount).toMatchObject({ note: 'Owner said so' });
    await give(5_000, { reason_code: 'regular_customer' });
    expect((await get<D>(cashier, `/queries/bill?seating_id=${seating_id}`)).discount).toMatchObject({ reason_code: 'regular_customer', note: null });
  });
});
