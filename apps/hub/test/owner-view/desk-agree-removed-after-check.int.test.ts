// ⚠️ 05 v1.0.94 D7G-2 × 07 v0.9.9 (§20 Q-5, Q07-98; 05-plan §13): the agreement — on ONE day's fixture data, 07's
// after-print void count and value (read 9 + `foldOwnerDay`: `leaks.void.after_print_count` / `after_print_minor`, E6)
// equal the desk's "Removed after check bill" rows and their amount (audit-log `after_check` on `item_removed` rows, the
// Money trail's kind). Both through their real code: the desk's rule reuses 07's ORDER_CHECK_SHOWED_BEFORE. The day
// holds no real void, so 07's after-print count is its removals only. Pattern: build-leaks.int.test.ts.
import { aBillOpened, aBillReopened, anInvoiceCredited, anInvoiceIssued, aPaymentAdded } from '@pos/events/testing';
import { BillRouteSet, PrinterSaved } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { TestHub } from '../helpers/test-hub';
import { FX, post, signIn, takeawayOrder, waitingT4 } from '../voids/fixtures';
import { build, closeShift, type Draft, on, openShift, plainTotals, put, sessionId, STAFF, startOwnerHub, today } from './fixtures';

let hub: TestHub;
afterEach(async () => {
  await hub?.close();
});

const OI = (order_id: string, event_type: string, payload: Record<string, unknown>): Draft => ({ stream_type: 'order', stream_id: order_id, event_type, payload });
const unitPrice = (line: string) => hub.deps.db.prepare('SELECT unit_price_minor FROM order_lines WHERE order_item_id = ?').pluck().get(line) as number;
let job = 0;
/** a check bill of `bill_id` printed now and acked 10 ms later (as 07's own tests write it) */
function printedCheck(bill_id: string): void {
  const t = hub.clock.branchNow();
  const id = `JAG${++job}`;
  hub.deps.db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES (?, 'document', 'PR1', '{}', ?, ?)").run(id, t, t + 10);
  hub.deps.db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES (?, ?, 'check', ?)").run(id, bill_id, t);
}
/** a counter printer, the default bill route (the cart check bill prints on it) */
function counterPrinter(): void {
  hub.clock.advance(1_000);
  const branch_id = hub.deps.config.provisioned!.branch_id;
  const hubEvent = (event_type: string, schema_version: number, payload: Record<string, unknown>) => ({ stream_type: 'hub' as const, stream_id: branch_id, event_type, schema_version, payload, occurred_at: hub.clock.branchNow(), actor_id: STAFF.manager, device_id: 'D_FIXTURE' });
  hub.deps.writer.run((tx) =>
    tx.append([
      hubEvent(PrinterSaved.eventType, PrinterSaved.version, PrinterSaved.payload.parse({ printer_id: 'P_CTR', name: 'Counter', connection: 'lan', address: '192.168.1.30:9100', paper_width_mm: 80, archived: false }) as Record<string, unknown>),
      hubEvent(BillRouteSet.eventType, BillRouteSet.version, BillRouteSet.payload.parse({ scope: 'default', ref_id: '', printer_id: 'P_CTR' }) as Record<string, unknown>),
    ] as never),
  );
}

/** the desk's Money trail rows of the kind, read as the desk reads them (GET /queries/audit-log) */
async function deskRows(): Promise<Array<{ order_id: string; amount_minor: number }>> {
  const manager = signIn(hub, STAFF.manager);
  const now = hub.clock.branchNow();
  const res = await hub.app.inject({ method: 'GET', url: `/queries/audit-log?from=${now - 86_400_000}&to=${now + 1}&limit=200`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { entries: Array<{ action: string; after_check: boolean | null; order_id: string; amount_minor: number }> } }).data.entries
    .filter((e) => e.action === 'item_removed' && e.after_check === true)
    .map((e) => ({ order_id: e.order_id, amount_minor: e.amount_minor }));
}

describe('[05 v1.0.94 D7G-2 × 07 §20 Q-5 / Q07-98] 07 after-print void count and value = desk "Removed after check bill" count and amount (one day)', () => {
  it('dine-in after a check print: counts in both; takeaway after a CART check print, before any print, during the reopen of a paid bill: in neither', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const d = today(hub).business_date;
    const manager = signIn(hub, STAFF.manager);
    openShift(hub, 'SH_AG');
    counterPrinter();

    // 1 dine-in (T4): its seating's bill, a check printed, then the line removed (RemoveItems): counts
    const dine = waitingT4(hub, { prefix: 'AGD' });
    hub.clock.advance(1_000);
    put(hub, [on(aBillOpened(), 'B_AGD', { bill_id: 'B_AGD', seating_id: dine.seating_id })]);
    printedCheck('B_AGD');
    hub.clock.advance(1_000);
    const r1 = await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: dine.order_id, seating_id: dine.seating_id, lines: [{ order_item_id: dine.line }] });
    expect(r1.status, JSON.stringify(r1.error)).toBe(200);

    // 2 takeaway: the CART check bill printed (real PrintCartCheckBill), then the order sent, then a line removed
    const cart = await post(hub, manager, 'print-cart-check-bill', 'PrintCartCheckBill', { draft: { order_type: 'takeaway', lines: [{ key: 'C1', item_id: FX.naan, quantity: 1 }] } });
    expect(cart.status, JSON.stringify(cart.error)).toBe(200);
    hub.deps.db.prepare('UPDATE print_jobs SET acked_at = created_at + 10 WHERE acked_at IS NULL').run(); // the printer acks the paper
    hub.clock.advance(1_000);
    const sent = await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: 'O_AGC', order_type: 'takeaway', lines: [{ order_item_id: 'AGC_N', item_id: FX.naan, quantity: 1 }] });
    expect(sent.status, JSON.stringify(sent.error)).toBe(200);
    hub.clock.advance(1_000);
    const r2 = await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: 'O_AGC', lines: [{ order_item_id: 'AGC_N' }] });
    expect(r2.status, JSON.stringify(r2.error)).toBe(200);

    // 3 takeaway, no check ever printed, removed: in neither
    const plain = takeawayOrder(hub, { prefix: 'AGN' });
    hub.clock.advance(1_000);
    const r3 = await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: plain.order_id, lines: [{ order_item_id: plain.line }] });
    expect(r3.status, JSON.stringify(r3.error)).toBe(200);

    // 4 a check printed, the bill paid, reopened (its sale credited), then the line removed: part of the reopen, in neither
    const paid = takeawayOrder(hub, { prefix: 'AGP' });
    const price = unitPrice(paid.line);
    hub.clock.advance(1_000);
    put(hub, [on(aBillOpened(), 'B_AGP', { bill_id: 'B_AGP', seating_id: 'SEAT_AGP' })]);
    hub.deps.db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_AGP', ?)").run(paid.order_id);
    printedCheck('B_AGP');
    hub.clock.advance(1_000);
    put(hub, [on(aPaymentAdded(), 'B_AGP', { payment_id: 'P_AGP', bill_id: 'B_AGP', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: price, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH_AG' })]);
    put(hub, [on(anInvoiceIssued(), 'B_AGP', { invoice_id: 'INV_AGP', number: 501, invoice_ref: 'AC1-S000501', bill_id: 'B_AGP', split_no: 1, business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(price), payment_ids: ['P_AGP'] })]);
    hub.clock.advance(1_000);
    put(
      hub,
      [
        on(aBillReopened(), 'B_AGP', { bill_id: 'B_AGP', order_ids: [paid.order_id], requester_staff_id: STAFF.manager }),
        on(anInvoiceCredited(), 'B_AGP', { invoice_id: 'CR_AGP', number: 501, invoice_ref: 'AC1-C000501', bill_id: 'B_AGP', business_date: d, issued_at: hub.clock.branchNow(), ...plainTotals(price), payment_ids: [], ref_invoice_id: 'INV_AGP', ref_invoice_ref: 'AC1-S000501', closed_by: STAFF.manager }),
      ],
      STAFF.manager,
    );
    hub.clock.advance(1_000);
    put(hub, [OI(paid.order_id, 'ItemRemoved', { order_item_id: paid.line })], STAFF.cashier);
    put(hub, [on(aPaymentAdded(), 'B_AGP', { payment_id: 'P_AGP_OUT', bill_id: 'B_AGP', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'out', amount_minor: price, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH_AG' })]);
    put(hub, [OI(paid.order_id, 'OrderCancelled', { order_id: paid.order_id })], STAFF.manager);

    // the desk's trail (today's)
    const desk = await deskRows();
    closeShift(hub, 'SH_AG');
    const { doc } = await build(hub, day); // the day still open (T4's held line), as 07's Q07-68 test builds it
    const v = doc.sums.leaks.void;

    // the case-by-case facts, then the agreement
    expect(desk.map((r) => r.order_id)).toEqual([dine.order_id]);
    expect(doc.sums.evidence.void.filter((e) => e.after_print === true).map((e) => e.ref)).toEqual([`line:${dine.line}`]);
    expect(v.after_print_count).toBe(1);
    expect(v.after_print_count).toBe(desk.length);
    expect(v.after_print_minor).toBe(desk.reduce((n, r) => n + r.amount_minor, 0));
    expect(v.after_print_minor).toBeGreaterThan(0);
  });

  it('the printer acks the check at the very ms of the removal: "before" is strictly before, so neither counts it (one rule: the desk reuses 07\'s ORDER_CHECK_SHOWED_BEFORE)', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const manager = signIn(hub, STAFF.manager);
    const o = takeawayOrder(hub, { prefix: 'AGE' });
    hub.clock.advance(1_000);
    put(hub, [on(aBillOpened(), 'B_AGE', { bill_id: 'B_AGE', seating_id: 'SEAT_AGE' })]);
    hub.deps.db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_AGE', ?)").run(o.order_id);
    printedCheck('B_AGE');
    const r = await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: o.order_id, lines: [{ order_item_id: o.line }] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    hub.deps.db.prepare("UPDATE print_jobs SET acked_at = (SELECT recorded_at FROM audit_entries WHERE action = 'item_removed') WHERE job_id IN (SELECT job_id FROM bill_print_jobs WHERE bill_id = 'B_AGE')").run();
    const desk = await deskRows();
    const { doc } = await build(hub, day);
    expect(doc.sums.leaks.void.after_print_count ?? 0).toBe(0);
    expect(desk).toEqual([]); // was 1 under the desk's own "acked at or before" (fail-first on 8ac17e0c2's rule)
  });
});
