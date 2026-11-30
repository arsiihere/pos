// 05 v1.0.48 (lead 2026-11-30 DESK QA round 2, docs/reviews/05-desk-qa2.md): the hub rows of QB-1 – QB-10 and the hub
// minors, each replaying the QA steps. The PK built-in document of desk-qa1-payments (cash 16 %, card / Easypaisa /
// JazzCash 5 %); four karahis = 4,800.00 net, 5,040.00 by a digital mode, 5,568.00 cash. Two counters: Counter 1 (the
// Cashier's drawer) and Counter 2 (the Manager's drawer). Real commands over HTTP through the hub's writer and folds.
import type { EngineState } from '@pos/engine';
import { billCodeOf } from '@pos/domain';
import { BillRouteSet, PrinterSaved, rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { renderJob } from '../../src/print/render/jobs';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, voidsPost, type Reply, type Who } from './fixtures';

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
    // a 5 % dine-in service charge the cashier adds with one tap (the branch default stays 'off')
    service_charge_bp: { ...pk.settings.service_charge_bp, dine_in: 500 },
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

let c1: Who;
let c2: Who;
let mgrPhone: Who;

/** Counter 1: the Cashier's drawer; Counter 2: the Manager's drawer; the Manager's phone (no shift) for answers. */
async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  c1 = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, c1, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  c2 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, c2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  mgrPhone = signIn(hub, STAFF.manager);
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

let seatNo = 0;
/** Four karahis on a table: 5,040.00 by a digital mode, 5,568.00 cash. */
function fourKarahi(table_id: string): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_QA2_${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ2_${seatNo}`, item_id: FX.piece, quantity: 4 }] });
  return { seating_id };
}

const DIGITAL_TOTAL = 504_000;
const CASH_TOTAL = 556_800;
const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const db = () => hub.deps.db;
const lastSeq = () => db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
/** The engine's FireDispatched for `ids` at `station_id` (as its tick sends them, 03a §3.4). */
function sendLines(station_id: string, ids: string[]): void {
  const at = hub.clock.branchNow();
  hub.deps.writer.run((tx) => {
    tx.append([{ stream_type: 'station', stream_id: station_id, event_type: 'FireDispatched', schema_version: 1, payload: { station_id, order_item_ids: ids, load_id: null, due_at: at, reason: 'pulled' }, occurred_at: at, actor_id: null, device_id: 'D_FIXTURE' }]);
  });
}
type OpenRow = { bill_id: string | null; seating_id: string | null; asked_at: number | null; due_minor: number };

// ⚠️ 05 v1.0.50 S1: the QB-1 rows (one bill, one card machine; CARD_ON_MACHINE; open-bills card_on_machine; cancel /
// release; RecordStrayCardCharge + the stray_card_charge alert) and QC-3 (card_machine_released) are removed with the
// card machines — desk-qa1-payments.int.test.ts "[05 v1.0.50 S1] no card machines on the hub" pins the new rule (S2's
// bill hold replaces the lock).

// ================================================================================================= QB-3 / R2-Q3

describe('[05 v1.0.48 QB-3, R2-5] wallet references are normalised before the duplicate check', () => {
  it('[05 v1.0.48 QB-3, R2-5] "tx-10007 and tx10007 after TX10007 → 409": upper-case, spaces and separators removed; the stored reference keeps what was typed', async () => {
    await start();
    const t = fourKarahi(VX.tables.T4);
    const first = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: 100_000, expected_due_minor: DIGITAL_TOTAL, reference: 'TX10007' }));
    const t7 = fourKarahi(VX.tables.T5);
    for (const typed of ['tx-10007', 'tx10007', 'tx 10007', 'Tx.100/07']) {
      const dup = await pay(c1, { bill_ref: { seating_id: t7.seating_id }, mode_id: 'ep', amount_minor: 1_000, expected_due_minor: DIGITAL_TOTAL, reference: typed });
      expect(dup.status, typed).toBe(409);
      expect(dup.error, typed).toEqual({ code: 'PAYMENT_REFERENCE_DUPLICATE', details: { mode_id: 'ep', identifier: 'T4' } });
    }
    // a different reference passes and is stored as typed
    const other = ok(await pay(c1, { bill_ref: { seating_id: t7.seating_id }, mode_id: 'ep', amount_minor: 1_000, expected_due_minor: DIGITAL_TOTAL, reference: 'tx-10008' }));
    const stored = db().prepare('SELECT reference FROM payment_references WHERE payment_id = ?').pluck();
    expect(stored.get(other.result!['payment_id'])).toBe('tx-10008');
    expect(stored.get(first.result!['payment_id'])).toBe('TX10007');
  });
});

// ================================================================================================= QB-6

describe('[05 v1.0.48 QB-6, R2-6, R2-14] a Not-received bill leaves Bills paid, the average and Bills · my shift, and goes back to Waiting to pay', () => {
  it('[05 v1.0.48 QB-6, R2-6, R2-14] "#8 and #7 not received → Bills paid 3 → 1, back under Waiting to pay": the X bills count and average and the shift bills_count exclude them; their open-bills rows keep an asked_at', async () => {
    await start();
    const close = async (seating_id: string, mode_id: string, amount: number, reference?: string) => {
      const paid = ok(await pay(c1, { bill_ref: { seating_id }, mode_id, amount_minor: amount, expected_due_minor: amount, ...(reference === undefined ? {} : { reference }) }));
      const bill_id = db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(paid.result!['payment_id']) as string;
      ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: amount }));
      return { bill_id, payment_id: paid.result!['payment_id'] as string };
    };
    const t8 = await close(fourKarahi(VX.tables.T4).seating_id, 'ep', DIGITAL_TOTAL, 'TX8');
    const t7 = await close(fourKarahi(VX.tables.T6).seating_id, 'ep', DIGITAL_TOTAL, 'TX7');
    await close(fourKarahi(VX.tables.T7).seating_id, 'cash', CASH_TOTAL);
    type X = { report: { bills: { count: number; average_minor: number } } };
    const bills = async () => (await read<X>(mgrPhone, '/queries/x-report')).report.bills;
    const myBills = async () => (await read<{ bills_count: number }>(c1, '/queries/shift')).bills_count;
    expect(await bills()).toEqual({ count: 3, average_minor: Math.round((2 * DIGITAL_TOTAL + CASH_TOTAL) / 3) });
    expect(await myBills()).toBe(3);

    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: t8.payment_id, outcome: 'not_received', reason_code: 'not_in_account' }));
    expect(await bills()).toEqual({ count: 2, average_minor: Math.round((DIGITAL_TOTAL + CASH_TOTAL) / 2) });
    expect(await myBills()).toBe(2);
    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: t7.payment_id, outcome: 'not_received', reason_code: 'wrong_amount' }));
    expect(await bills()).toEqual({ count: 1, average_minor: CASH_TOTAL });
    expect(await myBills()).toBe(1);

    // back in Waiting to pay: asked (asked_at set), the whole amount due
    const rows = (await read<{ bills: OpenRow[] }>(c1, '/queries/open-bills')).bills;
    for (const b of [t8.bill_id, t7.bill_id]) {
      const row = rows.find((r) => r.bill_id === b)!;
      expect(row.asked_at, b).not.toBeNull();
      expect(row.due_minor, b).toBe(CASH_TOTAL);
    }
    // a bill paid again after the reopen counts again
    ok(await pay(c1, { bill_ref: { bill_id: t8.bill_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id: t8.bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL }));
    expect(await bills()).toEqual({ count: 2, average_minor: CASH_TOTAL });
    expect(await myBills()).toBe(2);
  });
});

// ================================================================================================= QB-2 / R2-Q2

describe('[05 v1.0.48 QB-2, QB-12, R2-2, R2-7] returns: one number, refunded by the original modes', () => {
  /** Family 2 in the report: part cash, the rest by card, closed on Counter 1. */
  async function family2() {
    await start();
    const t = fourKarahi(VX.tables.T4);
    const line = `KQ2_${seatNo}`;
    const cash = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 200_000, expected_due_minor: CASH_TOTAL }));
    const bill_id = cash.result!['bill_id'] as string;
    const cardDue = (cash.result!['dues_by_mode'] as Array<{ mode_id: string; due_minor: number }>).find((d) => d.mode_id === 'card')!.due_minor;
    const card = ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'card', amount_minor: cardDue, expected_due_minor: cardDue, reference: '48K291' }));
    const total = (card.result!['totals'] as { as_paid: { total_minor: number } }).as_paid.total_minor;
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: total }));
    const invoice_id = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id) as string;
    return { bill_id, invoice_id, line, cardDue };
  }
  type Preview = { credit_minor: number; refunds: Array<{ mode_id: string; amount_minor: number }> };
  type XR = { report: { credits: { count: number; value_minor: number }; net_after_credits_minor: number; payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number }> } };

  it('[05 v1.0.48 QB-2, R2-2, R2-7] "Family 2 return: one figure (preview = card = give-back), refunds cash + card, references asked, Today so far moves at refund"', async () => {
    const f = await family2();
    const lines = [{ order_item_id: f.line, units: 1 }];
    const counter = statementCounter(hub.deps.readDb);
    const preview = await read<Preview>(c1, `/queries/return-preview?invoice_id=${f.invoice_id}&lines=${encodeURIComponent(JSON.stringify(lines))}`);
    expect(counter.count).toBeLessThanOrEqual(2);
    // a mixed bill refunds by its original modes (DB-12 apportion): cash and card, summing to the credit
    expect(preview.refunds.map((r) => r.mode_id).sort()).toEqual(['card', 'cash']);
    expect(preview.refunds.reduce((a, r) => a + r.amount_minor, 0)).toBe(preview.credit_minor);
    expect(preview.credit_minor).toBeGreaterThan(0);

    // the request carries the same figure (its result, the manager card's details.amount)
    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: f.invoice_id, lines, reason_code: 'cold' }));
    expect(asked.result!['credit_minor']).toBe(preview.credit_minor);
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    expect(JSON.parse(db().prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string)).toMatchObject({ amount: preview.credit_minor });
    const x0 = (await read<XR>(mgrPhone, '/queries/x-report')).report;

    // approved: the credit note is issued; the give-back is the same refunds
    const approve = ok(await answer(hub, mgrPhone, alert_id, 'approve'));
    const returned = approve.events.find((e) => e.event_type === 'ItemsReturned')!.payload as { credit_minor: number; refunds: Preview['refunds'] };
    expect(returned.credit_minor).toBe(preview.credit_minor);
    expect(returned.refunds).toEqual(preview.refunds);

    // Today so far does not move until the refund is recorded (sales and cash together)
    const x1 = (await read<XR>(mgrPhone, '/queries/x-report')).report;
    expect(x1.credits).toEqual(x0.credits);
    expect(x1.net_after_credits_minor).toBe(x0.net_after_credits_minor);

    // the give-back asks each non-cash refund's reference; a refusal names the field and the mode, never "nothing taken"
    const return_id = asked.result!['return_id'] as string;
    const missing = await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id });
    expect(missing.error).toEqual({ code: 'VALIDATION_FAILED', details: { field: 'references', mode_id: 'card' } });
    const refunded = ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id, references: { card: 'ab12cd' } }));
    const outs = refunded.events.filter((e) => e.event_type === 'PaymentAdded').map((e) => e.payload as { mode_id: string; amount_minor: number; direction: string; has_reference: boolean });
    expect(outs.map((o) => [o.mode_id, o.direction, o.has_reference])).toEqual(preview.refunds.map((r) => [r.mode_id, 'out', r.mode_id !== 'cash']));
    const x2 = (await read<XR>(mgrPhone, '/queries/x-report')).report;
    expect(x2.credits.value_minor - x0.credits.value_minor).toBe(preview.credit_minor);
    expect(x0.net_after_credits_minor - x2.net_after_credits_minor).toBe(preview.credit_minor);
    const cashOut = (r: XR['report']) => r.payments_by_mode.find((p) => p.mode_name === 'Cash')?.out_minor ?? 0;
    expect(cashOut(x2) - cashOut(x0)).toBe(preview.refunds.find((r) => r.mode_id === 'cash')!.amount_minor);
  });

  it('[05 v1.0.48 QB-2] the preview refuses as ReturnFromInvoice does (units over what is left → 422; an unknown invoice → 404); all sums to its credit', async () => {
    const f = await family2();
    const over = await hub.app.inject({ method: 'GET', url: `/queries/return-preview?invoice_id=${f.invoice_id}&lines=${encodeURIComponent(JSON.stringify([{ order_item_id: f.line, units: 9 }]))}`, headers: { authorization: `Bearer ${c1.token}`, 'x-session-token': c1.sessionToken } });
    expect(over.statusCode).toBe(422);
    expect((over.json() as { error: { code: string } }).error.code).toBe('RETURN_UNITS_EXCEEDED');
    const none = await hub.app.inject({ method: 'GET', url: `/queries/return-preview?invoice_id=NOPE&lines=all`, headers: { authorization: `Bearer ${c1.token}`, 'x-session-token': c1.sessionToken } });
    expect(none.statusCode).toBe(404);
    const all = await read<Preview>(c1, `/queries/return-preview?invoice_id=${f.invoice_id}&lines=all`);
    expect(all.refunds.reduce((a, r) => a + r.amount_minor, 0)).toBe(all.credit_minor);
  });
});

// ================================================================================================= QB-7

describe('[05 v1.0.48 QB-7, R2-8] an advance names who its request went to, and an approved advance shows in Today so far', () => {
  it('[05 v1.0.48 QB-7, R2-8] "advance for the Order taker: sent to the Manager and the Owner (never the recipient); Today so far shows it": pending.sent_to = the answerers\' display names; the X petty line carries the approved advance', async () => {
    await start();
    const r = ok(await post(hub, c1, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: 200_000, category_id: 'staff_advance', advance_staff_id: STAFF.orderTaker }));
    const pending = r.result!['pending'] as { alert_id: string; sent_to: string[] };
    expect(pending).toEqual({ alert_id: expect.any(String), sent_to: ['Manager', 'Owner'] }); // the close-shift-for-others holders
    // an advance to the Manager: never sent to the Manager (the recipient)
    const own = ok(await post(hub, c1, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: 100_000, category_id: 'staff_advance', advance_staff_id: STAFF.manager }));
    expect((own.result!['pending'] as { sent_to: string[] }).sent_to).not.toContain('Manager');

    type XP = { report: { petty_cash: Array<{ kind: string; amount_minor: number }>; open_advances: Array<{ staff_id: string; amount_minor: number }> } };
    const before = (await read<XP>(mgrPhone, '/queries/x-report')).report;
    expect(before.petty_cash.filter((p) => p.kind === 'advance')).toEqual([]);
    ok(await answer(hub, mgrPhone, pending.alert_id, 'approve'));
    const after = (await read<XP>(mgrPhone, '/queries/x-report')).report;
    expect(after.petty_cash.filter((p) => p.kind === 'advance').reduce((a, p) => a + p.amount_minor, 0)).toBe(200_000);
    expect(after.open_advances).toEqual([{ staff_id: STAFF.orderTaker, amount_minor: 200_000, age_minutes: 0 }]);
  });
});

// ================================================================================================= QB-10

describe('[05 v1.0.48 QB-10, R2-13, R2-20] trail rows: the requesting device, one row per service-charge tap, payment rows name their bill', () => {
  type Entry = { action: string; device_id: string; device_name: string | null; bill_identifier: string | null; detail_json: string };
  const log = async (from: number) => (await read<{ entries: Entry[] }>(mgrPhone, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`)).entries;

  it('[05 v1.0.48 QB-10, R2-13] "Family 2 discount asked on Counter 1 shows Counter 1": the approved act\'s row carries the requesting device (id and name), not the approver\'s phone', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T4);
    const asked = ok(await post(hub, c1, 'apply-discount', 'ApplyDiscount', { bill_ref: { seating_id: t.seating_id }, kind: 'amount', value: 20_000, reason_code: 'regular_customer' }));
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    ok(await answer(hub, mgrPhone, alert_id, 'approve'));
    hub.clock.advance(1_000);
    const row = (await log(from)).find((e) => e.action === 'discount_applied')!;
    expect([row.device_id, row.device_name]).toEqual([c1.deviceId, 'Counter 1']);
  });

  it('[05 v1.0.48 QB-10, R2-13, R2-20] "two adds = two rows": every ServiceChargeSet add and remove is one trail row; "payment rows name the bill": payment added / removed rows carry bill_identifier, also once the bill is closed', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T12);
    const sc = (on: boolean) => post(hub, c1, 'set-service-charge', 'SetServiceCharge', { bill_ref: { seating_id: t.seating_id }, on });
    ok(await sc(true));
    ok(await sc(false));
    ok(await sc(true));
    hub.clock.advance(1_000);
    const scRows = (await log(from)).filter((e) => e.action === 'service_charge').map((e) => (JSON.parse(e.detail_json) as { on: boolean }).on);
    expect(scRows.sort()).toEqual([false, true, true]);

    const bill_id = db().prepare('SELECT bill_id FROM bills').pluck().get() as string;
    const view = await read<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(c1, `/queries/bill?bill_id=${bill_id}`);
    const due = view.totals_by_mode.find((m) => m.mode_id === 'ep')!.total_minor;
    const paid = ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'ep', amount_minor: due, expected_due_minor: due, reference: 'TX12' }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due }));
    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: paid.result!['payment_id'], outcome: 'not_received', reason_code: 'not_in_account' }));
    hub.clock.advance(1_000);
    const payRows = (await log(from)).filter((e) => e.action === 'payment_added' || e.action === 'payment_not_received');
    expect(payRows.map((e) => [e.action, e.bill_identifier]).sort()).toEqual([
      ['payment_added', 'T12'],
      ['payment_not_received', 'T12'],
    ]);
  });
});

// ================================================================================================= R2-18, R2-19

describe('[05 v1.0.48 QB-11, R2-18, R2-19] the hub minors: a held drawer known before the panel; Paid · my shift', () => {
  it('[05 v1.0.48 QB-11, R2-18] Zain on Counter 1 (the Cashier\'s drawer): the shift view\'s 404 SHIFT_NOT_FOUND names who holds this drawer (staff_name, shift_id), this device\'s name and the drawer\'s last counted amount', async () => {
    await start();
    const holder = db().prepare(`SELECT shift_id FROM shifts WHERE staff_id = ? AND state = 'open'`).pluck().get(STAFF.cashier) as string;
    // the Cashier leaves Counter 1 signed out (one staff session per device); the Owner signs in there with no shift
    db().prepare('DELETE FROM staff_sessions WHERE device_id = ?').run(c1.deviceId);
    const owner = signInOn(hub, 'S_OWNER', { deviceId: c1.deviceId, token: c1.token });
    const res = await hub.app.inject({ method: 'GET', url: '/queries/shift', headers: { authorization: `Bearer ${owner.token}`, 'x-session-token': owner.sessionToken } });
    expect(res.statusCode).toBe(404);
    expect((res.json() as { error: unknown }).error).toMatchObject({
      code: 'SHIFT_NOT_FOUND',
      details: { shift_id: null, drawer_held_by: { staff_name: 'Cashier', shift_id: holder }, device_name: 'Counter 1', last_counted_minor: null },
    });
    // on a device with no drawer shift: drawer_held_by null
    const phone = signIn(hub, 'S_OWNER');
    const free = await hub.app.inject({ method: 'GET', url: '/queries/shift', headers: { authorization: `Bearer ${phone.token}`, 'x-session-token': phone.sessionToken } });
    expect((free.json() as { error: { details: Record<string, unknown> } }).error.details).toMatchObject({ drawer_held_by: null, last_counted_minor: null });
  });

  it('[05 v1.0.48 QB-11, R2-19] "Paid · my shift lists only my shift\'s bills": bills-today?state=paid&shift=mine keeps the rows whose payments were taken in the caller\'s open shift', async () => {
    await start();
    const t4 = fourKarahi(VX.tables.T4);
    const t5 = fourKarahi(VX.tables.T5);
    const closeOn = async (who: Who, seating_id: string) => {
      const paid = ok(await pay(who, { bill_ref: { seating_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
      const bill_id = paid.result!['bill_id'] as string;
      ok(await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL }));
      return bill_id;
    };
    const mine = await closeOn(c1, t4.seating_id);
    const theirs = await closeOn(c2, t5.seating_id);
    type Rows = { bills: Array<{ bill_id: string }> };
    const all = await read<Rows>(c1, '/queries/bills-today?state=paid');
    expect(all.bills.map((b) => b.bill_id).sort()).toEqual([mine, theirs].sort());
    const own = await read<Rows>(c1, '/queries/bills-today?state=paid&shift=mine');
    expect(own.bills.map((b) => b.bill_id)).toEqual([mine]);
    expect((await read<Rows>(c2, '/queries/bills-today?state=paid&shift=mine')).bills.map((b) => b.bill_id)).toEqual([theirs]);
  });
});

// ================================================================================================= QB-13

describe('[05 v1.0.48 QB-13, R2-34] food before money: a dine-in bill closes with unsent food only by the cashier\'s choice', () => {
  /** 4 Karahi + 6 Naan; the engine plans the Karahi 10 min later (not sent yet). Dine-in (T2 in the report) or takeaway. */
  function order(kind: 'dine_in' | 'takeaway'): { seating_id: string | null; order_id: string; karahi: string; naan: string } {
    seatNo += 1;
    const karahi = `K13_${seatNo}`;
    const naan = `N13_${seatNo}`;
    const lines = [{ order_item_id: karahi, item_id: FX.piece, quantity: 4 }, { order_item_id: naan, item_id: FX.naan, quantity: 6 }];
    if (kind === 'takeaway') return { seating_id: null, order_id: appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines }).order_id, karahi, naan };
    const seating_id = `SEAT_QA2_${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T5, seating_id });
    return { seating_id, order_id: appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines }).order_id, karahi, naan };
  }
  type View = { bill_id: string | null; blocks: Array<{ reason: string; split_no: number | null; details: Record<string, unknown> }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> };
  const engineLine = (id: string) => (hub.deps.state.get() as EngineState).lines[id]!;
  const cashTotal = async (ref: string) => (await read<View>(c1, `/queries/bill?${ref}`)).totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
  /** The closing cash payment (raw: no test send-to-kitchen) and the close, each with `extra`. */
  const payAll = (bill_ref: Record<string, unknown>, total: number, extra: Record<string, unknown> = {}) =>
    voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total, expected_due_minor: total, ...extra });
  const closeAll = (bill_id: string, total: number, extra: Record<string, unknown> = {}) =>
    voidsPost(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: total, ...extra });
  const ticketText = (order_id: string): string => {
    const ticket_id = db().prepare('SELECT ticket_id FROM tickets WHERE order_id = ? ORDER BY fired_at DESC LIMIT 1').pluck().get(order_id) as string;
    const doc = renderJob({ db: hub.deps.db, state: hub.deps.state.get() as EngineState, now: hub.clock.branchNow(), utc_offset_ms: 0, width_cols: 48 }, { kind: 'kitchen', ticket_id, is_reprint: false })!;
    return doc.blocks.map((b) => ('text' in b ? b.text : '')).join('\n');
  };

  it('[05 v1.0.48 QB-13, R2-34] "a dine-in bill with unsent naan → refused without a choice": the bill view / open-bills row carry unsent_items { lines }; the closing AddPayment and CloseSplit → 409 BILL_CLOSE_BLOCKED { reason: unsent_items, lines }; a part payment is taken', async () => {
    await start();
    const b = order('dine_in');
    const view = await read<View>(c1, `/queries/bill?seating_id=${b.seating_id}`);
    const lines = [{ order_item_id: b.karahi, name: expect.any(String), units: 4 }];
    expect(view.blocks.find((x) => x.reason === 'unsent_items')).toEqual({ reason: 'unsent_items', split_no: null, details: { reason: 'unsent_items', order_item_ids: [b.karahi], lines } });
    const row = (await read<{ bills: Array<OpenRow & { block_reasons: string[] }> }>(c1, '/queries/open-bills')).bills.find((r) => r.seating_id === b.seating_id)!;
    expect(row.block_reasons).toContain('unsent_items');
    const total = await cashTotal(`seating_id=${b.seating_id}`);
    const seq = lastSeq();
    const whole = await payAll({ seating_id: b.seating_id }, total);
    expect(whole.status).toBe(409);
    expect(whole.error).toEqual({ code: 'BILL_CLOSE_BLOCKED', details: { reason: 'unsent_items', order_item_ids: [b.karahi], lines } });
    expect(lastSeq()).toBe(seq);
    const part = ok(await voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref: { seating_id: b.seating_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: 100_000, expected_due_minor: total }));
    const bill_id = part.result!['bill_id'] as string;
    ok(await voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total - 100_000, expected_due_minor: total - 100_000, unsent: 'send_now' }));
    // (the closing payment above sent it; a close with no choice now passes)
    ok(await closeAll(bill_id, total));
  });

  it('[05 v1.0.48 QB-13, R2-34] "send_now fires and closes": the closing payment with unsent: send_now fires the lines in the same transaction (FireDispatched; the kitchen ticket exists before the close), then the close passes', async () => {
    await start();
    const b = order('dine_in');
    const total = await cashTotal(`seating_id=${b.seating_id}`);
    const paid = ok(await payAll({ seating_id: b.seating_id }, total, { unsent: 'send_now' }));
    const fired = paid.events.filter((e) => e.event_type === 'FireDispatched').map((e) => e.payload as { order_item_ids: string[]; reason: string });
    expect(fired).toEqual([expect.objectContaining({ order_item_ids: [b.karahi], reason: 'pulled' })]);
    expect(engineLine(b.karahi).fired_at).not.toBeNull();
    expect(db().prepare('SELECT COUNT(*) FROM ticket_lines WHERE order_item_id = ?').pluck().get(b.karahi)).toBe(1);
    ok(await closeAll(paid.result!['bill_id'] as string, total));
  });

  it('[05 v1.0.48 QB-13, R2-34] "pack closes, the ticket says PAID - PACK, one trail row": the closing payment with unsent: pack takes the money and keeps the planned firing; the later kitchen ticket says PAID - PACK; one unsent_packed row', async () => {
    await start();
    const b = order('dine_in');
    const total = await cashTotal(`seating_id=${b.seating_id}`);
    // the payment completing the split asks too; the close carries the choice here
    expect((await payAll({ seating_id: b.seating_id }, total)).error?.details).toMatchObject({ reason: 'unsent_items' });
    const paid = ok(await payAll({ seating_id: b.seating_id }, total, { unsent: 'pack' }));
    const bill_id = paid.result!['bill_id'] as string;
    expect(paid.events.map((e) => e.event_type)).toContain('UnsentLinesPacked');
    // packed: the close needs no choice again; the line is still planned (not fired)
    ok(await closeAll(bill_id, total));
    expect(engineLine(b.karahi).fired_at).toBeNull();
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
    // its planned fire comes after the close: the ticket prints, and says PAID - PACK
    sendLines(engineLine(b.karahi).station_id, [b.karahi]);
    expect(ticketText(b.order_id)).toContain('PAID - PACK');
    const trail = db().prepare(`SELECT action, subject_id, actor_staff_id, detail_json FROM audit_entries WHERE action = 'unsent_packed'`).all() as Array<{ subject_id: string; actor_staff_id: string; detail_json: string }>;
    expect(trail).toHaveLength(1);
    expect(trail[0]).toMatchObject({ subject_id: bill_id, actor_staff_id: STAFF.cashier });
    expect(JSON.parse(trail[0]!.detail_json)).toMatchObject({ order_item_ids: [b.karahi] });
  });

  it('[05 v1.0.48 QB-13, R2-34] "a paid-first takeaway with lines still planned closes and its tickets print later": no unsent block, no choice needed; the ticket after the close is a plain one', async () => {
    await start();
    const b = order('takeaway');
    const view = await read<View>(c1, `/queries/bill?order_id=${b.order_id}`);
    expect(view.blocks.map((x) => x.reason)).not.toContain('unsent_items');
    const total = await cashTotal(`order_id=${b.order_id}`);
    const paid = ok(await payAll({ order_id: b.order_id }, total));
    ok(await closeAll(paid.result!['bill_id'] as string, total));
    expect(engineLine(b.karahi).fired_at).toBeNull();
    sendLines(engineLine(b.karahi).station_id, [b.karahi]);
    const text = ticketText(b.order_id);
    expect(text).toContain('KARAHI');
    expect(text).not.toContain('PAID - PACK');
  });
});

// ================================================================================================= QB-14

describe('[05 v1.0.48 QB-14, R2-27] the scan read names the last printed check bill', () => {
  it('[05 v1.0.48 QB-14, R2-27] "scan the old T12 code → banner": bill-by-code carries check_bill { total_minor, printed_at } of the last CheckBillPrinted; null before any; the same POSB code after the bill changed', async () => {
    await start();
    defaultPrinter(); // ⚠️ 05 v1.0.49 QC-5: check_bill reads the print rows — a print needs a printer (none = nothing printed)
    const t = fourKarahi(VX.tables.T12);
    const code = billCodeOf({ seating_id: t.seating_id });
    const scan = () => read<{ bill_id: string | null; check_bill: { total_minor: number; printed_at: number } | null }>(c1, `/queries/bill-by-code?code=${encodeURIComponent(code)}`);
    const printed = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: t.seating_id } }));
    const at = hub.clock.branchNow();
    const total = (printed.events.find((e) => e.event_type === 'CheckBillPrinted')!.payload as { total_default_minor: number }).total_default_minor;
    expect(await scan()).toMatchObject({ check_bill: { total_minor: total, printed_at: at } });
    // the bill changes (a part of it paid is not a change of total; a new line is): the old code still opens it and the
    // desk compares the printed total with the bill now
    appendOrder(hub, { order_type: 'dine_in', seating_id: t.seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ2_more_${seatNo}`, item_id: FX.piece, quantity: 1 }] });
    hub.clock.advance(60_000);
    expect((await scan()).check_bill).toEqual({ total_minor: total, printed_at: at });
    const t2 = fourKarahi(VX.tables.T8);
    expect((await read<{ check_bill: unknown }>(c1, `/queries/bill-by-code?code=${encodeURIComponent(billCodeOf({ seating_id: t2.seating_id }))}`)).check_bill).toBeNull();
  });
});

// ================================================================================================= v1.0.49 (QC-3, QC-5)

/** 03c's printer and the P-1 default bill route, by their real events (the print-check-bill tests' way). */
function defaultPrinter(): void {
  hub.clock.advance(1_000);
  const at = hub.clock.branchNow();
  const branch = hub.deps.config.provisioned!.branch_id;
  const env = { stream_type: 'hub' as const, stream_id: branch, occurred_at: at, actor_id: STAFF.manager, device_id: 'D_FIXTURE' };
  hub.deps.writer.run((tx) =>
    tx.append([
      { ...env, event_type: PrinterSaved.eventType, schema_version: PrinterSaved.version, payload: PrinterSaved.payload.parse({ printer_id: 'P_BILL', name: 'Bill printer', connection: 'lan', address: '192.168.1.40:9100', paper_width_mm: 80, archived: false }) },
      { ...env, event_type: BillRouteSet.eventType, schema_version: BillRouteSet.version, payload: BillRouteSet.payload.parse({ scope: 'default', ref_id: '', printer_id: 'P_BILL' }) },
    ]),
  );
}

type CheckBillRead = { bill_id: string | null; state: string; check_bill: { total_minor: number; printed_at: number } | null };
const scanOf = (seating_id: string) => read<CheckBillRead>(c1, `/queries/bill-by-code?code=${encodeURIComponent(billCodeOf({ seating_id }))}`);

describe('[05 v1.0.49 QC-5] every check bill print is recorded with the total it printed', () => {
  it('[05 v1.0.49 QC-5] tablet RequestBill auto-print → scan → check_bill = its total (the projected bill: its seating\'s print row; the bill_print_jobs row carries total_minor)', async () => {
    await start();
    defaultPrinter();
    const t = fourKarahi(VX.tables.T7);
    const waiter = signIn(hub, STAFF.orderTaker);
    const asked = ok(await post(hub, waiter, 'request-bill', 'RequestBill', { table_id: VX.tables.T7, seating_id: t.seating_id }));
    expect(asked.events.map((e) => e.event_type)).toEqual(['BillRequested']); // the fold prints; no CheckBillPrinted
    const at = hub.clock.branchNow();
    const view = await read<{ totals_default: { total_minor: number } }>(c1, `/queries/bill?seating_id=${t.seating_id}`);
    expect(db().prepare(`SELECT bill_id, doc_kind, ref_id, total_minor FROM bill_print_jobs`).all()).toEqual([
      { bill_id: null, doc_kind: 'check', ref_id: t.seating_id, total_minor: view.totals_default.total_minor },
    ]);
    hub.clock.advance(60_000);
    expect(await scanOf(t.seating_id)).toMatchObject({ bill_id: null, state: 'projected', check_bill: { total_minor: view.totals_default.total_minor, printed_at: at } });
    // the bill opens later (a part payment; ⚠️ 05 v1.0.50 S1: was a card started on it): the seating's print still names the check bill
    const opened = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 100, expected_due_minor: CASH_TOTAL }));
    const bill_id = opened.events.find((e) => e.event_type === 'PaymentAdded')!.stream_id;
    expect(await scanOf(t.seating_id)).toMatchObject({ bill_id, check_bill: { total_minor: view.totals_default.total_minor, printed_at: at } });
  });

  it('[05 v1.0.49 QC-5] desk print and reprint: desk print, then a removal, then a reprint → check_bill is the newest print\'s total; one bill_print_jobs row per print, each with its total', async () => {
    await start();
    defaultPrinter();
    seatNo += 1;
    const seating_id = `SEAT_QC5_${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T8, seating_id });
    const line = `KQC5_${seatNo}`;
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.piece, quantity: 4 }] });
    const printTotal = (r: Reply) => (r.events.find((e) => e.event_type === 'CheckBillPrinted')!.payload as { total_default_minor: number }).total_default_minor;

    const first = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id } }));
    expect(first.result!['printed']).toBe(true);
    const firstAt = hub.clock.branchNow();
    expect(await scanOf(seating_id)).toMatchObject({ check_bill: { total_minor: printTotal(first), printed_at: firstAt } });

    hub.clock.advance(60_000);
    ok(await post(hub, mgrPhone, 'remove-items', 'RemoveItems', { order_id, seating_id, lines: [{ order_item_id: line, units: 1 }] }));
    hub.clock.advance(60_000);
    const again = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id } }));
    const againAt = hub.clock.branchNow();
    expect(printTotal(again)).toBeLessThan(printTotal(first));
    expect(await scanOf(seating_id)).toMatchObject({ check_bill: { total_minor: printTotal(again), printed_at: againAt } });
    expect(db().prepare(`SELECT doc_kind, total_minor, created_at FROM bill_print_jobs ORDER BY created_at`).all()).toEqual([
      { doc_kind: 'check', total_minor: printTotal(first), created_at: firstAt },
      { doc_kind: 'check', total_minor: printTotal(again), created_at: againAt },
    ]);
  });
});
