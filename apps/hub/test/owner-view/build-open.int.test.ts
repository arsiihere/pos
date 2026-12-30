// 07 v0.9.2 §3.1–§3.5, §4.1, §7.1 reads 2′, 2″, 12, §7.5; T1 (open session = the live X, an unrefunded return left
// out as the X does), the live block (A6 open bills with ref / label / due_minor; G-11 fiscal acked; to verify) and T5
// (build statement pins: closed 15, open 23, the pricing cache warmed).
import { buildReport } from '@pos/domain';
import { OwnerDaySchemaV1 } from '@pos/events';
import { aBillOpened, aPaymentAdded, anInvoiceCredited, anItemsReturned } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { deskReport } from '../../src/billing/queries/desk-money';
import { loadReportInput } from '../../src/billing/queries/reports';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openSeating, takeawayOrder, VX } from '../billing/fixtures';
import { build, closeDay, closeShift, on, openShift, plainTotals, put, sale, sessionId, STAFF, startOwnerHub, today } from './fixtures';

let hub: TestHub;
beforeEach(async () => {
  hub = await startOwnerHub();
});
afterEach(async () => {
  await hub.close();
});

/** The live X as 05's x-report builds it (statements 1–10), at the hub clock. */
function liveX() {
  const d = today(hub);
  const config = branchConfig()!;
  const input = loadReportInput(hub.deps.db, config, { kind: 'x', z_no: null, business_date: d.business_date, opened_at: d.opened_at, issued_at: hub.clock.branchNow() });
  return { input, report: { ...buildReport(input), ...deskReport(hub.deps.db, config, { day: d.business_date, opened_at: d.opened_at }) } };
}

/** B2 paid Rs 500 with a Rs 150 return whose money has not gone back yet (no refund payment): unrefunded. */
function unrefundedReturn(): void {
  sale(hub, 'B2', 50_000);
  put(
    hub,
    [
      on(anInvoiceCredited(), 'B2', { invoice_id: 'CR_B2', number: 900, invoice_ref: 'AC1-C000900', bill_id: 'B2', business_date: today(hub).business_date, issued_at: hub.clock.branchNow(), ...plainTotals(15_000), payment_ids: [], ref_invoice_id: 'INV_B2', ref_invoice_ref: 'AC1-S000900', closed_by: STAFF.manager, return_id: 'RET_B2' }),
      on(anItemsReturned(), 'B2', { return_id: 'RET_B2', bill_id: 'B2', invoice_id: 'INV_B2', credit_invoice_id: 'CR_B2', credit_minor: 15_000, refunds: [{ mode_id: 'cash', amount_minor: 15_000 }], reason_code: 'cold', requester_staff_id: STAFF.cashier, approver_staff_id: STAFF.manager, alert_id: 'AL_RET_B2' }),
    ],
    STAFF.manager,
  );
}

describe('[07 T1 open, R2] the open session = the live X', () => {
  it('Sales, bills, by_mode, takings, fiscal = the X; an unrefunded return is left out and reported apart', async () => {
    openShift(hub);
    const day = sessionId(hub);
    sale(hub, 'B1', 60_000, { change: 4_000 });
    unrefundedReturn();
    const { report: x } = liveX();
    const { doc } = await build(hub, day);
    expect(OwnerDaySchemaV1.parse(doc)).toEqual(doc);
    expect(doc.meta).toMatchObject({ business_day_id: day, closed: false, closed_at: null, z_no: null });
    expect(doc.sums.money.sales_minor).toBe(x.net_after_credits_minor);
    expect(doc.sums.money.sales_minor).toBe(110_000); // the Rs 150 credit is not refunded yet: the X leaves it out
    expect(doc.sums.money.unrefunded_credits_minor).toBe(15_000);
    expect(doc.sums.money.bills).toBe(x.bills.count);
    expect(doc.sums.money.by_mode).toEqual(x.payments_by_mode.map((m) => ({ mode_name: m.mode_name, net_minor: m.in_minor - m.out_minor })));
    expect(doc.sums.money.takings).toEqual(x.takings_by_taker.map((t) => ({ staff_id: t.staff_id, net_minor: t.amount_minor })));
    expect(hubBilling(branchConfig()!).jurisdiction.adapter_key).toBe('none');
    expect(doc.live!.fiscal).toBeNull(); // QA1 MINOR: no fiscal adapter → no fiscal row (the X still counts its outbox rows)
    expect(doc.live!.flag_minutes).toBe(hubBilling(branchConfig()!).settings.open_bill_flag_minutes);
  });
});

describe('[v0.9.7 §21 Q07-63] payments by staff = the report\'s net takings as is', () => {
  it('a cash refund: Σ staff = Σ payment methods = Sales; the refund comes off its taker once', async () => {
    openShift(hub);
    const day = sessionId(hub);
    sale(hub, 'B1', 60_000);
    sale(hub, 'B2', 50_000, { taker: STAFF.manager });
    // Rs 150 back in cash on B2, paid out by the cashier
    put(hub, [on(aPaymentAdded(), 'B2', { payment_id: 'P_OUT_B2', bill_id: 'B2', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'out', amount_minor: 15_000, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH1' })]);
    put(
      hub,
      [
        on(anInvoiceCredited(), 'B2', { invoice_id: 'CR_B2', number: 900, invoice_ref: 'AC1-C000900', bill_id: 'B2', business_date: today(hub).business_date, issued_at: hub.clock.branchNow(), ...plainTotals(15_000), payment_ids: ['P_OUT_B2'], ref_invoice_id: 'INV_B2', ref_invoice_ref: 'AC1-S000900', closed_by: STAFF.manager, return_id: 'RET_B2' }),
      ],
      STAFF.manager,
    );
    const { report: x } = liveX();
    const { doc } = await build(hub, day);
    const sum = (rows: ReadonlyArray<{ net_minor: number }>) => rows.reduce((n, r) => n + r.net_minor, 0);
    expect(sum(doc.sums.money.by_mode)).toBe(95_000);
    expect(sum(doc.sums.money.takings)).toBe(sum(doc.sums.money.by_mode));
    expect(doc.sums.money.sales_minor).toBe(95_000);
    expect(Object.fromEntries(doc.sums.money.takings.map((t) => [t.staff_id, t.net_minor]))).toEqual({ [STAFF.cashier]: 45_000, [STAFF.manager]: 50_000 });
    expect(x.takings_by_taker.some((t) => (t.out_minor ?? 0) > 0)).toBe(true); // the case the bug needed
  });
});

describe('[07 G-11; QA1 MINOR] live.fiscal', () => {
  it('a fiscal adapter on the branch → the X\'s pending / acked / rejected; none → null', async () => {
    openShift(hub);
    const day = sessionId(hub);
    sale(hub, 'B1', 60_000);
    const entry = currentConfigEntry()!;
    const billing = hubBilling(entry.config);
    const tax_profiles = entry.config.billing?.tax_profiles ?? []; // the build reads no tax profile
    swapBranchConfig({ ...entry, config: { ...entry.config, billing: { ...billing.settings, jurisdiction: { ...billing.jurisdiction, adapter_key: 'PRA' }, tax_profiles } } });
    const { report: x } = liveX();
    const { doc } = await build(hub, day);
    expect(OwnerDaySchemaV1.parse(doc)).toEqual(doc);
    expect(doc.live!.fiscal).toEqual({ pending: x.fiscal.pending, acked: x.fiscal.acked, rejected: x.fiscal.rejected }); // G-11
  });
});

describe('[07 §3.5, §5.3, A6] live: open bills and to verify', () => {
  it('open bills carry ref (bill:, else order:, else seating:), a template label, opened_at and due_minor; Σ due = the X rows; no identifier', async () => {
    const day = sessionId(hub);
    const tw = takeawayOrder(hub, { prefix: 'OB' }); // a bill-less takeaway key
    openSeating(hub, { table_id: VX.tables.T4, seating_id: 'SEAT_OPEN' });
    put(hub, [on(aBillOpened(), 'B_OPEN', { bill_id: 'B_OPEN', seating_id: 'SEAT_OPEN' })]);
    const { input } = liveX();
    const { doc } = await build(hub, day);
    const rows = input.open_bill_rows;
    expect(rows.length).toBeGreaterThan(0);
    const refOf = (r: (typeof rows)[number]) => (r.bill_id !== null ? `bill:${r.bill_id}` : r.order_id !== null ? `order:${r.order_id}` : `seating:${r.seating_id}`);
    expect(doc.live!.open_bills.map((b) => b.ref).sort()).toEqual(rows.map(refOf).sort());
    expect(doc.live!.open_bills.reduce((n, b) => n + b.due_minor, 0)).toBe(rows.reduce((n, r) => n + r.due_minor, 0)); // A6: = the desk's Still open
    const byRef = new Map(doc.live!.open_bills.map((b) => [b.ref, b]));
    expect(byRef.get(`order:${tw.order_id}`)).toMatchObject({ kind: 'no_bill', label: `#${tw.token}` });
    expect(byRef.get('bill:B_OPEN')).toMatchObject({ kind: 'bill', label: expect.stringMatching(/^Table /) });
    for (const b of doc.live!.open_bills) expect(Object.keys(b).sort()).toEqual(['due_minor', 'kind', 'label', 'opened_at', 'ref']);
  });
});

describe('[07 §3.5] live to verify', () => {
  it('count and value = the X unverified block; oldest_at = the oldest such payment (read 12)', async () => {
    openShift(hub);
    const day = sessionId(hub);
    sale(hub, 'B1', 60_000);
    hub.clock.advance(60_000);
    sale(hub, 'B2', 30_000);
    // a wallet payment still to verify (as a static QR mode's PaymentAdded leaves it): the projection's state
    hub.deps.db.prepare("UPDATE bill_payments SET verify_state = 'unverified' WHERE payment_id IN ('P_B1', 'P_B2')").run();
    const { report: x } = liveX();
    expect(x.unverified.count).toBe(2);
    const { doc } = await build(hub, day);
    const firstAt = hub.deps.db.prepare("SELECT added_at FROM bill_payments WHERE payment_id = 'P_B1'").pluck().get() as number;
    expect(doc.live!.to_verify).toEqual({ count: 2, value_minor: 90_000, oldest_at: firstAt });
  });
});

describe('[07 T5] build statement pins (§7.1): closed 15, open 23 (⚠️ 17 v0.4 C-33: + the forms; 15 v0.3 O-37: + the purchases; closed also 16 v0.2 K-7: + the sheet of the day)', () => {
  it('closed 15; open 23 with the pricing cache warmed; BEGIN / COMMIT not counted', async () => {
    openShift(hub);
    const day = sessionId(hub);
    sale(hub, 'B1', 60_000);
    takeawayOrder(hub, { prefix: 'PN' });
    const config = branchConfig()!;
    const run = () => readOwnerInputs(hub.deps.ownerReadDb, config, day, { now: hub.clock.branchNow(), utc_offset_ms: 0 });
    await run(); // warms the pricing cache
    const counter = statementCounter(hub.deps.ownerReadDb);
    await run();
    expect(counter.count).toBe(23);

    for (const o of hub.deps.db.prepare("SELECT order_id FROM orders WHERE billed_at IS NULL AND cancelled_at IS NULL").pluck().all() as string[]) put(hub, [{ stream_type: 'order', stream_id: o, event_type: 'OrderCancelled', payload: { order_id: o } }], STAFF.manager);
    closeShift(hub);
    await closeDay(hub);
    counter.reset();
    await run();
    expect(counter.count).toBe(15); // ⚠️ 17 v0.4 C-33: + the forms (was 14); 16 v0.2 K-7: + the day's sheet; 15 v0.3 O-37: + the purchases (was 12)
  });
});
