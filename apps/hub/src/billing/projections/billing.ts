import type {
  AdvanceInvoiceNumbersPayload,
  BillClosedEmptyPayload,
  BillOpenedPayload,
  BillReopenedPayload,
  BillSplitsSetPayload,
  BusinessDayOpenedPayloadV2,
  BuyerIdWaivedPayload,
  ChargeAppliedPayload,
  ChargeRemovedPayload,
  CheckBillPrintedPayload,
  DiscountAppliedPayload,
  DiscountFrozenPayload,
  DiscountRemovedPayload,
  FiscalNumberAssignedPayload,
  FiscalSubmitRejectedPayload,
  InvoiceFiscalizedLaterPayload,
  InvoiceCreditedPayload,
  InvoiceIssuedPayload,
  ItemRemovedPayload,
  ItemsReturnedPayload,
  ItemVoidedPayload,
  OrderLinesMovedPayload,
  OrdersBilledPayload,
  OrdersCarriedOverPayload,
  CardMethodSettlementRecordedPayload,
  PaymentAddedPayload,
  PaymentRemovedPayload,
  PaymentVerifiedPayloadV3,
  PosEvent,
  SeatingSplitPayload,
  ServiceChargeSetPayload,
  TablesMergedPayload,
  ZReportIssuedPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import { insertOutboxRow, outboxRowFor, type OutboxRow } from '../fiscal/outbox.js';
import type { Projection } from '../../projections/registry.js';

// 05 §5 (task 7): the projection `billing` (with `reset`). Events only: every fold reads the event and the projection's
// own tables, never 02a's or 02b's (a rebuild from seq 0 equals live, #88). Times are the envelope's recorded_at, except
// columns §5 / §6.29 take from the payload: invoices.issued_at (the invoice's own) and z_reports.issued_at (the Z's
// `report.issued_at`, the time printed on the report; §5 z_reports, §6.25).
// Registered in registerHubProjections after orders, tables and audit (G-20). The invoice folds write the fiscal
// outbox row through 28a's outboxRowFor / insertOutboxRow in the same transaction, so the invoice and its row commit or
// roll back together (G-10, B20). The hub-state tables (invoice_buyers, bill_texts, payment_references,
// fiscal_credentials, bill_print_jobs) are not this projection's and are never reset. Statements per event are fixed:
// set-based statements over json_each, never one per line, split or payment.

/** §5 billing list (+ 02b ItemVoided / ItemRemoved / OrdersBilled, 02a TablesMerged / SeatingSplit, 01a BusinessDayOpened). */
export const BILLING_EVENT_TYPES: readonly string[] = [
  'BillOpened',
  'ChargeApplied',
  'ChargeRemoved',
  'ServiceChargeSet', // ⚠️ 05 v1.0.41 DB-6
  'CheckBillPrinted',
  'BillSplitsSet',
  'DiscountApplied',
  'DiscountRemoved',
  'DiscountFrozen', // R-41 / G-38: the only writer of discount_json.frozen_minor
  'PaymentAdded',
  'PaymentRemoved',
  'PaymentVerified', // ⚠️ 05 v1.0.41 DB-4
  // ⚠️ 05 v1.0.50 S1: CardSettlementRecorded (machine-keyed, DB-5) is no longer folded — readable only (R29)
  'CardMethodSettlementRecorded', // ⚠️ 05 v1.0.50 S1 (hub stream)
  'BuyerIdWaived',
  'InvoiceIssued',
  'BillReopened',
  'InvoiceCredited',
  'FiscalNumberAssigned',
  'FiscalSubmitRejected',
  'InvoiceFiscalizedLater', // ⚠️ 05 v1.0.101 FB-10
  'FiscalTokenSet', // §6.29 "billing (audit only)": listed in §5, writes no row
  'OrdersCarriedOver',
  'ZReportIssued',
  'BillClosedEmpty',
  'OrdersBilled', // 02b; R-41 text clarification: the source of bill_orders
  'ItemVoided', // 02b; H2-15: a leaving unit off the highest open split
  'ItemRemoved',
  'TablesMerged', // 02a; §3.9 bill re-pointing
  'SeatingSplit', // 02a; §3.9 / H2-15 by order_id
  'OrderLinesMoved', // 21 R-17 (05 v1.0.120 CO-2): an open item plan loses the dishes that leave
  'BusinessDayOpened', // 01a; the current day key
  'ItemsReturned', // ⚠️ 05 v1.0.41 DB-12: bill_returns / bill_return_lines
  'AdvanceInvoiceNumbers', // ⚠️ 05 v1.0.97 B-1: invoice_number_floors (hub stream)
];

/** Every table of `billing` (§5), cleared by reset. */
const BILLING_TABLES = [
  'bills',
  'bill_orders',
  'bill_splits',
  'bill_discount_lines',
  'bill_split_lines',
  'bill_payments',
  'invoices',
  'invoice_taxes',
  'fiscal_outbox', // its worker columns are reset too (§5: harmless)
  'closed_split_units',
  'carried_orders',
  'z_reports',
  'billing_day',
  'payment_verifications', // ⚠️ 05 v1.0.41 DB-4 (0030)
  'card_method_settlements', // ⚠️ 05 v1.0.50 S1 (0035; 0030's card_settlements is abandoned)
  'bill_returns', // ⚠️ 05 v1.0.41 DB-12
  'bill_return_lines',
  'invoice_number_floors', // ⚠️ 05 v1.0.97 B-1 (0046)
] as const;

/** §5: the `billing` projection. */
export function billingProjection(): Projection {
  return {
    name: 'billing',
    eventTypes: [...BILLING_EVENT_TYPES],
    apply(tx, event) {
      applyBilling(tx, event);
    },
    reset(tx) {
      for (const table of BILLING_TABLES) tx.prepare(`DELETE FROM ${table}`).run();
    },
  };
}

/** A bill that is not absorbed, not closed and not a corrections reopen (the `bills_live_*` predicate, §5). */
const LIVE = `absorbed_into IS NULL AND state <> 'closed' AND reopen_mode IS NOT 'corrections'`;
const LIVE_B = `b.absorbed_into IS NULL AND b.state <> 'closed' AND b.reopen_mode IS NOT 'corrections'`;

function applyBilling(tx: Database.Database, event: PosEvent): void {
  const at = event.recorded_at;
  switch (event.event_type) {
    case 'BillOpened': {
      // H9-9, H16-2: price mode and rounding rule frozen at open. Split 1 is the bill's one split until a BillSplitsSet.
      const p = event.payload as BillOpenedPayload;
      tx.prepare(
        `INSERT INTO bills (bill_id, scope, seating_id, table_key, order_type, state, opened_at, prices_include_tax, rounding_json)
         VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
      ).run(p.bill_id, p.scope, p.seating_id, p.bill_key, p.order_type, at, p.prices_include_tax ? 1 : 0, JSON.stringify(p.rounding));
      tx.prepare(`INSERT INTO bill_splits (bill_id, split_no, plan_json, state, invoice_id) VALUES (?, 1, NULL, 'open', NULL)`).run(p.bill_id);
      return;
    }
    case 'ChargeApplied': {
      // B8: sets the rate and clears sc_removed whatever the source. A `rule` charge is appended only at BillOpened (sc_removed
      // is still 0 there); a `manual` re-add (§6.8 ApplyServiceCharge) lifts a removal. Only ChargeApplied / ChargeRemoved
      // move sc_removed; no read, print, split, merge or reopen does (M-3).
      const p = event.payload as ChargeAppliedPayload;
      tx.prepare('UPDATE bills SET sc_bp = ?, sc_removed = 0 WHERE bill_id = ?').run(p.rate_bp, p.bill_id);
      return;
    }
    case 'ServiceChargeSet': {
      // ⚠️ 05 v1.0.41 DB-6: the one tap sets the columns exactly as ChargeApplied (on) / ChargeRemoved (off) do
      const p = event.payload as ServiceChargeSetPayload;
      if (p.on) tx.prepare('UPDATE bills SET sc_bp = ?, sc_removed = 0 WHERE bill_id = ?').run(p.rate_bp, p.bill_id);
      else tx.prepare('UPDATE bills SET sc_bp = 0, sc_removed = 1 WHERE bill_id = ?').run(p.bill_id);
      return;
    }
    case 'ChargeRemoved': {
      const p = event.payload as ChargeRemovedPayload;
      tx.prepare('UPDATE bills SET sc_bp = 0, sc_removed = 1 WHERE bill_id = ?').run(p.bill_id);
      return;
    }
    case 'CheckBillPrinted': {
      const p = event.payload as CheckBillPrintedPayload;
      tx.prepare('UPDATE bills SET check_printed_at = ? WHERE bill_id = ?').run(at, p.bill_id);
      return;
    }
    case 'BillSplitsSet':
      return applySplitsSet(tx, event.payload as BillSplitsSetPayload);
    case 'AdvanceInvoiceNumbers': {
      // ⚠️ 05 v1.0.97 B-1: the only writer of the floors; both series in 1 statement (the pin: +1 on its own append only)
      const p = event.payload as AdvanceInvoiceNumbersPayload;
      tx.prepare(
        `INSERT INTO invoice_number_floors (branch_id, series, floor) VALUES (?, 'sale', ?), (?, 'credit', ?)
         ON CONFLICT (branch_id, series) DO UPDATE SET floor = excluded.floor`,
      ).run(event.branch_id, p.floors.sale, event.branch_id, p.floors.credit);
      return;
    }
    case 'DiscountApplied': {
      // §5 discount_json { kind, value, reason_code, alert_id, frozen_minor }; frozen only by DiscountFrozen (R-41).
      const p = event.payload as DiscountAppliedPayload;
      tx.prepare(
        `UPDATE bills SET discount_json = json_object('kind', ?, 'value', ?, 'reason_code', ?, 'alert_id', ?, 'frozen_minor', NULL)
         WHERE bill_id = ?`,
      ).run(p.kind, p.value, p.reason_code, p.alert_id, p.bill_id);
      return;
    }
    case 'DiscountRemoved': {
      const p = event.payload as DiscountRemovedPayload;
      tx.prepare('UPDATE bills SET discount_json = NULL WHERE bill_id = ?').run(p.bill_id);
      return;
    }
    case 'DiscountFrozen': {
      // R-41 / G-38: the only writer of frozen_minor; a bill with no discount keeps NULL. line_ids = the
      // InvoiceIssued.discount_line_ids that already filled bill_discount_lines.
      const p = event.payload as DiscountFrozenPayload;
      tx.prepare(`UPDATE bills SET discount_json = json_set(discount_json, '$.frozen_minor', ?) WHERE bill_id = ? AND discount_json IS NOT NULL`).run(
        p.frozen_minor,
        p.bill_id,
      );
      return;
    }
    case 'PaymentAdded': {
      const p = event.payload as PaymentAddedPayload;
      tx.prepare(
        `INSERT INTO bill_payments (payment_id, bill_id, split_no, mode_id, payment_class, direction, amount_minor, tendered_minor,
           has_reference, taken_by_staff_id, shift_id, added_at, card_machine_id, verify_state, tax_rate_bp, return_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        p.payment_id,
        p.bill_id,
        p.split_no,
        p.mode_id,
        p.payment_class,
        p.direction,
        p.amount_minor,
        p.tendered_minor,
        p.has_reference ? 1 : 0,
        p.taken_by_staff_id,
        p.shift_id,
        at,
        // ⚠️ 05 v1.0.41 DB-4, DB-5 (0030): absent on older events
        p.card_machine_id ?? null,
        p.verify_state ?? null,
        p.tax_rate_bp ?? null, // ⚠️ 05 v1.0.41 DB-27: the mode's rate when taken; NULL on an older payment
        p.return_id ?? null,
      );
      // ⚠️ 05 v1.0.41 DB-12: a return's refund (RecordReturnRefund writes one per mode, all in one transaction)
      if (p.return_id !== undefined) tx.prepare('UPDATE bill_returns SET refunded_at = ? WHERE return_id = ? AND refunded_at IS NULL').run(at, p.return_id);
      return;
    }
    case 'PaymentVerified': {
      // ⚠️ 05 v1.0.41 DB-4: the latest answer replaces an earlier one
      const p = event.payload as PaymentVerifiedPayloadV3;
      const [from, until, cashier_minor] = cashierCharge(tx, p, at);
      tx.prepare(
        `INSERT INTO payment_verifications (payment_id, outcome, by_staff_id, at, note_id, charge, cashier_from, cashier_until, given_back_minor, cashier_minor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (payment_id) DO UPDATE SET outcome = excluded.outcome, by_staff_id = excluded.by_staff_id, at = excluded.at, note_id = excluded.note_id,
           charge = excluded.charge, cashier_from = excluded.cashier_from, cashier_until = excluded.cashier_until,
           given_back_minor = excluded.given_back_minor, cashier_minor = excluded.cashier_minor`,
      ).run(p.payment_id, p.outcome, p.by_staff_id, at, p.note_id, p.charge ?? null, from, until, p.given_back_minor ?? null, cashier_minor);
      return;
    }
    case 'CardMethodSettlementRecorded': {
      // ⚠️ 05 v1.0.50 S1: one typed total per card method per day; re-recording before the close replaces it
      const p = event.payload as CardMethodSettlementRecordedPayload;
      tx.prepare(
        `INSERT INTO card_method_settlements (business_date, mode_id, pos_total_minor, typed_total_minor, difference_minor, by_staff_id, at, note_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (business_date, mode_id) DO UPDATE SET pos_total_minor = excluded.pos_total_minor,
           typed_total_minor = excluded.typed_total_minor, difference_minor = excluded.difference_minor,
           by_staff_id = excluded.by_staff_id, at = excluded.at, note_id = excluded.note_id`,
      ).run(p.business_date, p.mode_id, p.pos_total_minor, p.typed_total_minor, p.difference_minor, p.by_staff_id, at, p.note_id);
      return;
    }
    case 'PaymentRemoved': {
      const p = event.payload as PaymentRemovedPayload;
      tx.prepare('UPDATE bill_payments SET removed_at = ? WHERE payment_id = ? AND removed_at IS NULL').run(at, p.payment_id);
      return;
    }
    case 'BuyerIdWaived': {
      const p = event.payload as BuyerIdWaivedPayload;
      tx.prepare('UPDATE bills SET buyer_waived = 1 WHERE bill_id = ?').run(p.bill_id);
      return;
    }
    case 'InvoiceIssued':
      return applyInvoiceIssued(tx, event.payload as InvoiceIssuedPayload, event.seq, at);
    case 'BillReopened':
      return applyReopened(tx, event.payload as BillReopenedPayload);
    case 'InvoiceCredited':
      return applyInvoiceCredited(tx, event.payload as InvoiceCreditedPayload, event.seq);
    case 'ItemsReturned':
      return applyItemsReturned(tx, event.payload as ItemsReturnedPayload, at);
    case 'FiscalNumberAssigned': {
      // §3.15: the worker's answer transaction; the row leaves `pending`.
      const p = event.payload as FiscalNumberAssignedPayload;
      tx.prepare('UPDATE invoices SET fiscal_number = ?, qr_payload = ? WHERE invoice_id = ?').run(p.fiscal_number, p.qr_payload, p.invoice_id);
      tx.prepare(`UPDATE fiscal_outbox SET state = 'acked', acked_at = ? WHERE invoice_id = ?`).run(at, p.invoice_id);
      return;
    }
    case 'FiscalSubmitRejected': {
      const p = event.payload as FiscalSubmitRejectedPayload;
      tx.prepare(`UPDATE fiscal_outbox SET state = 'rejected' WHERE invoice_id = ?`).run(p.invoice_id);
      return;
    }
    case 'InvoiceFiscalizedLater': {
      // ⚠️ 05 v1.0.101 FB-10: a system-only invoice sent later — its outbox row leaves `not_required` for `pending`
      // with the branch's authority snapshot at that time; the worker sends it in `ord` order like any row (B20).
      const p = event.payload as InvoiceFiscalizedLaterPayload;
      tx.prepare(
        `UPDATE fiscal_outbox SET state = 'pending', jurisdiction_id = ?, adapter_key = ?, pos_id = ?, queued_at = ? WHERE invoice_id = ? AND state = 'not_required'`,
      ).run(p.jurisdiction_id, p.adapter_key, p.pos_id, at, p.invoice_id);
      return;
    }
    case 'FiscalTokenSet':
      return; // §6.29: audit only (the token itself is never in an event)
    case 'OrdersCarriedOver': {
      // H6-10: the day-close guard's carried set.
      const p = event.payload as OrdersCarriedOverPayload;
      tx.prepare(
        `INSERT OR IGNORE INTO carried_orders (order_id, business_date, reason_code) SELECT value, ?, ? FROM json_each(?)`,
      ).run(p.business_date, p.reason_code, JSON.stringify(p.order_ids));
      return;
    }
    case 'ZReportIssued': {
      const p = event.payload as ZReportIssuedPayload;
      tx.prepare('INSERT INTO z_reports (business_date, z_no, issued_at, report_json) VALUES (?, ?, ?, ?)').run(
        p.business_date,
        p.z_no,
        p.report.issued_at,
        JSON.stringify(p.report),
      );
      return;
    }
    case 'BillClosedEmpty': {
      // H8-10: CLOSED, every split closed with no invoice; payments untouched (their sum is 0).
      const p = event.payload as BillClosedEmptyPayload;
      tx.prepare(`UPDATE bills SET state = 'closed', closed_at = ? WHERE bill_id = ?`).run(at, p.bill_id);
      tx.prepare(`UPDATE bill_splits SET state = 'closed', invoice_id = NULL WHERE bill_id = ?`).run(p.bill_id);
      return;
    }
    case 'OrdersBilled': {
      // R-41 text clarification (#88b): one row per order, a repeat changes nothing.
      const p = event.payload as OrdersBilledPayload;
      tx.prepare('INSERT OR IGNORE INTO bill_orders (bill_id, order_id) SELECT ?, value FROM json_each(?)').run(
        p.bill_id,
        JSON.stringify(p.order_ids),
      );
      return;
    }
    case 'ItemVoided': {
      const p = event.payload as ItemVoidedPayload;
      return takeUnits(tx, p.order_item_id, p.units);
    }
    case 'ItemRemoved': {
      // 02b: no `units` = every live unit of the line.
      const p = event.payload as ItemRemovedPayload;
      return takeUnits(tx, p.order_item_id, p.units ?? Number.MAX_SAFE_INTEGER);
    }
    case 'OrderLinesMoved': {
      // the dishes leave an open plan (a bill with a closed part is refused, R-16); a part of a line as a removal takes it
      const p = event.payload as OrderLinesMovedPayload;
      const whole = p.lines.filter((l) => l.new_order_item_id === undefined).map((l) => l.order_item_id);
      tx.prepare(
        `DELETE FROM bill_split_lines
         WHERE order_item_id IN (SELECT value FROM json_each(?))
           AND EXISTS (SELECT 1 FROM bill_splits s WHERE s.bill_id = bill_split_lines.bill_id
                         AND s.split_no = bill_split_lines.split_no AND s.state = 'open')`,
      ).run(JSON.stringify(whole));
      for (const l of p.lines) if (l.new_order_item_id !== undefined) takeUnits(tx, l.order_item_id, l.units);
      return;
    }
    case 'TablesMerged':
      return applyMerged(tx, event.payload as TablesMergedPayload);
    case 'SeatingSplit': {
      // §3.9: an item plan entry naming a moved order's line is dropped (open splits only).
      const p = event.payload as SeatingSplitPayload;
      tx.prepare(
        `DELETE FROM bill_split_lines
         WHERE order_id IN (SELECT value FROM json_each(?))
           AND EXISTS (SELECT 1 FROM bill_splits s WHERE s.bill_id = bill_split_lines.bill_id
                         AND s.split_no = bill_split_lines.split_no AND s.state = 'open')`,
      ).run(JSON.stringify(p.order_ids));
      return;
    }
    case 'BusinessDayOpened': {
      // v1 and v2 both carry business_date (the registry upcasts on replay).
      const p = event.payload as Pick<BusinessDayOpenedPayloadV2, 'business_date'>;
      tx.prepare(
        `INSERT INTO billing_day (k, business_date, opened_at) VALUES (1, ?, ?)
         ON CONFLICT (k) DO UPDATE SET business_date = excluded.business_date, opened_at = excluded.opened_at`,
      ).run(p.business_date, at);
      return;
    }
  }
}

/**
 * §3.8: SetSplits replaces the plan of the open splits; closed splits are never touched. `none` → split_mode NULL and
 * one open split. Plans (§5 plan_json): amount `{ share_minor }`; equal `{ n, k }` (n = the open splits listed, k = the
 * split's rank by split_no among them, whatever the array order, so the last open split takes the remainder); items → rows in bill_split_lines (plan_json NULL). 5 statements whatever the split count.
 */
function applySplitsSet(tx: Database.Database, p: BillSplitsSetPayload): void {
  const splits = JSON.stringify(p.splits);
  tx.prepare(
    `DELETE FROM bill_split_lines WHERE bill_id = ?
       AND split_no IN (SELECT split_no FROM bill_splits WHERE bill_id = ? AND state = 'open')`,
  ).run(p.bill_id, p.bill_id);
  tx.prepare(`DELETE FROM bill_splits WHERE bill_id = ? AND state = 'open'`).run(p.bill_id);
  tx.prepare(
    `INSERT INTO bill_splits (bill_id, split_no, plan_json, state, invoice_id)
     SELECT @bill_id, json_extract(j.value, '$.split_no'),
            CASE @mode WHEN 'amount' THEN json_object('share_minor', json_extract(j.value, '$.share_minor'))
                    WHEN 'equal' THEN json_object('n', json_array_length(@splits), 'k',
                      (SELECT COUNT(*) FROM json_each(@splits) o
                       WHERE json_extract(o.value, '$.split_no') <= json_extract(j.value, '$.split_no')))
                    ELSE NULL END,
            'open', NULL
     FROM json_each(@splits) j`,
  ).run({ bill_id: p.bill_id, mode: p.mode, splits });
  tx.prepare(
    `INSERT INTO bill_split_lines (bill_id, split_no, order_item_id, order_id, units)
     SELECT ?, json_extract(s.value, '$.split_no'), json_extract(l.value, '$.order_item_id'),
            json_extract(l.value, '$.order_id'), json_extract(l.value, '$.units')
     FROM json_each(?) s, json_each(s.value, '$.lines') l
     WHERE json_type(s.value, '$.lines') = 'array'`,
  ).run(p.bill_id, splits);
  tx.prepare('UPDATE bills SET split_mode = ? WHERE bill_id = ?').run(p.mode === 'none' ? null : p.mode, p.bill_id);
}

/**
 * §3.8 (H1-6, H2-15): `units` leave the line's item-plan rows from the highest-numbered open split down (a running
 * sum over the open rows of non-absorbed bills); rows left at 0 are deleted. Closed splits are never touched (the line
 * guard refuses such a call, row Q-3). A line in no item plan (amount / equal / one split) has no row: nothing to do.
 * 2 statements.
 */
function takeUnits(tx: Database.Database, order_item_id: string, units: number): void {
  tx.prepare(
    `UPDATE bill_split_lines AS l
     SET units = l.units - MIN(l.units, MAX(0, @units - (r.upto - l.units)))
     FROM (SELECT x.bill_id, x.split_no, SUM(x.units) OVER (PARTITION BY x.bill_id ORDER BY x.split_no DESC) AS upto
           FROM bill_split_lines x
           JOIN bill_splits s ON s.bill_id = x.bill_id AND s.split_no = x.split_no AND s.state = 'open'
           JOIN bills b ON b.bill_id = x.bill_id AND b.absorbed_into IS NULL
           WHERE x.order_item_id = @id) AS r
     WHERE l.order_item_id = @id AND l.bill_id = r.bill_id AND l.split_no = r.split_no`,
  ).run({ units, id: order_item_id });
  tx.prepare('DELETE FROM bill_split_lines WHERE order_item_id = ? AND units <= 0').run(order_item_id);
}

/**
 * §3.9: S2 merged into S. S has a live bill → S2's live bill is marked absorbed_into it; else S2's live bill is
 * re-pointed to S. The merge guard (row T-1) has refused a bill with payments, a discount, a closed split or an invoice.
 * 2 statements.
 */
function applyMerged(tx: Database.Database, p: TablesMergedPayload): void {
  if (p.absorbed_seating_id === null) return;
  tx.prepare(
    `UPDATE bills SET absorbed_into = (SELECT b.bill_id FROM bills b WHERE b.seating_id = @into AND ${LIVE_B})
     WHERE seating_id = @from AND ${LIVE}
       AND EXISTS (SELECT 1 FROM bills b WHERE b.seating_id = @into AND ${LIVE_B})`,
  ).run({ into: p.into_seating_id, from: p.absorbed_seating_id });
  tx.prepare(`UPDATE bills SET seating_id = ? WHERE seating_id = ? AND ${LIVE}`).run(p.into_seating_id, p.absorbed_seating_id);
}

/** The invoice row and its tax rows (§5), shared by both series. 2 statements. */
function insertInvoice(tx: Database.Database, p: InvoiceIssuedPayload | InvoiceCreditedPayload, ref_invoice_id: string | null): void {
  // doc_json (§5): lines + tax rows for reprints and the Z, the service charge, the payment ids (joined by id, G-6) and
  // the jurisdiction snapshot in force at issue (H9-6).
  const doc = { lines: p.lines, service_charge: p.service_charge, taxes: p.taxes, mixed_rule: p.mixed_rule, payment_ids: p.payment_ids, fiscal: p.fiscal };
  tx.prepare(
    `INSERT INTO invoices (invoice_id, series, number, invoice_ref, bill_id, split_no, ref_invoice_id, business_date, issued_at,
       order_type, jurisdiction_id, adapter_key, currency_code, prices_include_tax, subtotal_minor, discount_minor,
       service_charge_minor, tax_minor, rounding_minor, total_minor, change_minor, payment_class, has_buyer_id,
       buyer_id_refused, closed_by, doc_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    p.invoice_id,
    p.series,
    p.number,
    p.invoice_ref,
    p.bill_id,
    p.split_no,
    ref_invoice_id,
    p.business_date,
    p.issued_at,
    p.order_type,
    p.jurisdiction_id,
    p.fiscal.adapter_key,
    p.currency_code,
    p.prices_include_tax ? 1 : 0,
    p.subtotal_minor,
    p.discount_minor,
    p.service_charge_minor,
    p.taxes.reduce((sum, t) => sum + t.tax_minor, 0),
    p.rounding_minor,
    p.total_minor,
    p.change_minor,
    p.payment_class,
    p.has_buyer_id ? 1 : 0,
    p.buyer_id_refused ? 1 : 0,
    p.closed_by,
    JSON.stringify(doc),
  );
  // ⚠️ 05 v1.0.41 DB-26: one row per (profile, tax, mode group, rate) — the group is the row's sorted mode_ids, or its
  // class for a row with none (pre-v1.0.41, or a one-rate invoice); rows are never summed (card 5 % and a wallet 4 %
  // are two rows; one mode before and after a rate change, DB-27, two rows at two rates)
  const taxes = p.taxes.map((t) => ({ ...t, mode_group: modeGroupOf(t) }));
  tx.prepare(
    `INSERT INTO invoice_taxes (invoice_id, tax_profile_id, tax_code, payment_class, mode_group, seq, compound, label, rate_bp, base_minor, tax_minor, rate_ref)
     SELECT ?, json_extract(value, '$.tax_profile_id'), json_extract(value, '$.tax_code'), json_extract(value, '$.payment_class'),
            json_extract(value, '$.mode_group'), json_extract(value, '$.seq'), json_extract(value, '$.compound'), json_extract(value, '$.label'),
            json_extract(value, '$.rate_bp'), json_extract(value, '$.base_minor'), json_extract(value, '$.tax_minor'),
            json_extract(value, '$.rate_ref')
     FROM json_each(?)`,
  ).run(p.invoice_id, JSON.stringify(taxes));
}

/** ⚠️ 05 v1.0.41 DB-26: `invoice_taxes.mode_group` — the sorted `mode_ids` joined by ',', or the row's class. */
export function modeGroupOf(t: { payment_class: string; mode_ids?: readonly string[] | undefined }): string {
  return t.mode_ids === undefined || t.mode_ids.length === 0 ? t.payment_class : [...t.mode_ids].sort().join(',');
}

/**
 * ⚠️ Changed by 12r v0.10 (§5, DP-12b; 05 v1.0.116 row B-1 (e)): from when, and until when, a "Not received" is the cashier's
 * shortage. A payment that is not a door payment, and every answer of before: the present answer only. A door payment: an
 * answer away from Cashier takes the charge off her shift while that is open, or when the charge itself came after the
 * close; else her closed shift keeps it and it ends now.
 * ⚠️ 12r v0.12 DP-12, 12-Q70: `minor` = what is charged, with the cash the customer had already got back; what a closed shift was
 * charged before its close never changes (null = the payment's own amount).
 */
function cashierCharge(tx: Database.Database, p: PaymentVerifiedPayloadV3, at: number): [from: number | null, until: number | null, minor: number | null] {
  if (p.door_owed_minor === undefined) return [p.outcome === 'not_received' ? at : null, null, null];
  const v = tx.prepare('SELECT cashier_from, cashier_until, cashier_minor FROM payment_verifications WHERE payment_id = ?').get(p.payment_id) as { cashier_from: number | null; cashier_until: number | null; cashier_minor: number | null } | undefined;
  const from = v?.cashier_from ?? null;
  const closed_at = p.shift_closed_at ?? null;
  const inClosed = from !== null && closed_at !== null && from <= closed_at;
  if (p.charge === 'cashier') return [from ?? at, null, inClosed ? v!.cashier_minor : p.given_back_minor === undefined ? null : p.amount_minor! + p.given_back_minor];
  if (!inClosed) return [null, null, null];
  return [from, v!.cashier_until ?? at, v!.cashier_minor];
}

/**
 * §6.12 step 6–7: the sale invoice closes its split (B15 closed_split_units from its lines: units and base share,
 * H1-27), its payments carry its id, the first close of the cycle fills bill_discount_lines (R-29), the bill goes
 * PARTLY_PAID or CLOSED, and its outbox row is written in this transaction (G-10). ord = the event's seq (§3.15).
 */
function applyInvoiceIssued(tx: Database.Database, p: InvoiceIssuedPayload, seq: number, at: number): void {
  insertInvoice(tx, p, null);
  tx.prepare(
    `INSERT INTO closed_split_units (bill_id, split_no, order_item_id, units, share_minor)
     SELECT ?, ?, json_extract(value, '$.order_item_id'), json_extract(value, '$.units'), json_extract(value, '$.base_minor')
     FROM json_each(?)`,
  ).run(p.bill_id, p.split_no, JSON.stringify(p.lines));
  tx.prepare(
    `INSERT INTO bill_splits (bill_id, split_no, plan_json, state, invoice_id) VALUES (?, ?, NULL, 'closed', ?)
     ON CONFLICT (bill_id, split_no) DO UPDATE SET state = 'closed', invoice_id = excluded.invoice_id`,
  ).run(p.bill_id, p.split_no, p.invoice_id);
  tx.prepare('UPDATE bill_payments SET invoice_id = ? WHERE payment_id IN (SELECT value FROM json_each(?))').run(
    p.invoice_id,
    JSON.stringify(p.payment_ids),
  );
  if (p.discount_line_ids !== null) {
    tx.prepare('INSERT OR IGNORE INTO bill_discount_lines (bill_id, order_item_id) SELECT ?, value FROM json_each(?)').run(
      p.bill_id,
      JSON.stringify(p.discount_line_ids),
    );
  }
  tx.prepare(
    `UPDATE bills SET
       state = CASE WHEN EXISTS (SELECT 1 FROM bill_splits WHERE bill_id = @bill_id AND state = 'open') THEN 'partly_paid' ELSE 'closed' END,
       closed_at = CASE WHEN EXISTS (SELECT 1 FROM bill_splits WHERE bill_id = @bill_id AND state = 'open') THEN NULL ELSE @at END
     WHERE bill_id = @bill_id`,
  ).run({ bill_id: p.bill_id, at });
  insertOutboxRow(tx, outboxRowFor(p, seq));
}

/**
 * §3.10, §6.13: OPEN again with history. reopen_mode from the event alone (R-40, no seating / key read), every split
 * open with its payments (their invoice id cleared, carried to the next close), the plan kept, the closed units and the
 * discount freeze cleared (H2-19, R-41), the order set added to bill_orders (H3-2). The bills_live_* indexes read the
 * new mode in this transaction.
 */
function applyReopened(tx: Database.Database, p: BillReopenedPayload): void {
  tx.prepare(
    `UPDATE bills SET state = 'open', closed_at = NULL, reopen_count = reopen_count + 1, reopen_mode = ?,
       discount_json = CASE WHEN discount_json IS NULL THEN NULL ELSE json_set(discount_json, '$.frozen_minor', NULL) END
     WHERE bill_id = ?`,
  ).run(p.mode, p.bill_id);
  tx.prepare(`UPDATE bill_splits SET state = 'open', invoice_id = NULL WHERE bill_id = ?`).run(p.bill_id);
  tx.prepare('UPDATE bill_payments SET invoice_id = NULL WHERE bill_id = ?').run(p.bill_id);
  tx.prepare('DELETE FROM closed_split_units WHERE bill_id = ?').run(p.bill_id);
  tx.prepare('DELETE FROM bill_discount_lines WHERE bill_id = ?').run(p.bill_id);
  tx.prepare('INSERT OR IGNORE INTO bill_orders (bill_id, order_id) SELECT ?, value FROM json_each(?)').run(p.bill_id, JSON.stringify(p.order_ids));
}

/** §6.13: the credit invoice, the original marked credited, the credit's outbox row behind its original's (H6-8). */
function applyInvoiceCredited(tx: Database.Database, p: InvoiceCreditedPayload, seq: number): void {
  insertInvoice(tx, p, p.ref_invoice_id);
  // ⚠️ 05 v1.0.41 DB-12: a return's partial credit leaves its original a live sale invoice (what is left of it)
  if (p.return_id === undefined) tx.prepare('UPDATE invoices SET credited_by = ? WHERE invoice_id = ?').run(p.invoice_id, p.ref_invoice_id);
  const original = tx
    .prepare('SELECT invoice_id, ord, ref_invoice_id, jurisdiction_id, adapter_key, pos_id, state, queued_at FROM fiscal_outbox WHERE invoice_id = ?')
    .get(p.ref_invoice_id) as OutboxRow | undefined;
  insertOutboxRow(tx, outboxRowFor(p, seq, original));
}

/** ⚠️ 05 v1.0.41 DB-12: the approved return and its units (the bill stays CLOSED; no line, split or stock change). 2 statements. */
function applyItemsReturned(tx: Database.Database, p: ItemsReturnedPayload, at: number): void {
  tx.prepare(
    `INSERT INTO bill_returns (return_id, bill_id, invoice_id, credit_invoice_id, credit_minor, refunds_json, reason_code, note_id,
       requester_staff_id, approver_staff_id, alert_id, returned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(p.return_id, p.bill_id, p.invoice_id, p.credit_invoice_id, p.credit_minor, JSON.stringify(p.refunds), p.reason_code, p.note_id, p.requester_staff_id, p.approver_staff_id, p.alert_id, at);
  tx.prepare(
    `INSERT INTO bill_return_lines (return_id, order_item_id, units)
     SELECT ?, json_extract(value, '$.order_item_id'), json_extract(value, '$.units') FROM json_each(?)`,
  ).run(p.return_id, JSON.stringify(p.lines));
}
