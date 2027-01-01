// 05 §6.26 `GET /queries/x-report` and `GET /queries/z-reports?business_date?|cursor&limit` (task 26b), B26, R-83,
// R-84. Permission `view-reports` (any grant: a read cannot be approved, as §6.23a / §6.27), the grant before any read.
//
// The X is the open day built through 26a's pure `buildReport` from the rows of fixed statements (§6.26: X ≤ 8; ⚠️ 05 v1.0.40 DG-12: X 10):
//   1 invoices of the day (both series) with their tax rows, outbox state, the discount of a discounted sale
//     (the bill's last DiscountApplied before the invoice, by the events (stream_type, stream_id, seq) index) and a
//     credit's reason (the bill's last BillReopened before it);
//   2 the day's shifts with their takings;
//   3 petty-cash rows of the day's shifts + the advances not settled (any day);
//   4 the day's variance sign-offs + the pending sign-offs (any date);
//   5 the day's audit rows for voids, comps, comp removals, reopens, credits and full refunds (the events they map,
//     joined by event_id; "of the day" = after the day's BusinessDayOpened by seq (its audit row `day_opened`), the
//     recorded_at bound (01a S33: the same order as seq) only lets the action index narrow the range);
//   6 carried forward (live payments on open splits now), brought forward (the last earlier Z's carried forward: nothing
//     moves money between a close and the next open) and the carried orders of the day and of the previous day;
//   7–9 open bills (X only): §6.2's openBills, branch-wide (⚠️ 05 v1.0.40 DG-12, B10: one source with the Cash desk);
//   10 ⚠️ 05 v1.0.41 DB-4, DB-5: the day's unverified static QR payments and the card settlement (desk-money.ts deskReport);
//   11 the staff names of every staff id in the report, from `staff_names` (X only; H16-5: names at render only).
// The Z build (`loadReportInput` with kind 'z', task 25's appender, §6.25 ≤ 6) runs statements 1–6 only.
// The Z list is 1 statement with a cursor (F §6.3), the stored `ZReportIssued.report` and its staff names, and
// (05 v1.0.32 R-93) each Z's `print` state in the same statement.
// Logs carry ids only: `buildReport`'s warnings go to the hub log as { code, reopen_id, credit_invoice_id }.
import { suppliersReport } from '../../suppliers/report.js';
import { deliveryReport } from './delivery-report.js';
import { heldItems, kitchenOpen, unbilledOrders, type HeldBill, type KitchenOpen, type UnbilledOrder } from '../lanes/day-close.js';
import { MANAGER_REQUEST_FILTER } from '../manager-requests.js';
import { buildReport, creditDeliveryChargeMinor, DomainError, SUPPLIER_PAYMENT_CATEGORY, SUPPLIER_PAYMENT_NAME, type ReportDeliveryOpen, type ReportDocInput, type ReportInput, type ReportWarning } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { tableLabel } from '../../kds/details.js';
import { SEATING_TABLES_JSON, tablesIdentifier } from '../identifier.js';
import type { DocumentJobState } from '../../print/document-jobs.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { hubBilling } from '../defaults.js';
import { deskReport, afterCloseOfShift, notReceivedOfShift } from './desk-money.js';
import { deskIdentifier, openBills, type OpenBillRow } from './open-bills.js';
import { NOT_PRINTED_WHEN } from '../../print/not-printed.js';
import { NONE_ADAPTER_KEY } from '../fiscal/none.js';
import { closedDayWithoutSheet, openDayCount, type InventoryCountView, type InventorySheetView, type ReminderFailed } from '../../inventory/not-counted.js';

type Warn = (w: ReportWarning) => void;

// ------------------------------------------------------------------------------------------------ statements

// 1. The day's invoices (invoices_day). The discount and the credit reason come from the bill's own stream, before the
// invoice's event (the outbox row's ord = that event's seq), so a discount applied on an earlier day still counts.
const INVOICES = `
SELECT i.invoice_id, i.series, i.bill_id, i.ref_invoice_id, i.subtotal_minor, i.discount_minor, i.service_charge_minor, i.rounding_minor,
       i.total_minor, f.state AS fiscal_state, f.adapter_key, -- ⚠️ 05 v1.0.101 FB-3: the snapshot key names the authority
       (SELECT json_group_array(json_object('tax_code', t.tax_code, 'label', t.label, 'tax_profile_id', t.tax_profile_id,
               'payment_class', t.payment_class, 'rate_bp', t.rate_bp, 'tax_minor', t.tax_minor))
          FROM invoice_taxes t WHERE t.invoice_id = i.invoice_id) AS taxes,
       CASE WHEN i.series = 'sale' AND i.discount_minor > 0 THEN (
         SELECT json_object('reason_code', json_extract(e.payload, '$.reason_code'),
                'requester_staff_id', json_extract(e.payload, '$.requester_staff_id'),
                'approver_staff_id', json_extract(e.payload, '$.approver_staff_id'),
                -- ⚠️ 05 v1.0.79 QA18-8: the decision, so a split bill's parts count its discount once
                'decision_id', e.event_id,
                -- ⚠️ 07 v0.9.1 §4.3 row 1 (05 patch, owner Y-4; R29 additive): when it was decided
                'at', e.recorded_at)
           FROM events e WHERE e.stream_type = 'bill' AND e.stream_id = i.bill_id AND e.seq < f.ord AND e.event_type = 'DiscountApplied'
          ORDER BY e.seq DESC LIMIT 1) END AS discount,
       CASE WHEN i.series = 'credit' THEN COALESCE(
         -- ⚠️ 05 v1.0.41 DB-12: a return's partial credit takes its return's reason (ItemsReturned, right after it)
         (SELECT json_extract(e.payload, '$.reason_code')
            FROM events e WHERE e.stream_type = 'bill' AND e.stream_id = i.bill_id AND e.seq > f.ord AND e.event_type = 'ItemsReturned'
             AND json_extract(e.payload, '$.credit_invoice_id') = i.invoice_id),
         (SELECT json_extract(e.payload, '$.reason_code')
           FROM events e WHERE e.stream_type = 'bill' AND e.stream_id = i.bill_id AND e.seq < f.ord AND e.event_type = 'BillReopened'
          ORDER BY e.seq DESC LIMIT 1)) END AS credit_reason_code,
       -- ⚠️ 05 v1.0.48 R2-Q2 (QB-2, QB-12): a return's credit note whose money has not gone back yet (RecordReturnRefund)
       CASE WHEN i.series = 'credit' THEN EXISTS (SELECT 1 FROM bill_returns br WHERE br.credit_invoice_id = i.invoice_id AND br.refunded_at IS NULL) ELSE 0 END AS unrefunded,
       -- ⚠️ 05 DZ-7 (owner D-4 2026-12-21, 12 v1.6 R-2): the invoice's own delivery-charge lines (doc_json, the branch's
       -- charge item), after discount — read here, so the report stays at its statement count (+0)
       (SELECT COALESCE(SUM(json_extract(l.value, '$.base_minor') - json_extract(l.value, '$.discount_minor')), 0)
          FROM json_each(i.doc_json, '$.lines') l WHERE json_extract(l.value, '$.item_id') = @charge_item_id) AS delivery_charge_minor,
       -- ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): a return's credit note names its return's approver (the Returns line); +0
       CASE WHEN i.series = 'credit' THEN (SELECT br.approver_staff_id FROM bill_returns br WHERE br.credit_invoice_id = i.invoice_id) END AS return_approver_staff_id
FROM invoices i JOIN fiscal_outbox f ON f.invoice_id = i.invoice_id -- R-85: the f.ord bound below needs the row
WHERE i.business_date = @day
  -- ⚠️ 05 v1.0.24 (R-85): this session only (a date may hold two): the invoice event after the day's BusinessDayOpened
  AND f.ord > (SELECT MAX(d.seq) FROM audit_entries d WHERE d.action = 'day_opened')
ORDER BY i.invoice_id`;
interface InvoiceRow {
  invoice_id: string;
  series: 'sale' | 'credit';
  bill_id: string;
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  rounding_minor: number;
  total_minor: number;
  fiscal_state: ReportInput['invoices'][number]['fiscal_state'] | null;
  /** ⚠️ 05 v1.0.101 FB-3 */
  adapter_key: string;
  taxes: string;
  discount: string | null;
  credit_reason_code: string | null;
  /** ⚠️ 05 v1.0.48 QB-6 */
  ref_invoice_id: string | null;
  /** ⚠️ 05 v1.0.48 QB-2: 1 = a return's credit not refunded yet */
  unrefunded: number;
  /** ⚠️ 05 DZ-7: Σ the delivery-charge lines (0 = none, or no charge item in the snapshot) */
  delivery_charge_minor: number;
  /** ⚠️ 05 v1.0.103 D-19: a return's credit note — its return's approver; null otherwise */
  return_approver_staff_id: string | null;
}

// 2. The day's shifts (shifts_day) with their takings rows.
const SHIFTS = `
SELECT s.shift_id, s.staff_id, s.float_minor, s.counted_minor, s.variance_minor, s.count_skipped,
       s.opened_at, s.closed_at, -- ⚠️ 05 v1.0.62 QA9-20 (R9-20)
       -- ⚠️ 05 v1.0.54 R5-39: expected cash is CASH only; the shift's wallet money marked Not received is its own line
       s.expected_cash_minor, ${notReceivedOfShift('s.shift_id')} AS not_received_minor,
       ${afterCloseOfShift('s.shift_id')} AS after_close, -- ⚠️ 05 v1.0.57 P8 (R6-10)
       s.variance_state,
       (SELECT json_group_array(json_object('mode_id', t.mode_id, 'taken_by_staff_id', t.taken_by_staff_id,
               'in_minor', t.in_minor, 'out_minor', t.out_minor, 'change_minor', t.change_minor))
          FROM shift_takings t WHERE t.shift_id = s.shift_id) AS takings,
       -- ⚠️ 07 v0.9.1 §4.3 row 7 (05 patch, owner Y-4; R29 additive): the counter's reason, statement 4's own subquery
       (SELECT json_extract(e.payload, '$.reason_code') FROM events e WHERE e.stream_type = 'shift' AND e.stream_id = s.shift_id AND e.event_type = 'ShiftDifferenceExplained' ORDER BY e.seq DESC LIMIT 1) AS reason_code
FROM shifts s WHERE s.business_date = @day AND s.opened_at >= @opened_at -- R-85: shifts of this session (no shift spans a close)
ORDER BY s.shift_id`;
interface ShiftRow {
  shift_id: string;
  staff_id: string;
  float_minor: number;
  expected_cash_minor: number;
  /** ⚠️ 05 v1.0.54 R5-39 */
  not_received_minor: number;
  counted_minor: number | null;
  variance_minor: number | null;
  count_skipped: number;
  variance_state: 'pending' | 'approved' | 'disputed' | null;
  takings: string;
  /** ⚠️ 05 v1.0.57 P8 */
  after_close: string | null;
  /** ⚠️ 05 v1.0.62 QA9-20 */
  opened_at: number;
  closed_at: number | null;
  /** ⚠️ 07 v0.9.1 §4.3 row 7: the latest ShiftDifferenceExplained reason (null: none) */
  reason_code: string | null;
}

// 3. Petty cash on the day's shifts (petty_cash_shift) + every advance not settled (petty_cash_open).
const PETTY = `
SELECT 'day' AS src, p.kind, p.amount_minor, p.category_id, p.advance_staff_id, p.at
  FROM shifts s JOIN petty_cash p ON p.shift_id = s.shift_id WHERE s.business_date = @day AND s.opened_at >= @opened_at -- R-85
UNION ALL
SELECT 'open', p.kind, p.amount_minor, p.category_id, p.advance_staff_id, p.at
  FROM petty_cash p WHERE p.kind = 'advance' AND p.settled_at IS NULL`;
interface PettyRow {
  src: 'day' | 'open';
  kind: string;
  amount_minor: number;
  category_id: string | null;
  advance_staff_id: string | null;
  at: number;
}

// 4. Sign-offs answered in the day, any shift date (shift_signoffs_day) + pending sign-offs, any date (shifts_signoff_pending).
const SIGNOFFS = `
SELECT 'done' AS src, s.business_date AS shift_date, s.staff_id, s.variance_minor, o.outcome, o.approver_staff_id, o.signed_at,
       (SELECT json_extract(e.payload, '$.reason_code') FROM events e WHERE e.stream_type = 'shift' AND e.stream_id = s.shift_id AND e.event_type = 'ShiftDifferenceExplained' ORDER BY e.seq DESC LIMIT 1) AS reason_code -- ⚠️ 05 v1.0.62 QA9-3 (R9-3): the counter's reason (index events_stream)
  FROM shift_signoffs o JOIN shifts s ON s.shift_id = o.shift_id WHERE o.business_date = @day AND o.signed_at >= @opened_at -- R-85
UNION ALL
SELECT 'pending', s.business_date, s.staff_id, s.variance_minor, NULL, NULL, NULL,
       (SELECT json_extract(e.payload, '$.reason_code') FROM events e WHERE e.stream_type = 'shift' AND e.stream_id = s.shift_id AND e.event_type = 'ShiftDifferenceExplained' ORDER BY e.seq DESC LIMIT 1)
  FROM shifts s WHERE s.variance_state = 'pending'`;
interface SignoffRow {
  src: 'done' | 'pending';
  shift_date: string;
  staff_id: string;
  variance_minor: number | null;
  outcome: string | null;
  approver_staff_id: string | null;
  signed_at: number | null;
  /** ⚠️ 05 v1.0.62 QA9-3: the latest explanation's reason code (null: none) */
  reason_code: string | null;
}

// 5. The day's audit rows (audit_entries_action) for voids, comps, comp removals, reopens, credits and full refunds,
// with the events they map (by event_id), after the day's BusinessDayOpened seq; a BillClosedEmpty with the totals of
// its credit invoices.
// ⚠️ 05 v1.0.80 QA19-21: a return's credit (InvoiceCredited with `return_id`) that leaves every live sale invoice of its
// bill returned in full (by units, its own and the earlier returns' lines) is a full refund too, with the totals of the
// bill's return credits up to it (`credit_totals`) and whether one of them has not been given back yet (`unrefunded`:
// the X counts a return's credit once its money went back, R2-Q2). Statement 5 stays one statement.
// ⚠️ 05 v1.0.86 QA23-7: only when every return of the bill up to it was a Whole bill ask (`whole_bill` in its request's
// values, return-items `wholeBillAsk`) — a bill emptied by item returns is not a full refund.
const RETURN_CREDITS = `FROM bill_returns br JOIN invoices c ON c.invoice_id = br.credit_invoice_id
          WHERE br.bill_id = json_extract(e.payload, '$.bill_id') AND c.number <= json_extract(e.payload, '$.number')`;
const DAY_EVENTS = `
SELECT e.seq, e.event_id, e.event_type, e.payload,
       a.recorded_at, -- ⚠️ 07 v0.9.1 §4.3 row 3 (05 patch, owner Y-4; R29 additive): a reopen's time
       CASE WHEN e.event_type = 'BillClosedEmpty' THEN (
         SELECT json_group_array(c.total_minor) FROM invoices c
          WHERE c.invoice_id IN (SELECT value FROM json_each(e.payload, '$.credit_invoice_ids')))
            WHEN e.event_type = 'InvoiceCredited' AND json_extract(e.payload, '$.return_id') IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM invoices s, json_each(s.doc_json, '$.lines') l
          WHERE s.bill_id = json_extract(e.payload, '$.bill_id') AND s.series = 'sale' AND s.credited_by IS NULL
            AND json_extract(l.value, '$.units') > (
              SELECT COALESCE(SUM(rl.units), 0) FROM bill_returns br JOIN bill_return_lines rl ON rl.return_id = br.return_id
                JOIN invoices c ON c.invoice_id = br.credit_invoice_id
               WHERE br.invoice_id = s.invoice_id AND rl.order_item_id = json_extract(l.value, '$.order_item_id')
                 AND c.number <= json_extract(e.payload, '$.number')))
            -- ⚠️ 05 v1.0.86 QA23-7: and every return of the bill up to it was a Whole bill ask (never item returns)
            AND NOT EXISTS (
         SELECT 1 ${RETURN_CREDITS} AND NOT EXISTS (
           SELECT 1 FROM alerts al WHERE al.alert_id = br.alert_id AND json_extract(al.values_json, '$.whole_bill') = 1)) THEN (
         SELECT json_group_array(c.total_minor) ${RETURN_CREDITS}) END AS credit_totals,
       CASE WHEN e.event_type = 'InvoiceCredited' AND json_extract(e.payload, '$.return_id') IS NOT NULL THEN EXISTS (
         SELECT 1 ${RETURN_CREDITS} AND br.refunded_at IS NULL) ELSE 0 END AS unrefunded,
       -- ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): a return-void — an ItemVoided whose alert is an approved return's
       -- (12 v1.5 D-6 return-voids.ts stamps the return_items request's alert_id); out of the Voids line. Still 1 statement.
       CASE WHEN e.event_type = 'ItemVoided' AND json_extract(e.payload, '$.alert_id') IS NOT NULL THEN EXISTS (
         SELECT 1 FROM bill_returns rv WHERE rv.alert_id = json_extract(e.payload, '$.alert_id')) ELSE 0 END AS return_void
FROM audit_entries a JOIN events e ON e.event_id = a.event_id
WHERE a.action IN ('item_voided', 'line_comped', 'comp_removed', 'bill_reopened', 'invoice_credited', 'bill_closed_empty', 'held_removed',
                   'invoice_fiscalized_later') -- ⚠️ 05 v1.0.101 FB-10 (Reports): the day's sends of earlier days' invoices
  AND a.recorded_at >= @opened_at
  AND a.seq > (SELECT MAX(d.seq) FROM audit_entries d WHERE d.action = 'day_opened')
ORDER BY e.seq`;
interface DayEventRow {
  seq: number;
  event_id: string;
  /** ⚠️ 07 v0.9.1 §4.3 row 3: the audit row's recorded_at */
  recorded_at: number;
  event_type: string;
  payload: string;
  credit_totals: string | null;
  unrefunded: number;
  /** ⚠️ 05 v1.0.103 D-19: 1 = a return's return-void */
  return_void: number;
}

// 6. Carried forward: live payments on the open splits of the open bills (bills_open, bill_payments_split), with the
// staff of the payment's shift. Brought forward: the carried forward of the previous Z (by z_no, R-85). Carried orders of
// the day (carried over) and of the last closed day (carried in), with what labels them.
const FORWARD = `
-- ⚠️ 05 v1.0.24 (R-85): the previous Z is the previous z_no (a date may hold two Zs), not the last earlier date
WITH prev AS (SELECT business_date, report_json FROM z_reports WHERE @z_no IS NULL OR z_no < @z_no ORDER BY z_no DESC LIMIT 1)
SELECT 'cf' AS src, p.mode_id AS a, s.staff_id AS b, p.direction AS c, p.amount_minor AS n, NULL AS j
  FROM bills b JOIN bill_splits sp ON sp.bill_id = b.bill_id AND sp.state = 'open'
  JOIN bill_payments p ON p.bill_id = sp.bill_id AND p.split_no = sp.split_no AND p.removed_at IS NULL
  JOIN shifts s ON s.shift_id = p.shift_id
 WHERE b.state <> 'closed' AND b.absorbed_into IS NULL
UNION ALL
SELECT 'bf', NULL, NULL, NULL, NULL, json_extract(prev.report_json, '$.carried_forward') FROM prev
UNION ALL
-- ⚠️ 05 v1.0.68 QA11-6 (R11-6): Brought forward (bills) = the previous Z's Carried forward (bills), as it was printed
SELECT 'bb', NULL, NULL, NULL, NULL, json_extract(prev.report_json, '$.carried_bills') FROM prev
UNION ALL
-- ⚠️ 05 v1.0.65 QA10-7 (R10-7): the carried list = the bills unpaid AT this report's moment (a Z: its close) — an order
-- carried in from the day before and paid today is not listed; each bill once (carried today, else carried in)
SELECT 'co', c.business_date, c.order_id, NULL, NULL,
       json_object('order_type', o.order_type, 'token', o.token, 'car_number', o.car_number, 'car_type', o.car_type, 'business_date', o.business_date,
                   'table_id', ao.table_id,
                   -- ⚠️ 05 v1.0.68 QA11-6 (R11-6): the key bill's root (open-bills' own key: its first unbilled order), so the
                   -- carried bill's money is the desk's own open-bills row
                   'root', CASE WHEN o.bill_key IS NULL THEN NULL ELSE (SELECT r.order_id FROM orders r WHERE r.bill_key = o.bill_key
                                AND r.billed_at IS NULL AND r.cancelled_at IS NULL ORDER BY r.placed_at, r.order_id LIMIT 1) END,
                   'seating_id', so.seating_id,
                   -- ⚠️ 05 v1.0.70 QA12-16: a joined seating's tables ("T3 + T6"), the desk's own identifier
                   'table_ids', CASE WHEN so.seating_id IS NULL THEN NULL ELSE json(${SEATING_TABLES_JSON('so.seating_id')}) END,
                   -- ⚠️ 05 v1.0.39 (owner 2026-11-28 QA-R3, BUG-6): the order's bill (§6.25's grouping), one row per bill
                   'bill', CASE WHEN o.order_type = 'dine_in' THEN COALESCE('s:' || so.seating_id, 'o:' || c.order_id)
                                ELSE COALESCE('k:' || o.bill_key, 'o:' || c.order_id) END)
  FROM carried_orders c LEFT JOIN orders o ON o.order_id = c.order_id LEFT JOIN audit_orders ao ON ao.order_id = c.order_id
  LEFT JOIN seating_orders so ON so.order_id = c.order_id
 WHERE (c.business_date = @day OR c.business_date = (SELECT business_date FROM prev))
   AND o.billed_at IS NULL AND o.cancelled_at IS NULL`;
interface ForwardRow {
  src: 'cf' | 'bf' | 'bb' | 'co';
  a: string | null;
  b: string | null;
  c: 'in' | 'out' | null;
  n: number | null;
  j: string | null;
}

// 10. (X only) names of the report's staff ids (leavers included).
const NAMES = `SELECT staff_id, display_name FROM staff_names WHERE staff_id IN (SELECT value FROM json_each(?))`;

// ⚠️ 05 v1.0.47 QA-3 (F39): the open shifts (`state = 'open'`, any day — the day-close guard's own rule), oldest first,
// with the person and the drawer device's own name (X only; names at render, H16-5). 1 statement.
const OPEN_SHIFTS = `SELECT s.shift_id, n.display_name AS staff_name, s.opened_at, s.drawer_device_id, d.device_name AS drawer_name
  FROM shifts s LEFT JOIN staff_names n ON n.staff_id = s.staff_id LEFT JOIN devices d ON d.device_id = s.drawer_device_id
  WHERE s.state = 'open'
  ORDER BY s.opened_at, s.shift_id`;

// ⚠️ 05 v1.0.54 QA5-9 (R5-9): every waiting void and money request (the day close shows them before Close is tried —
// "Void requests ✓ None waiting" while the T12 void waited). 1 statement, oldest first.
const WAITING = `SELECT alert_id, kind, json_extract(details_json, '$.identifier') AS identifier, json_extract(details_json, '$.item') AS item,
       json_extract(display_json, '$.requester_name') AS requester_name, json_extract(display_json, '$.table_code') AS table_code
  -- ⚠️ 05 v1.0.59 QA7-1 (R7-1): EVERY open request a manager answers (any such kind); ⚠️ 05 v1.0.61 QA8-6 (R8-6): the
  -- day-close guard's own filter — a Running late notice (slip_warning) is never "waiting for a manager"
  FROM alerts WHERE state = 'open' AND request_json IS NOT NULL AND ${MANAGER_REQUEST_FILTER}
  ORDER BY raised_at, raised_seq`;

/** ⚠️ 05 v1.0.54 QA5-9: one waiting request on the day-close page. */
export interface XWaitingRequest {
  alert_id: string;
  kind: string;
  identifier: string | null;
  item: string | null;
  requester_name: string | null;
  table_code: string | null;
}

// Z list (1): newest first by number, the stored report and the names of its staff ids (json_tree over the report).
const STAFF_KEYS = `('staff_id', 'requester_staff_id', 'approver_staff_id', 'taken_by_staff_id', 'advance_staff_id', 'rider_staff_id')`; // ⚠️ 12 v1.6 R3-19 (3): + the riders
// 05 v1.0.32 §6.26 (R-93, G-96): each Z's `print`, in the same statement — the Z's latest `bill_print_jobs` row
// (`doc_kind 'report'`, `ref_id` = its date, written at or after its `issued_at` and before a later Z of the same date
// was issued: the live fold's `<event_id>:z` and every PrintReport of that Z) whose 03c job is a 'Z report' (an X of a
// second session on the same date is also `report` + the date), with the job's state (03c §3.7's derivation, as
// print/document-jobs.ts STATE_SQL; #67b pins them equal) and its printer's name. The 03c row gone (retention deletes
// done jobs after 7 days) → 'expired', printer null. No row → NULL (no Z job written: not printed). Ids, state and
// printer name only (never last_error).
// ⚠️ 03c v1.0.21 PQ9-1 (R9-1): 'failed' is print/not-printed.ts NOT_PRINTED_WHEN ("Printed ✓" only from an ack).
const Z_PRINT = `
(SELECT json_object('job_id', b.job_id,
          'state', CASE WHEN pj.job_id IS NULL THEN 'expired' WHEN pj.cancelled_at IS NOT NULL THEN 'cancelled'
                        WHEN pj.acked_at IS NOT NULL THEN 'printed' WHEN pj.sent_at IS NOT NULL THEN 'printing'
                        WHEN ${NOT_PRINTED_WHEN('pj', 'pr')} THEN 'failed' ELSE 'waiting' END,
          'printer_name', p.name)
   FROM bill_print_jobs b
   LEFT JOIN print_jobs pj ON pj.job_id = b.job_id AND pj.kind = 'document'
   LEFT JOIN printers p ON p.printer_id = pj.printer_id
   LEFT JOIN printer_runtime pr ON pr.printer_id = pj.printer_id
  WHERE b.bill_id IS NULL AND b.doc_kind = 'report' AND b.ref_id = z.business_date AND b.created_at >= z.issued_at
    AND NOT EXISTS (SELECT 1 FROM z_reports l WHERE l.business_date = z.business_date AND l.z_no > z.z_no AND l.issued_at <= b.created_at)
    AND (pj.job_id IS NULL OR (json_extract(pj.payload, '$.kind_label') IN ('Day report', 'Z report') OR json_extract(pj.payload, '$.kind_label') LIKE 'Day report DR-%'))
  ORDER BY b.created_at DESC, b.job_id DESC LIMIT 1)`;
const Z_LIST = `
SELECT z.business_date, z.z_no, z.issued_at, z.report_json,
       (SELECT json_group_object(n.staff_id, n.display_name) FROM staff_names n
         WHERE n.staff_id IN (SELECT j.value FROM json_tree(z.report_json) j WHERE j.type = 'text' AND (j.key IN ${STAFF_KEYS}
           -- ⚠️ 05 v1.0.73 QA15-7: + who marked wallet money Not received (an array: its elements' key is their index) and
           -- the after-close entries' actor (reportStaffIds' ids, as the X)
           OR j.path LIKE '%."marked_by"' OR j.path LIKE '%.marked_by' OR j.key = 'by_staff_id'))) AS names,
       ${Z_PRINT} AS print_json,
       -- ⚠️ 05 v1.0.50 QD-13 (R3-25): who closed the day — the actor of the Z's own audit row (audit_entries_action)
       (SELECT n.display_name FROM audit_entries a LEFT JOIN staff_names n ON n.staff_id = a.actor_staff_id
         WHERE a.action = 'z_report_issued' AND json_extract(a.detail_json, '$.z_no') = z.z_no LIMIT 1) AS closed_by_name
FROM z_reports z
WHERE (@business_date IS NULL OR z.business_date = @business_date) AND (@before IS NULL OR z.z_no < @before)
ORDER BY z.z_no DESC LIMIT @limit`;
interface ZRow {
  business_date: string;
  z_no: number;
  issued_at: number;
  report_json: string;
  names: string;
  print_json: string | null;
  closed_by_name: string | null;
}

// ------------------------------------------------------------------------------------------------ the build

export interface ReportDay {
  kind: 'x' | 'z';
  z_no: number | null;
  business_date: string;
  /** The day's BusinessDayOpened `recorded_at` (01a S33: the day's start). */
  opened_at: number;
  issued_at: number;
}

const ORDER_LABEL_MAX = 40;

interface OrderFacts {
  order_type: string | null;
  token: number | null;
  car_number: string | null;
  business_date: string | null;
  table_id?: string | null;
  car_type?: string | null;
  /** ⚠️ 05 v1.0.70 QA12-16: the seating's tables in its order (a joined seating: several) */
  table_ids?: string[] | null;
}

/** The order's identifier as the open-bills list prints it (§6.2): table, `#token` (+ date when not today), plate. */
function orderLabel(o: OrderFacts, tableName: ReadonlyMap<string, string>, day: string, fallback: string): string {
  if (o.order_type === 'dine_in') {
    // ⚠️ 05 v1.0.70 QA12-16: a carried joined order reads "T3 + T6", never its own table alone
    if (o.table_ids != null && o.table_ids.length > 1) return tablesIdentifier(o.table_ids, (x) => tableName.get(x)).slice(0, ORDER_LABEL_MAX);
    const t = o.table_id ?? null;
    return t === null ? fallback : tableLabel(tableName.get(t) ?? t).slice(0, ORDER_LABEL_MAX);
  }
  // ⚠️ 05 v1.0.68 QA11 NIT: a key bill's label is the desk's own identifier (open-bills deskIdentifier: "#10",
  // "PARKING LEB 118 SEDAN"), so every reader turns it into "Token 10" / "Parking · LEB 118" the same way
  // ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-6): a delivery key reads "DELIVERY D12"
  if (o.order_type === 'parking' || o.order_type === 'takeaway' || o.order_type === 'delivery') {
    return deskIdentifier({ order_type: o.order_type, table_ids: [], root: { order_type: o.order_type, token: o.token, car_number: o.car_number, car_type: o.car_type ?? null, business_date: o.business_date ?? '' } }, new Map(), day);
  }
  return fallback;
}

/**
 * The `buildReport` input of one day, from statements 1–6 (+ 7–9 for an X, 05 v1.0.40 DG-12): X 9, Z 6, fixed whatever the number of
 * invoices, shifts, payments or events. Names are not read (the report carries staff ids only, H16-5).
 */
/**
 * ⚠️ 07 v0.9.1 §4.3 row 9 (05 patch, owner Y-4): the report input plus the X's open-bills rows (§6.2's own list, the rows
 * statements 7–9 already read; [] for a Z). Never in the report: 07's owner fold reads it (ages and labels) and drops
 * `identifier`, `customer_name` and `phone_last4` (07 §7.5).
 */
export type LoadedReportInput = ReportInput & { open_bill_rows: readonly OpenBillRow[] };

export function loadReportInput(db: Database.Database, config: BranchConfig, day: ReportDay): LoadedReportInput {
  const billing = hubBilling(config);
  const modeName = new Map(billing.settings.payment_modes.map((m) => [m.mode_id, m.name]));
  const categoryName = new Map([...billing.settings.petty_categories.map((c) => [c.category_id, c.name] as const), [SUPPLIER_PAYMENT_CATEGORY, SUPPLIER_PAYMENT_NAME] as const]); // ⚠️ 14 v0.3 P-22
  const tableName = new Map(config.floors.flatMap((f) => f.tables).map((t) => [t.table_id, t.name]));
  const p = { day: day.business_date, opened_at: day.opened_at };
  const forwardP = { ...p, z_no: day.z_no }; // R-85: the previous Z by number

  // ⚠️ 05 DZ-7: the branch's delivery charge item (the snapshot's, 0 statements); none → no line is a charge
  const invoiceRows = db.prepare(INVOICES).all({ ...p, charge_item_id: config.delivery?.charge_item?.item_id ?? null }) as InvoiceRow[]; // 1
  const shiftRows = db.prepare(SHIFTS).all(p) as ShiftRow[]; // 2
  const pettyRows = db.prepare(PETTY).all(p) as PettyRow[]; // 3
  const signoffRows = db.prepare(SIGNOFFS).all(p) as SignoffRow[]; // 4
  const eventRows = db.prepare(DAY_EVENTS).all(p) as DayEventRow[]; // 5
  const forwardRows = db.prepare(FORWARD).all(forwardP) as ForwardRow[]; // 6
  // ⚠️ 05 v1.0.40 DG-12 (B10): the X's open bills are §6.2's own list (openBills, branch-wide: its 3 statements, 7–9),
  // the same rows, identifiers and due as the Cash desk and the bill page — never a second reading of "open"
  // ⚠️ 05 v1.0.68 QA11-6 (R11-6): a Z with carried bills reads the same list for each carried bill's money (+ its 3
  // statements, only then)
  const needOpen = day.kind === 'x' || forwardRows.some((r) => r.src === 'co');
  const allOpen = needOpen ? openBills({ db, config, directory: null, staffId: null, openDay: day.business_date, now: day.issued_at, floorId: undefined }).bills : [];
  const openRows = day.kind === 'x' ? allOpen : []; // 7–9 (X only)
  const dueOfBill = new Map<string, number>();
  for (const b of allOpen) {
    if (b.seating_id !== null) dueOfBill.set(`s:${b.seating_id}`, b.due_minor);
    if (b.order_id !== null) dueOfBill.set(`r:${b.order_id}`, b.due_minor);
  }

  // ⚠️ 05 v1.0.48 R2-Q2 (QB-2, QB-12, R2-2): Today so far (the X) counts a return's credit once its refund is recorded —
  // the sales line and the cash line move together, at RecordReturnRefund. The Z (the day's fiscal record) keeps every
  // credit note issued.
  const invoices: ReportInput['invoices'] = invoiceRows.filter((r) => !(day.kind === 'x' && r.unrefunded === 1)).map((r) => {
    if (r.fiscal_state === null) throw new Error(`report: invoice ${r.invoice_id} has no fiscal outbox row`);
    return {
      invoice_id: r.invoice_id,
      series: r.series,
      bill_id: r.bill_id,
      subtotal_minor: r.subtotal_minor,
      discount_minor: r.discount_minor,
      service_charge_minor: r.service_charge_minor,
      rounding_minor: r.rounding_minor,
      total_minor: r.total_minor,
      taxes: JSON.parse(r.taxes) as ReportInput['invoices'][number]['taxes'],
      fiscal_state: r.fiscal_state,
      discount: r.discount === null ? null : (JSON.parse(r.discount) as NonNullable<ReportInput['invoices'][number]['discount']>),
      credit_reason_code: r.credit_reason_code,
      ref_invoice_id: r.ref_invoice_id, // ⚠️ 05 v1.0.48 QB-6
      ...(r.delivery_charge_minor === 0 ? {} : { delivery_charge_minor: r.delivery_charge_minor }), // ⚠️ 05 DZ-7
      ...(r.return_approver_staff_id === null ? {} : { return_approver_staff_id: r.return_approver_staff_id }), // ⚠️ 05 v1.0.103 D-19
    };
  });

  const takings = shiftRows.flatMap((s) =>
    (JSON.parse(s.takings) as Array<{ mode_id: string; taken_by_staff_id: string; in_minor: number; out_minor: number; change_minor: number }>).map((t) => ({
      ...t,
      mode_name: modeName.get(t.mode_id) ?? t.mode_id,
    })),
  );

  // 5: voids, comps, comp removals; a reopen's credits are the InvoiceCredited events that follow its BillReopened on
  // the same bill (§6.13: one transaction, BillReopened first); the reopen id is the BillReopened event id (R-84).
  const voids: Array<ReportInput['voids'][number]> = [];
  const comps: Array<{ value_minor: number }> = [];
  const comp_removals: Array<{ comp_minor: number }> = [];
  const reopens: Array<{ reopen_id: string; requester_staff_id: string; approver_staff_id: string | null; credit_invoice_ids: string[]; at: number }> = [];
  const lastReopen = new Map<string, (typeof reopens)[number]>();
  const full_refunds: Array<{ bill_id: string; credit_totals_minor: number[] }> = [];
  // ⚠️ 05 v1.0.73 QA15-17: the day's held rounds removed at pay (HeldLinesRemoved, audit `held_removed`, 05 v1.0.72 QA14-12) under Comps, voids, reopens; absent when none (R29 additive)
  const held_removed: Array<{ amount_minor: number }> = [];
  // ⚠️ 05 v1.0.101 FB-10 (Reports): an invoice of an earlier business day sent today (its day's Z is history)
  const sent_later: Array<{ gross_minor: number; tax_minor: number; adapter_key: string }> = [];
  for (const e of eventRows) {
    const pl = JSON.parse(e.payload) as Record<string, unknown>;
    switch (e.event_type) {
      case 'ItemVoided':
        voids.push({
          disposition: (pl['disposition'] as string | null | undefined) ?? null,
          units: pl['units'] as number,
          refund_minor: pl['refund_minor'] as number | undefined,
          comp_voided_minor: pl['comp_voided_minor'] as number | undefined,
          ...(e.return_void === 1 ? { return_void: true } : {}), // ⚠️ 05 v1.0.103 D-19
        });
        break;
      case 'LineComped':
        comps.push({ value_minor: pl['value_minor'] as number });
        break;
      case 'LineCompRemoved':
        comp_removals.push({ comp_minor: pl['comp_minor'] as number });
        break;
      case 'BillReopened': {
        const r = {
          reopen_id: e.event_id,
          requester_staff_id: pl['requester_staff_id'] as string,
          approver_staff_id: (pl['approver_staff_id'] as string | null | undefined) ?? null,
          credit_invoice_ids: [] as string[],
          at: e.recorded_at, // ⚠️ 07 v0.9.1 §4.3 row 3
        };
        reopens.push(r);
        lastReopen.set(pl['bill_id'] as string, r);
        break;
      }
      case 'InvoiceCredited':
        // ⚠️ 05 v1.0.41 DB-12: a return's partial credit (`return_id`) belongs to no reopen
        if (pl['return_id'] === undefined) lastReopen.get(pl['bill_id'] as string)?.credit_invoice_ids.push(pl['invoice_id'] as string);
        // ⚠️ 05 v1.0.80 QA19-21: the return that leaves the bill returned in full ("Whole bill", or the last of several)
        else if (e.credit_totals !== null && !(day.kind === 'x' && e.unrefunded === 1))
          full_refunds.push({ bill_id: pl['bill_id'] as string, credit_totals_minor: JSON.parse(e.credit_totals) as number[] });
        break;
      case 'InvoiceFiscalizedLater':
        if ((pl['issued_business_date'] as string) < day.business_date)
          sent_later.push({ gross_minor: pl['gross_minor'] as number, tax_minor: pl['tax_minor'] as number, adapter_key: pl['adapter_key'] as string });
        break;
      case 'HeldLinesRemoved':
        held_removed.push({ amount_minor: pl['amount_minor'] as number });
        break;
      case 'BillClosedEmpty': {
        // ⚠️ 05 v1.0.93 D7F-7 (07 QA4: "full refunds 3" for one refund and two cancellations): a full refund credits a sale
        // invoice; a bill closed empty with none (an order cancelled before payment) is no refund
        const invoices = pl['credit_invoice_ids'];
        if (Array.isArray(invoices) && invoices.length > 0)
          full_refunds.push({ bill_id: pl['bill_id'] as string, credit_totals_minor: e.credit_totals === null ? [] : (JSON.parse(e.credit_totals) as number[]) });
        break;
      }
    }
  }

  const carried_forward: Array<ReportInput['carried_forward'][number]> = [];
  const brought_forward: Array<ReportInput['brought_forward'][number]> = [];
  const carried_over: Array<ReportInput['carried_over'][number]> = [];
  const carriedBills = new Map<string, { label: string; carried_in: boolean; amount_minor: number }>();
  let brought_bills: ReportInput['brought_bills'];
  for (const r of forwardRows) {
    if (r.src === 'cf') {
      carried_forward.push({ mode_id: r.a!, mode_name: modeName.get(r.a!) ?? r.a!, shift_staff_id: r.b!, direction: r.c!, amount_minor: r.n! });
    } else if (r.src === 'bf') {
      // The earlier Z's rows are (mode_name, staff_id, in − out): each comes back as one signed payment of that mode
      // name (buildReport groups them again by the same key, so the rows equal that Z's carried forward).
      for (const row of r.j === null ? [] : (JSON.parse(r.j) as Array<{ mode_name: string; staff_id: string; amount_minor: number }>)) {
        brought_forward.push({
          mode_id: row.mode_name,
          mode_name: row.mode_name,
          shift_staff_id: row.staff_id,
          direction: row.amount_minor < 0 ? 'out' : 'in',
          amount_minor: Math.abs(row.amount_minor),
        });
      }
    } else if (r.src === 'bb') {
      if (r.j !== null) brought_bills = JSON.parse(r.j) as NonNullable<ReportInput['brought_bills']>;
    } else {
      const facts = (r.j === null ? {} : JSON.parse(r.j)) as OrderFacts & { bill?: string; root?: string | null; seating_id?: string | null };
      // ⚠️ 05 v1.0.39 (BUG-6): a bill of several orders (a token with additions, a seating's rounds) is listed once a day
      // ⚠️ 05 v1.0.65 QA10-7 (R10-7): each unpaid bill ONCE — carried by this day's close (or still to carry) vs carried in
      // from an earlier day's close and not carried again yet
      const once = facts.bill ?? `o:${r.b!}`;
      const carried_in = r.a !== day.business_date;
      const seen = carriedBills.get(once);
      if (seen !== undefined) {
        if (!carried_in) seen.carried_in = false;
        continue;
      }
      // ⚠️ 05 v1.0.68 QA11-6 (R11-6): the carried bill's money = what the desk shows it owes (open-bills' due)
      const amount_minor = (facts.seating_id != null ? dueOfBill.get(`s:${facts.seating_id}`) : undefined) ?? dueOfBill.get(`r:${facts.root ?? r.b!}`) ?? 0;
      const entry = { label: orderLabel(facts, tableName, day.business_date, r.b!), carried_in, amount_minor };
      carriedBills.set(once, entry);
      carried_over.push(entry);
    }
  }

  const open_bills = openRows.map((b) => ({ identifier: b.identifier, open_minutes: b.open_minutes }));


  // ⚠️ Changed by 05 v1.0.101 (row FB-3): the X / Z name the authority (so the split prints) when the branch's adapter
  // ≠ none after `switched_at`, else when the day sent an invoice (its snapshot key); otherwise no split
  const branchKey = billing.jurisdiction.adapter_key;
  const switchedAt = billing.settings.fiscal.switched_at;
  const fiscal_authority =
    branchKey !== NONE_ADAPTER_KEY && (switchedAt === null || day.issued_at >= Date.parse(switchedAt))
      ? branchKey
      : (invoiceRows.find((r) => r.fiscal_state !== null && r.fiscal_state !== 'not_required')?.adapter_key ?? sent_later[0]?.adapter_key);

  return {
    kind: day.kind,
    z_no: day.z_no,
    business_date: day.business_date,
    issued_at: day.issued_at,
    currency_code: config.currency_code,
    unit_minor: 10 ** billing.jurisdiction.currency_exponent, // ⚠️ 05 v1.0.61 QA8-2 (R8-2): the average bill in whole rupees
    invoices,
    ...(fiscal_authority === undefined ? {} : { fiscal_authority, fiscal_sent_later: sent_later.map(({ gross_minor, tax_minor }) => ({ gross_minor, tax_minor })) }),
    takings,
    comps,
    comp_removals,
    voids,
    held_removed,
    reopens,
    full_refunds,
    petty: pettyRows
      .filter((r) => r.src === 'day')
      .map((r) => ({ category_name: (r.category_id === null ? null : categoryName.get(r.category_id)) ?? r.category_id ?? r.kind, kind: r.kind, amount_minor: r.amount_minor })),
    open_advances: pettyRows.filter((r) => r.src === 'open').map((r) => ({ staff_id: r.advance_staff_id ?? '', amount_minor: r.amount_minor, at: r.at })),
    shifts: shiftRows.map((s) => ({
      shift_id: s.shift_id,
      staff_id: s.staff_id,
      float_minor: s.float_minor,
      expected_cash_minor: s.expected_cash_minor,
      not_received_minor: s.not_received_minor,
      counted_minor: s.counted_minor,
      variance_minor: s.variance_minor,
      count_skipped: s.count_skipped === 1,
      variance_state: s.variance_state,
      opened_at: s.opened_at, // ⚠️ 05 v1.0.62 QA9-20 (R9-20)
      closed_at: s.closed_at,
      reason_code: s.reason_code, // ⚠️ 07 v0.9.1 §4.3 row 7
      // ⚠️ 05 v1.0.57 P8 (R6-10): the After close lines (Not received after the shift closed), names from the settings;
      // ⚠️ 05 v1.0.59 QA7-1 (R7-1): each with the manager who marked it (the sign-off; no request)
      after_close: (JSON.parse(s.after_close ?? '[]') as Array<{ mode_id: string; amount_minor: number; by_staff_id: string }>).map((a) => ({ mode_name: modeName.get(a.mode_id) ?? a.mode_id, amount_minor: a.amount_minor, by_staff_id: a.by_staff_id })),
    })),
    variance_signoffs: signoffRows
      .filter((r) => r.src === 'done')
      .map((r) => ({ shift_date: r.shift_date, staff_id: r.staff_id, variance_minor: r.variance_minor ?? 0, outcome: r.outcome!, approver_staff_id: r.approver_staff_id, signed_at: r.signed_at!, reason_code: r.reason_code })),
    pending_signoffs: signoffRows.filter((r) => r.src === 'pending').map((r) => ({ shift_date: r.shift_date, staff_id: r.staff_id, variance_minor: r.variance_minor ?? 0, reason_code: r.reason_code })),
    open_bills,
    open_bill_flag_minutes: billing.settings.open_bill_flag_minutes,
    carried_over,
    ...(brought_bills === undefined ? {} : { brought_bills }),
    brought_forward,
    carried_forward,
    open_bill_rows: openRows, // ⚠️ 07 v0.9.1 §4.3 row 9: X only; buildReport never copies it
  };
}

/** Every staff id a report names (H16-5: the report holds ids only). */
export function reportStaffIds(r: ReportDocInput): string[] {
  const ids = new Set<string>();
  const add = (id: string | null) => {
    if (id !== null && id !== '') ids.add(id);
  };
  for (const e of [...r.sales.discounts.entries, ...r.reopens.entries]) {
    add(e.requester_staff_id);
    add(e.approver_staff_id);
  }
  for (const x of [...r.open_advances, ...r.shifts, ...r.pending_signoffs, ...r.takings_by_taker, ...r.brought_forward, ...r.carried_forward]) add(x.staff_id);
  for (const u of r.unverified?.entries ?? []) add(u.taken_by_staff_id); // ⚠️ 05 v1.0.41 DB-4
  for (const id of r.not_received?.marked_by ?? []) add(id); // ⚠️ 05 v1.0.68 QA11-5
  for (const a of r.returns?.approvers ?? []) add(a.approver_staff_id); // ⚠️ 05 v1.0.103 D-19
  for (const s of r.shifts) for (const a of s.after_close ?? []) add(a.by_staff_id ?? null); // ⚠️ 05 v1.0.59 QA7-1
  for (const v of r.variance_signoffs) {
    add(v.staff_id);
    add(v.approver_staff_id);
  }
  // ⚠️ 12 v1.6 (QA R3-19 (3)): the delivery part's riders (RIDERS, open floats, open receivables) are named too
  for (const x of [...(r.delivery?.riders ?? []), ...(r.delivery?.open.floats ?? []), ...(r.delivery?.open.receivables ?? [])]) add(x.rider_staff_id);
  return [...ids].sort();
}

/** Names of the given ids from `staff_names` (1 statement). */
export function staffNamesOf(db: Database.Database, ids: readonly string[]): Record<string, string> {
  const rows = db.prepare(NAMES).all(JSON.stringify(ids)) as Array<{ staff_id: string; display_name: string }>;
  return Object.fromEntries(rows.map((r) => [r.staff_id, r.display_name]));
}

// ------------------------------------------------------------------------------------------------ the queries

export interface XReportView {
  report: ReportDocInput;
  /** staff_id → name, for every staff id in the report that `staff_names` knows */
  staff_names: Record<string, string>;
}

/** ⚠️ 05 v1.0.47 QA-3 (F39): one open shift as the day-close check lists it (X only, never in a Z). */
export interface XOpenShift {
  shift_id: string;
  staff_name: string | null;
  opened_at: number;
  is_drawer: boolean;
  drawer_device_id: string | null;
  /** the drawer device's own name (`devices.device_name`); null when not a drawer shift */
  drawer_name: string | null;
}

/** ⚠️ 05 v1.0.47 QA-3: the X view; `open_shifts` is what the day-close check counts (any open shift blocks). */
export interface XReportLiveView extends XReportView {
  open_shifts: XOpenShift[];
  /** ⚠️ 05 v1.0.54 QA5-9 (R5-9): every waiting void (`kind: 'void_approval'`, blocks the close) and money request */
  waiting: XWaitingRequest[];
  /** ⚠️ 05 v1.0.62 QA9-11 (R9-11; additive, R29): when the business day opened — "today" on every manager screen (the
   *  Money trail) is the business day, never the calendar day */
  day_opened_at: number;
  /** ⚠️ 05 v1.0.65 QA10-8 (R10-8; additive, R29): the day close's own unpaid list (the guard's `unbilled_orders`, with
   *  every order id), so the checklist is red from the start and offers Carry at once */
  unbilled_orders: UnbilledOrder[];
  /** ⚠️ 05 v1.0.72 QA14-10 (lead Q2; additive, R29): when the previous business day closed (its Z's `issued_at`); null =
   *  no earlier Z. The Money trail starts here, so a mark made between days ("After close") is on Day 2's trail */
  prev_closed_at: number | null;
  /** ⚠️ 05 v1.0.72 QA14-21 (additive, R29): the previous business day — its date and Z number (same statement); null = none.
   *  On a day with the same date the header names this day by its report number (DR-n+1) */
  prev_day: { business_date: string; z_no: number } | null;
  /** ⚠️ 05 v1.0.74 QA16-17 (additive, R29): the held (unsent) rounds the day close refuses over (the guard's own
   *  `held_items` list) — the checklist names them up front, never only after Carry or Close was tried */
  held_orders: HeldBill[];
  /** ⚠️ 05 v1.0.76 QA17-19 (additive, R29): the kitchen still working — paid lines not fired, cooking, not served /
   *  handed over, late — the day-close checklist's "Kitchen still working" */
  kitchen_open: KitchenOpen;
  /** ⚠️ 05 v1.0.102 DZ-3 (12 v1.6 §3.9; additive, R29): the day-close delivery warnings (never block); absent = none */
  delivery_open?: ReportDeliveryOpen;
  /** ⚠️ 05 v1.0.104 DI-1 (08 v1.4.7 E4-3; additive, R29): what is not counted yet today, a reminder that never blocks;
   *  absent = nothing to count, or the branch has the reminder off */
  inventory_count?: InventoryCountView;
}

/** 05 v1.0.32 §6.26 (R-93): the state of a Z's latest print job; 'expired' = its 03c row was swept by retention. */
export type ZPrintState = DocumentJobState | 'expired';

/** 05 v1.0.32 §6.26 (R-93): the Z's latest print job; ids, state and printer name only. */
export interface ZPrintView {
  job_id: string;
  state: ZPrintState;
  /** the job's current printer's name; null when 'expired' or the printer row is gone */
  printer_name: string | null;
}

export interface ZReportView extends XReportView {
  business_date: string;
  z_no: number;
  /** 05 v1.0.32 §6.26 (R-93): null = no Z print job was written (no `report` / `default` route and no print since) */
  print: ZPrintView | null;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-25): who closed the day (the Z's issuer); null = unknown. Additive */
  closed_by_name: string | null;
}

// ⚠️ Changed by 08c v1.1 (00 row H-1): exported for the hub admin Food cost reads (08 Part C §6.5, §6.6).
export function requireViewReports(directory: StaffDirectory, staffId: string | null): void {
  const grant = staffId === null ? 'not_granted' : directory.resolve(staffId, 'view-reports').grant;
  if (grant !== 'allowed' && grant !== 'requires_approval') throw new DomainError('PERMISSION_DENIED', { permission: 'view-reports', grant });
}

/**
 * 12r QA R-34 (lead 2026-12-30): THE report of the open day, for the screen (`x-report`) and the paper (`PrintReport`), so
 * the two never differ again. 11 statements (+ 4 with a delivery block, + 2 with a supplier's line).
 */
export function openDayReport(db: Database.Database, config: BranchConfig, day: { business_date: string; opened_at: number; now: number }, warn?: Warn): ReportDocInput {
  const input = loadReportInput(db, config, { kind: 'x', z_no: null, business_date: day.business_date, opened_at: day.opened_at, issued_at: day.now }); // 1–9
  // ⚠️ 05 v1.0.41 DB-4, DB-5: the day's unverified static QR payments and the card settlement (1 statement)
  const desk = deskReport(db, config, { day: day.business_date, opened_at: day.opened_at }); // 10
  // ⚠️ 05 v1.0.102 DZ-1: RIDERS and DELIVERY OPEN (0 statements without a delivery block, else 4)
  const delivery = deliveryReport(db, config, { business_date: day.business_date, opened_at: day.opened_at, issued_at: day.now });
  const built = buildReport(input, warn === undefined ? undefined : { warn });
  // ⚠️ 12 v1.6 (QA R3-13, owner D-16): the X's credit notes' delivery charges (statement 1's column; +0), absent when 0
  const creditCharge = creditDeliveryChargeMinor(input);
  return { ...built, ...(creditCharge === 0 ? {} : { credits: { ...built.credits, delivery_charge_minor: creditCharge } }), ...desk, ...delivery, ...suppliersReport(db) }; // ⚠️ 14 v0.3 M-2: + 1, + 2 with a supplier's line
}

/**
 * §6.26 X: the open day through `buildReport`. ⚠️ 05 v1.0.76 QA17-19: + the kitchen still working (1). ⚠️ 05 v1.0.74 QA16-17: + the held rounds (1). ⚠️ 05 v1.0.72 QA14-10: + the previous close (1). 12 statements (⚠️ 05 v1.0.47 QA-3: + the open shifts; ⚠️ 05 v1.0.41
 * DB-4 / DB-5: + 1; 05 v1.0.40 DG-12: was 8); 0 when refused.
 */
export function xReport(ctx: QueryCtx, warn?: Warn, reminderFailed?: ReminderFailed): XReportLiveView {
  requireViewReports(ctx.directory, ctx.session?.staff_id ?? null);
  const day = ctx.state.business_day;
  if (day === null || day.closed_at !== null || ctx.branchConfig === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const report = openDayReport(ctx.db, ctx.branchConfig, { business_date: day.business_date, opened_at: day.opened_at, now: ctx.now }, warn); // 1–10
  const staff_names = staffNamesOf(ctx.db, reportStaffIds(report)); // 11
  const open = ctx.db.prepare(OPEN_SHIFTS).all() as Array<Omit<XOpenShift, 'is_drawer'>>; // 12
  const waiting = ctx.db.prepare(WAITING).all() as XWaitingRequest[]; // 13 ⚠️ 05 v1.0.54 QA5-9
  const unbilled_orders = unbilledOrders(ctx.db, ctx.state).orders; // 14 – 16 ⚠️ 05 v1.0.65 QA10-8
  // 17 ⚠️ 05 v1.0.72 QA14-10 (lead Q2): the previous day's close — the Money trail's window starts there
  const prev = ctx.db.prepare('SELECT issued_at, business_date, z_no FROM z_reports WHERE issued_at <= ? ORDER BY issued_at DESC LIMIT 1').get(day.opened_at) as { issued_at: number; business_date: string; z_no: number } | undefined;
  const prev_closed_at = prev?.issued_at ?? null;
  const prev_day = prev === undefined ? null : { business_date: prev.business_date, z_no: prev.z_no }; // ⚠️ 05 v1.0.72 QA14-21
  const held_orders = heldItems(ctx.db, ctx.state)?.details.orders ?? []; // 18 ⚠️ 05 v1.0.74 QA16-17
  const kitchen_open = kitchenOpen(ctx.db, ctx.state, ctx.now); // 19 ⚠️ 05 v1.0.76 QA17-19
  const inventory_count = openDayCount(ctx.db, ctx.branchConfig, reminderFailed); // 20 ⚠️ 05 v1.0.104 DI-1: 0 with nothing to count
  return { report, staff_names, open_shifts: open.map((s) => ({ ...s, is_drawer: s.drawer_device_id !== null })), waiting, day_opened_at: day.opened_at, unbilled_orders, prev_closed_at, prev_day, held_orders, kitchen_open, ...(report.delivery === undefined ? {} : { delivery_open: report.delivery.open }), ...(inventory_count === undefined ? {} : { inventory_count }) };
}

export const XReportQuery = z.object({}).strict();
export const ZReportsQuery = z
  .object({
    business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().optional(),
  })
  .strict();

const ZCursor = z.object({ z: z.number().int() }).strict();

function decodeZCursor(cursor: string | null): number | null {
  if (cursor === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    parsed = null;
  }
  const result = ZCursor.safeParse(parsed);
  if (!result.success) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'cursor is not valid' }] });
  return result.data.z;
}

const encodeZCursor = (z_no: number): string => Buffer.from(JSON.stringify({ z: z_no })).toString('base64url');

/** §6.26 Z list: newest first, optionally the one Z of `business_date`; 1 statement; 0 when refused. */
export function zReports(ctx: QueryCtx, q: z.infer<typeof ZReportsQuery>): { data: { reports: ZReportView[] }; meta: { next_cursor: string | null } } {
  requireViewReports(ctx.directory, ctx.session?.staff_id ?? null);
  const before = decodeZCursor(ctx.page.cursor);
  const rows = ctx.db.prepare(Z_LIST).all({ business_date: q.business_date ?? null, before, limit: ctx.page.limit + 1 }) as ZRow[]; // 1
  const page = rows.slice(0, ctx.page.limit);
  const more = rows.length > ctx.page.limit;
  return {
    data: {
      reports: page.map((r) => ({
        business_date: r.business_date,
        z_no: r.z_no,
        report: JSON.parse(r.report_json) as ReportDocInput,
        staff_names: JSON.parse(r.names) as Record<string, string>,
        print: r.print_json === null ? null : (JSON.parse(r.print_json) as ZPrintView),
        closed_by_name: r.closed_by_name, // ⚠️ 05 v1.0.50 QD-13 (R3-25)
      })),
    },
    meta: { next_cursor: more ? encodeZCursor(page.at(-1)!.z_no) : null },
  };
}

// ⚠️ 05 v1.0.81 QA21-6, QA21-19 (MAJOR / MINOR; lead rule "business day, never calendar day"): the business day's window
// — the open day, else the last closed one (the state keeps it, `closed_at` set) — for every "today" range a screen
// builds (the Money trail, the Activity log's default date). A day opened 23:31 and closed 00:14 is one window, before
// and after midnight, also right after the close and until the next Start day. No money in it: any device session reads it.
export const BusinessDayQuery = z.object({}).strict();

export interface BusinessDayView {
  /** null = no business day was ever opened */
  day: {
    business_date: string;
    opened_at: number;
    /** null = open */
    closed_at: number | null;
    /** the previous business day's close (its Z `issued_at`); null = none. The Money trail starts here (QA14-10) */
    prev_closed_at: number | null;
    /** this day's report number once closed; null while open */
    z_no: number | null;
    /**
     * ⚠️ 05 v1.0.83 QA21-F2b: the previous business day's opening and date (its BusinessDayOpened) — the Activity log's
     * "Previous business day" is [prev_opened_at, prev_closed_at]; null = none (absent = an older hub)
     */
    prev_opened_at?: number | null;
    prev_business_date?: string | null;
    /**
     * ⚠️ 05 v1.0.84 QA22-9: the previous business day's close (its BusinessDayClosed `recorded_at`, as this day's
     * `closed_at`) — the end of "Previous business day", so its own Day report issued and Day closed rows are in it
     * (its Z `issued_at` is read before they are recorded); null = none (absent = an older hub)
     */
    prev_day_closed_at?: number | null;
    /** ⚠️ 05 v1.0.84 QA22-8: the previous business day's report number (its Z); null = none (absent = an older hub) */
    prev_z_no?: number | null;
  } | null;
  /** ⚠️ 05 v1.0.104 DI-2 (08 v1.4.7 E4-4; additive, R29): the latest closed day while it has no daily sheet and still
   *  can get one, with what is not counted (null = could not be read); absent = nothing to remind of */
  inventory_sheet?: InventorySheetView;
}

/** ⚠️ 05 v1.0.81: 1 statement (0 with no business day); ⚠️ 05 v1.0.104 DI-2: + 1 with items to count. */
export function businessDay(ctx: QueryCtx, reminderFailed?: ReminderFailed): BusinessDayView {
  const day = ctx.state.business_day;
  if (day === null) return { day: null };
  const r = ctx.db
    .prepare(
      `SELECT (SELECT issued_at FROM z_reports WHERE issued_at <= @opened_at ORDER BY issued_at DESC LIMIT 1) AS prev_closed_at,
              (SELECT MIN(z_no) FROM z_reports WHERE @closed_at IS NOT NULL AND issued_at >= @opened_at) AS z_no,
              p.recorded_at AS prev_opened_at, json_extract(p.payload, '$.business_date') AS prev_business_date,
              (SELECT recorded_at FROM events WHERE stream_type = 'hub' AND event_type = 'BusinessDayClosed' AND recorded_at <= @opened_at
                ORDER BY seq DESC LIMIT 1) AS prev_day_closed_at,
              (SELECT MAX(z_no) FROM z_reports WHERE issued_at <= @opened_at) AS prev_z_no
         FROM (SELECT 1) LEFT JOIN (SELECT recorded_at, payload FROM events
                                     WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' AND recorded_at < @opened_at
                                     ORDER BY seq DESC LIMIT 1) p`,
    )
    .get({ opened_at: day.opened_at, closed_at: day.closed_at }) as {
    prev_closed_at: number | null;
    z_no: number | null;
    prev_opened_at: number | null;
    prev_business_date: string | null;
    prev_day_closed_at: number | null;
    prev_z_no: number | null;
  };
  const inventory_sheet = closedDayWithoutSheet(ctx.db, ctx.branchConfig, day.closed_at === null ? day.business_date : null, reminderFailed);
  return {
    day: {
      business_date: day.business_date,
      opened_at: day.opened_at,
      closed_at: day.closed_at,
      prev_closed_at: r.prev_closed_at,
      z_no: r.z_no,
      prev_opened_at: r.prev_opened_at,
      prev_business_date: r.prev_business_date,
      prev_day_closed_at: r.prev_day_closed_at,
      prev_z_no: r.prev_z_no,
    },
    ...(inventory_sheet === undefined ? {} : { inventory_sheet }),
  };
}

export function registerReportQueries(app: FastifyInstance): void {
  // R-84 (2): ids only, never a name or an amount
  const warn: Warn = (w) => app.log.warn({ code: w.code, reopen_id: w.reopen_id, credit_invoice_id: w.credit_invoice_id }, 'billing.report_warning');
  const reminderFailed: ReminderFailed = (err) => app.log.warn({ err }, 'count_reminder.failed');
  queryRegistry(app).register(
    defineQuery({
      resource: 'x-report',
      sessionKind: 'device',
      session: 'required',
      querySchema: XReportQuery,
      handle: (ctx) => ({ data: xReport(ctx, warn, reminderFailed) }),
    }),
  );
  queryRegistry(app).register(
    defineQuery({
      resource: 'business-day',
      sessionKind: 'device',
      session: 'required',
      querySchema: BusinessDayQuery,
      handle: (ctx) => ({ data: businessDay(ctx, reminderFailed) }),
    }),
  );
  queryRegistry(app).register(
    defineQuery({
      resource: 'z-reports',
      sessionKind: 'device',
      session: 'required',
      querySchema: ZReportsQuery,
      handle: (ctx, q) => zReports(ctx, q),
    }),
  );
}
