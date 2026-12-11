// ⚠️ 05 v1.0.86 QA23 desk rows (docs/reviews/00-qa23.md "Lead rulings" 12 Dec), each replayed through the hub's real
// commands and queries:
//   QA23-2 (QA21-20 back) T7 Rs 1,340 cash / Rs 1,213 card, 2 equal shares: the split sheet's quote (split-preview) is
//          SetSplits' own — 670 / 670 cash, 607 / 606 card — and Card for person 1 charges the 607 it showed
//   QA23-7 a bill emptied by item returns is not a Full refund on the DR; a Whole bill return is
//   QA23-8 a return's (and every other request's) typed note reaches request-note and the audit log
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
type Preview = { shares: Array<{ split_no: number; cash_minor: number; digital_minor: number }> };

/** T7: Paye + Halwa Puri on a seated table */
function t7(seating_id = 'SEAT_T7', table_id: string = VX.tables.T7): { seating_id: string; paye: string; halwa: string } {
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_P`, item_id: PAYE }, { order_item_id: `${seating_id}_H`, item_id: HALWA }] });
  return { seating_id, paye: `${seating_id}_P`, halwa: `${seating_id}_H` };
}

describe('[05 v1.0.86 QA23-2] the equal-split quote shown before a method is picked is what that method charges', () => {
  it('T7 Rs 1,340 / Rs 1,213, 2 shares: split-preview = SetSplits = the bill view (670 / 670, card 607 / 606); Card for person 1 charges 607', async () => {
    await start();
    const { seating_id } = t7();
    const whole = await get<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(cashier, `/queries/bill?seating_id=${seating_id}`);
    expect(whole.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor, 'QA23 T7 cash').toBe(134_000);
    expect(whole.totals_by_mode.find((m) => m.mode_id === 'card')!.total_minor, 'QA23 T7 card').toBe(121_300);

    const preview = await get<Preview>(cashier, `/queries/split-preview?seating_id=${seating_id}&n=2`);
    expect(preview.shares, 'the sheet\'s quote: the absorber (share 2) applied when shown').toEqual([
      { split_no: 1, cash_minor: 67_000, digital_minor: 60_700 },
      { split_no: 2, cash_minor: 67_000, digital_minor: 60_600 },
    ]);

    const set = ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id }, mode: 'equal', n: 2 }));
    const setShares = (set.result!['splits'] as View['splits']).map((s) => ({ split_no: s.split_no, cash_minor: s.totals.cash.total_minor, digital_minor: s.totals.digital.total_minor }));
    expect(setShares, 'SetSplits quotes what the sheet showed').toEqual(preview.shares);
    const v = await get<View>(cashier, `/queries/bill?seating_id=${seating_id}`);
    expect(v.splits.map((s) => ({ split_no: s.split_no, cash_minor: s.totals.cash.total_minor, digital_minor: s.totals.digital.total_minor })), 'the bill view too').toEqual(preview.shares);

    // person 1 picks Card: the hub charges exactly the 607 shown (CloseSplit refuses any other expected total)
    const card1 = preview.shares[0]!.digital_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: card1 }));
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: card1 }));
    const issued = closed.events.find((e) => e.event_type === 'InvoiceIssued')!;
    expect((issued.payload as { total_minor: number }).total_minor, 'charged = shown').toBe(60_700);
    // person 2's quotes hold after person 1 paid by card
    const after = await get<View>(cashier, `/queries/bill?seating_id=${seating_id}`);
    const s2 = after.splits.find((s) => s.split_no === 2)!;
    expect([s2.totals.cash.total_minor, s2.totals.digital.total_minor]).toEqual([67_000, 60_600]);
  });

  it('3 shares, and a bill not opened at the hub (projected): the preview is SetSplits\' result share for share', async () => {
    await start();
    const { seating_id } = t7('SEAT_T3', VX.tables.T4);
    const preview = await get<Preview>(cashier, `/queries/split-preview?seating_id=${seating_id}&n=3`);
    expect(preview.shares.map((s) => s.split_no)).toEqual([1, 2, 3]);
    const set = ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id }, mode: 'equal', n: 3 }));
    expect((set.result!['splits'] as View['splits']).map((s) => ({ split_no: s.split_no, cash_minor: s.totals.cash.total_minor, digital_minor: s.totals.digital.total_minor }))).toEqual(preview.shares);
    expect(preview.shares.reduce((a, s) => a + s.cash_minor, 0), 'Σ shares = the bill\'s cash total').toBe(134_000);
    expect(preview.shares.reduce((a, s) => a + s.digital_minor, 0), 'Σ shares = the bill\'s card total').toBe(121_300);
  });

  it('refusals: n outside 2–20 → 400; a closed bill → BILL_NOT_OPEN', async () => {
    await start();
    const { seating_id } = t7();
    const bad = await hub.app.inject({ method: 'GET', url: `/queries/split-preview?seating_id=${seating_id}&n=1`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(bad.statusCode).toBe(400);
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 134_000 }));
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: 134_000 }));
    const bill_id = (closed.result!['bill_id'] as string | undefined) ?? (closed.events.find((e) => e.event_type === 'InvoiceIssued')!.payload as { bill_id: string }).bill_id;
    const res = await hub.app.inject({ method: 'GET', url: `/queries/split-preview?bill_id=${bill_id}&n=2`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode, res.body).toBe(409);
    expect((res.json() as { error: { code: string } }).error.code).toBe('BILL_NOT_OPEN');
  });
});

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
const xOf = async () => (await get<{ report: { credits: { count: number; value_minor: number }; full_refunds: { count: number; value_minor: number } } }>(manager, '/queries/x-report')).report;

describe('[05 v1.0.86 QA23-7] Full refunds count a Whole bill return, never a bill emptied by item returns', () => {
  it('QA23 T9: Halwa Puri returned (receipt 2), then the Nihari (receipt 1) — 2 credits, Full refunds 0 (was "(1) 1,410")', async () => {
    await start();
    const b = await t9Items();
    await approveAndRefund(await ask(b.invoices[1]!, [{ order_item_id: b.halwa, units: 1 }]));
    await approveAndRefund(await ask(b.invoices[0]!, [{ order_item_id: b.paye, units: 1 }]));
    const x = await xOf();
    expect(x.credits.count).toBe(2);
    expect(x.full_refunds).toEqual({ count: 0, value_minor: 0 });
  });

  it('Whole bill on a split bill (one ask per receipt, asked together): Full refunds (1) at both credits', async () => {
    await start();
    const b = await t9Items();
    const a1 = await ask(b.invoices[0]!, 'all');
    const a2 = await ask(b.invoices[1]!, 'all');
    await approveAndRefund(a1);
    await approveAndRefund(a2);
    const x = await xOf();
    expect(x.credits.count).toBe(2);
    expect(x.full_refunds).toEqual({ count: 1, value_minor: x.credits.value_minor });
  });

  it('Whole bill on one receipt: Full refunds (1); picking every line by hand is the same ask', async () => {
    await start();
    const { seating_id, paye, halwa } = t7('SEAT_T1', VX.tables.T5);
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 134_000 }));
    const inv = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: 134_000 })).result!['invoice_id'] as string;
    await approveAndRefund(await ask(inv, [{ order_item_id: paye, units: 1 }, { order_item_id: halwa, units: 1 }]));
    expect((await xOf()).full_refunds.count).toBe(1);
  });
});

describe('[05 v1.0.86 QA23-8] a request\'s typed note reaches the approval dialog and the audit log (Money trail, Activity log)', () => {
  const logRows = async () =>
    (await get<{ entries: Array<{ action: string; reason: string | null; note_text: string | null }> }>(manager, `/queries/audit-log?from=${hub.clock.branchNow() - 86_400_000}&to=${hub.clock.branchNow() + 1}`)).entries;

  it('QA23 T9 Nihari returned, reason Other, note "Guest left": request-note and the bill_items_returned row carry it', async () => {
    await start();
    const b = await t9Items();
    const asked = await ask(b.invoices[0]!, [{ order_item_id: b.paye, units: 1 }], { reason_code: 'other', note: 'Guest left' });
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    expect(await get(manager, `/queries/request-note?alert_id=${alert_id}`), 'the approval dialog\'s read').toMatchObject({ kind: 'return_items', reason_code: 'other', note: 'Guest left' });
    await approveAndRefund(asked);
    const rows = (await logRows()).filter((r) => r.action === 'bill_items_returned');
    expect(rows.map((r) => [r.reason, r.note_text])).toEqual([['other', 'Guest left']]);
  });

  it('the whole class: a discount\'s note is on its audit row too (was the difference / Not received rows only)', async () => {
    await start();
    const { seating_id } = t7();
    const asked = ok(await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { seating_id }, kind: 'amount', value: 10_000, reason_code: 'other', note: 'Regular, birthday' }));
    ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    const rows = (await logRows()).filter((r) => r.action === 'discount_applied');
    expect(rows.map((r) => r.note_text)).toEqual(['Regular, birthday']);
  });
});
