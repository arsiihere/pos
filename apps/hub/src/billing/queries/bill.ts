// 05 §6.1 `GET /queries/bill?seating_id|order_id|bill_id` (task 10; R-29: `lines[].added_after_close`, pinned `blocks`,
// `reopen_count`). The projected bill (no bill row) and an opened bill go through the same pure `computeBill` (#1).
// Statements ≤ 9 (§6.1), 8 since task 12, fixed whatever the number of lines, splits or payments (#91): openBillOf (1),
// orders of the bill (1), orderLines (1), pendingVoids (1), splits + payments + plan lines + closed units + current
// invoices (1, SPLITS_OF_BILL, shared with the bill commands), alerts.listOpen on the bill (1), bill_print_jobs +
// documentJobsStatus (2). Config and directory in memory. A projected
// bill skips the reads that need a bill row. Never a buyer tax ID; a payment's `reference` only to `take-payment`
// holders whose scope covers the bill (H2-20).
import { tokenReadyOf } from '../../print/render/ready-at.js';
import { returnCarry } from '../return-carry.js';
import {
  allocateCappedMinor,
  computeBill,
  summarizeView,
  DomainError,
  type BillSummary,
  type ComputeBillInput,
  type ComputeBillResult,
  type ComputeClosedSplit,
  type ComputeDiscount,
  type ComputeLine,
  type ComputeMode,
  type ComputePayment,
  type ComputePlan,
  type ComputeRules,
  type ComputeTotals,
  type Identifier,
  coversOwnTable,
} from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/raise.js';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { tablesIdentifier } from '../identifier.js';
import type { LineView } from '../../orders/contracts.js';
import { orderLines } from '../../orders/exports.js';
import { documentJobsStatus } from '../../print/document-jobs.js';
import { notPrinted, type NotPrinted } from '../../print/not-printed.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import type { PendingVoid } from '../../voids/contracts.js';
import { pendingVoids } from '../../voids/exports.js';
import { billingForBill, openBillOf, openingScBp, type BillHead, type BillRef } from '../commands/ensure-bill.js';
import { holdView, type BillHoldView } from '../hold.js';
import type { HubBilling } from '../defaults.js';
import { deliveryChargeItemId, deliveryLabel } from '../delivery-locks.js';

type PaymentClass = 'cash' | 'digital';

/** §6.1 `Totals` (+ each tax row's `rate_ref`, #14: the bill view shows the row's ref). */
export interface Totals {
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  // ⚠️ 05 v1.0.41 DB-2 (3): a mixed (pro rata) split's rows carry their group's `mode_ids`
  taxes: Array<{ tax_profile_id: string; tax_code: string; label: string; payment_class: PaymentClass; rate_bp: number; base_minor: number; tax_minor: number; rate_ref: string | null; mode_ids?: string[] }>;
  rounding_minor: number;
  total_minor: number;
}

/** §6.1 / R-29 pinned `blocks` reasons, in §3.3 rule order. */
export const BLOCK_REASONS = ['bill_not_open', 'void_pending', 'weight_pending', 'tax_unresolved', 'discount_pending', 'buyer_id_required', 'balance_due', 'shares_sum'] as const; // ⚠️ 05 v1.0.50 S6: QB-13's unsent_items removed (Paid fires the unsent food)
export type BlockReason = (typeof BLOCK_REASONS)[number];
export interface BillBlock {
  reason: BlockReason;
  split_no: number | null;
  details: Record<string, unknown>;
}

/** §3.14: the 05 request kinds whose subject is the bill (open_requests, rule 4). */
export const BILL_REQUEST_KINDS = ['discount', 'remove_service_charge', 'reopen_bill', 'remove_comp', 'close_without_buyer_id', 'remove_payment', 'return_items'] as const; // ⚠️ 05 v1.0.40 DG-5: + remove_payment; ⚠️ v1.0.41 DB-12: + return_items

export interface BillViewPayment {
  payment_id: string;
  mode_id: string;
  mode_name: string;
  direction: 'in' | 'out';
  amount_minor: number;
  tendered_minor: number | null;
  change_minor: number;
  has_reference: boolean;
  reference?: string | null;
  taken_by_name: string | null;
  /** ⚠️ 05 v1.0.29 (R-90): the taker's staff id, so the client decides "own payment" for RemovePayment by id (§6.10). */
  taken_by_staff_id: string;
}

export interface SplitDues {
  card_due_minor: number;
  cash_due_minor: number;
  card_refund_due_minor: number;
  cash_refund_due_minor: number;
}
const NO_DUES: SplitDues = { card_due_minor: 0, cash_due_minor: 0, card_refund_due_minor: 0, cash_refund_due_minor: 0 };
/** An open split's four dues from its computeBill entry (§6.1 `splits[].dues`, v1.0.37). */
export const splitDues = (r: SplitDues): SplitDues => ({ card_due_minor: r.card_due_minor, cash_due_minor: r.cash_due_minor, card_refund_due_minor: r.card_refund_due_minor, cash_refund_due_minor: r.cash_refund_due_minor });

export interface BillViewSplit {
  split_no: number;
  state: 'open' | 'closed';
  plan: null | { lines: Array<{ order_item_id: string; units: number }> } | { share_minor: number } | { n: number; k: number };
  payments: BillViewPayment[];
  totals: { cash: Totals; digital: Totals; as_paid: Totals };
  balance_minor: number;
  /**
   * ⚠️ 05 v1.0.37 §6.1 (QA-R2, R2-1): the split's four dues exactly as §3.5 (7) and `AddPayment` compute them (the
   * same computeBill result); the screen sends the one its amount is held to as `expected_due_minor`. 0 on a closed split.
   */
  dues: SplitDues;
  /** ⚠️ 05 v1.0.41 DB-2 (4): per active mode with a rate, its due and refund due (`AddPayment.expected_due_minor`). */
  dues_by_mode: Array<{ mode_id: string; due_minor: number; refund_due_minor: number }>;
  /** ⚠️ 05 v1.0.29 (R-90): `invoice_id` is the `ref_id` of PrintBillDocument { doc: 'receipt' } (§6.22).
   *  ⚠️ 05 v1.0.81 QA21-1 (additive, R29): `lines` — the receipt's own lines (its frozen units) and the units returned
   *  from THAT receipt; a split bill is many receipts and every per-receipt action reads its own (0 statements). */
  invoice: { invoice_id: string; invoice_ref: string; fiscal_number: string | null; fiscal_state: string | null; lines?: ReceiptLine[] } | null;
}

/** ⚠️ 05 v1.0.81 QA21-1: one line of a closed split's receipt — its units on that receipt and the units returned from it. */
export interface ReceiptLine {
  order_item_id: string;
  units: number;
  returned_units: number;
}

export interface BillView {
  bill_id: string | null;
  state: BillHead['state'];
  scope: 'seating' | 'key';
  order_type: BillHead['order_type'];
  identifier: string;
  orders: string[];
  lines: Array<{
    order_item_id: string;
    order_id: string;
    name: string;
    options: LineView['options'];
    units: number;
    /** ⚠️ 05 v1.0.94 D7G-1 (additive): the line's sale unit and weight (g / ml; null while it waits for a weight) — a
     *  weighed line shows its weight ("1.25 kg"), never "1×" (`lineQtyText`) */
    sale_unit: LineView['sale_unit'];
    quantity: number | null;
    base_minor: number;
    tax_profile_id: string | null;
    /** ⚠️ 05 v1.0.53 S6b (02b v1.0.38): `held` = a line of a held round (on the bill, not sent to the kitchen yet) */
    tags: Array<'comp' | 'pending_void' | 'weight_needed' | 'tax_unresolved' | 'held'>;
    added_after_close: boolean;
    /** 05 v1.0.33 §6.1 (STAB-5): order_lines.part_of, the first part of a split line (02b v1.0.20); null = not split */
    part_of: string | null;
    /** ⚠️ 05 v1.0.91 QA26-1 (additive, R29): a deal part's deal line / an option child's item line (02b); null otherwise.
     *  An item split places it with that line (§3.8 `deal_whole` / `option_with_parent`) */
    parent_order_item_id: string | null;
    /** ⚠️ 05 v1.0.40 §6.1 (DG-10, B6): Σ the units closed splits invoiced of this line (any mode: an equal / amount close
     *  invoices a share of every unit), so live − closed_units is what an item plan may still place (§3.8) */
    closed_units: number;
    /** ⚠️ 05 v1.0.41 DB-12, DB-25: units returned from the bill's invoices — they stay returned (struck, base 0, never
     *  billable or voidable), also on a reopened bill (a reopen never brings them back) */
    returned_units: number;
  }>;
  /** ⚠️ 05 v1.0.41 DB-12: the returns of a CLOSED bill, oldest first (else []) */
  returns: BillViewReturn[];
  /** ⚠️ 05 v1.0.44 DB-39: who closed a CLOSED bill, when, on which device (its latest closed split); null otherwise */
  closed_by: ClosedBy | null;
  service_charge: { rate_bp: number; removed: boolean };
  /** ⚠️ 05 v1.0.88 QA23-8 (additive, R29): `note` — the discount's typed note, null without one */
  discount: null | { kind: 'amount' | 'percent'; value: number; reason_code: string; note: string | null; frozen_minor: number | null; discount_minor: number };
  splits: BillViewSplit[];
  totals_default: Totals;
  /** ⚠️ 05 v1.0.41 DB-2 (4): per active mode, the open part's due at it; null while the mode's rate is not set. */
  totals_by_mode: Array<{ mode_id: string; class: PaymentClass; tax_rate_bp: number | null; total_minor: number | null }>;
  buyer: { required: boolean; threshold_minor: number | null; waived: boolean };
  blocks: BillBlock[];
  open_requests: Array<{ kind: string; alert_id: string }>;
  prints: Array<{ job_id: string; doc_kind: string; state: string; printer_name: string | null; last_error: string | null }>;
  check_printed_at: number | null;
  /**
   * ⚠️ 05 v1.0.50 S9: the last printed check bill (its total at the default class, when; the newest `check` print row of
   * the bill, or of its seating / key while projected); null = none. The desk compares it with the bill now ("Print the
   * new check bill"); the scan-time comparison (bill-by-code `check_bill`) is removed.
   */
  check_bill: { total_minor: number; printed_at: number } | null;
  /** ⚠️ 05 v1.0.68 QA11-9 (R11-9, additive): the printed check bill was made before the bill's newest line — "Old amount —
   *  print again" (check-printed.ts CHECK_OLD_AMOUNT; false with no printed check bill) */
  check_old: boolean;
  /** ⚠️ 05 v1.0.61 QA8-9 (R8-9): the bill's kitchen tickets that have not printed, by printer (03c PQ8-3); [] = all printed */
  not_printed: NotPrinted[];
  /** ⚠️ 05 v1.0.50 S2 (5): the device taking payment for this bill (live: a heartbeat within 60 s), else null */
  hold: BillHoldView | null;
  reopen_count: number;
  currency: { code: string; exponent: number };
  prices_include_tax: boolean;
  as_of_seq: number;
  /**
   * ⚠️ 05 v1.0.54 QA5-3 (R5-3): THE bill money summary every view renders (lines, returned, discount, service, tax per
   * method that paid, rounding, total, paid, left, credit notes) — `summary` as the bill stands (no method picked),
   * `summary_by_mode[mode_id]` if the rest is paid by that mode. Whole rupees; its rows always add up to its total. 0
   * statements (from the view's own figures).
   */
  summary: BillSummary;
  summary_by_mode: Record<string, BillSummary>;
  /**
   * ⚠️ 05 v1.0.58 QA6-27 (R6-27; additive, R29): a token's ready / pickup time — the one stored value of its live
   * orders (05 v1.0.56 L1, 03c RT-2 `tokenReadyOf`), the same as its slip, receipt and kitchen ticket; null on a dine-in
   * or parking bill and when no order has one. 0 statements (the orders' row).
   */
  ready_at_ms: number | null;
}

/** ⚠️ 05 v1.0.41 DB-12: one return of a closed bill (`refunded` once RecordReturnRefund wrote its payments). */
export interface BillViewReturn {
  return_id: string;
  credit_invoice_ref: string;
  /** ⚠️ 05 v1.0.50 QD-7 (R3-7): the credit note's invoice id — what PrintBillDocument `{ doc: 'credit_note', ref_id }`
   *  takes (§6.22); `credit_invoice_ref` is its printed number, not an id. Additive. */
  credit_invoice_id: string;
  credit_minor: number;
  refunds: Array<{ mode_id: string; amount_minor: number }>;
  refunded: boolean;
  at: number;
  /** ⚠️ 05 v1.0.46 DB-45: why (the return's reason code) and who approved it — the approver, the time the approval wrote
   *  the return, and the device the answer came from (RequestAnswered's `device_id`; null if unknown) */
  reason_code: string;
  approved_by_name: string | null;
  approved_at: number;
  approver_device_name: string | null;
  /** ⚠️ 05 v1.0.61 QA8-NIT (additive, R29): the lines this return took back — every return names its own ("Why?") */
  lines: Array<{ order_item_id: string; units: number }>;
  /** ⚠️ 05 v1.0.81 QA21-1 (additive, R29): the sale invoice (receipt) it was returned from */
  invoice_id: string;
  /** ⚠️ 05 v1.0.88 QA23-8 (additive, R29): the return's typed note (`bill_texts`), null without one */
  note: string | null;
  /** ⚠️ 05 v1.0.103 D-10b (additive, R29; owner correction 2026-12-21): how it went back — its live `out` payments summed
   *  per mode, the name from the settings; `reference` (the approval code / wallet id) only with the full view (H2-20),
   *  for staff screens — never printed. Present once refunded. */
  refunded_by?: Array<{ mode_id: string; mode_name: string; amount_minor: number; reference?: string | null }>;
}

// ------------------------------------------------------------------------------------------------ reads

// ⚠️ 05 v1.0.41 DB-12: a closed bill's returns with their credit's ref. 1 statement. (The returned units per line come
// with SPLITS_OF_BILL's `returned_json`, DB-25.)
const RETURNS_OF_BILL = `
SELECT r.return_id, r.invoice_id, c.invoice_ref AS credit_invoice_ref, r.credit_invoice_id, r.credit_minor, r.refunds_json, r.refunded_at, r.returned_at,
  r.reason_code, r.approver_staff_id,
  -- ⚠️ 05 v1.0.57 P4 (R6-6): the return's sale invoice was credited since (a reopen): the new invoice already leaves it out
  (SELECT o.credited_by IS NOT NULL FROM invoices o WHERE o.invoice_id = r.invoice_id) AS on_credited,
  (SELECT d.device_name FROM events e JOIN devices d ON d.device_id = json_extract(e.payload, '$.device_id')
    WHERE e.stream_type = 'bill' AND e.stream_id = r.bill_id AND e.event_type = 'RequestAnswered'
      AND json_extract(e.payload, '$.alert_id') = r.alert_id LIMIT 1) AS approver_device_name,
  -- ⚠️ 05 v1.0.61 QA8-NIT: the return's own lines, in the same statement
  (SELECT json_group_array(json_object('order_item_id', l.order_item_id, 'units', l.units)) FROM bill_return_lines l WHERE l.return_id = r.return_id) AS lines_json,
  -- ⚠️ 05 v1.0.88 QA23-8 (counter): the return's typed note, in the same statement
  (SELECT x.text FROM bill_texts x WHERE x.subject_id = r.note_id AND x.field = 'note') AS note,
  -- ⚠️ 05 v1.0.103 D-10b: the give-back's live out payments (the bill's payments index) with their reference, same statement
  (SELECT json_group_array(json_object('mode_id', p.mode_id, 'amount_minor', p.amount_minor, 'reference', pr.reference))
     FROM (SELECT payment_id, mode_id, amount_minor FROM bill_payments
            WHERE bill_id = r.bill_id AND removed_at IS NULL AND return_id = r.return_id AND direction = 'out'
            ORDER BY added_at, payment_id) p
     LEFT JOIN payment_references pr ON pr.payment_id = p.payment_id) AS refund_payments_json
FROM bill_returns r
JOIN invoices c ON c.invoice_id = r.credit_invoice_id
WHERE r.bill_id = ?
ORDER BY r.returned_at, r.return_id`;

interface ReturnRow {
  /** ⚠️ 05 v1.0.57 P4 */
  on_credited: number | null;
  return_id: string;
  /** ⚠️ 05 v1.0.81 QA21-1 */
  invoice_id: string;
  credit_invoice_ref: string;
  credit_invoice_id: string;
  credit_minor: number;
  refunds_json: string;
  refunded_at: number | null;
  returned_at: number;
  reason_code: string;
  approver_staff_id: string;
  approver_device_name: string | null;
  lines_json: string;
  /** ⚠️ 05 v1.0.88 QA23-8 */
  note: string | null;
  /** ⚠️ 05 v1.0.103 D-10b */
  refund_payments_json: string;
}

/** ⚠️ 05 v1.0.103 D-10b: a refunded return's out payments per mode (DB-34's rate parts are one entry); null = not refunded. */
function refundedBy(r: ReturnRow, o: { modeName: ReadonlyMap<string, string>; full: boolean }): BillViewReturn['refunded_by'] | null {
  if (r.refunded_at === null) return null;
  const by = new Map<string, { mode_id: string; mode_name: string; amount_minor: number; reference?: string | null }>();
  for (const p of JSON.parse(r.refund_payments_json) as Array<{ mode_id: string; amount_minor: number; reference: string | null }>) {
    const e = by.get(p.mode_id) ?? { mode_id: p.mode_id, mode_name: o.modeName.get(p.mode_id) ?? p.mode_id, amount_minor: 0, ...(o.full ? { reference: null } : {}) };
    e.amount_minor += p.amount_minor;
    if (o.full && e.reference === null) e.reference = p.reference;
    by.set(p.mode_id, e);
  }
  return [...by.values()];
}

export interface BillOrder {
  order_id: string;
  order_type: string;
  placed_by: string;
  placed_at: number;
  token: number | null;
  car_number: string | null;
  car_type: string | null;
  business_date: string;
  /** ⚠️ 02b v1.0.38 S6b: a held round (its lines wait for Send or Paid) */
  held: number;
  /** ⚠️ 05 v1.0.56 L1: the order's stored ready time (read by the same statement) */
  ready_at_ms?: number | null;
}

// The bill's orders, cancelled ones never (#2): its own `bill_orders` (the reopen set, a closed bill's orders), and —
// for a live bill or a projected one — the target's orders that are neither billed nor cancelled and are not in
// another bill's `bill_orders` (a corrections reopen keeps its own). 1 statement. Shared with the bill commands.
export const ORDERS_OF_BILL = `
SELECT o.order_id, o.order_type, o.placed_by, o.placed_at, o.token, o.car_number, o.car_type, o.business_date, o.held, o.ready_at_ms -- ⚠️ 05 v1.0.56 L1
FROM orders o
WHERE o.cancelled_at IS NULL AND (
  (@bill_id IS NOT NULL AND o.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = @bill_id))
  OR (@own_only = 0 AND o.billed_at IS NULL
      AND ((@seating_id IS NOT NULL AND o.order_id IN (SELECT order_id FROM seating_orders WHERE seating_id = @seating_id))
        OR (@bill_key IS NOT NULL AND o.bill_key = @bill_key))
      AND NOT EXISTS (SELECT 1 FROM bill_orders bo WHERE bo.order_id = o.order_id AND bo.bill_id IS NOT @bill_id)))
ORDER BY o.placed_at, o.order_id`;

/** ORDERS_OF_BILL's parameters for `head`: a closed, absorbed or corrections bill reads its own orders only. */
export function ordersOfBillParams(head: BillHead): { bill_id: string | null; own_only: 0 | 1; seating_id: string | null; bill_key: string | null } {
  const own = head.state === 'closed' || head.absorbed || head.reopen_mode === 'corrections' ? 1 : 0;
  return { bill_id: head.bill_id, own_only: own, seating_id: head.seating_id, bill_key: head.bill_key };
}

/**
 * ⚠️ 05 v1.0.41 DB-25: every unit returned from bill `billIdExpr`'s invoices, `[{ order_item_id, units }]` (one row per
 * return line; `returnedUnitsOf` sums them). The same for every split row of a bill. A subquery column, so no read of
 * its own.
 */
export const RETURNED_JSON = (billIdExpr: string): string => `(SELECT json_group_array(json_object('order_item_id', rl.order_item_id, 'units', rl.units))
     FROM bill_returns rr JOIN bill_return_lines rl ON rl.return_id = rr.return_id WHERE rr.bill_id = ${billIdExpr})`;

/** ⚠️ 05 v1.0.41 DB-12, DB-25: Σ returned units per line from a `json_group_array` of `{ order_item_id, units }`. */
export function returnedUnitsOf(json: string | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of JSON.parse(json ?? '[]') as Array<{ order_item_id: string; units: number }>) out.set(r.order_item_id, (out.get(r.order_item_id) ?? 0) + r.units);
  return out;
}

/**
 * The bill's splits with their live payments (reference from the hub-only payment_references), item-plan rows (by
 * order_item_id), closed units and — for a closed split — its current sale invoice with the fiscal row's state:
 * 1 statement whatever the counts. Shared by the bill view and the bill commands (task 12 plan fix: one reading).
 */
export const SPLITS_OF_BILL = `
SELECT s.split_no, s.state, s.plan_json, s.invoice_id,
  (SELECT json_group_array(json_object('payment_id', p.payment_id, 'mode_id', p.mode_id, 'payment_class', p.payment_class,
            'direction', p.direction, 'amount_minor', p.amount_minor, 'tendered_minor', p.tendered_minor,
            'has_reference', p.has_reference, 'taken_by_staff_id', p.taken_by_staff_id, 'reference', r.reference,
            'tax_rate_bp', p.tax_rate_bp, 'added_at', p.added_at))
     FROM (SELECT * FROM bill_payments WHERE bill_id = s.bill_id AND split_no = s.split_no AND removed_at IS NULL
           ORDER BY added_at, payment_id) p
     LEFT JOIN payment_references r ON r.payment_id = p.payment_id) AS payments_json,
  (SELECT json_group_array(json_object('order_item_id', l.order_item_id, 'units', l.units))
     FROM (SELECT order_item_id, units FROM bill_split_lines WHERE bill_id = s.bill_id AND split_no = s.split_no
           ORDER BY order_item_id) l) AS plan_lines_json,
  (SELECT json_group_array(json_object('order_item_id', c.order_item_id, 'units', c.units, 'share_minor', c.share_minor))
     FROM closed_split_units c WHERE c.bill_id = s.bill_id AND c.split_no = s.split_no) AS closed_json,
  ${RETURNED_JSON('s.bill_id')} AS returned_json,
  i.invoice_ref, i.subtotal_minor AS inv_subtotal_minor, i.discount_minor AS inv_discount_minor,
  i.service_charge_minor AS inv_service_charge_minor, i.rounding_minor AS inv_rounding_minor, i.total_minor AS inv_total_minor,
  i.fiscal_number, i.doc_json, f.state AS fiscal_state,
  i.issued_at AS inv_issued_at, i.closed_by AS inv_closed_by,
  (SELECT d.device_name FROM events e JOIN devices d ON d.device_id = e.device_id
    WHERE e.stream_type = 'bill' AND e.stream_id = s.bill_id AND e.event_type = 'InvoiceIssued'
      AND json_extract(e.payload, '$.invoice_id') = i.invoice_id LIMIT 1) AS inv_device_name
FROM bill_splits s
LEFT JOIN invoices i ON s.state = 'closed' AND i.invoice_id = s.invoice_id
LEFT JOIN fiscal_outbox f ON f.invoice_id = i.invoice_id
WHERE s.bill_id = ? ORDER BY s.split_no`;

// ⚠️ 05 v1.0.50 S9: + the check print's total (QC-5's `total_minor`) and time — the bill's last check bill — and, for a
// bill with an id, its seating's prints from before it opened (the tablet's RequestBill print, `own` 0: not in prints[])
// ⚠️ 05 v1.0.54 QA5-14 (R5-14): the seating's prints count only since its last OTHER bill closed — a new bill on the same
// table never inherits "Check bill printed" / "Print the new check bill" from the paid one (QA: T4 + T5 #2)
const PRINT_JOBS = `
SELECT job_id, doc_kind, total_minor, created_at, (@bill_id IS NULL OR bill_id = @bill_id) AS own FROM bill_print_jobs
WHERE ((@bill_id IS NOT NULL AND (bill_id = @bill_id OR (bill_id IS NULL AND doc_kind = 'check' AND ref_id = @ref_id)))
   OR (@bill_id IS NULL AND bill_id IS NULL AND ref_id = @ref_id))
  AND (bill_id IS NOT NULL OR created_at > COALESCE((SELECT MAX(o.closed_at) FROM bills o
        WHERE o.state = 'closed' AND (o.seating_id = @ref_id OR o.table_key = @ref_id) AND (@bill_id IS NULL OR o.bill_id <> @bill_id)), -1))
ORDER BY created_at DESC, job_id`;

/** One SPLITS_OF_BILL row; the invoice columns are null unless the split is closed with a sale invoice. */
export interface SplitRow {
  split_no: number;
  state: 'open' | 'closed';
  plan_json: string | null;
  invoice_id: string | null;
  payments_json: string;
  plan_lines_json: string;
  closed_json: string;
  /** ⚠️ 05 v1.0.41 DB-25: the bill's returned units (RETURNED_JSON), the same on every row */
  returned_json: string;
  invoice_ref: string | null;
  inv_subtotal_minor: number | null;
  inv_discount_minor: number | null;
  inv_service_charge_minor: number | null;
  inv_rounding_minor: number | null;
  inv_total_minor: number | null;
  fiscal_number: string | null;
  doc_json: string | null;
  fiscal_state: string | null;
  /** ⚠️ 05 v1.0.44 DB-39: the closing invoice's issue time, closer (staff id) and the device its InvoiceIssued came from */
  inv_issued_at: number | null;
  inv_closed_by: string | null;
  inv_device_name: string | null;
}

/** A bill with no `bill_splits` row yet (projected, or opened in this command): its one open split. */
export const ONE_OPEN_SPLIT: SplitRow = {
  split_no: 1,
  state: 'open',
  plan_json: null,
  invoice_id: null,
  payments_json: '[]',
  plan_lines_json: '[]',
  closed_json: '[]',
  returned_json: '[]',
  invoice_ref: null,
  inv_subtotal_minor: null,
  inv_discount_minor: null,
  inv_service_charge_minor: null,
  inv_rounding_minor: null,
  inv_total_minor: null,
  fiscal_number: null,
  doc_json: null,
  fiscal_state: null,
  inv_issued_at: null,
  inv_closed_by: null,
  inv_device_name: null,
};

/** ⚠️ 05 v1.0.44 DB-39: who closed a split / bill, when, on which device (null fields = truly unknown). */
export interface ClosedBy {
  by_staff_name: string | null;
  at: number;
  device_name: string | null;
}

/**
 * ⚠️ 05 v1.0.44 DB-39 (owner 2026-11-29 DESK-BUILD fix 2, item 2): the closer of `split_no`'s current sale invoice when
 * that split is closed, else of the bill's latest closed split (by issue time) — from SPLITS_OF_BILL's invoice columns
 * and the directory (0 statements). Null when no split is closed with an invoice.
 */
export function closedByOf(splits: readonly SplitRow[], directory: Pick<StaffDirectory, 'get'>, split_no?: number): ClosedBy | null {
  const closed = splits.filter((s) => s.state === 'closed' && s.inv_issued_at !== null);
  const own = split_no === undefined ? undefined : closed.find((s) => s.split_no === split_no);
  const pick = own ?? closed.reduce<SplitRow | undefined>((a, s) => (a === undefined || (s.inv_issued_at ?? 0) > (a.inv_issued_at ?? 0) ? s : a), undefined);
  if (pick === undefined) return null;
  return {
    by_staff_name: pick.inv_closed_by === null ? null : (directory.get(pick.inv_closed_by)?.display_name ?? null),
    at: pick.inv_issued_at as number,
    device_name: pick.inv_device_name,
  };
}

/**
 * ⚠️ 05 v1.0.44 DB-39: the §9 `BILL_NOT_OPEN { bill_id, state }` of AddPayment / CloseSplit with who / when / device
 * (`closedByOf`; all null for an absorbed bill or an unknown closer).
 */
export function billNotOpen(bill_id: string | null, state: string, closer: ClosedBy | null): DomainError {
  return new DomainError('BILL_NOT_OPEN', { bill_id, state, by_staff_name: closer?.by_staff_name ?? null, at: closer?.at ?? null, device_name: closer?.device_name ?? null });
}

/** One live payment of SPLITS_OF_BILL's `payments_json`. */
export interface PaymentRow {
  payment_id: string;
  mode_id: string;
  payment_class: PaymentClass;
  direction: 'in' | 'out';
  amount_minor: number;
  tendered_minor: number | null;
  has_reference: number;
  taken_by_staff_id: string;
  reference: string | null;
  /** ⚠️ 05 v1.0.41 DB-27: the mode's rate when the payment was taken; null on an older payment. Absent in a row
   *  built in memory (the mode's current rate). */
  tax_rate_bp?: number | null;
  /** ⚠️ 05 v1.0.41 DB-19: `bill_payments.added_at` (the hub's recorded_at of PaymentAdded) */
  added_at: number;
}

// ------------------------------------------------------------------------------------------------ scope

export type BillAccess = 'full' | 'read';

/**
 * §6.1 permission: `take-payment` whose scope covers the bill → full view; else `take-order` covering it → read-only
 * (no payment reference, H2-20). Scope (C8, last): `branch` any; `my_floors` → the seating's primary table is on one
 * of the caller's floors; `own_tables` → the caller holds the seating; a key bill (takeaway / parking): the caller
 * placed one of its orders (02b RemoveItems' rule) unless `branch`. 0 statements.
 */
export function requireBillGrant(directory: StaffDirectory, staffId: string | null, permissions: readonly ('take-payment' | 'take-order')[]): void {
  const held = staffId !== null && permissions.some((p) => {
    const g = directory.resolve(staffId, p).grant;
    return g === 'allowed' || g === 'requires_approval';
  });
  if (!held) throw new DomainError('PERMISSION_DENIED', { permission: permissions[0], grant: staffId === null ? 'not_granted' : directory.resolve(staffId, permissions[0]!).grant });
}

export function billAccess(
  directory: StaffDirectory,
  config: BranchConfig,
  staffId: string | null,
  bill: { seating: BillHead['seating']; scope: 'seating' | 'key'; placed_by: readonly string[] },
  permissions: readonly ('take-payment' | 'take-order')[],
): BillAccess {
  if (staffId === null) throw new DomainError('PERMISSION_DENIED', { permission: permissions[0], grant: 'not_granted' });
  let held = false;
  for (const permission of permissions) {
    const r = directory.resolve(staffId, permission);
    if (r.grant !== 'allowed' && r.grant !== 'requires_approval') continue;
    held = true;
    if (covers(directory, config, staffId, r.scope, bill)) return permission === 'take-payment' ? 'full' : 'read';
  }
  if (!held) throw new DomainError('PERMISSION_DENIED', { permission: permissions[0], grant: directory.resolve(staffId, permissions[0]!).grant });
  throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', ...(bill.seating === null ? {} : { table_ids: [bill.seating.primary_table_id] }) });
}

/** C8 scope test of §6.1 (also the `bill`-stream WS audience, §6.30): does a grant of `scope` cover the bill? 0 statements. */
export function covers(
  directory: StaffDirectory,
  config: BranchConfig,
  staffId: string,
  scope: string,
  bill: { seating: Pick<NonNullable<BillHead['seating']>, 'holder_staff_id' | 'primary_table_id'> | null; scope: 'seating' | 'key'; placed_by: readonly string[] },
): boolean {
  if (scope === 'branch') return true;
  if (bill.scope === 'key') return bill.placed_by.includes(staffId);
  if (bill.seating === null) return false;
  if (scope === 'own_tables') return coversOwnTable(bill.seating.holder_staff_id, staffId); // 02q H-3
  if (scope === 'my_floors') {
    const table = bill.seating.primary_table_id;
    const floor = config.floors.find((f) => f.tables.some((t) => t.table_id === table));
    return floor !== undefined && directory.floorsOf(staffId).includes(floor.floor_id);
  }
  return false;
}

// ------------------------------------------------------------------------------------------------ pure parts

const ZERO_TOTALS: Totals = { subtotal_minor: 0, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0 };

export function toTotals(t: ComputeTotals): Totals {
  return {
    subtotal_minor: t.subtotal_minor,
    discount_minor: t.discount_minor,
    service_charge_minor: t.service_charge_minor,
    taxes: t.taxes.map((x) => ({
      tax_profile_id: x.tax_profile_id,
      tax_code: x.tax_code,
      label: x.label,
      payment_class: x.payment_class,
      rate_bp: x.rate_bp,
      base_minor: x.base_minor,
      tax_minor: x.tax_minor,
      rate_ref: x.rate_ref,
      ...(x.mode_ids === undefined ? {} : { mode_ids: [...x.mode_ids] }),
    })),
    rounding_minor: t.rounding_minor,
    total_minor: t.total_minor,
  };
}

/**
 * §3.1 line base: `billed_minor`; a deal part and a return line 0; never below 0. ⚠️ 05 v1.0.44 DB-41 (owner 2026-11-29
 * DESK-BUILD fix 2, item 4): the bill as it stands now — a WAITING void's `refund_minor` is not taken off (the line is
 * tagged `pending_void` and blocks the close); only an approved void (its `voided_units`) lowers `billed_minor`. The one
 * base the bill view, every bill command and open-bills' `openPart` (the same `billed_minor` sums) compute from.
 */
export function lineBase(l: LineView): number {
  if (l.line_kind === 'deal_part' || l.return_of !== null) return 0;
  return Math.max(0, l.billed_minor);
}

/** One bill line as both reads have it: live units, its §3.1 base (whole line), profile, LineView unit price. */
export interface OpenLineInput {
  order_item_id: string;
  line_kind: ComputeLine['line_kind'];
  live_units: number;
  base_minor: number;
  tax_profile_id: string | null;
  unit_price_minor: number | null;
  /** ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-1 (a)): false for the delivery charge line */
  discountable?: boolean;
}

/**
 * ⚠️ 05 v1.0.41 DB-25: a line with `returned` of its live units returned — the units and base still billable (base for
 * the units left, `base × left / live` half up, as the return's recompute shares a line; all returned → base 0). Pure.
 */
export function unreturned(live_units: number, base_minor: number, returned: number): { units: number; base_minor: number } {
  if (returned <= 0) return { units: live_units, base_minor };
  const units = Math.max(0, live_units - returned);
  if (units === 0 || live_units <= 0) return { units: 0, base_minor: 0 };
  return { units, base_minor: Number((2n * BigInt(base_minor) * BigInt(units) + BigInt(live_units)) / (2n * BigInt(live_units))) };
}

/**
 * The compute lines of a bill's open part (H2-2), shared by the bill view and open-bills (H6-18: same lines, same
 * order, so the same discount spread): per line, units − its closed units and base − its closed shares, each clamped
 * at 0; a line with no live unit, or nothing left open, is left out. `unit_price_minor` from LineView (G-14; null
 * while a weight is pending → 0). ⚠️ 05 v1.0.41 DB-25: `returned` units are taken off first (`unreturned`) — a reopen
 * never brings them back. Pure.
 */
export function openComputeLines(
  lines: readonly OpenLineInput[],
  closed: ReadonlyMap<string, { units: number; share: number }>,
  returned: ReadonlyMap<string, number> = new Map(),
): ComputeLine[] {
  const out: ComputeLine[] = [];
  for (const l of lines) {
    if (l.live_units <= 0) continue;
    const c = closed.get(l.order_item_id) ?? { units: 0, share: 0 };
    const r = unreturned(l.live_units, l.base_minor, returned.get(l.order_item_id) ?? 0);
    const units = Math.max(0, r.units - c.units);
    const base = Math.max(0, r.base_minor - c.share);
    if (units === 0 && base === 0) continue;
    out.push({ order_item_id: l.order_item_id, line_kind: l.line_kind, units, unit_price_minor: l.unit_price_minor ?? 0, base_minor: base, tax_profile_id: l.tax_profile_id, ...(l.discountable === false ? { discountable: false } : {}) });
  }
  return out;
}

/** The bill's compute rules: in force on the business date, with the bill's frozen price mode and rounding (H9-9, H16-2). */
export function billRules(rules: ComputeRules, head: BillHead): ComputeRules {
  if (head.bill_id === null || head.prices_include_tax === null || head.rounding === null) return rules;
  return { ...rules, prices_include_tax: head.prices_include_tax, rounding: { ...head.rounding } };
}

/** The bill's live lines in the orders' order (`orderLines` per order id), units > 0. */
export function billLines(order_ids: readonly string[], byOrder: ReadonlyMap<string, readonly LineView[]>): LineView[] {
  return order_ids.flatMap((id) => byOrder.get(id) ?? []).filter((l) => l.live_units > 0);
}

/** B15, H2-2: per line, Σ the units and shares closed splits invoiced (`closed_split_units`). */
export function closedUnitsOf(splits: ReadonlyArray<Pick<SplitRow, 'closed_json'>>): Map<string, { units: number; share: number }> {
  const out = new Map<string, { units: number; share: number }>();
  for (const s of splits) {
    for (const c of JSON.parse(s.closed_json) as Array<{ order_item_id: string; units: number; share_minor: number }>) {
      const cur = out.get(c.order_item_id) ?? { units: 0, share: 0 };
      out.set(c.order_item_id, { units: cur.units + c.units, share: cur.share + c.share_minor });
    }
  }
  return out;
}

/**
 * ⚠️ 05 v1.0.83 QA21-F3 (QA21 follow-up 3): the closed splits as compute's `closed_splits` — per closed split its lines
 * from `closed_split_units` (units, base share; the line's kind, tax profile and unit price from the bill's lines), the
 * invoice's discount spread over them by base (largest remainder, as compute spreads it), its charged service charge
 * and realized rounding. A closed split with no line here (none frozen) is left out. Pure.
 */
export function closedComputeSplits(
  closed: ReadonlyArray<{ split_no: number; order_item_id: string; units: number; share_minor: number }>,
  invoices: ReadonlyArray<{ split_no: number; discount_minor: number; service_charge_minor: number; rounding_minor: number }>,
  lineOf: (id: string) => { line_kind: ComputeLine['line_kind']; tax_profile_id: string | null; unit_price_minor: number | null } | undefined,
): ComputeClosedSplit[] {
  return invoices.flatMap((inv) => {
    const rows = closed.filter((c) => c.split_no === inv.split_no && lineOf(c.order_item_id) !== undefined);
    if (rows.length === 0) return [];
    const bases = rows.map((r) => Math.max(0, r.share_minor));
    const total = bases.reduce((a, b) => a + b, 0);
    const discounts = total === 0 ? bases.map(() => 0) : allocateCappedMinor(Math.min(Math.max(0, inv.discount_minor), total), bases);
    return [
      {
        split_no: inv.split_no,
        lines: rows.map((r, i) => {
          const l = lineOf(r.order_item_id)!;
          return { order_item_id: r.order_item_id, line_kind: l.line_kind, units: r.units, unit_price_minor: l.unit_price_minor ?? 0, base_minor: bases[i]!, discount_minor: discounts[i]!, tax_profile_id: l.tax_profile_id };
        }),
        service_charge_minor: Math.max(0, inv.service_charge_minor),
        rounding_minor: inv.rounding_minor,
      },
    ];
  });
}

/** ⚠️ 05 v1.0.63 SC-1: one closed split's invoice as the service charge rule reads it. */
export interface ClosedScInvoice {
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  /** Σ the invoice's tax rows */
  tax_minor: number;
  /** Σ the charge's own taxes (`service_charge.taxes`) */
  sc_tax_minor: number;
}

/**
 * ⚠️ 05 v1.0.63 SC-1 (owner ruling 2026-12-05): the closed splits' charged service charge and the pre-tax net it was
 * charged on — compute's `closed_service_charge`, so the open part carries the bill's ONE charge less what was charged.
 * The pre-tax net: items − discount; with inclusive prices less the tax inside them (the rows less the charge's own).
 */
export function closedServiceCharge(invoices: readonly ClosedScInvoice[], prices_include_tax: boolean): { net_minor: number; amount_minor: number } {
  let net_minor = 0;
  let amount_minor = 0;
  for (const i of invoices) {
    net_minor += i.subtotal_minor - i.discount_minor - (prices_include_tax ? i.tax_minor - i.sc_tax_minor : 0);
    amount_minor += i.service_charge_minor;
  }
  return { net_minor, amount_minor };
}

/** SC-1: a closed SPLITS_OF_BILL row's invoice (its `doc_json` holds the tax rows and the charge's taxes). */
function closedScOfRow(s: SplitRow): ClosedScInvoice {
  const doc = (s.doc_json === null ? { taxes: [], service_charge: null } : JSON.parse(s.doc_json)) as {
    taxes?: Array<{ tax_minor: number }>;
    service_charge?: { taxes?: Array<{ tax_minor: number }> } | null;
  };
  const sum = (xs: ReadonlyArray<{ tax_minor: number }> | undefined) => (xs ?? []).reduce((a, x) => a + x.tax_minor, 0);
  return {
    subtotal_minor: s.inv_subtotal_minor ?? 0,
    discount_minor: s.inv_discount_minor ?? 0,
    service_charge_minor: s.inv_service_charge_minor ?? 0,
    tax_minor: sum(doc.taxes),
    sc_tax_minor: sum(doc.service_charge?.taxes),
  };
}

/** The compute input of a bill's open part without its plan and payments (each caller adds its own). */
export interface BillComputeBase {
  input: Omit<ComputeBillInput, 'plan' | 'payments'>;
  closedUnits: Map<string, { units: number; share: number }>;
  /** ⚠️ 05 v1.0.41 DB-25: the bill's returned units per line (SPLITS_OF_BILL's `returned_json`) */
  returnedUnits: Map<string, number>;
  /** Σ the closed splits' current invoices' discount */
  closedDiscount: number;
}

/**
 * §3.5, §6.1: the one reading of a bill's open part that every bill read and command computes from — the open part
 * of each line (H2-2) with its §3.1 base, the bill's frozen price mode and rounding (H9-9, H16-2), the discount (frozen
 * after the first close, B7) and the sticky service charge (B8; a projected bill takes the order type's rate now). Pure.
 */
export function billComputeBase(o: {
  head: BillHead;
  billing: HubBilling;
  /** the compute rules in force on the bill's business date (`billingAt`) */
  rules: ComputeRules;
  lines: readonly LineView[];
  /** the bill's pending voids — ⚠️ 05 v1.0.44 DB-41: they no longer change the base (§3.1); the callers' close blocks
   *  and the view's `pending_void` tags read them */
  voids: ReadonlyMap<string, readonly PendingVoid[]>;
  splits: readonly SplitRow[];
  /** ⚠️ 05 v1.0.41 DB-25: the returned units when `splits` does not carry them (a caller without SPLITS_OF_BILL) */
  returned?: Map<string, number>;
}): BillComputeBase {
  const { head, billing } = o;
  const closedUnits = closedUnitsOf(o.splits);
  const returnedUnits = o.returned ?? returnedUnitsOf(o.splits[0]?.returned_json);
  const closedDiscount = o.splits.reduce((a, s) => a + (s.state === 'closed' ? (s.inv_discount_minor ?? 0) : 0), 0);
  const discount: ComputeDiscount | null =
    head.discount === null
      ? null
      : {
          kind: head.discount.kind,
          value: head.discount.value,
          frozen: head.discount.frozen_minor === null ? null : { amount_minor: head.discount.frozen_minor, closed_discount_minor: closedDiscount, line_ids: head.discount_line_ids },
        };
  const sc = scOf(head, billing);
  if (head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  return {
    closedUnits,
    returnedUnits,
    closedDiscount,
    input: {
      business_date: head.business_date,
      rules: billRules(o.rules, head),
      tax_profiles: billing.tax_profiles,
      lines: openComputeLines(
        o.lines.map((l) => ({ order_item_id: l.order_item_id, line_kind: l.line_kind, live_units: l.live_units, base_minor: lineBase(l), tax_profile_id: l.tax_profile_id, unit_price_minor: l.unit_price_minor, discountable: l.item_id === null || l.item_id !== deliveryChargeItemId() })),
        closedUnits,
        returnedUnits,
      ),
      discount,
      service_charge: { rate_bp: sc.rate_bp, removed: sc.removed, tax_profile_id: billing.settings.service_charge_tax_profile_id },
      modes: computeModes(billing),
      // ⚠️ 05 v1.0.63 SC-1: the bill's one service charge less what its closed splits charged
      closed_service_charge: closedServiceCharge(o.splits.filter((s) => s.state === 'closed').map(closedScOfRow), billRules(o.rules, head).prices_include_tax),
      // ⚠️ 05 v1.0.83 QA21-F3: the closed splits' own quotes at every rate; compute picks the absorbing (largest) share
      closed_splits: closedComputeSplits(
        o.splits.flatMap((x) => (x.state !== 'closed' ? [] : (JSON.parse(x.closed_json) as Array<{ order_item_id: string; units: number; share_minor: number }>).map((c) => ({ ...c, split_no: x.split_no })))),
        o.splits.flatMap((x) => (x.state !== 'closed' || x.inv_rounding_minor === null ? [] : [{ split_no: x.split_no, discount_minor: x.inv_discount_minor ?? 0, service_charge_minor: x.inv_service_charge_minor ?? 0, rounding_minor: x.inv_rounding_minor }])),
        (id) => o.lines.find((l) => l.order_item_id === id),
      ),
      // §3.8 (owner ruling 2026-11-28, QA BUG-1): the open remainder is rounded with the closed splits' rounding
      // ⚠️ 05 v1.0.56 L5: − the per-credit rounding a return + reopen left (≤ Rs 1), so the re-close owes nothing extra
      closed_rounding_minor:
        o.splits.reduce((a, s) => a + (s.state === 'closed' ? (s.inv_rounding_minor ?? 0) : 0), 0) -
        (head.state === 'closed' ? 0 : returnCarry(head.return_carry_minor, billing.jurisdiction.currency_exponent)),
    },
  };
}

/** ⚠️ 05 v1.0.41 DB-2: the settings' payment modes (all, by sort_order) with their tax rates, as compute reads them. */
export function computeModes(billing: HubBilling): ComputeMode[] {
  return [...billing.settings.payment_modes]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((m) => ({ mode_id: m.mode_id, kind: m.kind, payment_class: m.payment_class, tax_rate_bp: m.tax_rate_bp ?? null, is_active: m.is_active }));
}

/** One live payment of SPLITS_OF_BILL as compute reads it (⚠️ 05 v1.0.41 DB-2: with its mode, for its rate). */
export const computePayment = (split_no: number, x: PaymentRow): ComputePayment => ({
  split_no,
  mode_id: x.mode_id,
  payment_class: x.payment_class,
  direction: x.direction,
  amount_minor: x.amount_minor,
  tendered_minor: x.tendered_minor,
  tax_rate_bp: x.tax_rate_bp ?? null, // ⚠️ 05 v1.0.41 DB-27: the payment's own rate
});

/** §6.1 `service_charge`: the bill's (B8), or for a projected bill the rate it would open with now (⚠️ 05 v1.0.41 DB-6). */
export function scOf(head: BillHead, billing: HubBilling): { rate_bp: number; removed: boolean } {
  return head.bill_id === null ? { rate_bp: openingScBp(billing, head.order_type), removed: false } : { rate_bp: head.sc_bp, removed: head.sc_removed };
}

/** The payment-mode names of the settings (for `paymentView`). */
export function modeNames(billing: HubBilling): Map<string, string> {
  return new Map(billing.settings.payment_modes.map((m) => [m.mode_id, m.name]));
}

/** §6.1 payment entry; `reference` only with the full view (H2-20); names from settings and directory in memory. */
export function paymentView(p: PaymentRow, o: { modeName: ReadonlyMap<string, string>; directory: StaffDirectory; full: boolean }): BillViewPayment {
  return {
    payment_id: p.payment_id,
    mode_id: p.mode_id,
    mode_name: o.modeName.get(p.mode_id) ?? p.mode_id,
    direction: p.direction,
    amount_minor: p.amount_minor,
    tendered_minor: p.tendered_minor,
    change_minor: p.payment_class === 'cash' && p.direction === 'in' && p.tendered_minor !== null ? p.tendered_minor - p.amount_minor : 0,
    has_reference: p.has_reference === 1,
    ...(o.full ? { reference: p.reference } : {}),
    taken_by_name: o.directory.get(p.taken_by_staff_id)?.display_name ?? null,
    taken_by_staff_id: p.taken_by_staff_id,
  };
}

/** A closed split's view entry: totals from its current invoice (zero without one), balance 0, its own plan (§3.8). */
export function closedSplitView(s: SplitRow, splitMode: BillHead['split_mode'], payments: BillViewPayment[], returnedByInvoice?: ReadonlyMap<string, ReadonlyMap<string, number>>): BillViewSplit {
  const returned = s.invoice_id === null ? undefined : returnedByInvoice?.get(s.invoice_id);
  const t = invoiceTotals(s);
  return {
    split_no: s.split_no,
    state: 'closed',
    plan: planView(splitMode, s),
    payments,
    totals: { cash: t, digital: t, as_paid: t },
    balance_minor: 0,
    dues: NO_DUES,
    dues_by_mode: [],
    // the joined invoice row matched `s.invoice_id` (SPLITS_OF_BILL), so it is set whenever `invoice_ref` is (R-90)
    invoice: s.invoice_ref === null || s.invoice_id === null ? null : { invoice_id: s.invoice_id, invoice_ref: s.invoice_ref, fiscal_number: s.fiscal_number, fiscal_state: s.fiscal_state, lines: receiptLinesOf(s, returned) },
  };
}

/** ⚠️ 05 v1.0.81 QA21-1: a closed split's receipt lines from its invoice's frozen doc (units summed per line), less
 *  nothing — `returned` (the returns of THIS invoice, per line) beside them. 0 statements. */
function receiptLinesOf(s: Pick<SplitRow, 'doc_json'>, returned: ReadonlyMap<string, number> | undefined): ReceiptLine[] {
  if (s.doc_json === null) return [];
  const units = new Map<string, number>();
  for (const l of (JSON.parse(s.doc_json) as { lines?: Array<{ order_item_id: string; units: number }> }).lines ?? []) units.set(l.order_item_id, (units.get(l.order_item_id) ?? 0) + l.units);
  return [...units].map(([order_item_id, u]) => ({ order_item_id, units: u, returned_units: returned?.get(order_item_id) ?? 0 }));
}

/** ⚠️ 05 v1.0.44 DB-40: a seating bill's tables label ("T7", "T4 + T5"), `tablesIdentifier` over the head's tables. Pure. */
export function billTablesLabel(head: Pick<BillHead, 'seating'>, config: BranchConfig): string {
  const primary = head.seating?.primary_table_id ?? '';
  const names = new Map(config.floors.flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  return tablesIdentifier(head.seating?.table_ids ?? [primary], (t) => names.get(t));
}

export function identifierOf(head: BillHead, config: BranchConfig, orders: readonly BillOrder[], today: string | null): string {
  let id: Identifier;
  if (head.scope === 'seating') {
    // ⚠️ 05 v1.0.44 DB-40: every table of a merged seating, by the one function ("T4 + T5")
    id = { kind: 'table', label: billTablesLabel(head, config) };
  } else {
    // ⚠️ 05 v1.0.93 D7F-5: every order cancelled (a reopened token, its only line removed) → the key's root, never "#0"
    const root = orders[0] ?? head.key_root ?? undefined;
    if (root !== undefined && root.order_type === 'parking') id = { kind: 'parking', car_number: root.car_number ?? '', car_type: (root.car_type ?? 'sedan') as 'sedan' };
    // ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-6): a delivery key reads "DELIVERY D12"
    else if (root !== undefined && root.order_type === 'delivery') id = { kind: 'delivery', token: root.token ?? 0, date: root.business_date === today ? null : root.business_date };
    else id = { kind: 'token', token: root?.token ?? 0, date: root === undefined || root.business_date === today ? null : root.business_date };
  }
  if (id.kind === 'table') return id.label.slice(0, 40);
  if (id.kind === 'token') return (id.date === null ? `#${id.token}` : `#${id.token} ${id.date}`).slice(0, 40);
  if (id.kind === 'delivery') return deliveryLabel(id.token, id.date);
  return `PARKING ${id.car_number} ${id.car_type.toUpperCase()}`.slice(0, 40);
}

// ------------------------------------------------------------------------------------------------ the view

export interface BillViewCtx {
  db: Database.Database;
  config: BranchConfig;
  directory: StaffDirectory;
  staffId: string | null;
  openDay: string | null;
  /** the permissions that may read the bill, first = the one that gives the full view */
  permissions: readonly ('take-payment' | 'take-order')[];
  /** the hub clock now (⚠️ 05 v1.0.50 S2: the hold's expiry; QB-13: unsent lines) */
  now: number;
}

/** §6.1: the bill view of `ref`, ≤ 9 statements (⚠️ 05 v1.0.41 DB-12: + 1 for a CLOSED bill's returns). */
export function billView(c: BillViewCtx, ref: BillRef): BillView {
  const { db, config } = c;
  requireBillGrant(c.directory, c.staffId, c.permissions); // C8: the grant before any read; the scope stays last
  const { head, missing, hold } = openBillOf(db, ref, c.openDay); // 1 (⚠️ 05 v1.0.50 S2: with the hold)
  if (missing && 'order_id' in ref) throw new DomainError('ORDER_NOT_FOUND', { order_id: ref.order_id });
  if (missing) throw new DomainError('BILL_NOT_FOUND', { bill_id: 'bill_id' in ref ? ref.bill_id : null });
  // a projected bill needs a seating that is not CLOSED (#2: a closed seating's orders never show as a projected bill)
  if (head.bill_id === null && head.scope === 'seating' && (head.seating === null || head.seating.state === 'CLOSED')) {
    throw new DomainError('BILL_NOT_FOUND', { bill_id: null });
  }
  if (head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const orders = db.prepare(ORDERS_OF_BILL).all(ordersOfBillParams(head)) as BillOrder[]; // 2
  // ⚠️ 05 v1.0.53 S6b: the held rounds of the bill (0 statements: the column rides in the orders read)
  const heldOrders = new Set(head.state === 'closed' ? [] : orders.filter((o) => o.held === 1).map((o) => o.order_id)); // a paid bill holds nothing (S6 fired it)
  const access = billAccess(c.directory, config, c.staffId, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, c.permissions);

  const order_ids = orders.map((o) => o.order_id);
  const byOrder = orderLines(db, order_ids); // 3
  const voids = pendingVoids(db, order_ids); // 4
  const splitRows = head.bill_id === null ? [] : (db.prepare(SPLITS_OF_BILL).all(head.bill_id) as SplitRow[]); // 5, with the closed splits' invoices
  const open = head.bill_id === null ? [] : alerts.listOpen(db, { subject: { stream_type: 'bill', stream_id: head.bill_id } }); // 6
  const jobs = db.prepare(PRINT_JOBS).all({ bill_id: head.bill_id, ref_id: head.seating_id ?? head.bill_key }) as Array<{ job_id: string; doc_kind: string; total_minor: number | null; created_at: number; own: number }>; // 7
  const jobStatus = documentJobsStatus(db, jobs.map((j) => j.job_id)); // 8
  // ⚠️ 05 v1.0.41 DB-12: a CLOSED bill's returns (+1)
  const returnRows = head.bill_id !== null && head.state === 'closed' ? (db.prepare(RETURNS_OF_BILL).all(head.bill_id) as ReturnRow[]) : []; // 9
  const not_printed = notPrinted(db, order_ids); // ⚠️ 05 v1.0.61 QA8-9: +1 (03c PQ8-3, the one rule)
  const returns: BillViewReturn[] = returnRows.map((r) => ({
    return_id: r.return_id,
    credit_invoice_ref: r.credit_invoice_ref,
    credit_invoice_id: r.credit_invoice_id, // ⚠️ 05 v1.0.50 QD-7
    credit_minor: r.credit_minor,
    refunds: JSON.parse(r.refunds_json) as BillViewReturn['refunds'],
    refunded: r.refunded_at !== null,
    at: r.returned_at,
    // ⚠️ 05 v1.0.46 DB-45: why and who (the approver's name from the directory, in memory)
    reason_code: r.reason_code,
    approved_by_name: c.directory.get(r.approver_staff_id)?.display_name ?? null,
    approved_at: r.returned_at,
    approver_device_name: r.approver_device_name,
    lines: JSON.parse(r.lines_json) as BillViewReturn['lines'], // ⚠️ 05 v1.0.61 QA8-NIT
    invoice_id: r.invoice_id, // ⚠️ 05 v1.0.81 QA21-1
    note: r.note, // ⚠️ 05 v1.0.88 QA23-8
  }));
  // ⚠️ 05 v1.0.81 QA21-1: the units returned per receipt (invoice) and line — each receipt's own (0 statements)
  const returnedByInvoice = new Map<string, Map<string, number>>();
  for (const r of returns) {
    const m = returnedByInvoice.get(r.invoice_id) ?? new Map<string, number>();
    for (const l of r.lines) m.set(l.order_item_id, (m.get(l.order_item_id) ?? 0) + l.units);
    returnedByInvoice.set(r.invoice_id, m);
  }

  const { billing, rules: atDay } = billingForBill(db, config, head); // ⚠️ 05 v1.0.57 P1 (R6-1): as the bill was opened
  const lines = billLines(order_ids, byOrder);
  const splits = splitRows.length === 0 ? [ONE_OPEN_SPLIT] : splitRows;
  const base = billComputeBase({ head, billing, rules: atDay, lines, voids, splits });
  const { closedDiscount, closedUnits, returnedUnits } = base;
  const rules = base.input.rules;

  // pending voids: a tag on every touched line (§3.1, #4)
  const pendingIds = new Set<string>();
  for (const list of voids.values()) for (const v of list) for (const id of [v.order_item_id, ...v.touched_ids]) pendingIds.add(id);

  const openSplits = splits.filter((s) => s.state === 'open');
  const closedRows = splits.filter((s) => s.state === 'closed');
  const hasClosed = closedRows.length > 0;
  const sc = scOf(head, billing);
  const paymentsOf = new Map(splits.map((s) => [s.split_no, JSON.parse(s.payments_json) as PaymentRow[]]));
  let result: ComputeBillResult | null = null;
  if (openSplits.length > 0) {
    const plan = planOf(head, openSplits);
    const payments: ComputePayment[] = openSplits.flatMap((s) =>
      (paymentsOf.get(s.split_no) ?? []).map((p) => computePayment(s.split_no, p)),
    );
    result = computeBill({ ...base.input, plan, payments });
  }
  const unresolved = new Set((result?.lines ?? []).filter((l) => l.tags.includes('tax_unresolved')).map((l) => l.order_item_id));

  // splits of the view
  const pv = { modeName: modeNames(billing), directory: c.directory, full: access === 'full' };
  // ⚠️ 05 v1.0.103 D-10b: how each refunded return went back (statement 9's column; the names in memory)
  returns.forEach((x, i) => {
    const by = refundedBy(returnRows[i]!, pv);
    if (by !== null) x.refunded_by = by;
  });
  const viewSplits: BillViewSplit[] = splits.map((s) => {
    const payments = (paymentsOf.get(s.split_no) ?? []).map((p) => paymentView(p, pv));
    if (s.state === 'closed') return closedSplitView(s, head.split_mode, payments, returnedByInvoice);
    const r = result!.splits.find((x) => x.split_no === s.split_no)!;
    return {
      split_no: s.split_no,
      state: 'open',
      plan: planView(head.split_mode, s),
      payments,
      totals: { cash: toTotals(r.totals.cash), digital: toTotals(r.totals.digital), as_paid: toTotals(r.totals.as_paid) },
      balance_minor: r.balance_minor,
      dues: splitDues(r),
      dues_by_mode: r.dues_by_mode,
      invoice: null,
    };
  });

  // buyer (B19): the whole bill's net = closed invoices' + the open remainder's (bases − discount)
  const totalsDefault = result === null ? ZERO_TOTALS : toTotals(result.totals_default);
  const net = closedRows.reduce((a, s) => a + (s.inv_subtotal_minor ?? 0) - (s.inv_discount_minor ?? 0), 0) + totalsDefault.subtotal_minor - totalsDefault.discount_minor;
  const rule = billingRule(billing, head.business_date);
  const threshold = rule?.buyer_id.threshold_minor ?? null;
  const buyer = { required: threshold !== null && net > threshold, threshold_minor: threshold, waived: head.buyer_waived };

  const openRequests = open.filter((a) => (BILL_REQUEST_KINDS as readonly string[]).includes(a.kind)).map((a) => ({ kind: a.kind, alert_id: a.alert_id }));
  const blocks = blocksOf({ head, lines, pendingIds, result, openSplits: openSplits.map((s) => s.split_no), openRequests, buyer, net, accepted: rule?.buyer_id.accepted_types.map((t) => t.type) ?? [] });

  const statusOf = new Map(jobStatus.map((j) => [j.job_id, j]));
  const prints = jobs.flatMap((j) => {
    if (j.own !== 1) return [];
    const st = statusOf.get(j.job_id);
    return st === undefined ? [] : [{ job_id: j.job_id, doc_kind: j.doc_kind, state: st.state, printer_name: st.printer_name, last_error: st.last_error }];
  });
  const discountLines = new Set(head.discount_line_ids);
  // ⚠️ 05 v1.0.54 QA5-14 (R5-14): the seating's bill request counts as "printed" only with a check print of THIS bill's
  // time (the jobs above are this bill's and its seating's since the last other bill closed) — never a paid bill's
  // ⚠️ 05 v1.0.65 QA10-1 (R10-1): printed = the printer's ack of this bill's check bill (head.check_printed_at, check-printed.ts);
  // the seating's ask never counts (an ask never prints)
  const checkPrinted = [head.check_printed_at].filter((x): x is number => x !== null);
  // ⚠️ 05 v1.0.50 S9: the newest check bill print with a known total (a pre-0034 print has none → null, no prompt)
  const lastCheck = jobs.find((j) => j.doc_kind === 'check');
  const check_bill = lastCheck === undefined || lastCheck.total_minor === null ? null : { total_minor: lastCheck.total_minor, printed_at: lastCheck.created_at };

  return {
    bill_id: head.bill_id,
    state: head.state,
    scope: head.scope,
    order_type: head.order_type,
    identifier: identifierOf(head, config, orders, c.openDay),
    orders: order_ids,
    lines: lines.map((l) => ({
      order_item_id: l.order_item_id,
      order_id: l.order_id,
      name: l.name,
      options: l.options,
      units: l.live_units,
      sale_unit: l.sale_unit, // ⚠️ 05 v1.0.94 D7G-1
      quantity: l.quantity,
      // ⚠️ 05 v1.0.41 DB-25: the base of the units not returned (a returned unit is struck, base 0) — on a reopened bill.
      // ⚠️ 05 v1.0.44 DB-42: a CLOSED bill keeps the invoiced base, `returned_units` beside it (the credit is the credit
      // note's, `returns[]`), never a zeroed line
      base_minor:
        head.state === 'closed'
          ? lineBase(l)
          : unreturned(l.live_units, lineBase(l), returnedUnits.get(l.order_item_id) ?? 0).base_minor,
      tax_profile_id: l.tax_profile_id,
      tags: [
        ...(l.comped_units > 0 ? (['comp'] as const) : []),
        ...(pendingIds.has(l.order_item_id) ? (['pending_void'] as const) : []),
        ...(l.line_total_minor === null ? (['weight_needed'] as const) : []),
        ...(unresolved.has(l.order_item_id) ? (['tax_unresolved'] as const) : []),
        ...(heldOrders.has(l.order_id) ? (['held'] as const) : []),
      ],
      added_after_close: hasClosed && !discountLines.has(l.order_item_id),
      part_of: l.part_of,
      parent_order_item_id: l.line_kind === 'deal_part' || l.line_kind === 'option_child' ? l.parent_order_item_id : null, // ⚠️ 05 v1.0.91 QA26-1
      closed_units: closedUnits.get(l.order_item_id)?.units ?? 0,
      returned_units: returnedUnits.get(l.order_item_id) ?? 0,
    })),
    returns,
    closed_by: head.state === 'closed' ? closedByOf(splitRows, c.directory) : null,
    service_charge: sc,
    discount:
      head.discount === null
        ? null
        : { kind: head.discount.kind, value: head.discount.value, reason_code: head.discount.reason_code, note: head.discount.note ?? null, frozen_minor: head.discount.frozen_minor, discount_minor: closedDiscount + (result?.discount_minor ?? 0) },
    splits: viewSplits,
    totals_default: totalsDefault,
    totals_by_mode: result?.totals_by_mode ?? computeModes(billing).filter((m) => m.is_active).map((m) => ({ mode_id: m.mode_id, class: m.payment_class, tax_rate_bp: m.tax_rate_bp, total_minor: m.tax_rate_bp === null ? null : 0 })),
    buyer,
    blocks,
    open_requests: openRequests,
    prints,
    check_printed_at: checkPrinted.length === 0 ? null : Math.max(...checkPrinted),
    check_bill,
    check_old: head.check_old && checkPrinted.length > 0,
    not_printed,
    hold: holdView(hold, c.now, c.directory), // ⚠️ 05 v1.0.50 S2: from openBillOf (0 statements)
    reopen_count: head.reopen_count,
    currency: { code: billing.jurisdiction.currency_code, exponent: billing.jurisdiction.currency_exponent },
    prices_include_tax: rules.prices_include_tax,
    as_of_seq: head.as_of_seq,
    ready_at_ms: head.order_type === 'takeaway' ? tokenReadyOf(orders.map((o) => ({ cancelled_at: null, ready_at_ms: o.ready_at_ms ?? null }))) : null,
    // ⚠️ 05 v1.0.57 P4 (R6-6): a credit is subtracted ONCE — a return on an invoice a reopen credited since is already out
    // of the new invoice (T14: Rs 3,812, never Rs 3,264)
    ...summariesOf(billing, viewSplits, returns.filter((_, i) => returnRows[i]?.on_credited !== 1)),
  };
}

/** ⚠️ 05 v1.0.54 QA5-3 (R5-3): the view's summaries, from its splits and returns (domain `summarizeView`; 0 statements). */
export function summariesOf(billing: HubBilling, splits: readonly BillViewSplit[], returns: ReadonlyArray<{ credit_invoice_ref: string; credit_minor: number }>): { summary: BillSummary; summary_by_mode: Record<string, BillSummary> } {
  const modes = billing.settings.payment_modes.map((m) => ({ mode_id: m.mode_id, kind: m.kind, name: m.name, payment_class: m.payment_class, is_active: m.is_active }));
  return summarizeView({ splits, returns }, modes, billing.jurisdiction.currency_exponent);
}

function billingRule(billing: HubBilling, business_date: string) {
  let best: HubBilling['jurisdiction']['rules'][number] | null = null;
  for (const r of billing.jurisdiction.rules) if (r.effective_from <= business_date && (best === null || r.effective_from > best.effective_from)) best = r;
  return best;
}

/** The open splits' compute plan (§3.8): no split mode → the one open split; items → their `bill_split_lines`. */
export function planOf(head: Pick<BillHead, 'split_mode'>, openSplits: ReadonlyArray<Pick<SplitRow, 'split_no' | 'plan_json' | 'plan_lines_json'>>): ComputePlan {
  const nos = openSplits.map((s) => s.split_no);
  if (head.split_mode === null) return { mode: 'none', split_no: nos[0]! };
  if (head.split_mode === 'items') {
    return { mode: 'items', splits: openSplits.map((s) => ({ split_no: s.split_no, lines: JSON.parse(s.plan_lines_json) as Array<{ order_item_id: string; units: number }> })) };
  }
  if (head.split_mode === 'amount') {
    return { mode: 'amount', splits: openSplits.map((s) => ({ split_no: s.split_no, share_minor: (JSON.parse(s.plan_json ?? '{"share_minor":0}') as { share_minor: number }).share_minor })) };
  }
  return { mode: 'equal', splits: openSplits.map((s) => ({ split_no: s.split_no })) };
}

/**
 * §6.1 `plan` of a split as the fold stores it (§5). A closed split keeps its own plan whatever the bill's mode now
 * (§3.8): its `plan_json` (amount `{ share_minor }`, equal `{ n, k }`), else its item rows, else null. An open split
 * follows the bill's `split_mode`: items → its `bill_split_lines` rows; otherwise `plan_json` (null for none).
 */
export function planView(splitMode: BillHead['split_mode'], s: Pick<SplitRow, 'state' | 'plan_json' | 'plan_lines_json'>): BillViewSplit['plan'] {
  const rows = (): Array<{ order_item_id: string; units: number }> => JSON.parse(s.plan_lines_json) as Array<{ order_item_id: string; units: number }>;
  if (s.state === 'closed' && s.plan_json === null) {
    const lines = rows();
    return lines.length === 0 ? null : { lines };
  }
  if (s.state === 'open' && splitMode === 'items') return { lines: rows() };
  if (s.plan_json === null) return null;
  return JSON.parse(s.plan_json) as { share_minor: number } | { n: number; k: number };
}

/** A closed split's totals from its current invoice (SPLITS_OF_BILL columns); zero when it has none. */
export function invoiceTotals(s: SplitRow): Totals {
  if (s.doc_json === null) return ZERO_TOTALS;
  const doc = JSON.parse(s.doc_json) as { taxes: Array<Totals['taxes'][number]> };
  return {
    subtotal_minor: s.inv_subtotal_minor as number,
    discount_minor: s.inv_discount_minor as number,
    service_charge_minor: s.inv_service_charge_minor as number,
    taxes: doc.taxes.map((x) => ({
      tax_profile_id: x.tax_profile_id,
      tax_code: x.tax_code,
      label: x.label,
      payment_class: x.payment_class,
      rate_bp: x.rate_bp,
      base_minor: x.base_minor,
      tax_minor: x.tax_minor,
      rate_ref: x.rate_ref ?? null,
      ...(x.mode_ids === undefined ? {} : { mode_ids: [...x.mode_ids] }),
    })),
    rounding_minor: s.inv_rounding_minor as number,
    total_minor: s.inv_total_minor as number,
  };
}

/**
 * §3.3 rules 2, 3, 3a of the R-29 `blocks` (pending void, pending weight, unresolved tax), in rule order. ⚠️ 05 v1.0.41
 * DB-13: also the cash-desk queue's pre-check (`OpenBillRow.block_reasons`), so the two never disagree. `voidIds`: the
 * bill's lines with a pending void, in bill order; `weightIds`: its lines whose weight is pending. In memory.
 */
export function precheckBlocks(o: { voidIds: readonly string[]; weightIds: ReadonlySet<string>; result: Pick<ComputeBillResult, 'splits'> | null }): BillBlock[] {
  const out: BillBlock[] = [];
  // 2: pending voids on the bill's orders (≤ 40 ids)
  if (o.voidIds.length > 0) out.push({ reason: 'void_pending', split_no: null, details: { reason: 'void_pending', order_item_ids: o.voidIds.slice(0, 40) } });
  const splits = o.result?.splits ?? [];
  // 3: a pending weight on a line of the split
  for (const s of splits) {
    const ids = s.lines.filter((l) => l.units > 0 && o.weightIds.has(l.order_item_id)).map((l) => l.order_item_id);
    if (ids.length > 0) out.push({ reason: 'weight_pending', split_no: s.split_no, details: { reason: 'weight_pending', order_item_ids: ids.slice(0, 40) } });
  }
  // 3a: compute's per-split tax_unresolved (may hold 'service_charge', R-1)
  for (const s of splits) {
    const ids = s.blocks.filter((b) => b.reason === 'tax_unresolved').flatMap((b) => b.ids);
    if (ids.length > 0) out.push({ reason: 'tax_unresolved', split_no: s.split_no, details: { reason: 'tax_unresolved', order_item_ids: [...new Set(ids)].slice(0, 40) } });
  }
  return out;
}

/**
 * R-29 (§6.1 table): one entry per §3.3 rule that would refuse `CloseSplit` now — bill rules once (`split_no: null`),
 * split rules per open split — ordered by rule, then split_no; `details` = the §9 error's. A CLOSED or absorbed bill
 * shows rule 1 only (the close stops there). Rules 5, 7, 9 never appear. In memory.
 */
function blocksOf(o: {
  head: BillHead;
  lines: readonly LineView[];
  pendingIds: ReadonlySet<string>;
  result: ComputeBillResult | null;
  openSplits: readonly number[];
  openRequests: ReadonlyArray<{ kind: string; alert_id: string }>;
  buyer: { required: boolean; threshold_minor: number | null; waived: boolean };
  net: number;
  accepted: string[];
}): BillBlock[] {
  const { head, result } = o;
  if (head.state === 'closed' || head.absorbed) return [{ reason: 'bill_not_open', split_no: null, details: { bill_id: head.bill_id, state: head.absorbed ? 'absorbed' : head.state } }];
  const out: BillBlock[] = precheckBlocks({
    voidIds: o.lines.map((l) => l.order_item_id).filter((id) => o.pendingIds.has(id)),
    weightIds: new Set(o.lines.filter((l) => l.line_total_minor === null).map((l) => l.order_item_id)),
    result,
  });
  const splits = result?.splits ?? [];
  // 4: an open discount request on the bill
  const discountReq = o.openRequests.find((r) => r.kind === 'discount');
  if (discountReq !== undefined) out.push({ reason: 'discount_pending', split_no: null, details: { alert_id: discountReq.alert_id } });
  // 6: buyer tax ID required and not waived
  if (o.buyer.required && !o.buyer.waived) {
    out.push({ reason: 'buyer_id_required', split_no: null, details: { threshold_minor: o.buyer.threshold_minor, net_minor: o.net, accepted_types: o.accepted } });
  }
  // 8: balance not 0
  for (const s of splits) if (s.balance_minor !== 0) out.push({ reason: 'balance_due', split_no: s.split_no, details: { split_no: s.split_no, balance_minor: s.balance_minor } });
  // 8a: the re-based last amount share below 1 minor unit
  const shares = result?.blocks.find((b) => b.reason === 'shares_sum');
  if (shares !== undefined) out.push({ reason: 'shares_sum', split_no: Number(shares.ids[0] ?? o.openSplits[o.openSplits.length - 1]), details: { reason: 'shares_sum' } });
  return out;
}

// ------------------------------------------------------------------------------------------------ registration

/** §6.1 query string: exactly one of seating_id / order_id / bill_id. */
export const BillQuery = z
  .object({ seating_id: z.string().min(1).optional(), order_id: z.string().min(1).optional(), bill_id: z.string().min(1).optional() })
  .strict()
  .refine((q) => [q.seating_id, q.order_id, q.bill_id].filter((v) => v !== undefined).length === 1, { message: 'exactly one of seating_id, order_id, bill_id' });

export function refOf(q: z.infer<typeof BillQuery>): BillRef {
  if (q.bill_id !== undefined) return { bill_id: q.bill_id };
  if (q.seating_id !== undefined) return { seating_id: q.seating_id };
  return { order_id: q.order_id! };
}

export function registerBillQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'bill',
      sessionKind: 'device',
      session: 'required',
      querySchema: BillQuery,
      handle(ctx: QueryCtx, q) {
        if (ctx.branchConfig === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
        const view = billView(
          {
            db: ctx.db,
            config: ctx.branchConfig,
            directory: ctx.directory,
            staffId: ctx.session?.staff_id ?? null,
            openDay: ctx.state.business_day?.business_date ?? null,
            permissions: ['take-payment', 'take-order'],
            now: ctx.now,
          },
          refOf(q),
        );
        return { data: view };
      },
    }),
  );
}
