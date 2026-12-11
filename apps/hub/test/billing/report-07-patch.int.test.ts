// 07 v0.9.1 §4.3 (05 patch, owner Y-4; R29 additive), T27: the report fields 07 reads instead of the audit log, taken
// from the statements `loadReportInput` already runs (no new statement): statement 1 (INVOICES) the discount's
// `recorded_at`, statement 5 (DAY_EVENTS) the reopen's audit `recorded_at`, statement 2 (SHIFTS) the counter's
// ShiftDifferenceExplained reason. Money is in-test events appended through the hub's real writer and projections.
// Amounts are PKR minor units.
import { buildReport } from '@pos/domain';
import type { EventDraft, PosEvent } from '@pos/events';
import { aBillOpened, aBillReopened, aDiscountApplied, anInvoiceCredited, anInvoiceIssued, anItemsReturned, aPaymentAdded, aShiftClosed, aShiftCounted, aShiftDifferenceExplained, aShiftOpened } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadReportInput } from '../../src/billing/queries/reports';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { append as appendRaw } from '../voids/fixtures';
import { post, signIn, STAFF, startBilling, takeawayOrder } from './fixtures';

let hub: TestHub;
beforeEach(async () => {
  hub = await startBilling();
});
afterEach(async () => {
  await hub.close();
});

type Draft = Omit<EventDraft, 'occurred_at' | 'actor_id' | 'device_id' | 'schema_version'>;
const on = (e: PosEvent, stream_id: string, payload: Record<string, unknown>): Draft => ({ stream_type: e.stream_type, stream_id, event_type: e.event_type, payload: { ...e.payload, ...payload } });
const put = (drafts: Draft[], actor: string = STAFF.cashier): PosEvent[] => appendRaw(hub, drafts, { actor });
const today = () => hub.deps.state.get().business_day!;
const recordedAt = (event_id: string) => hub.deps.db.prepare('SELECT recorded_at FROM events WHERE event_id = ?').pluck().get(event_id) as number;

function plain(total: number, discount = 0) {
  return {
    lines: [{ ...(anInvoiceIssued().payload['lines'] as Array<Record<string, unknown>>)[0], base_minor: total + discount, unit_price_minor: total + discount, taxes: [] }],
    service_charge: null,
    subtotal_minor: total + discount,
    discount_minor: discount,
    service_charge_minor: 0,
    taxes: [],
    rounding_minor: 0,
    total_minor: total,
  };
}

/** A discounted, paid and closed bill B1, then reopened (one credit); a counted shift with an explained difference. */
function day(): { discountEvent: string; reopenEvent: string } {
  put([on(aShiftOpened(), 'SH1', { shift_id: 'SH1', staff_id: STAFF.cashier, drawer_device_id: null, float_minor: 0, business_date: today().business_date })]);
  put([on(aBillOpened(), 'B1', { bill_id: 'B1', seating_id: 'SEAT_B1' })]);
  const [disc] = put([on(aDiscountApplied(), 'B1', { bill_id: 'B1', reason_code: 'Eid-Offer', requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, amount_minor: 10_000 })]);
  put([on(aPaymentAdded(), 'B1', { payment_id: 'P1', bill_id: 'B1', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: 90_000, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH1' })]);
  put([on(anInvoiceIssued(), 'B1', { invoice_id: 'INV_B1', number: 1, invoice_ref: 'AC1-S000001', bill_id: 'B1', split_no: 1, business_date: today().business_date, issued_at: hub.clock.branchNow(), ...plain(90_000, 10_000), payment_ids: ['P1'] })]);
  const [reo] = put(
    [
      on(aBillReopened(), 'B1', { bill_id: 'B1', order_ids: ['O_B1'], requester_staff_id: STAFF.manager }),
      on(anInvoiceCredited(), 'B1', { invoice_id: 'CR_B1', number: 1, invoice_ref: 'AC1-C000001', bill_id: 'B1', business_date: today().business_date, issued_at: hub.clock.branchNow(), ...plain(90_000), payment_ids: [], ref_invoice_id: 'INV_B1', ref_invoice_ref: 'AC1-S000001', closed_by: STAFF.manager }),
    ],
    STAFF.manager,
  );
  put([on(aShiftCounted(), 'SH1', { shift_id: 'SH1', counted_minor: 89_000, expected_minor: 90_000, variance_minor: -1_000, by_staff_id: STAFF.cashier })]);
  put([on(aShiftDifferenceExplained(), 'SH1', { shift_id: 'SH1', reason_code: 'count_again' })]);
  return { discountEvent: disc!.event_id, reopenEvent: reo!.event_id };
}

describe('[07 T27] 05 patch fields from the existing statements (07 §4.3 rows 1, 3, 7)', () => {
  it('the input carries the discount time, the reopen time and the shift reason; loadReportInput x 9 / z 6 statements hold', () => {
    const { discountEvent, reopenEvent } = day();
    const d = today();
    const counter = statementCounter(hub.deps.db);
    const at = hub.clock.branchNow();
    const xIn = loadReportInput(hub.deps.db, branchConfig()!, { kind: 'x', z_no: null, business_date: d.business_date, opened_at: d.opened_at, issued_at: at });
    expect(counter.count).toBe(9); // 07 §4.1: loadReportInput x = 9 (pricing cached); the X's 10th is deskReport
    counter.reset();
    const zIn = loadReportInput(hub.deps.db, branchConfig()!, { kind: 'z', z_no: 1, business_date: d.business_date, opened_at: d.opened_at, issued_at: at });
    expect(counter.count).toBe(6);

    for (const input of [xIn, zIn]) {
      expect(input.invoices.find((i) => i.invoice_id === 'INV_B1')!.discount).toMatchObject({ reason_code: 'Eid-Offer', at: recordedAt(discountEvent) });
      expect(input.reopens).toEqual([expect.objectContaining({ reopen_id: reopenEvent, at: recordedAt(reopenEvent) })]);
      expect(input.shifts.map((s) => [s.shift_id, s.reason_code])).toEqual([['SH1', 'count_again']]);
    }
    const z = buildReport(zIn);
    expect(z.sales.discounts.entries).toEqual([expect.objectContaining({ reason_code: 'Eid-Offer', bill_id: 'B1', at: recordedAt(discountEvent) })]);
    expect(z.reopens.entries).toEqual([expect.objectContaining({ at: recordedAt(reopenEvent) })]);
    expect(z.shifts).toEqual([expect.objectContaining({ shift_id: 'SH1', reason_code: 'count_again' })]);
  });
});

/** B2: a paid bill with one partial return (InvoiceCredited with return_id, then its ItemsReturned: reason cold). */
function returnDay(): void {
  put([on(aBillOpened(), 'B2', { bill_id: 'B2', seating_id: 'SEAT_B2' })]);
  put([on(aPaymentAdded(), 'B2', { payment_id: 'P2', bill_id: 'B2', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: 50_000, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH1' })]);
  put([on(anInvoiceIssued(), 'B2', { invoice_id: 'INV_B2', number: 2, invoice_ref: 'AC1-S000002', bill_id: 'B2', split_no: 1, business_date: today().business_date, issued_at: hub.clock.branchNow(), ...plain(50_000), payment_ids: ['P2'] })]);
  put([
    on(anInvoiceCredited(), 'B2', { invoice_id: 'CR_B2', number: 2, invoice_ref: 'AC1-C000002', bill_id: 'B2', business_date: today().business_date, issued_at: hub.clock.branchNow(), ...plain(15_000), payment_ids: [], ref_invoice_id: 'INV_B2', ref_invoice_ref: 'AC1-S000002', closed_by: STAFF.manager, return_id: 'RET_B2' }),
    on(anItemsReturned(), 'B2', { return_id: 'RET_B2', bill_id: 'B2', invoice_id: 'INV_B2', credit_invoice_id: 'CR_B2', credit_minor: 15_000, refunds: [{ mode_id: 'cash', amount_minor: 15_000 }], reason_code: 'cold', requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, alert_id: 'AL_RET_B2' }),
  ], STAFF.manager);
}

describe('[07 T27] open_bill_rows on the X only (07 §4.3 row 9, §4.1)', () => {
  it('the X input returns the open-bills rows it already reads (bill rows and a bill-less key); the Z none; no extra statement; never in the report', () => {
    day(); // B1 reopened: an open bill row
    const tw = takeawayOrder(hub, { prefix: 'OB' }); // an unbilled takeaway: a bill-less key row
    const d = today();
    const counter = statementCounter(hub.deps.db);
    const xIn = loadReportInput(hub.deps.db, branchConfig()!, { kind: 'x', z_no: null, business_date: d.business_date, opened_at: d.opened_at, issued_at: hub.clock.branchNow() });
    expect(counter.count).toBe(9);
    const rows = xIn.open_bill_rows;
    expect(rows.map((r) => [r.bill_id, r.order_id === null ? null : 'order', r.order_type]).sort()).toEqual([
      ['B1', null, expect.any(String)],
      [null, 'order', 'takeaway'],
    ].sort());
    expect(rows.find((r) => r.bill_id === null)).toMatchObject({ order_id: tw.order_id, seating_id: null, opened_at: expect.any(Number) });
    for (const r of rows) expect(Object.keys(r)).toEqual(expect.arrayContaining(['bill_id', 'seating_id', 'order_id', 'order_type', 'opened_at']));
    expect('open_bill_rows' in buildReport(xIn)).toBe(false);
    const zIn = loadReportInput(hub.deps.db, branchConfig()!, { kind: 'z', z_no: 1, business_date: d.business_date, opened_at: d.opened_at, issued_at: hub.clock.branchNow() });
    expect(zIn.open_bill_rows).toEqual([]);
  });
});

describe('[07 T27] Close day appends a Z carrying every 05 patch field (07 §4.3, N-1)', () => {
  it('the real CloseBusinessDay parses (ZReportIssuedPayload, strict) and appends the Z; z_reports = the event', async () => {
    const config = branchConfig()!;
    swapBranchConfig({ config: { ...config, day_min_gap_hours: 0 }, snapshotHash: 'h'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
    const { discountEvent, reopenEvent } = day();
    returnDay();
    put([on(aShiftClosed(), 'SH1', { shift_id: 'SH1', closed_by: STAFF.cashier })]);
    put([{ stream_type: 'shift', stream_id: 'SH1', event_type: 'ShiftVarianceSignedOff', payload: { shift_id: 'SH1', outcome: 'approved', alert_id: 'AL_VAR_SH1', approver_staff_id: STAFF.manager, business_date: today().business_date } }], STAFF.manager);
    const manager = signIn(hub, STAFF.manager);
    const closed = await post(hub, manager, 'close-business-day', 'CloseBusinessDay', {});
    expect(closed.status, JSON.stringify(closed.error)).toBe(200);
    const issued = closed.events.find((e) => e.event_type === 'ZReportIssued')!;
    const report = issued.payload['report'] as ReturnType<typeof buildReport>;
    expect(report.sales.discounts.entries).toEqual([expect.objectContaining({ reason_code: 'Eid-Offer', bill_id: 'B1', at: recordedAt(discountEvent) })]);
    expect(report.reopens.entries).toEqual([expect.objectContaining({ at: recordedAt(reopenEvent), reason_code: expect.any(String), value_minor: 90_000, bill_id: 'B1' })]);
    expect(report.returns_by_reason).toEqual({ cold: { count: 1, value_minor: 15_000 } });
    expect(report.shifts).toEqual([expect.objectContaining({ shift_id: 'SH1', reason_code: 'count_again' })]);
    const row = hub.deps.db.prepare('SELECT report_json FROM z_reports').pluck().get() as string;
    expect(JSON.parse(row)).toEqual(report);
  });
});
