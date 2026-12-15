// 07 v0.9.2 §3.4, §3.5, §7.1 reads 9, 11 (and the read-12 label facts), §7.5; test T3 on the hub: a closed day whose
// leakage comes from the stored Z (discount, reopen, return, cash short) and from reads 9 (void, comp net of its removal,
// unpaid handover) and 11 (waste at its frozen raw cost). Events appended through the hub's real writer and projections.
import { aBillClosedEmpty, aBillOpened, aBillReopened, aDiscountApplied, anInvoiceCredited, anInvoiceIssued, anItemsReturned, aPaymentAdded, aShiftCounted, aShiftDifferenceExplained } from '@pos/events/testing';
import { OwnerDaySchemaV1 } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { branchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { dealX2, post, signIn, takeawayOrder } from '../voids/fixtures';
import { build, closeDay, type Draft, closeShift, on, openShift, plainTotals, put, sessionId, STAFF, startOwnerHub, today, zReport } from './fixtures';

let hub: TestHub;
afterEach(async () => {
  await hub?.close();
});

type Report = { net_after_credits_minor: number; bills: { count: number; average_minor: number }; full_refunds: { count: number }; payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number }>; takings_by_taker: Array<{ staff_id: string; amount_minor: number }>; sales: { discounts: { value_minor: number }; taxes: Array<{ payment_class: string; tax_code: string; tax_profile_id: string; rate_bp: number; label: string; tax_minor: number }> }; credits: { value_minor: number }; reopens: { value_minor: number }; comps: { value_minor: number; removals: { value_minor: number } } };
const OI = (order_id: string, event_type: string, payload: Record<string, unknown>): Draft => ({ stream_type: 'order', stream_id: order_id, event_type, payload });
const unitPrice = (line: string) => hub.deps.db.prepare('SELECT unit_price_minor FROM order_lines WHERE order_item_id = ?').pluck().get(line) as number;

/** The 05 patch test's day (T27): a discounted, paid bill B1 reopened; B2 with a partial return; SH1 short by Rs 10. */
function moneyDay(): void {
  const d = today(hub).business_date;
  openShift(hub, 'SH1');
  put(hub, [on(aBillOpened(), 'B1', { bill_id: 'B1', seating_id: 'SEAT_B1' })]);
  put(hub, [on(aDiscountApplied(), 'B1', { bill_id: 'B1', reason_code: 'Eid-Offer', requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, amount_minor: 10_000 })]);
  put(hub, [on(aPaymentAdded(), 'B1', { payment_id: 'P1', bill_id: 'B1', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: 90_000, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH1' })]);
  put(hub, [on(anInvoiceIssued(), 'B1', { invoice_id: 'INV_B1', number: 101, invoice_ref: 'AC1-S000101', bill_id: 'B1', split_no: 1, business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(90_000, 10_000), payment_ids: ['P1'] })]);
  put(
    hub,
    [
      on(aBillReopened(), 'B1', { bill_id: 'B1', order_ids: ['O_B1'], requester_staff_id: STAFF.manager }),
      on(anInvoiceCredited(), 'B1', { invoice_id: 'CR_B1', number: 101, invoice_ref: 'AC1-C000101', bill_id: 'B1', business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(90_000), payment_ids: [], ref_invoice_id: 'INV_B1', ref_invoice_ref: 'AC1-S000101', closed_by: STAFF.manager }),
    ],
    STAFF.manager,
  );
  put(hub, [on(aBillOpened(), 'B2', { bill_id: 'B2', seating_id: 'SEAT_B2' })]);
  put(hub, [on(aPaymentAdded(), 'B2', { payment_id: 'P2', bill_id: 'B2', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: 50_000, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH1' })]);
  put(hub, [on(anInvoiceIssued(), 'B2', { invoice_id: 'INV_B2', number: 102, invoice_ref: 'AC1-S000102', bill_id: 'B2', split_no: 1, business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(50_000), payment_ids: ['P2'] })]);
  put(
    hub,
    [
      on(anInvoiceCredited(), 'B2', { invoice_id: 'CR_B2', number: 102, invoice_ref: 'AC1-C000102', bill_id: 'B2', business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(15_000), payment_ids: [], ref_invoice_id: 'INV_B2', ref_invoice_ref: 'AC1-S000102', closed_by: STAFF.manager, return_id: 'RET_B2' }),
      on(anItemsReturned(), 'B2', { return_id: 'RET_B2', bill_id: 'B2', invoice_id: 'INV_B2', credit_invoice_id: 'CR_B2', credit_minor: 15_000, refunds: [{ mode_id: 'cash', amount_minor: 15_000 }], reason_code: 'cold', requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, alert_id: 'AL_RET_B2' }),
    ],
    STAFF.manager,
  );
  put(hub, [on(aShiftCounted(), 'SH1', { shift_id: 'SH1', counted_minor: 24_000, expected_minor: 25_000, variance_minor: -1_000, by_staff_id: STAFF.cashier })]);
  put(hub, [on(aShiftDifferenceExplained(), 'SH1', { shift_id: 'SH1', reason_code: 'count_again' })]);
  closeShift(hub, 'SH1');
  put(hub, [{ stream_type: 'shift', stream_id: 'SH1', event_type: 'ShiftVarianceSignedOff', payload: { shift_id: 'SH1', outcome: 'approved', alert_id: 'AL_VAR_SH1', approver_staff_id: STAFF.manager, business_date: d } }], STAFF.manager);
}

/** Void, comp + its removal, unpaid hand-over (read 9) on takeaways; a raw waste at a frozen cost (read 11). */
function lineDay(): { voided: { order_id: string; line: string; token: number }; comped: string; kept: string; handed: string } {
  const voided = takeawayOrder(hub, { prefix: 'VO' });
  const comp = takeawayOrder(hub, { prefix: 'CO' });
  const gone = takeawayOrder(hub, { prefix: 'CG' });
  const handed = takeawayOrder(hub, { prefix: 'UH' });
  put(hub, [OI(voided.order_id, 'ItemVoided', { order_item_id: voided.line, units: 1, requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, reason_code: 'quality', note: 'VOID-NOTE-SECRET' })], STAFF.manager);
  put(hub, [OI(comp.order_id, 'LineComped', { order_item_id: comp.line, units: 1, value_minor: 3_000, reason_code: 'quality', comp_category: 'staff_meal', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null })], STAFF.manager);
  put(hub, [OI(gone.order_id, 'LineComped', { order_item_id: gone.line, units: 1, value_minor: 2_000, reason_code: 'quality', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null })], STAFF.manager);
  put(hub, [OI(gone.order_id, 'LineCompRemoved', { order_item_id: gone.line, units: 1, comp_minor: 2_000, reason_code: 'wrong_line', has_note: false, note_id: null, requester_staff_id: STAFF.manager, approver_staff_id: null, alert_id: null })], STAFF.manager);
  put(hub, [OI(handed.order_id, 'UnpaidHandoverApproved', { order_id: handed.order_id, alert_id: 'AL_UH', approved_by_staff_id: STAFF.manager, due_minor: 4_400 })], STAFF.cashier);
  const day = sessionId(hub);
  put(
    hub,
    [
      {
        stream_type: 'inventory',
        stream_id: 'waste:W1',
        event_type: 'WasteRecorded',
        payload: { waste_id: 'W1', business_day_id: day, business_date: today(hub).business_date, stage: 'raw', stock_item_id: 'SI_BEEF', stock_unit: 'g', unit_name: 'g', qty_num: 500, qty_den: 1, conv_num: 1, conv_den: 1, qty_stock_units: 500, reason: 'spoiled', note: 'WASTE-NOTE-SECRET', unit_cost_micro: '2500000', unit_cost_source: 'mwa' },
      },
      {
        // G-7: cooked waste freezes no cost; it is counted, not valued
        stream_type: 'inventory',
        stream_id: 'waste:W2',
        event_type: 'WasteRecorded',
        payload: { waste_id: 'W2', business_day_id: day, business_date: today(hub).business_date, stage: 'cooked', stock_item_id: 'SI_KARAHI', stock_unit: 'piece', unit_name: 'piece', qty_num: 1, qty_den: 1, conv_num: 1, conv_den: 1, qty_stock_units: 1, reason: 'burnt', unit_cost_micro: null, unit_cost_source: null },
      },
    ],
    STAFF.manager,
  );
  // the takeaways are not billed: cancelled so the day can close (order_cancelled feeds no leak and is not read, G-6)
  for (const o of [voided.order_id, comp.order_id, gone.order_id, handed.order_id]) put(hub, [OI(o, 'OrderCancelled', { order_id: o })], STAFF.manager);
  // an order on two bills (a reopen set): its void row is still one row (T3)
  hub.deps.db.prepare('INSERT INTO bill_orders (bill_id, order_id) VALUES (?, ?), (?, ?)').run('B1', voided.order_id, 'B2', voided.order_id);
  return { voided, comped: comp.line, kept: comp.line, handed: handed.order_id };
}

describe('07 owner build: leakage, cash and waste (§3.4, §3.5, §7.1 reads 9, 11; T3)', () => {
  it('T3 on a closed day: report kinds = the Z; reads 9 / 11 kinds; splits + Other = value; one row per audit act', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    moneyDay();
    const l = lineDay();
    await closeDay(hub);
    const { doc } = await build(hub, day);
    expect(() => OwnerDaySchemaV1.parse(doc)).not.toThrow();
    // G-6 (owner 2026-12-12): read 9 does not read item_removed / order_cancelled (the day cancels 4 orders)
    const read = await readOwnerInputs(hub.deps.ownerReadDb, branchConfig()!, day, { now: hub.clock.branchNow(), utc_offset_ms: 0 });
    expect(new Set(read!.inputs.audit.map((a) => a.action))).toEqual(new Set(['item_voided', 'line_comped', 'comp_removed', 'bill_items_returned', 'unpaid_handover_approved']));
    const z = zReport(hub, 1) as { sales: { discounts: { value_minor: number } }; reopens: { value_minor: number }; credits: { value_minor: number }; comps: { value_minor: number; removals: { value_minor: number } } };
    const k = doc.sums.leaks;

    // report-first kinds (R4), each once
    expect(k.discount).toMatchObject({ value_minor: z.sales.discounts.value_minor, by_reason: { 'Eid-Offer': 10_000 } });
    expect(k.reopen.value_minor).toBe(z.reopens.value_minor);
    expect(k.reopen.count).toBe(1);
    expect(k.return).toMatchObject({ value_minor: z.credits.value_minor - z.reopens.value_minor, count: 1, by_reason: { cold: 15_000 }, by_approver: { [STAFF.manager]: 15_000 } });
    expect(k.cash_short).toMatchObject({ value_minor: 1_000, by_reason: { count_again: 1_000 } });
    expect(doc.sums.evidence.cash_short).toEqual([expect.objectContaining({ ref: 'shift:SH1', reason_code: 'count_again' })]);
    expect(doc.sums.cash.shifts).toEqual([expect.objectContaining({ shift_id: 'SH1', staff_id: STAFF.cashier, variance_minor: -1_000, reason_code: 'count_again' })]);

    // A5: comp = comps − removals
    expect(k.comp).toMatchObject({ value_minor: z.comps.value_minor - z.comps.removals.value_minor, count: 1, unattributed_minor: 0 });
    expect(k.comp.value_minor).toBe(3_000);
    expect(k.comp.by_reason).toEqual({ staff_meal: 3_000 }); // v0.9.3: comp_category, not the payload reason
    expect(doc.sums.evidence.comp.map((e) => e.ref)).toEqual([`line:${l.kept}`]);

    // void: units × unit price (no refund given); one row though its order is on two bills; not after a print
    expect(k.void).toMatchObject({ value_minor: unitPrice(l.voided.line), count: 1, after_print_count: 0, by_reason: { quality: unitPrice(l.voided.line) } });
    expect(doc.sums.evidence.void).toEqual([expect.objectContaining({ ref: `line:${l.voided.line}`, label: 'Naan × 1', after_print: false, requester_id: STAFF.cashier, approver_id: STAFF.manager })]);

    // unpaid hand-over: the approved due; a takeaway's label is its token
    expect(k.unpaid_handover).toMatchObject({ value_minor: 4_400, count: 1, by_approver: { [STAFF.manager]: 4_400 } });
    expect(doc.sums.evidence.unpaid_handover).toEqual([expect.objectContaining({ ref: `order:${l.handed}`, label: expect.stringMatching(/^#\d+$/) })]);

    // waste: 500 g at 2.5 minor / g (2 500 000 µ-minor)
    expect(k.waste).toMatchObject({ value_minor: 1_250, count: 1, by_reason: { spoiled: 1_250 } });
    expect(doc.sums.waste).toEqual({ by_reason: { spoiled: 1_250 }, by_item: { SI_BEEF: 1_250 }, unvalued_count: 1 });

    for (const kind of Object.keys(k) as Array<keyof typeof k>) {
      const leak = k[kind];
      expect(Object.values(leak.by_requester).reduce((n, v) => n + v, 0) + leak.unattributed_minor, kind).toBe(leak.value_minor);
    }
    const text = JSON.stringify(doc);
    expect(text).not.toContain('VOID-NOTE-SECRET');
    expect(text).not.toContain('WASTE-NOTE-SECRET');
  });

  it('[07 T1 / T3, after PR #707 (05 v1.0.93 D7F-7)] a day with a cash refund AND a cancellation: money = the Z; report kinds = the Z; a bill closed empty with no credit is no refund', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    moneyDay(); // B2: a return refunded in cash; B1: a reopen
    const l = lineDay(); // 4 takeaways cancelled
    // a cancellation: a bill opened, its order cancelled before payment, the bill closed empty with no credit invoice
    put(hub, [on(aBillOpened(), 'B_CX', { bill_id: 'B_CX', seating_id: 'SEAT_CX' })]);
    put(hub, [on(aBillClosedEmpty(), 'B_CX', { bill_id: 'B_CX', seating_id: 'SEAT_CX', credit_invoice_ids: [], alert_id: undefined })], STAFF.manager);
    await closeDay(hub);
    const { doc } = await build(hub, day);
    expect(OwnerDaySchemaV1.parse(doc)).toEqual(doc);
    const z = zReport(hub, 1) as unknown as Report;
    expect(z.full_refunds.count).toBe(0); // D7F-7: the cancellation is no full refund
    expect(z.credits.value_minor).toBeGreaterThan(0);
    // T1: money = the Z
    const m = doc.sums.money;
    expect(m.sales_minor).toBe(z.net_after_credits_minor);
    expect(m.bills).toBe(z.bills.count);
    expect(m.bills_average_minor).toBe(z.bills.average_minor);
    expect(m.credits_minor).toBe(z.credits.value_minor);
    expect(m.taxes).toEqual(z.sales.taxes.map(({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor }) => ({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor })));
    expect(m.by_mode).toEqual(z.payments_by_mode.map((x) => ({ mode_name: x.mode_name, net_minor: x.in_minor - x.out_minor })));
    expect(m.takings).toEqual(z.takings_by_taker.map((t) => ({ staff_id: t.staff_id, net_minor: t.amount_minor })));
    expect(m.takings.reduce((n, t) => n + t.net_minor, 0)).toBe(m.by_mode.reduce((n, x) => n + x.net_minor, 0)); // Q07-63: the refund once
    expect(m.hours.reduce((n, h) => n + h.sales_minor, 0) + m.h_over.sales_minor).toBe(m.sales_minor);
    // T3: report kinds = the Z
    const k = doc.sums.leaks;
    expect(k.discount.value_minor).toBe(z.sales.discounts.value_minor);
    expect(k.reopen.value_minor).toBe(z.reopens.value_minor);
    expect(k.return).toMatchObject({ value_minor: z.credits.value_minor - z.reopens.value_minor, count: 1 });
    expect(k.comp.value_minor).toBe(z.comps.value_minor - z.comps.removals.value_minor);
    expect(k.void).toMatchObject({ value_minor: unitPrice(l.voided.line), count: 1 }); // the cancelled orders add no void (G-6)
  });

  it('A2 after_print (read 9): a void of a line a printed check showed → true; a line added after that print → false', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const shown = takeawayOrder(hub, { prefix: 'SH' });
    hub.clock.advance(1_000);
    const t = hub.clock.branchNow();
    const db = hub.deps.db;
    put(hub, [on(aBillOpened(), 'B_P', { bill_id: 'B_P', seating_id: 'SEAT_BP' })]);
    db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_P', ?)").run(shown.order_id);
    db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('J1', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
    db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('J1', 'B_P', 'check', ?)").run(t);
    hub.clock.advance(1_000);
    const later = takeawayOrder(hub, { prefix: 'LA' });
    db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_P', ?)").run(later.order_id);
    hub.clock.advance(1_000);
    put(hub, [OI(shown.order_id, 'ItemVoided', { order_item_id: shown.line, units: 1, reason_code: 'quality' })], STAFF.manager);
    put(hub, [OI(later.order_id, 'ItemVoided', { order_item_id: later.line, units: 1, reason_code: 'quality' })], STAFF.manager);
    for (const o of [shown.order_id, later.order_id]) put(hub, [OI(o, 'OrderCancelled', { order_id: o })], STAFF.manager);
    await closeDay(hub);
    const { doc } = await build(hub, day);
    expect(doc.sums.evidence.void.map((e) => [e.ref, e.after_print])).toEqual([
      [`line:${later.line}`, false],
      [`line:${shown.line}`, true],
    ]);
    expect(doc.sums.leaks.void).toMatchObject({ count: 2, after_print_count: 1, after_print_minor: unitPrice(shown.line) });
  });

  it('[07 v0.9.6 §20 Q-5] read 9 takes item_removed only for a line a printed check showed: Void value, after_print (E6 reads it); a removal before any print stays out (G-6); read 9 stays one statement (T5 pins)', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const shown = takeawayOrder(hub, { prefix: 'RS' });
    hub.clock.advance(1_000);
    const t = hub.clock.branchNow();
    const db = hub.deps.db;
    put(hub, [on(aBillOpened(), 'B_R', { bill_id: 'B_R', seating_id: 'SEAT_BR' })]);
    db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_R', ?)").run(shown.order_id);
    db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('JR', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
    db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('JR', 'B_R', 'check', ?)").run(t);
    hub.clock.advance(1_000);
    const unshown = takeawayOrder(hub, { prefix: 'RU' }); // never on a printed check
    hub.clock.advance(1_000);
    put(hub, [OI(shown.order_id, 'ItemRemoved', { order_item_id: shown.line })], STAFF.cashier);
    put(hub, [OI(unshown.order_id, 'ItemRemoved', { order_item_id: unshown.line })], STAFF.cashier);
    for (const o of [shown.order_id, unshown.order_id]) put(hub, [OI(o, 'OrderCancelled', { order_id: o })], STAFF.manager);
    await closeDay(hub);
    const read = await readOwnerInputs(hub.deps.ownerReadDb, branchConfig()!, day, { now: hub.clock.branchNow(), utc_offset_ms: 0 });
    expect(read!.inputs.audit.filter((a) => a.action === 'item_removed').map((a) => [a.order_item_id, a.after_print])).toEqual([[shown.line, true]]);
    const { doc } = await build(hub, day);
    expect(doc.sums.evidence.void.map((e) => [e.ref, e.after_print, e.requester_id])).toEqual([[`line:${shown.line}`, true, STAFF.cashier]]);
    expect(doc.sums.leaks.void).toMatchObject({ value_minor: unitPrice(shown.line), count: 1, after_print_count: 1, after_print_minor: unitPrice(shown.line) });
  });

  it('[final kit Q07-98] an item removed during the reopen of a PAID bill is no void: it is in Bills reopened only (C-3); leakage counts it once (T3); read 9 stays one statement', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const d = today(hub).business_date;
    const db = hub.deps.db;
    openShift(hub, 'SH_RF');
    const o = takeawayOrder(hub, { prefix: 'RF' });
    const price = unitPrice(o.line);
    hub.clock.advance(1_000);
    const t = hub.clock.branchNow();
    put(hub, [on(aBillOpened(), 'B_RF', { bill_id: 'B_RF', seating_id: 'SEAT_RF' })]);
    db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_RF', ?)").run(o.order_id);
    db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('J_RF', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
    db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('J_RF', 'B_RF', 'check', ?)").run(t);
    hub.clock.advance(1_000);
    put(hub, [on(aPaymentAdded(), 'B_RF', { payment_id: 'P_RF', bill_id: 'B_RF', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: price, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH_RF' })]);
    put(hub, [on(anInvoiceIssued(), 'B_RF', { invoice_id: 'INV_RF', number: 201, invoice_ref: 'AC1-S000201', bill_id: 'B_RF', split_no: 1, business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(price), payment_ids: ['P_RF'] })]);
    hub.clock.advance(1_000);
    // the paid bill is reopened (its sale credited), then the item is removed and the money given back
    put(
      hub,
      [
        on(aBillReopened(), 'B_RF', { bill_id: 'B_RF', order_ids: [o.order_id], requester_staff_id: STAFF.manager }),
        on(anInvoiceCredited(), 'B_RF', { invoice_id: 'CR_RF', number: 201, invoice_ref: 'AC1-C000201', bill_id: 'B_RF', business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(price), payment_ids: [], ref_invoice_id: 'INV_RF', ref_invoice_ref: 'AC1-S000201', closed_by: STAFF.manager }),
      ],
      STAFF.manager,
    );
    hub.clock.advance(1_000);
    put(hub, [OI(o.order_id, 'ItemRemoved', { order_item_id: o.line })], STAFF.cashier);
    put(hub, [on(aPaymentAdded(), 'B_RF', { payment_id: 'P_RF_OUT', bill_id: 'B_RF', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'out', amount_minor: price, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH_RF' })]);
    put(hub, [OI(o.order_id, 'OrderCancelled', { order_id: o.order_id })], STAFF.manager);
    closeShift(hub, 'SH_RF');
    await closeDay(hub);
    const read = await readOwnerInputs(hub.deps.ownerReadDb, branchConfig()!, day, { now: hub.clock.branchNow(), utc_offset_ms: 0 });
    expect(read!.inputs.audit.filter((a) => a.action === 'item_removed')).toEqual([]);
    const { doc } = await build(hub, day);
    const z = zReport(hub, 1) as unknown as Report;
    const k = doc.sums.leaks;
    expect(k.void).toMatchObject({ value_minor: 0, count: 0, after_print_count: 0 });
    expect(doc.sums.evidence.void).toEqual([]);
    expect(k.reopen).toMatchObject({ value_minor: z.reopens.value_minor, count: 1 });
    expect(k.reopen.value_minor).toBe(price);
    expect(k.return.value_minor).toBe(z.credits.value_minor - z.reopens.value_minor); // C-3: 0, "Returns: None"
    expect(k.return.value_minor).toBe(0);
  });

  it('[final kit Q07-100] a weighed void: read 9 carries the line\'s sale unit; its evidence label is "<name> · weighed", no "× N"', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const w = takeawayOrder(hub, { prefix: 'WV' });
    hub.deps.db.prepare("UPDATE order_lines SET sale_unit = 'g', quantity = 1250 WHERE order_item_id = ?").run(w.line); // a weighed line (1.25 kg)
    put(hub, [OI(w.order_id, 'ItemVoided', { order_item_id: w.line, units: 1, requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, reason_code: 'quality' })], STAFF.manager);
    put(hub, [OI(w.order_id, 'OrderCancelled', { order_id: w.order_id })], STAFF.manager);
    await closeDay(hub);
    const { doc } = await build(hub, day);
    expect(doc.sums.evidence.void.map((e) => e.label)).toEqual(['Naan · weighed']);
  });

  it('[re-check F2] a pay-later takeaway bill (bill key, no bill_orders row) after a check print: Still open names it "#<token>", as the X does', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const open = takeawayOrder(hub, { prefix: 'PL' });
    const db = hub.deps.db;
    db.prepare("UPDATE orders SET bill_key = 'KEY_PL' WHERE order_id = ?").run(open.order_id);
    put(hub, [on(aBillOpened(), 'B_PL', { bill_id: 'B_PL', scope: 'key', seating_id: null, bill_key: 'KEY_PL', order_type: 'takeaway' })]);
    expect(db.prepare("SELECT COUNT(*) FROM bill_orders WHERE bill_id = 'B_PL'").pluck().get()).toBe(0);
    hub.clock.advance(1_000);
    const t = hub.clock.branchNow();
    db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('JPL', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
    db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('JPL', 'B_PL', 'check', ?)").run(t);
    const token = db.prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(open.order_id) as number;
    expect(token).toEqual(expect.any(Number));
    const { doc } = await build(hub, day); // the bill is still open
    expect(doc.live!.open_bills.filter((b) => b.ref === 'bill:B_PL').map((b) => b.label)).toEqual([`#${token}`]);
  });

  it('[v0.9.7 §21 Q07-68] an open takeaway: the check print is found by the line\'s order (its bill key), so the removal counts before payment', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const open = takeawayOrder(hub, { prefix: 'OT' });
    const db = hub.deps.db;
    db.prepare("UPDATE orders SET bill_key = 'KEY_OT' WHERE order_id = ?").run(open.order_id);
    put(hub, [on(aBillOpened(), 'B_OT', { bill_id: 'B_OT', scope: 'key', seating_id: null, bill_key: 'KEY_OT', order_type: 'takeaway' })]);
    expect(db.prepare("SELECT COUNT(*) FROM bill_orders WHERE bill_id = 'B_OT'").pluck().get()).toBe(0); // pay later: no bill_orders row yet
    hub.clock.advance(1_000);
    const t = hub.clock.branchNow();
    db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('JOT', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
    db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('JOT', 'B_OT', 'check', ?)").run(t);
    hub.clock.advance(1_000);
    put(hub, [OI(open.order_id, 'ItemRemoved', { order_item_id: open.line })], STAFF.cashier);
    const { doc } = await build(hub, day); // the bill is still open
    expect(doc.sums.evidence.void.map((e) => [e.ref, e.after_print])).toEqual([[`line:${open.line}`, true]]);
    expect(doc.sums.leaks.void).toMatchObject({ count: 1, after_print_count: 1, after_print_minor: unitPrice(open.line) });
  });
  it('[07 v0.9.8 §22 Q-21] a bill reopened and not paid again adds no bill: Σ order-type bills = Σ hour bills = the Z\'s bills; read 3 stays one statement', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    moneyDay(); // B1 paid, reopened (its credit names INV_B1, no return), not paid again; B2 paid with a partial return
    await closeDay(hub);
    const z = zReport(hub, 1) as { bills: { count: number } };
    expect(z.bills.count).toBe(1);
    const { doc } = await build(hub, day);
    const m = doc.sums.money;
    expect(m.bills).toBe(1);
    expect(Object.values(m.order_type).reduce((n, v) => n + v.bills, 0)).toBe(1);
    expect(m.hours.reduce((n, v) => n + v.bills, 0) + m.h_over.bills).toBe(1);
  });

  it('[07 v0.9.8 §22 Q07-76] a removed (after a printed check) or voided deal is ONE evidence row with the deal\'s name and price; its parts are no rows; the count counts top-level lines', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const removed = dealX2(hub, { prefix: 'DR' }); // header ×2 (Karahi combo), karahi part ×2, naan part ×4
    const voided = dealX2(hub, { prefix: 'DV' });
    hub.clock.advance(1_000);
    const t = hub.clock.branchNow();
    const db = hub.deps.db;
    put(hub, [on(aBillOpened(), 'B_D', { bill_id: 'B_D', seating_id: 'SEAT_BD' })]);
    db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_D', ?)").run(removed.order_id);
    db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('JD', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
    db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('JD', 'B_D', 'check', ?)").run(t);
    hub.clock.advance(1_000);
    const lines = (o: { deal: string; karahiPart: string; naanPart: string }) => [[o.deal, 2], [o.karahiPart, 2], [o.naanPart, 4]] as const;
    // 02b's cascade: one event per line, the header first (planRemove / planVoid)
    put(hub, lines(removed).map(([order_item_id, units]) => OI(removed.order_id, 'ItemRemoved', { order_item_id, units })), STAFF.cashier);
    put(hub, lines(voided).map(([order_item_id, units]) => OI(voided.order_id, 'ItemVoided', { order_item_id, units, reason_code: 'quality' })), STAFF.manager);
    const price = 2 * unitPrice(removed.deal);
    expect(price).toBeGreaterThan(0);
    const { doc } = await build(hub, day);
    expect(doc.sums.evidence.void.map((e) => [e.ref, e.label, e.value_minor, e.after_print])).toEqual([
      [`line:${voided.deal}`, 'Karahi combo × 2', price, false],
      [`line:${removed.deal}`, 'Karahi combo × 2', price, true],
    ]);
    expect(doc.sums.leaks.void).toMatchObject({ value_minor: 2 * price, count: 2, after_print_count: 1, after_print_minor: price });
  });
  it('[07 v0.9.9 §23 Q-22] a deal part folds into its deal\'s row whatever the order or action: a RemoveItems listing a part before its deal (part row first), and a part voided before the deal is removed', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const first = dealX2(hub, { prefix: 'PF' }); // header ×2, karahi part ×2, naan part ×4
    const mixed = dealX2(hub, { prefix: 'PM' });
    hub.clock.advance(1_000);
    const t = hub.clock.branchNow();
    const db = hub.deps.db;
    put(hub, [on(aBillOpened(), 'B_PF', { bill_id: 'B_PF', seating_id: 'SEAT_PF' })]);
    for (const o of [first.order_id, mixed.order_id]) db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_PF', ?)").run(o);
    db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('JPF', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
    db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('JPF', 'B_PF', 'check', ?)").run(t);
    hub.clock.advance(1_000);
    const manager = signIn(hub, STAFF.manager);
    // the real command, entries [naan part, deal]: 02b writes one ItemRemoved per line in first-touch order → the part's row comes first
    const r1 = await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: first.order_id, lines: [{ order_item_id: first.naanPart }, { order_item_id: first.deal }] });
    expect(r1.status, JSON.stringify(r1.error)).toBe(200);
    expect(r1.events.filter((e) => e.event_type === 'ItemRemoved').map((e) => e.payload['order_item_id'])).toEqual([first.naanPart, first.deal, first.karahiPart]);
    // a part voided first (its own action), then the deal removed: the cascade takes the parts' live units only
    put(hub, [OI(mixed.order_id, 'ItemVoided', { order_item_id: mixed.naanPart, units: 4, reason_code: 'quality' })], STAFF.manager);
    hub.clock.advance(1_000);
    const r2 = await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: mixed.order_id, lines: [{ order_item_id: mixed.deal }] });
    expect(r2.status, JSON.stringify(r2.error)).toBe(200);
    const price = 2 * unitPrice(first.deal);
    const { doc } = await build(hub, day);
    expect(doc.sums.evidence.void.map((e) => [e.ref, e.label, e.value_minor, e.after_print])).toEqual([
      [`line:${mixed.deal}`, 'Karahi combo × 2', price, true],
      [`line:${first.deal}`, 'Karahi combo × 2', price, true],
    ]);
    expect(doc.sums.leaks.void).toMatchObject({ value_minor: 2 * price, count: 2, after_print_count: 2, after_print_minor: 2 * price });
  });
});
