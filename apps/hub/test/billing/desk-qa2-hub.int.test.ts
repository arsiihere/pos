// 05 v1.0.48 (lead 2026-11-30 DESK QA round 2, docs/reviews/05-desk-qa2.md): the hub rows of QB-1 – QB-10 and the hub
// minors, each replaying the QA steps. The PK built-in document of desk-qa1-payments (cash 16 %, card / Easypaisa /
// JazzCash 5 %); four karahis = 4,800.00 net, 5,040.00 by a digital mode, 5,568.00 cash. Two counters: Counter 1 (the
// Cashier's drawer) and Counter 2 (the Manager's drawer). Real commands over HTTP through the hub's writer and folds.
import type { EngineState } from '@pos/engine';
import { billCodeOf } from '@pos/domain';
import { BillRouteSet, PrinterSaved, rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { renderJob } from '../../src/print/render/jobs';
import { queueTakeawaySlipOnSubmit } from '../../src/print/slip-hook';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, voidsPost, type Reply, type Who } from './fixtures';


/** ⚠️ 01a v2.14 CS-1 / 03a v1.2.18 LN-5 (lead 2026-12-07): mark one station of the applied config `is_counter: true` */
function markCounter(station_id: string): void {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, config: { ...e.config, stations: e.config.stations.map((s) => (s.station_id === station_id ? { ...s, is_counter: true } : s)) } });
}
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
    service_charge_bp: 500, // ⚠️ 05 v1.0.50 S7: one rate (the setting off)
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

// ⚠️ 05 v1.0.50 S5 supersedes QB-6's Not-received half (R2-6, R2-14): a Not-received bill stays closed and paid — it
// never leaves Bills paid, the average or Bills · my shift, and never goes back to Waiting to pay; the shortage is the
// shift's (not_received_minor). Rewritten to the new rule.
describe('[05 v1.0.50 S5; was QB-6, R2-6, R2-14] a Not-received bill stays paid: Bills paid, the average and Bills · my shift unchanged; never back in Waiting to pay', () => {
  it('[05 v1.0.50 S5, R2-6, R2-14] "#8 and #7 not received → Bills paid stays 3": the X bills count and average and the shift bills_count keep them; no open-bills row; the shift and the X carry the shortage', async () => {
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
    type X = { report: { bills: { count: number; average_minor: number }; not_received?: { count: number; amount_minor: number } } };
    const x = async () => (await read<X>(mgrPhone, '/queries/x-report')).report;
    const mine = async () => read<{ bills_count: number; not_received_minor: number }>(c1, '/queries/shift');
    const three = { count: 3, average_minor: Math.round((2 * DIGITAL_TOTAL + CASH_TOTAL) / 3) };
    expect((await x()).bills).toEqual(three);
    expect((await mine()).bills_count).toBe(3);

    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: t8.payment_id, outcome: 'not_received', reason_code: 'not_in_account' }));
    ok(await post(hub, mgrPhone, 'verify-payment', 'VerifyPayment', { payment_id: t7.payment_id, outcome: 'not_received', reason_code: 'wrong_amount' }));
    expect((await x()).bills).toEqual(three);
    expect((await x()).not_received).toEqual({ count: 2, amount_minor: 2 * DIGITAL_TOTAL, marked_by: ['S_MGR'] }); // ⚠️ 05 v1.0.68 QA11-5: + who marked them (additive)
    expect(await mine()).toMatchObject({ bills_count: 3, not_received_minor: 2 * DIGITAL_TOTAL });

    // never back in Waiting to pay: both bills stay closed
    const rows = (await read<{ bills: OpenRow[] }>(c1, '/queries/open-bills')).bills;
    for (const b of [t8.bill_id, t7.bill_id]) {
      expect(rows.find((r) => r.bill_id === b), b).toBeUndefined();
      expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(b), b).toBe('closed');
    }
  });
});

// ================================================================================================= QB-2 / R2-Q2

// ⚠️ 05 v1.0.50 S8 supersedes QB-2's "refunded by the original modes" (R2-2 references asked per mode): the money always
// goes back as cash from the holder's drawer, one hub figure everywhere (R3-12, R3-37).
describe('[05 v1.0.50 S8, QB-12, R2-7, R3-12, R3-37] returns: one hub figure everywhere, given back in cash', () => {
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
    return { bill_id, invoice_id, line, cardDue, total };
  }
  type XR = { report: { credits: { count: number; value_minor: number }; net_after_credits_minor: number; payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number }> } };
  type PaidRow = { bill_id: string; total_minor: number; returned_minor: number; net_minor: number };
  const paidRow = async (bill_id: string) => (await read<{ bills: PaidRow[] }>(c1, '/queries/bills-today?state=paid')).bills.find((r) => r.bill_id === bill_id)!;

  it('[05 v1.0.50 S8, R2-7, R3-37] "Family 2 return (cash + card bill): one figure — preview { credit_minor } = request = manager card = credit note = the cash given back = the paid row\'s change"; Today so far moves at the refund', async () => {
    const f = await family2();
    const lines = [{ order_item_id: f.line, units: 1 }];
    const counter = statementCounter(hub.deps.readDb);
    const preview = await read<Record<string, unknown>>(c1, `/queries/return-preview?invoice_id=${f.invoice_id}&lines=${encodeURIComponent(JSON.stringify(lines))}`);
    expect(counter.count).toBeLessThanOrEqual(2);
    expect(Object.keys(preview)).toEqual(['credit_minor']);
    const credit = preview['credit_minor'] as number;
    expect(credit).toBeGreaterThan(0);

    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: f.invoice_id, lines, reason_code: 'cold' }));
    expect(asked.result!['credit_minor']).toBe(credit);
    const { alert_id } = asked.result!['pending'] as { alert_id: string };
    expect(JSON.parse(db().prepare('SELECT details_json FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string)).toMatchObject({ amount: credit });
    const x0 = (await read<XR>(mgrPhone, '/queries/x-report')).report;

    const approve = ok(await answer(hub, mgrPhone, alert_id, 'approve'));
    expect(approve.events.find((e) => e.event_type === 'ItemsReturned')!.payload).toMatchObject({ credit_minor: credit, refunds: [{ mode_id: 'cash', amount_minor: credit }] });
    expect(approve.events.find((e) => e.event_type === 'InvoiceCredited')!.payload).toMatchObject({ total_minor: credit });
    // Today so far does not move until the money goes back
    const x1 = (await read<XR>(mgrPhone, '/queries/x-report')).report;
    expect(x1.credits).toEqual(x0.credits);

    // the give-back: { return_id } — one cash payment out of the drawer, no reference asked
    const return_id = asked.result!['return_id'] as string;
    const refunded = ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id }));
    const outs = refunded.events.filter((e) => e.event_type === 'PaymentAdded').map((e) => e.payload as { mode_id: string; amount_minor: number; direction: string; has_reference: boolean });
    expect(outs.every((o) => o.mode_id === 'cash' && o.direction === 'out' && !o.has_reference)).toBe(true);
    expect(outs.reduce((a, o) => a + o.amount_minor, 0)).toBe(credit);
    const x2 = (await read<XR>(mgrPhone, '/queries/x-report')).report;
    expect(x2.credits.value_minor - x0.credits.value_minor).toBe(credit);
    const cashOut = (r: XR['report']) => r.payments_by_mode.find((p) => p.mode_name === 'Cash')?.out_minor ?? 0;
    expect(cashOut(x2) - cashOut(x0)).toBe(credit);
    // the paid list: the same figure, taken off once
    expect((await paidRow(f.bill_id)).net_minor).toBe(f.total - credit);
  });

  it('[05 v1.0.50 S8, R3-12, F43] QA T13 "return 174 → reopen → Rs 0 → Paid": the paid row is the bill as it stands (its new sale invoice), never the return taken off twice', async () => {
    const f = await family2();
    const lines = [{ order_item_id: f.line, units: 1 }];
    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: f.invoice_id, lines, reason_code: 'cold' }));
    const credit = asked.result!['credit_minor'] as number;
    ok(await answer(hub, mgrPhone, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] }));
    expect((await paidRow(f.bill_id)).net_minor).toBe(f.total - credit);

    // reopen (corrections): the sale invoice is credited whole; closed again → a new sale invoice without the returned unit
    ok(await post(hub, mgrPhone, 'reopen-bill', 'ReopenBill', { bill_id: f.bill_id, reason_code: 'wrong_payment_mode' }));
    const view = await read<{ splits: Array<{ split_no: number; state: string; totals: { as_paid: { total_minor: number } }; balance_minor: number }> }>(c1, `/queries/bill?bill_id=${f.bill_id}`);
    const open = view.splits.find((s) => s.state === 'open')!;
    // the money already taken covers the bill: the desk gives the difference back (QA: "Rs 0 → Paid")
    if (open.balance_minor < 0) ok(await pay(c1, { bill_ref: { bill_id: f.bill_id }, split_no: open.split_no, direction: 'out', mode_id: 'cash', amount_minor: -open.balance_minor, expected_due_minor: -open.balance_minor }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id: f.bill_id }, split_no: open.split_no, expected_total_minor: open.totals.as_paid.total_minor }));
    const live = db().prepare(`SELECT COALESCE(SUM(total_minor), 0) FROM invoices WHERE bill_id = ? AND series = 'sale' AND credited_by IS NULL`).pluck().get(f.bill_id) as number;
    const row = await paidRow(f.bill_id);
    expect(row.net_minor).toBe(live);
    expect(row.net_minor).not.toBe(live - credit);
  });

  it('[05 v1.0.48 QB-2] the preview refuses as ReturnFromInvoice does (units over what is left → 422; an unknown invoice → 404); all → the whole credit', async () => {
    const f = await family2();
    const over = await hub.app.inject({ method: 'GET', url: `/queries/return-preview?invoice_id=${f.invoice_id}&lines=${encodeURIComponent(JSON.stringify([{ order_item_id: f.line, units: 9 }]))}`, headers: { authorization: `Bearer ${c1.token}`, 'x-session-token': c1.sessionToken } });
    expect(over.statusCode).toBe(422);
    expect((over.json() as { error: { code: string } }).error.code).toBe('RETURN_UNITS_EXCEEDED');
    const none = await hub.app.inject({ method: 'GET', url: `/queries/return-preview?invoice_id=NOPE&lines=all`, headers: { authorization: `Bearer ${c1.token}`, 'x-session-token': c1.sessionToken } });
    expect(none.statusCode).toBe(404);
    const all = await read<{ credit_minor: number }>(c1, `/queries/return-preview?invoice_id=${f.invoice_id}&lines=all`);
    expect(all).toEqual({ credit_minor: f.total });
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

describe('[05 v1.0.48 QB-10, R2-13] trail rows: the requesting device, one row per service-charge tap, payment rows name their bill', () => {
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

  // ⚠️ 05 v1.0.50 S7 supersedes R2-20 ("two adds = two rows": the cashier's one-tap add / remove is removed); the
  // removal's one trail row is pinned in service-charge.int.test.ts. The payment half stays.
  it('[05 v1.0.48 QB-10, R2-13] "payment rows name the bill": payment added / not received rows carry bill_identifier, also once the bill is closed', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T12);
    ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: t.seating_id } }));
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

// ⚠️ 05 v1.0.80 QA19-30 (NIT): the Money trail showed T4 + T5's discount as "T4" — once the seating is cleaned its
// tables are gone (seating_tables holds open seatings only), so the bill's identifier fell back to the primary table.
// A closed seating's bill row names the tables the act recorded (the discount's "T4 + T5", taken at the request).
describe('[05 v1.0.80 QA19-30] the trail names a joined table in full after it is cleaned', () => {
  type Entry = { action: string; bill_identifier: string | null };
  const log = async (from: number) => (await read<{ entries: Entry[] }>(mgrPhone, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`)).entries;
  it('[05 v1.0.80 QA19-30] T4 + T5 discount, paid, cleaned → the discount row reads "T4 + T5", never "T4"', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T4);
    db().prepare('INSERT INTO seating_tables (table_id, seating_id, joined_at) VALUES (?, ?, ?)').run(VX.tables.T5, t.seating_id, hub.clock.branchNow() + 1);
    const asked = ok(await post(hub, c1, 'apply-discount', 'ApplyDiscount', { bill_ref: { seating_id: t.seating_id }, kind: 'amount', value: 20_000, reason_code: 'regular_customer' }));
    ok(await answer(hub, mgrPhone, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    hub.clock.advance(1_000);
    expect((await log(from)).find((e) => e.action === 'discount_applied')!.bill_identifier, 'open: the seating\'s tables').toBe('T4 + T5');
    const bill_id = db().prepare('SELECT bill_id FROM bills').pluck().get() as string;
    const view = await read<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(c1, `/queries/bill?bill_id=${bill_id}`);
    const due = view.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
    ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: due, expected_due_minor: due, tendered_minor: due }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due }));
    ok(await post(hub, mgrPhone, 'clean-table', 'CleanTable', { table_id: VX.tables.T4, seating_id: t.seating_id, unserved_ok: true }));
    expect(db().prepare('SELECT COUNT(*) FROM seating_tables WHERE seating_id = ?').pluck().get(t.seating_id), 'cleaned: no tables listed').toBe(0);
    hub.clock.advance(1_000);
    const rows = await log(from);
    expect(rows.find((e) => e.action === 'discount_applied')!.bill_identifier, 'cleaned: still both tables').toBe('T4 + T5');
  });

  // ⚠️ 05 v1.0.81 QA21-31: the refund row said "T9" for T9 + T10 — a return is asked after the clean, so the act itself
  // only saw the primary table. A cleaned seating's bill names the tables it was cleaned with (its TableCleaned event).
  it('[05 v1.0.81 QA21-31] T4 + T5 paid, cleaned, then a return → the return row reads "T4 + T5"', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T4);
    db().prepare('INSERT INTO seating_tables (table_id, seating_id, joined_at) VALUES (?, ?, ?)').run(VX.tables.T5, t.seating_id, hub.clock.branchNow() + 1);
    const due = (await read<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(c1, `/queries/bill?seating_id=${t.seating_id}`)).totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
    ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: due, expected_due_minor: due, tendered_minor: due }));
    const bill_id = db().prepare('SELECT bill_id FROM bills').pluck().get() as string;
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due }));
    ok(await post(hub, mgrPhone, 'clean-table', 'CleanTable', { table_id: VX.tables.T4, seating_id: t.seating_id, unserved_ok: true }));
    const invoice_id = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id) as string;
    const line = db().prepare('SELECT order_item_id FROM order_lines LIMIT 1').pluck().get() as string;
    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: line, units: 1 }], reason_code: 'cold' }));
    ok(await answer(hub, mgrPhone, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    hub.clock.advance(1_000);
    expect((await log(from)).find((e) => e.action === 'bill_items_returned')!.bill_identifier).toBe('T4 + T5');
  });
  // ⚠️ 05 v1.0.83 QA19-30 leftover (QA21 follow-up 6): the payment rows of a joined table — taken while T4 + T5 is open,
  // read before and after the clean — name both tables, as the discount and return rows do
  it('[05 v1.0.83 QA19-30] T5 merged into T4 (MergeTables), paid, closed, cleaned → every payment / close row reads "T4 + T5"', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T4);
    const t5 = fourKarahi(VX.tables.T5);
    // payments come after the merge (a bill with payments is never merged, BILL_HAS_PAYMENTS)
    ok(await post(hub, mgrPhone, 'merge-tables', 'MergeTables', { into_table_id: VX.tables.T4, into_seating_id: t.seating_id, table_id: VX.tables.T5, table_seating_id: t5.seating_id }));
    const due = (await read<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(c1, `/queries/bill?seating_id=${t.seating_id}`)).totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
    const paid = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: due, expected_due_minor: due, tendered_minor: due }));
    const bill_id = paid.result!['bill_id'] as string;
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due }));
    hub.clock.advance(1_000);
    const billRows = (rows: Entry[]) => rows.filter((e) => e.bill_identifier !== null);
    const open = billRows(await log(from));
    expect(open.length, 'payment and close rows').toBeGreaterThanOrEqual(2);
    expect(open.map((e) => e.bill_identifier), 'before the clean').toEqual(open.map(() => 'T4 + T5'));
    ok(await post(hub, mgrPhone, 'clean-table', 'CleanTable', { table_id: VX.tables.T4, seating_id: t.seating_id, unserved_ok: true }));
    hub.clock.advance(1_000);
    const cleaned = billRows(await log(from));
    expect(cleaned.map((e) => [e.action, e.bill_identifier]), 'after the clean').toEqual(open.map((e) => [e.action, 'T4 + T5']));
    // the desk's Paid list (bills-today) names both tables after the clean too (it read the open seating's tables: "T4")
    const paidList = await read<{ bills: Array<{ bill_id: string; identifier: string }> }>(c1, '/queries/bills-today?state=paid');
    expect(paidList.bills.find((b) => b.bill_id === bill_id)!.identifier).toBe('T4 + T5');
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

// ================================================================================================= S6 (was QB-13)

// ⚠️ 05 v1.0.50 S6 (owner 2026-11-30 DESK simplify) supersedes QB-13 / R2-34's choice: Paid on a dine-in / parking bill
// fires every unsent line at once, in the closing transaction; the kitchen ticket says PAID. The tests of the old rule
// (the unsent_items block / refusal, send_now, pack with its PAID - PACK ticket and unsent_packed trail row) are
// rewritten to the new rule; the paid-first takeaway test is kept.
describe('[05 v1.0.50 S6] food before money: Paid on a dine-in bill fires every unsent line at once; the ticket says PAID', () => {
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

  it('[02b v1.0.52 DN-B61 (QA17-39), was 05 v1.0.50 S6] Paid fires ONLY the rounds held for payment: the planned Karahi and the lines held back to finish together keep their fire time; the held round fires in the paying transaction (FireDispatched paid: true, one per station); its ticket says PAID; no unsent_items block; the close passes', async () => {
    await start();
    const b = order('dine_in');
    // the lines held back by the engine to finish together (a sync partner of a slow item): planned, not held
    seatNo += 1;
    const slow = `S13_${seatNo}`;
    const raita = `R13_${seatNo}`;
    appendOrder(hub, { order_type: 'dine_in', seating_id: b.seating_id!, placed_by: STAFF.orderTaker, lines: [{ order_item_id: slow, item_id: VX.slow, quantity: 1 }, { order_item_id: raita, item_id: FX.naan, quantity: 2 }] });
    // a round held waiting for payment (02b S6b): two lines on one station
    seatNo += 1;
    const h1 = `H13_${seatNo}a`;
    const h2 = `H13_${seatNo}b`;
    const held = appendOrder(hub, { order_type: 'dine_in', seating_id: b.seating_id!, placed_by: STAFF.orderTaker, held: true, lines: [{ order_item_id: h1, item_id: FX.naan, quantity: 2 }, { order_item_id: h2, item_id: FX.naan, quantity: 1 }] });
    const planned = [b.karahi, slow, raita].map((id) => [id, engineLine(id).fire_ms] as const);
    for (const id of [b.karahi, slow, raita, h1, h2]) expect(engineLine(id).fired_at, id).toBeNull();
    const view = await read<View>(c1, `/queries/bill?seating_id=${b.seating_id}`);
    expect(view.blocks.map((x) => x.reason)).not.toContain('unsent_items');
    const row = (await read<{ bills: Array<OpenRow & { block_reasons: string[] }> }>(c1, '/queries/open-bills')).bills.find((r) => r.seating_id === b.seating_id)!;
    expect(row.block_reasons).not.toContain('unsent_items');

    const total = await cashTotal(`seating_id=${b.seating_id}`);
    const paid = ok(await payAll({ seating_id: b.seating_id }, total));
    const fired = paid.events.filter((e) => e.event_type === 'FireDispatched').map((e) => e.payload as { order_item_ids: string[]; reason: string; paid?: boolean });
    expect(fired, 'QA17-39: one FireDispatched for the held round at its station').toHaveLength(1);
    expect(fired[0]!.order_item_ids.sort()).toEqual([h1, h2].sort());
    expect(fired[0]!.reason === 'pulled' && fired[0]!.paid === true).toBe(true);
    for (const [id, fire_ms] of planned) {
      expect(engineLine(id).fired_at, `QA17-39: ${id} keeps its fire time`).toBeNull();
      expect(engineLine(id).fire_ms, id).toBe(fire_ms);
    }
    expect(ticketText(held.order_id)).toContain('PAID');
    ok(await closeAll(paid.result!['bill_id'] as string, total));
  });

  it('[02b v1.0.52 DN-B61 (QA17-39, lead ruling 9 Dec)] Send now in the pay prompt (`at_pay: true`) fires the held round at once — one FireDispatched paid: true per station with the HeldOrderSent (⚠️ 03b v1.0.35 KQ21-10: `at_pay`, no PAID before the money); a held round sent any other way (no `at_pay`, the tablet) is planned and a later Paid does NOT fire it early', async () => {
    await start();
    const b = order('dine_in');
    const heldRound = (): { order_id: string; ids: string[] } => {
      seatNo += 1;
      const ids = [`HP_${seatNo}a`, `HP_${seatNo}b`];
      const r = appendOrder(hub, { order_type: 'dine_in', seating_id: b.seating_id!, placed_by: STAFF.orderTaker, held: true, lines: [{ order_item_id: ids[0]!, item_id: FX.naan, quantity: 2 }, { order_item_id: ids[1]!, item_id: FX.naan, quantity: 1 }] });
      return { order_id: r.order_id, ids };
    };
    // the tablet's Send: planned like any round, nothing fired by the send
    const tablet = heldRound();
    const sent = ok(await voidsPost(hub, c1, 'send-held-order', 'SendHeldOrder', { order_id: tablet.order_id }));
    expect(sent.events.map((e) => e.event_type)).toEqual(['HeldOrderSent']);
    const planned = tablet.ids.map((id) => [id, engineLine(id).fire_ms] as const);
    for (const [id, fire_ms] of planned) {
      expect(engineLine(id).fired_at, id).toBeNull();
      expect(fire_ms, `${id} planned ahead`).toBeGreaterThan(hub.clock.branchNow());
    }
    // the pay prompt's Send now: sent and fired in the same transaction, PAID on its ticket
    const prompt = heldRound();
    const now = ok(await voidsPost(hub, c1, 'send-held-order', 'SendHeldOrder', { order_id: prompt.order_id, at_pay: true }));
    expect(now.events.map((e) => e.event_type)).toEqual(['HeldOrderSent', 'FireDispatched']);
    const fire = now.events[1]!.payload as { order_item_ids: string[]; reason: string; paid?: boolean; at_pay?: boolean };
    expect([...fire.order_item_ids].sort()).toEqual([...prompt.ids].sort());
    expect(fire.reason === 'pulled' && fire.paid === true).toBe(true);
    // ⚠️ Changed by 03b v1.0.35 KQ21-10 (QA21-10): sent before the money is taken — `at_pay`, the lines marked `pulled`
    // (never `paid`) and no PAID bar on the ticket; its READY BY is still fire + cook (03c PQ21-10)
    expect(fire.at_pay).toBe(true);
    for (const id of prompt.ids) expect(engineLine(id).fired_at, id).not.toBeNull();
    for (const id of prompt.ids) expect(engineLine(id).mark, id).toBe('pulled');
    expect(ticketText(prompt.order_id)).not.toContain('PAID');
    expect(ticketText(prompt.order_id)).toContain('READY BY');
    // a retry is harmless: sent before → { sent: false }, nothing fired again
    const again = ok(await voidsPost(hub, c1, 'send-held-order', 'SendHeldOrder', { order_id: prompt.order_id, at_pay: true }));
    expect(again.events).toEqual([]);
    // Paid: the tablet-sent round keeps its fire time (QA17-39)
    const total = await cashTotal(`seating_id=${b.seating_id}`);
    const paid = ok(await payAll({ seating_id: b.seating_id }, total));
    expect(paid.events.filter((e) => e.event_type === 'FireDispatched'), 'QA17-39: nothing held for payment is left').toEqual([]);
    for (const [id, fire_ms] of planned) {
      expect(engineLine(id).fired_at, `QA17-39: ${id} not fired by Paid`).toBeNull();
      expect(engineLine(id).fire_ms, id).toBe(fire_ms);
    }
    ok(await closeAll(paid.result!['bill_id'] as string, total));
    // ⚠️ 03c v1.0.32 PQ21-10: once the money is taken (the order billed), that ticket rendered again — a ticket queued
    // behind an offline printer prints now — says PAID (golden day 14, R8-9)
    expect(ticketText(prompt.order_id)).toContain('PAID');
  });

  it('[02b v1.0.52 DN-B61 (QA17-39)] a bill split by item never splits a kitchen ticket: the held round whose lines (and a line\'s units) sit in two splits fires whole, once, when the first of them is paid — one FireDispatched, one ticket at its station', async () => {
    await start();
    const b = order('dine_in');
    seatNo += 1;
    const k = `HK_${seatNo}`;
    const n = `HN_${seatNo}`;
    appendOrder(hub, { order_type: 'dine_in', seating_id: b.seating_id!, placed_by: STAFF.orderTaker, held: true, lines: [{ order_item_id: k, item_id: FX.naan, quantity: 3 }, { order_item_id: n, item_id: FX.naan, quantity: 1 }] });
    const ref = { seating_id: b.seating_id };
    const sp = await post(hub, c1, 'set-splits', 'SetSplits', {
      bill_ref: ref,
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: k, units: 2 }, { order_item_id: b.karahi, units: 4 }] },
        { split_no: 2, lines: [{ order_item_id: k, units: 1 }, { order_item_id: n, units: 1 }, { order_item_id: b.naan, units: 6 }] },
      ],
    });
    expect(sp.status, JSON.stringify(sp.error)).toBe(200);
    type SplitView = { splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } }; dues?: { cash_due_minor: number } }> };
    const due1 = (await read<SplitView>(c1, `/queries/bill?seating_id=${b.seating_id}`)).splits.find((x) => x.split_no === 1)!;
    const amount = due1.dues?.cash_due_minor ?? due1.totals.as_paid.total_minor;
    const paid = ok(await voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: amount, expected_due_minor: amount }));
    const fired = paid.events.filter((e) => e.event_type === 'FireDispatched').map((e) => e.payload as { order_item_ids: string[] });
    expect(fired, 'QA17-39: the whole held round, once').toHaveLength(1);
    expect(fired[0]!.order_item_ids.sort()).toEqual([k, n].sort());
    expect(engineLine(b.karahi).fired_at, 'the planned Karahi keeps its fire time').toBeNull();
    expect(db().prepare(`SELECT COUNT(*) FROM tickets t JOIN ticket_lines tl ON tl.ticket_id = t.ticket_id WHERE tl.order_item_id IN (?, ?)`).pluck().get(k, n), 'one ticket line each, one ticket').toBe(2);
    expect(db().prepare(`SELECT COUNT(DISTINCT t.ticket_id) FROM tickets t JOIN ticket_lines tl ON tl.ticket_id = t.ticket_id WHERE tl.order_item_id IN (?, ?)`).pluck().get(k, n)).toBe(1);
  });

  it('[03a v1.2.18 LN-5] (lead H-2) the paid fire runs the counter rule: an unsent line of a counter station (marked `is_counter: true`) is started in the paying transaction (⚠️ 03a v1.2.24 LN-10: never done — the Pass\'s Ready tap); its ticket still prints (a KDS station: test/engine/fire-guard)', async () => {
    await start();
    markCounter(FX.station);
    const counterRun = order('dine_in');
    // ⚠️ 02b v1.0.52 DN-B61 (QA17-39): Paid fires only a round held for payment
    seatNo += 1;
    const heldLine = `HC_${seatNo}`;
    const held = appendOrder(hub, { order_type: 'dine_in', seating_id: counterRun.seating_id!, placed_by: STAFF.orderTaker, held: true, lines: [{ order_item_id: heldLine, item_id: FX.piece, quantity: 1 }] });
    const total = await cashTotal(`seating_id=${counterRun.seating_id}`);
    const paid = ok(await payAll({ seating_id: counterRun.seating_id }, total));
    const started = paid.events.filter((e) => e.event_type === 'ItemStarted').map((e) => e.payload);
    expect(started).toContainEqual({ order_item_id: heldLine, started_at: hub.clock.branchNow(), source: 'inferred' });
    expect(paid.events.filter((e) => e.event_type === 'ItemDone').map((e) => (e.payload as { order_item_id: string }).order_item_id)).not.toContain(heldLine);
    expect(engineLine(heldLine).stage).toBe('cooking');
    // the counter's printer still prints the ticket of a line started at its fire
    expect(ticketText(held.order_id)).toContain('PAID');
    ok(await closeAll(paid.result!['bill_id'] as string, total));
  });

  it('[05 v1.0.50 S6; 02b v1.0.52 DN-B61] the choice is gone: `unsent` on AddPayment / CloseSplit is a 400 (strict payloads); a part payment fires nothing; the payment completing the split fires the held round (never the planned Karahi)', async () => {
    await start();
    const b = order('dine_in');
    seatNo += 1;
    const heldLine = `HP_${seatNo}`;
    appendOrder(hub, { order_type: 'dine_in', seating_id: b.seating_id!, placed_by: STAFF.orderTaker, held: true, lines: [{ order_item_id: heldLine, item_id: FX.naan, quantity: 2 }] });
    const total = await cashTotal(`seating_id=${b.seating_id}`);
    for (const unsent of ['send_now', 'pack']) {
      const r = await payAll({ seating_id: b.seating_id }, total, { unsent });
      expect([r.status, r.error?.code], unsent).toEqual([400, 'VALIDATION_FAILED']);
    }
    const part = ok(await voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref: { seating_id: b.seating_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: 100_000, expected_due_minor: total }));
    expect(part.events.map((e) => e.event_type)).not.toContain('FireDispatched');
    expect(engineLine(heldLine).fired_at).toBeNull();
    const bill_id = part.result!['bill_id'] as string;
    const bad = await closeAll(bill_id, total, { unsent: 'pack' });
    expect([bad.status, bad.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const rest = ok(await voidsPost(hub, c1, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total - 100_000, expected_due_minor: total - 100_000 }));
    expect(rest.events.filter((e) => e.event_type === 'FireDispatched')).toHaveLength(1);
    expect(engineLine(heldLine).fired_at).not.toBeNull();
    expect(engineLine(b.karahi).fired_at, 'QA17-39: the planned Karahi keeps its fire time').toBeNull();
    ok(await closeAll(bill_id, total));
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'UnsentLinesPacked'`).pluck().get()).toBe(0);
  });

  it('[05 v1.0.48 QB-13, R2-34; 05 v1.0.50 S6] "a paid-first takeaway with lines still planned closes and its tickets print later": nothing fired by the payment; the ticket after the close is a plain one (no PAID)', async () => {
    await start();
    const b = order('takeaway');
    const view = await read<View>(c1, `/queries/bill?order_id=${b.order_id}`);
    expect(view.blocks.map((x) => x.reason)).not.toContain('unsent_items');
    const total = await cashTotal(`order_id=${b.order_id}`);
    const paid = ok(await payAll({ order_id: b.order_id }, total));
    expect(paid.events.map((e) => e.event_type)).not.toContain('FireDispatched');
    ok(await closeAll(paid.result!['bill_id'] as string, total));
    expect(engineLine(b.karahi).fired_at).toBeNull();
    sendLines(engineLine(b.karahi).station_id, [b.karahi]);
    const text = ticketText(b.order_id);
    expect(text).toContain('KARAHI');
    expect(text).not.toContain('PAID');
  });
});

// ================================================================================================= QB-14

// ⚠️ 05 v1.0.50 S9 supersedes QB-14's scan read (bill-by-code `check_bill`): removed; the bill view carries the last
// printed check bill instead (the desk's "Print the new check bill").
describe('[05 v1.0.50 S9, R2-27] the bill view names the last printed check bill; the scan read does not', () => {
  it('[05 v1.0.50 S9] "the T12 bill changed after its check bill": the bill view\'s check_bill { total_minor, printed_at } is the print\'s; the total now differs; bill-by-code has no check_bill; null before any print', async () => {
    await start();
    defaultPrinter(); // a print needs a printer (none = nothing printed)
    const t = fourKarahi(VX.tables.T12);
    type V = { bill_id: string | null; check_bill: { total_minor: number; printed_at: number } | null; totals_default: { total_minor: number } };
    const viewOf = (seating_id: string) => read<V>(c1, `/queries/bill?seating_id=${seating_id}`);
    expect((await viewOf(t.seating_id)).check_bill).toBeNull();
    const printed = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: t.seating_id } }));
    const at = hub.clock.branchNow();
    const total = (printed.events.find((e) => e.event_type === 'CheckBillPrinted')!.payload as { total_default_minor: number }).total_default_minor;
    expect((await viewOf(t.seating_id)).check_bill).toEqual({ total_minor: total, printed_at: at });
    appendOrder(hub, { order_type: 'dine_in', seating_id: t.seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ2_more_${seatNo}`, item_id: FX.piece, quantity: 1 }] });
    hub.clock.advance(60_000);
    const after = await viewOf(t.seating_id);
    expect(after.check_bill).toEqual({ total_minor: total, printed_at: at });
    expect(after.totals_default.total_minor).not.toBe(total);
    const scan = await read<Record<string, unknown>>(c1, `/queries/bill-by-code?code=${encodeURIComponent(billCodeOf({ seating_id: t.seating_id }))}`);
    expect('check_bill' in scan).toBe(false);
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

// ⚠️ 05 v1.0.50 S9: the last check bill is read from the bill view (the scan read no longer carries it)
type CheckBillRead = { bill_id: string | null; state: string; check_bill: { total_minor: number; printed_at: number } | null };
const scanOf = (seating_id: string) => read<CheckBillRead>(c1, `/queries/bill?seating_id=${seating_id}`);

describe('[05 v1.0.49 QC-5] every check bill print is recorded with the total it printed', () => {
  // ⚠️ 05 v1.0.59 QA7-4 (R7-4): an ask never prints — check_bill stays null after RequestBill; a later explicit
  // PrintCheckBill (the Check bill tap) sets it (was: the ask's auto-print set it)
  it('[05 v1.0.49 QC-5; 05 v1.0.50 S9; ⚠️ 05 v1.0.59 QA7-4] tablet RequestBill prints nothing (check_bill null, no bill_print_jobs row); a later Check bill tap → the bill view\'s check_bill = its total', async () => {
    await start();
    defaultPrinter();
    const t = fourKarahi(VX.tables.T7);
    const waiter = signIn(hub, STAFF.orderTaker);
    const asked = ok(await post(hub, waiter, 'request-bill', 'RequestBill', { table_id: VX.tables.T7, seating_id: t.seating_id }));
    expect(asked.events.map((e) => e.event_type)).toEqual(['BillRequested']); // no CheckBillPrinted
    expect(db().prepare(`SELECT COUNT(*) FROM bill_print_jobs`).pluck().get()).toBe(0);
    expect(await scanOf(t.seating_id)).toMatchObject({ bill_id: null, check_bill: null });
    hub.clock.advance(60_000);
    const view = await read<{ totals_default: { total_minor: number } }>(c1, `/queries/bill?seating_id=${t.seating_id}`);
    const printed = ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: t.seating_id } }));
    const at = hub.clock.branchNow();
    expect(db().prepare(`SELECT doc_kind, total_minor FROM bill_print_jobs`).all()).toEqual([{ doc_kind: 'check', total_minor: view.totals_default.total_minor }]);
    hub.clock.advance(60_000);
    expect(await scanOf(t.seating_id)).toMatchObject({ bill_id: printed.events[0]!.stream_id, check_bill: { total_minor: view.totals_default.total_minor, printed_at: at } });
    // a part payment later (⚠️ 05 v1.0.50 S1: was a card started on it): the bill's print still names the check bill
    const opened = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 100, expected_due_minor: CASH_TOTAL }));
    const bill_id = opened.events.find((e) => e.event_type === 'PaymentAdded')!.stream_id;
    expect(await scanOf(t.seating_id)).toMatchObject({ bill_id, check_bill: { total_minor: view.totals_default.total_minor, printed_at: at } });
  });

  // ⚠️ 05 v1.0.54 QA5-14 (R5-14): QA's T4 + T5 #2 — a brand-new bill showed "Check bill printed" and "Print the new
  // check bill" from the paid bill's check print. The state belongs to that bill only.
  it('[05 v1.0.54 QA5-14 R5-14] a new bill on the same table after Paid: check_bill null, no check_printed_at — never the paid bill\'s', async () => {
    await start();
    defaultPrinter();
    const t = fourKarahi(VX.tables.T7);
    const waiter = signIn(hub, STAFF.orderTaker);
    ok(await post(hub, waiter, 'request-bill', 'RequestBill', { table_id: VX.tables.T7, seating_id: t.seating_id }));
    // ⚠️ 05 v1.0.59 QA7-4 (R7-4): the ask prints nothing — the paid bill's check print comes from a Check bill tap
    expect((await read<{ check_bill: unknown }>(c1, `/queries/bill?seating_id=${t.seating_id}`)).check_bill).toBeNull();
    ok(await post(hub, c1, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: t.seating_id } }));
    const first = await read<{ check_bill: unknown; check_printed_at: number | null; splits: Array<{ dues_by_mode: Array<{ mode_id: string; due_minor: number }> }> }>(c1, `/queries/bill?seating_id=${t.seating_id}`);
    expect(first.check_bill).not.toBeNull();
    const due = first.splits[0]!.dues_by_mode.find((d) => d.mode_id === 'cash')!.due_minor;
    const paid = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: due, expected_due_minor: due, tendered_minor: due }));
    const bill_id = paid.events.find((e) => e.event_type === 'PaymentAdded')!.stream_id;
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: due }));
    hub.clock.advance(60_000);
    // the next round on the same seating is a new bill (T4 + T5 #2)
    appendOrder(hub, { order_type: 'dine_in', seating_id: t.seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'R2_NAAN', item_id: FX.naan, quantity: 1 }] });
    const second = await read<{ bill_id: string | null; check_bill: unknown; check_printed_at: number | null }>(c1, `/queries/bill?seating_id=${t.seating_id}`);
    expect(second.bill_id).not.toBe(bill_id);
    expect(second.check_bill).toBeNull();
    expect(second.check_printed_at).toBeNull();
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

// ⚠️ 05 v1.0.54 QA5-4 (R5-4, R5-43, R5-27): QA's T9 split — QAS000015 (Sana, Card Rs …) showed as "Ali · Rs 777", and
// QAS000016 (Ali, cash) sat in Sana's "Paid · my shift". Each paid-list invoice is the invoice itself.
describe('[05 v1.0.54 QA5-4 R5-4 R5-43 R5-27] the Paid list row is the invoice: its payer, amount, time, methods; my shift lists my invoices only', () => {
  type Inv = { invoice_ref: string; split_no: number; total_minor: number; paid_at: number; paid_by_name: string | null; methods: Array<{ mode_id: string }>; mine: boolean };
  type Rows = { bills: Array<{ bill_id: string; invoices: Inv[] }> };
  it('split in two: person 1 by card on Counter 1 (Cashier), person 2 in cash on Counter 2 (Manager)', async () => {
    await start();
    const t = fourKarahi(VX.tables.T4); // QA's T9
    const ref = { seating_id: t.seating_id };
    const splitR = ok(await post(hub, c1, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 }));
    const bill_id = (splitR.result!['bill_id'] as string | undefined) ?? (db().prepare('SELECT bill_id FROM bills WHERE seating_id = ?').pluck().get(t.seating_id) as string);
    const v1 = await read<{ splits: Array<{ split_no: number; dues_by_mode: Array<{ mode_id: string; due_minor: number }> }> }>(c1, `/queries/bill?bill_id=${bill_id}`);
    const card1 = v1.splits.find((x) => x.split_no === 1)!.dues_by_mode.find((d) => d.mode_id === 'card')!.due_minor;
    ok(await pay(c1, { bill_ref: { bill_id }, split_no: 1, mode_id: 'card', amount_minor: card1, expected_due_minor: card1, reference: 'QA1234' }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: card1 }));
    ok(await post(hub, c1, 'stop-paying', 'StopPaying', { bill_id }));
    const v2 = await read<{ splits: Array<{ split_no: number; dues_by_mode: Array<{ mode_id: string; due_minor: number }> }> }>(c2, `/queries/bill?bill_id=${bill_id}`);
    const cash2 = v2.splits.find((x) => x.split_no === 2)!.dues_by_mode.find((d) => d.mode_id === 'cash')!.due_minor;
    ok(await pay(c2, { bill_ref: { bill_id }, split_no: 2, mode_id: 'cash', amount_minor: cash2, expected_due_minor: cash2, tendered_minor: cash2 }));
    ok(await post(hub, c2, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 2, expected_total_minor: cash2 }));

    const all = (await read<Rows>(c1, '/queries/bills-today?state=paid')).bills.find((b) => b.bill_id === bill_id)!;
    expect(all.invoices.map((i) => [i.split_no, i.total_minor, i.paid_by_name, i.methods.map((m) => m.mode_id)])).toEqual([
      [1, card1, 'Cashier', ['card']],
      [2, cash2, 'Manager', ['cash']],
    ]);
    // each its own time (never rewritten to the last payment's)
    expect(all.invoices[0]!.paid_at).toBeLessThanOrEqual(all.invoices[1]!.paid_at);
    // "Paid · my shift": the Cashier sees only split 1, the Manager only split 2 — the shared bill counted once per shift
    const mine1 = (await read<Rows>(c1, '/queries/bills-today?state=paid&shift=mine')).bills.find((b) => b.bill_id === bill_id)!;
    expect(mine1.invoices.map((i) => i.split_no)).toEqual([1]);
    const mine2 = (await read<Rows>(c2, '/queries/bills-today?state=paid&shift=mine')).bills.find((b) => b.bill_id === bill_id)!;
    expect(mine2.invoices.map((i) => i.split_no)).toEqual([2]);
  });
});

// ⚠️ 03c v1.0.29 PQ17-3 (QA17-15 MINOR): the token slip prints the amount to pay — the bill's cash total (tax, charge,
// rounding as the counter charges it), and the card / digital total when it differs — never the items' subtotal
// (QA: Token 1 "4 items - Rs 1,380 … PAY AT COUNTER", the customer paid 1,681).
describe('[03c v1.0.29 PQ17-3] the token slip prints the amount to pay', () => {
  it('four karahis (4,800.00 net): "1 item - Rs 5,568 - <time>" (cash, 16 %) and "Card / digital Rs 5,040" (5 %) — the bill\'s own totals', async () => {
    await start();
    defaultPrinter();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'TK15_K', item_id: FX.piece, quantity: 4 }] });
    const r = db().prepare('SELECT token, business_date, placed_at, pickup_at_ms FROM orders WHERE order_id = ?').get(order_id) as { token: number; business_date: string; placed_at: number; pickup_at_ms: number | null };
    const now = hub.clock.branchNow();
    const out = hub.deps.writer.run((tx) =>
      queueTakeawaySlipOnSubmit(tx, { order_id, adds_to_order_id: null, token: r.token, business_date: r.business_date, placed_at: r.placed_at, pickup_at_ms: r.pickup_at_ms, groups: [{ target_land_ms: now + 600_000, promise_ms: now + 660_000 }], device_id: 'D_NONE', queued_at: null, now }, { config: hub.deps.config, log: { info: () => undefined, warn: () => undefined } as never }),
    ).result;
    expect(out).toMatchObject({ printed: true });
    const payload = db().prepare("SELECT payload FROM print_jobs WHERE kind = 'document' AND order_id = ?").pluck().get(order_id) as string;
    const texts = (JSON.parse(payload) as { doc: { blocks: Array<{ text?: string }> } }).doc.blocks.map((b) => b.text ?? '');
    const view = await read<{ totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(c1, `/queries/bill?order_id=${order_id}`);
    expect(view.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor).toBe(556_800);
    expect(texts.some((t) => /^1 item - Rs 5,568 - \d{1,2}:\d\d [AP]M$/.test(t)), texts.join(' | ')).toBe(true);
    expect(texts).toContain('Card / digital Rs 5,040');
  });
});
