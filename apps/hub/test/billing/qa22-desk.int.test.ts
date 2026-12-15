// ⚠️ 05 v1.0.84 QA22-2 (DUPLICATE #n per receipt) and QA22-12 (bills count and average one set; a Rs 0 bill counts in
// "Bills · my shift" and Paid · my shift). Real commands over HTTP (the 05 harness), the real billing fold.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { append, openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;

beforeEach(() => registerFiscalAdapter(noneAdapter));
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  return {
    ...pk.settings,
    payment_modes: [pk.settings.payment_modes[0]!],
    service_charge_bp: 0,
    service_charge_tax_profile_id: null,
    receipt: { ...pk.settings.receipt, invoice_prefix: '' },
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: rateBpRates(1_600) }] }],
  } as SnapshotBilling;
}

function menu(): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => (i.item_id === FX.naan ? { ...i, tax_class_id: 'tc-food' } : i)),
    billing: billingDoc(),
  };
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
}

async function get<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}

/** A seating with naans, split as asked, every split paid by cash and closed → its invoices in split order. */
async function paidSeating(seating_id: string, table_id: string, naans: number, splits: Record<string, unknown> | null): Promise<{ invoices: string[]; bill_id: string }> {
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_N`, item_id: FX.naan, quantity: naans }] });
  const bill_ref = { seating_id };
  if (splits !== null) ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref, ...splits }));
  const view = await get<{ bill_id: string; splits: Array<{ split_no: number; totals: { cash: { total_minor: number } } }> }>(cashier, `/queries/bill?seating_id=${seating_id}`);
  const invoices: string[] = [];
  for (const sp of view.splits) {
    const total = sp.totals.cash.total_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: sp.split_no, mode_id: 'cash', direction: 'in', amount_minor: total }));
    invoices.push(ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: sp.split_no, expected_total_minor: total })).result!['invoice_id'] as string);
  }
  return { invoices, bill_id: view.bill_id };
}

/** T1: one naan made free (a real LineComped, the manager's), closed at Rs 0 with no payment (QA22 T1 QAS000010). */
async function zeroBill(): Promise<string> {
  const seating_id = 'SEAT_T1';
  openSeating(hub, { table_id: VX.tables.T4, seating_id });
  const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'T1_N', item_id: FX.naan }] });
  const price = menu().items.find((i) => i.item_id === FX.naan)!.price_minor;
  append(
    hub,
    [
      {
        stream_type: 'order',
        stream_id: order_id,
        event_type: 'LineComped',
        payload: { order_item_id: 'T1_N', units: 1, value_minor: price, reason_code: 'quality', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null },
      },
    ],
    { actor: STAFF.manager },
  );
  const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: 0 }));
  const issued = closed.events.find((e) => e.event_type === 'InvoiceIssued');
  expect(issued, 'a Rs 0 sale invoice, not an empty close').toBeDefined();
  expect((issued!.payload as { total_minor: number }).total_minor).toBe(0);
  return (issued!.payload as { invoice_id: string }).invoice_id;
}

type TodayRow = { bill_id: string; reprint_count: number; invoices: Array<{ invoice_id: string; reprint_count: number; mine: boolean }> };

describe('[05 v1.0.84 QA22-2] bills-today counts reprints per receipt', () => {
  it('T9 split by items into two receipts, the second reprinted once → invoices[0] 0, invoices[1] 1; the row keeps the bill\'s 1', async () => {
    await start();
    const t9 = await paidSeating('SEAT_T9', VX.tables.T7, 2, {
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'SEAT_T9_N', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'SEAT_T9_N', units: 1 }] },
      ],
    });
    // each receipt printed at its close (its original), the second printed again once (03c jobs are not events)
    const ins = hub.deps.db.prepare(`INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, ?, 'receipt', ?, ?)`);
    ins.run('rj-5', t9.bill_id, t9.invoices[0], hub.clock.branchNow());
    ins.run('rj-6', t9.bill_id, t9.invoices[1], hub.clock.branchNow());
    ins.run('rj-6b', t9.bill_id, t9.invoices[1], hub.clock.branchNow() + 1);
    const rows = (await get<{ bills: TodayRow[] }>(cashier, '/queries/bills-today?state=paid')).bills;
    const row = rows.find((r) => r.bill_id === t9.bill_id)!;
    expect(row.reprint_count).toBe(1);
    expect(row.invoices.map((i) => [i.invoice_id, i.reprint_count])).toEqual([
      [t9.invoices[0], 0],
      [t9.invoices[1], 1],
    ]);
  });
});

describe('[05 v1.0.84 QA22-12] bills count and average one set; a Rs 0 bill counts for its shift', () => {
  it('a paid bill and a Rs 0 bill: X Bills 2 · average = net ÷ 2; the shift counts both (Bills · my shift 2, Paid · my shift 2 rows)', async () => {
    await start();
    const paid = await paidSeating('SEAT_T2', VX.tables.T7, 1, null);
    const zero = await zeroBill();
    const net = hub.deps.db.prepare(`SELECT total_minor FROM invoices WHERE invoice_id = ?`).pluck().get(paid.invoices[0]) as number;

    const manager = signIn(hub, STAFF.manager);
    const x = await get<{ report: { bills: { count: number; average_minor: number } } }>(manager, '/queries/x-report');
    expect(x.report.bills).toEqual({ count: 2, average_minor: Math.round(net / 2 / 100) * 100 });

    const shift = await get<{ bills_count: number; paid_bills_count: number }>(cashier, '/queries/shift');
    expect(shift.paid_bills_count).toBe(2);
    expect(shift.bills_count).toBe(2);
    const mine = (await get<{ bills: TodayRow[] }>(cashier, '/queries/bills-today?state=paid&shift=mine')).bills;
    expect(mine).toHaveLength(2);
    expect(mine.flatMap((r) => r.invoices.filter((i) => i.mine).map((i) => i.invoice_id)).sort()).toEqual([paid.invoices[0], zero].sort());
  });

  it("a Rs 0 bill closed by someone else's shift is not mine", async () => {
    await start();
    await zeroBill();
    const other = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    ok(await post(hub, other, 'open-shift', 'OpenShift', { float_minor: 500_000, as_drawer: true }));
    const shift = await get<{ bills_count: number; paid_bills_count: number }>(other, '/queries/shift');
    expect(shift.paid_bills_count).toBe(0);
    expect(shift.bills_count).toBe(0);
  });
});
