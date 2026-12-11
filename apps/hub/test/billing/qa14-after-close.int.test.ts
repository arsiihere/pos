// ⚠️ 05 v1.0.72 QA14-10 (MAJOR): at 06:10, BETWEEN DAYS (DR-0001 closed, Day 2 not started), Imran marked an Easypaisa
// payment of Day 1 "Not received" with a reason and a note; it appeared nowhere. The hub takes the mark between days
// (VerifyPayment has no day rule); its trail row is an After close row (reason, note); Day 2's X / Z carries it on
// "Wallet not received (1) marked by Imran" — a mark made after the previous day close, on an earlier day's payment.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = { payment_class: 'digital' as const, reference_required: true, is_active: true, authority_codes: [], qr_image: null, tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [
      { ...cash, qr_image: null, tax_rate_bp: 1_600 },
      { ...digital, mode_id: 'card', name: 'Card', kind: 'card', sort_order: 1 },
      { ...digital, mode_id: 'ep', name: 'Easypaisa', kind: 'static_qr', wallet: 'easypaisa', sort_order: 3 },
      { ...digital, mode_id: 'jc', name: 'JazzCash', kind: 'static_qr', wallet: 'jazzcash', sort_order: 2 },
    ],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest', rounding_applies_to: 'all', buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as unknown as SnapshotBilling;
}

function menu(billing: SnapshotBilling): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => (i.item_id === FX.piece || i.item_id === FX.naan ? { ...i, tax_class_id: 'tc-food' } : i)),
    billing,
  };
}

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}

async function drawer(staffId: string, name: string): Promise<{ who: Who; shift_id: string }> {
  const who = signInOn(hub, staffId, drawerDevice(hub, name));
  const r = ok(await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  return { who, shift_id: r.result!['shift_id'] as string };
}

let seatNo = 0;
/** Four karahis on a table: 5,040.00 by a digital mode. */
function fourKarahi(table_id: string = VX.tables.T4): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_QA1_${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ1_${seatNo}`, item_id: FX.piece, quantity: 4 }] });
  return { seating_id };
}

const DIGITAL_TOTAL = 504_000;
const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const verify = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'verify-payment', 'VerifyPayment', payload);
const db = () => hub.deps.db;

describe('[05 v1.0.72 QA14-10] "Not received" between days is recorded and shown', () => {
  it('Day 1 Easypaisa → shift + day closed → marked Not received between days (reason + note) → the audit row is After close with its note; Day 2\'s X: Wallet not received (1) marked by the manager; Day 1\'s Z never changes', async () => {
    await start();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const paid = ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: DIGITAL_TOTAL, reference: 'TXDEMO01' }));
    const payment_id = paid.result!['payment_id'] as string;
    const bill_id = db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;
    ok(await post(hub, a.who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    ok(await post(hub, m, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: 0 }));
    ok(await post(hub, m, 'close-business-day', 'CloseBusinessDay', {}));
    const z1 = db().prepare('SELECT report_json FROM z_reports WHERE z_no = 1').pluck().get() as string;

    // between days: the mark is taken
    hub.clock.advance(60_000);
    const from = hub.clock.branchNow() - 1;
    ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'not_in_account', note: 'not in the Easypaisa app at 06:10' }));
    hub.clock.advance(1_000);
    const log = await read<{ entries: Array<{ action: string; after_close: boolean | null; note_text?: string | null; amount_minor: number | null }> }>(m, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`);
    const nr = log.entries.filter((e) => e.action === 'payment_not_received');
    expect(nr).toHaveLength(1);
    expect(nr[0]).toMatchObject({ after_close: true, amount_minor: DIGITAL_TOTAL, note_text: 'not in the Easypaisa app at 06:10' });
    // the closed day's report is frozen
    expect(db().prepare('SELECT report_json FROM z_reports WHERE z_no = 1').pluck().get()).toBe(z1);

    // Day 2: the X carries the mark — Wallet not received (1) marked by the manager
    hub.clock.advance(60_000);
    openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    const x2 = await read<{ report: { not_received: { count: number; amount_minor: number; marked_by?: string[] } }; day_opened_at: number; prev_closed_at: number | null }>(m, '/queries/x-report');
    expect(x2.report.not_received).toEqual({ count: 1, amount_minor: DIGITAL_TOTAL, marked_by: [STAFF.manager] });
    // the Day-2 Money trail starts at the previous day's close (lead Q2): the between-days mark is inside its window
    const zIssued = db().prepare('SELECT issued_at FROM z_reports WHERE z_no = 1').pluck().get() as number;
    expect(x2.prev_closed_at).toBe(zIssued);
    expect(x2.prev_closed_at!).toBeLessThan(from + 1);
    expect(x2.day_opened_at).toBeGreaterThan(from);
  });

  it('a Day 1 payment marked Not received DURING Day 1 stays on Day 1 only: Day 2\'s X has no not-received line', async () => {
    await start();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const paid = ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: DIGITAL_TOTAL, reference: 'TXDEMO02' }));
    const payment_id = paid.result!['payment_id'] as string;
    const bill_id = db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;
    ok(await post(hub, a.who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
    ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'not_in_account' }));
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    ok(await post(hub, m, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: 0 }));
    ok(await post(hub, m, 'close-business-day', 'CloseBusinessDay', {}));
    expect((JSON.parse(db().prepare('SELECT report_json FROM z_reports WHERE z_no = 1').pluck().get() as string) as { not_received: { count: number } }).not_received.count).toBe(1);
    // ⚠️ 05 v1.0.73 QA15-7 (MAJOR): the day report names who marked it ("marked by Imran", never "marked by —") — the Z
    // list's names hold every id of `not_received.marked_by` (an array: its ids were never looked up)
    const zl = await read<{ reports: Array<{ z_no: number; report: { not_received: { marked_by?: string[] } }; staff_names: Record<string, string> }> }>(m, '/queries/z-reports');
    const dr1 = zl.reports.find((r) => r.z_no === 1)!;
    expect(dr1.report.not_received.marked_by).toEqual([STAFF.manager]);
    expect(dr1.staff_names[STAFF.manager], 'QA15-7: the marker is named').toEqual(expect.any(String));
    hub.clock.advance(60_000);
    openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    const x2 = await read<{ report: { not_received: { count: number; amount_minor: number } } }>(m, '/queries/x-report');
    expect(x2.report.not_received).toEqual({ count: 0, amount_minor: 0 });
  });
});

// ⚠️ 05 v1.0.72 QA14-21 (MINOR): Day 2 opened on the SAME date as Day 1 (8 Dec twice). The header showed only "Day 8 Dec"
// and the desk called the carried bills "FROM YESTERDAY". The X names the previous day (`prev_day`: its date and DR
// number) and a carried open-bills row from a same-date day names its day report (`from_dr: 'DR-0001'`).
describe('[05 v1.0.72 QA14-21] same-date days: the previous day by its DR', () => {
  it('Day 1 carries T4 over and closes; Day 2 opens on the same date → X prev_day { date, z_no 1 }; T4\'s row from_dr "DR-0001"', async () => {
    await start();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const order_ids = db().prepare('SELECT order_id FROM seating_orders WHERE seating_id = ?').pluck().all(t.seating_id) as string[];
    ok(await post(hub, m, 'carry-over-orders', 'CarryOverOrders', { order_ids, reason_code: 'customer_will_pay_later' }));
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    ok(await post(hub, m, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: 0 }));
    ok(await post(hub, m, 'close-business-day', 'CloseBusinessDay', {}));
    const day1 = db().prepare('SELECT business_date FROM z_reports WHERE z_no = 1').pluck().get() as string;
    hub.clock.advance(60_000);
    const day2 = openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    expect(day2.business_date).toBe(day1); // the same date (QA's 8 Dec twice)
    const x2 = await read<{ prev_day: { business_date: string; z_no: number } | null }>(m, '/queries/x-report');
    expect(x2.prev_day).toEqual({ business_date: day1, z_no: 1 });
    const open = await read<{ bills: Array<{ seating_id: string | null; from_earlier_day: boolean; from_dr?: string }> }>(m, '/queries/open-bills');
    const row = open.bills.find((b) => b.seating_id === t.seating_id)!;
    expect(row).toMatchObject({ from_earlier_day: true, from_dr: 'DR-0001' });
  });

  // ⚠️ 05 v1.0.76 QA17-8 (MINOR, lead ruling): the counter header shows the day ("Day 9 Dec · DR-0002"); a cashier's
  // open-bills read names the open day and its day report (additive `day`, R29)
  it('[05 v1.0.76 QA17-8] open-bills names the open day: Day 1 → DR-0001; a same-date Day 2 → DR-0002 (a cashier reads it)', async () => {
    await start();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const day1 = await read<{ day?: { business_date: string; dr: string } | null }>(a.who, '/queries/open-bills');
    expect(day1.day).toEqual({ business_date: expect.any(String), dr: 'DR-0001' });
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    ok(await post(hub, m, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: 0 }));
    ok(await post(hub, m, 'close-business-day', 'CloseBusinessDay', {}));
    hub.clock.advance(60_000);
    openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    const day2 = await read<{ day?: { business_date: string; dr: string } | null }>(m, '/queries/open-bills');
    expect(day2.day).toEqual({ business_date: day1.day!.business_date, dr: 'DR-0002' });
  });
});

// ⚠️ 05 v1.0.83 QA21-F2c (QA21 follow-up 2c): bills-today, advances-today and the advance cap filter by the BUSINESS
// day — its date and its opening — never the calendar date alone. Two business days on one calendar date (QA's 8 Dec
// twice): Day 2 lists none of Day 1's bills and starts the recipient's daily advance cap afresh.
describe('[05 v1.0.83 QA21-F2c] two business days on one calendar date', () => {
  it('Day 1 paid bill + Rs 1,000 advance → close → Day 2 on the same date: bills-today has no Day 1 bill; advances-today used 0; a Rs 4,500 advance passes the Rs 5,000 cap', async () => {
    await start();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
    const m = signIn(hub, STAFF.manager);
    const kiosk = drawerDevice(hub, 'Counter 1');
    const cashier = signInOn(hub, STAFF.cashier, kiosk);
    const s1 = ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true })).result!['shift_id'] as string;
    const t = fourKarahi();
    const paid = ok(await pay(cashier, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: DIGITAL_TOTAL, reference: 'CRD001' }));
    const bill1 = db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(paid.result!['payment_id']) as string;
    ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { bill_id: bill1 }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
    const adv = (amount_minor: number) => post(hub, cashier, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor, category_id: 'staff_advance', advance_staff_id: STAFF.orderTaker });
    const a1 = ok(await adv(100_000));
    ok(await answer(hub, m, (a1.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    const day1Paid = await read<{ bills: Array<{ bill_id: string }> }>(cashier, '/queries/bills-today?state=paid');
    expect(day1Paid.bills.map((b) => b.bill_id)).toContain(bill1);
    expect((await read<{ used_minor: number }>(cashier, `/queries/advances-today?staff_id=${STAFF.orderTaker}`)).used_minor).toBe(100_000);

    ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: s1, counted_minor: 900_000 }));
    ok(await post(hub, m, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: DIGITAL_TOTAL }));
    ok(await post(hub, m, 'close-business-day', 'CloseBusinessDay', {}));
    const date1 = db().prepare('SELECT business_date FROM z_reports WHERE z_no = 1').pluck().get() as string;

    hub.clock.advance(60_000);
    const day2 = openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    expect(day2.business_date).toBe(date1); // the same calendar date
    const cashier2 = cashier; // the same session on the same counter
    ok(await post(hub, cashier2, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));

    const day2Paid = await read<{ bills: Array<{ bill_id: string }> }>(cashier2, '/queries/bills-today?state=paid');
    expect(day2Paid.bills.map((b) => b.bill_id)).not.toContain(bill1);
    const day2All = await read<{ bills: Array<{ bill_id: string }> }>(cashier2, '/queries/bills-today');
    expect(day2All.bills.map((b) => b.bill_id)).not.toContain(bill1);
    const used = await read<{ used_minor: number; left_minor: number }>(cashier2, `/queries/advances-today?staff_id=${STAFF.orderTaker}`);
    expect(used).toMatchObject({ used_minor: 0, left_minor: 500_000 });
    // the cap check itself: Rs 4,500 asks for approval (an advance always does), never PETTY_ADVANCE_CAP
    const a2 = await post(hub, cashier2, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: 450_000, category_id: 'staff_advance', advance_staff_id: STAFF.orderTaker });
    expect(a2.status, JSON.stringify(a2.error)).toBe(200);
    ok(await answer(hub, m, (a2.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
  });
});
