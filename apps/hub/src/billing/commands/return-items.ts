// ⚠️ 05 v1.0.41 DB-12 (R10, R2-3, G-31, REFUND RULE; §6.13b `ReturnFromInvoice`, §6.13c `RecordReturnRefund`): a return
// / refund of selected units (or the whole bill) from a CLOSED bill's live sale invoice, with ONE manager approval.
// Two steps (decisions file, DB-12): the approval issues the partial credit note; the cashier then records the money
// given back from their own shift, so a card / wallet reversal carries its reference. The bill stays CLOSED.
//
// ReturnFromInvoice (`take-payment`; always raises `return_items`, never applies directly): Zod (`other` needs a
// note) → the invoice (a sale invoice, else `404 INVOICE_NOT_FOUND`) → live (`409 INVOICE_NOT_RETURNABLE { reason:
// 'credited' }`) of a CLOSED bill (`{ reason: 'bill_open' }`) → no open `return_items` for it (`409 RETURN_PENDING`)
// → each line on it with units ≤ what is left (`422 RETURN_UNITS_EXCEEDED { order_item_id, returnable_units }`),
// 'all' with nothing left → `{ reason: 'nothing_left' }` → a credit the adapter can issue (as ReopenBill, J-1:
// `409 BILL_REOPEN_NOT_SUPPORTED`) → the scope last (C8) → the request (dedupe `return_items:<invoice_id>`; the
// note into `bill_texts`). Statements (01d's raise excluded): the invoice (1), the open request (1), the bill (1), its
// orders (1), the note (1) — ≤ 5 (DB-12: raise ≤ 8).
// `apply` (approve): the invoice again (1) with the same checks, the credit = T(before) − T(after) from that invoice's
// frozen inputs (`@pos/domain` invoiceAfterReturn, the ONE recompute), the credit number (1) → `InvoiceCredited { lines:
// the returned part, return_id }` (its outbox row behind the original's: the billing fold, B20; its credit note printed
// by the billing_prints fold) → `ItemsReturned { refunds }`. 2 statements (DB-12: apply ≤ 10). Reject → [].
// ⚠️ 05 v1.0.50 S8 (owner 2026-11-30 DESK simplify): the money always goes back AS CASH from the holder's drawer
// (customer present): RecordReturnRefund { return_id } (`take-payment`, no approval): the return (1) → not refunded
// (`409 RETURN_REFUNDED`) → its bill (1) and orders (1) for the scope → the caller's own open shift (DG-6; 1) → one
// cash `PaymentAdded { direction: 'out', return_id }` of the credit (DB-34's tax-rate parts). ≤ 5 statements. Removed:
// the per-mode refund apportion and the non-cash refund references (`refs` / `references`). The credit note still
// mirrors the original invoice's tax by method (the DB-12 recompute, unchanged). One hub figure everywhere:
// quoteReturn's `credit_minor` (the preview, the request, the credit note, the give-back).
// ⚠️ 05 v1.0.103 row D-10 (owner D-10, 2026-12-21; replaces S8's "always cash"; QA R3-08): RecordReturnRefund { return_id,
// mode_id?, reference? } — the money goes back by ANY active mode the cashier picks (absent = the cash mode, an older
// client). The mode active with a tax rate (PAYMENT_MODE_NOT_FOUND / PAYMENT_MODE_TAX_NOT_SET), the reference by
// AddPayment's DB-3 rule (REQUIRED / INVALID; hashOmit, only in the hub-only payment_references, + 1 statement); DG-6's
// "another person's drawer" refusal for a cash-class refund only. The PaymentAdded out carries the chosen mode, so the
// drawer moves only for cash and a card / wallet refund lands in that mode's takings.
import { seatingCode } from '../identifier.js';
import {
  currencyExponent,
  DomainError,
  lineShareOf,
  returnLineText,
  type LineShare,
  RETURN_REASONS,
  refundRateParts,
  VOID_DISPOSITIONS,
  returnedPart,
  type FiscalSnapshot,
  type RefundRatePayment,
  type ReturnInvoiceInput,
} from '@pos/domain';
import {
  draftOf,
  InvoiceCredited,
  InvoiceCreditedPayload,
  ItemsReturned,
  ItemsReturnedPayload,
  PaymentAdded,
  PaymentAddedPayload,
  type AlertDetails,
  type AlertDisplay,
  type EventDraft,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { canCredit } from '../fiscal/outbox.js';
import { registerBillKindApply } from '../kinds/seam.js';
import { refundCancelDrafts } from '../../orders/refund-cancel.js';
import { returnVoidDrafts } from '../../voids/return-voids.js';
import { deliveryChargeItemId, requireDeliveryNotFrozen } from '../delivery-locks.js';
import type { ReturnItemsDetails, ReturnItemsValues } from '../kinds/values.js';
import { billAccess, ORDERS_OF_BILL, ordersOfBillParams, returnedUnitsOf } from '../queries/bill.js';
import { billingAt, openBillOf, requestIdentifier, type BillHead } from './ensure-bill.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from './money-shift.js';
import { deskPaymentFacts, normalizedReference } from './payment-desk.js';
import { lineWeightsSql } from '../print/line-options.js';
import { nextInvoiceNumber } from '../invoice-number.js';

// ------------------------------------------------------------------------------------------------ payloads

const Line = z.object({ order_item_id: z.string().min(1), units: z.number().int().min(1).max(10_000) }).strict();

/** DB-12: `lines` or 'all'; `note` ≤ 200, required with `other` (the handler's `VALIDATION_FAILED { field: 'note' }`; never hashed). */
export const ReturnFromInvoicePayload = z
  .object({
    invoice_id: z.string().min(1),
    lines: z.union([z.literal('all'), z.array(Line).min(1).max(200)]),
    reason_code: z.enum(RETURN_REASONS),
    note: z.string().max(200).optional(),
    // ⚠️ 12 v1.5 (05 row BL-3, 12 D-6): the return-voids' disposition for a delivery's unserved units (04's set; absent = wastage)
    disposition: z.enum(VOID_DISPOSITIONS).optional(),
  })
  .strict()
  .superRefine((p, rc) => {
    if (p.lines !== 'all' && new Set(p.lines.map((l) => l.order_item_id)).size !== p.lines.length) {
      rc.addIssue({ code: z.ZodIssueCode.custom, path: ['lines'], message: 'each order_item_id once' });
    }
  });
type ReturnPayload = z.infer<typeof ReturnFromInvoicePayload>;

/** ⚠️ 05 v1.0.50 S8: `{ return_id }`. ⚠️ 05 v1.0.103 D-10: + `mode_id?` (absent = cash), `reference?` (1–60, hashOmit). */
export const RecordReturnRefundPayload = z
  .object({ return_id: z.string().min(1), mode_id: z.string().min(1).max(40).optional(), reference: z.string().min(1).max(60).optional() })
  .strict();
type RefundPayload = z.infer<typeof RecordReturnRefundPayload>;

export interface ReturnFromInvoiceResult {
  pending: { alert_id: string };
  return_id: string;
  credit_minor: number;
}

export interface RecordReturnRefundResult {
  return_id: string;
  payments: Array<{ payment_id: string; mode_id: string; amount_minor: number }>;
  /** ⚠️ 05 v1.0.50 QD-7: the credit note's invoice id (PrintBillDocument `{ doc: 'credit_note', ref_id }`) */
  credit_invoice_id: string;
}

// ------------------------------------------------------------------------------------------------ the invoice

/** The sale invoice with its bill's state and charge rate, the units already returned and its payments. 1 statement. */
const INVOICE_FOR_RETURN = `
SELECT i.invoice_id, i.invoice_ref, i.bill_id, i.split_no, i.business_date, i.order_type, i.jurisdiction_id, i.currency_code,
       i.prices_include_tax, i.subtotal_minor, i.discount_minor, i.service_charge_minor, i.rounding_minor, i.total_minor,
       i.payment_class, i.has_buyer_id, i.buyer_id_refused, i.credited_by, i.doc_json, f.state AS outbox_state,
       b.state AS bill_state, b.sc_bp,
       -- ⚠️ 12 v1.5 (05 row BL-3, 12 CH-5): the bill's key (a delivery's freeze and return-voids)
       b.table_key AS bill_key,
       -- ⚠️ 05 v1.0.91 QA26-9: the receipt's split plan (an equal / amount split bills each line as a share of it)
       (SELECT s.plan_json FROM bill_splits s WHERE s.bill_id = i.bill_id AND s.split_no = i.split_no) AS plan_json,
       -- ⚠️ 05 v1.0.94 D7G-1: the receipt's weighed lines (sale unit, weight) — the request card names the weight
       ${lineWeightsSql('i.doc_json')} AS weights_json,
       (SELECT json_group_array(json_object('order_item_id', l.order_item_id, 'units', l.units))
          FROM bill_return_lines l JOIN bill_returns r ON r.return_id = l.return_id WHERE r.invoice_id = i.invoice_id) AS returned_json,
       -- ⚠️ 05 v1.0.86 QA23-7: whether the bill had an approved return before this ask (Whole bill vs item returns)
       EXISTS (SELECT 1 FROM bill_returns r WHERE r.bill_id = i.bill_id) AS bill_returned,
       -- ⚠️ 12 v1.6 (QA R3-24, owner D-22): on a delivery bill, whether another live sale invoice of the bill still has a
       -- food unit not returned (a line that is not the branch's charge item) — the charge comes back with the LAST food line.
       -- Per food LINE of each invoice, its units summed over every entry (a doc may list a line twice), never per entry
       CASE WHEN b.table_key LIKE 'delivery:%' THEN EXISTS (
         SELECT 1 FROM (SELECT o.invoice_id AS inv, json_extract(ol.value, '$.order_item_id') AS oid, SUM(json_extract(ol.value, '$.units')) AS units
                          FROM invoices o, json_each(o.doc_json, '$.lines') ol
                         WHERE o.bill_id = i.bill_id AND o.series = 'sale' AND o.credited_by IS NULL AND o.invoice_id <> i.invoice_id
                           AND json_extract(ol.value, '$.item_id') IS NOT @charge_item_id
                         GROUP BY o.invoice_id, json_extract(ol.value, '$.order_item_id')) g
          WHERE g.units > COALESCE((SELECT SUM(ul.units) FROM bill_return_lines ul JOIN bill_returns ur ON ur.return_id = ul.return_id
                  WHERE ur.invoice_id = g.inv AND ul.order_item_id = g.oid), 0)) ELSE 0 END AS other_food_left,
       -- ⚠️ 12 v1.6 (owner D-26): on a delivery bill, another live sale invoice still carrying the charge line with units
       -- left (its receipt number) — the last food line's return there cannot carry it: the sheet says where it is
       CASE WHEN b.table_key LIKE 'delivery:%' THEN (
         SELECT o.invoice_ref FROM invoices o, json_each(o.doc_json, '$.lines') ol
          WHERE o.bill_id = i.bill_id AND o.series = 'sale' AND o.credited_by IS NULL AND o.invoice_id <> i.invoice_id
            AND json_extract(ol.value, '$.item_id') = @charge_item_id
          GROUP BY o.invoice_id, o.invoice_ref, json_extract(ol.value, '$.order_item_id')
         HAVING SUM(json_extract(ol.value, '$.units')) > COALESCE((SELECT SUM(ul.units) FROM bill_return_lines ul JOIN bill_returns ur ON ur.return_id = ul.return_id
                  WHERE ur.invoice_id = o.invoice_id AND ul.order_item_id = json_extract(ol.value, '$.order_item_id')), 0)
          ORDER BY o.invoice_ref LIMIT 1) END AS charge_elsewhere_ref,
       (SELECT json_group_array(json_object('mode_id', p.mode_id, 'payment_class', p.payment_class, 'direction', p.direction, 'amount_minor', p.amount_minor))
          FROM (SELECT p.mode_id, p.payment_class, p.direction, p.amount_minor FROM json_each(json_extract(i.doc_json, '$.payment_ids')) j
                JOIN bill_payments p ON p.payment_id = j.value ORDER BY j.key) p) AS payments_json
FROM invoices i
JOIN bills b ON b.bill_id = i.bill_id
LEFT JOIN fiscal_outbox f ON f.invoice_id = i.invoice_id
WHERE i.invoice_id = ? AND i.series = 'sale'`;

interface InvoiceRow {
  invoice_id: string;
  invoice_ref: string;
  bill_id: string;
  split_no: number;
  business_date: string;
  order_type: InvoiceCreditedPayload['order_type'];
  jurisdiction_id: string;
  currency_code: string;
  prices_include_tax: number;
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  rounding_minor: number;
  total_minor: number;
  payment_class: InvoiceCreditedPayload['payment_class'];
  has_buyer_id: number;
  buyer_id_refused: number;
  credited_by: string | null;
  /** ⚠️ 05 v1.0.86 QA23-7: 1 = the bill has an approved return already */
  bill_returned: number;
  /** ⚠️ 12 v1.6 (owner D-22): 1 = a delivery bill's other live sale invoice still has a food unit left */
  other_food_left: number;
  /** ⚠️ 12 v1.6 (owner D-26): another live receipt of the delivery bill still carrying the charge; null otherwise */
  charge_elsewhere_ref: string | null;
  doc_json: string;
  outbox_state: string | null;
  bill_state: string;
  sc_bp: number;
  /** ⚠️ 12 v1.5 (05 row BL-3): the bill's key; `delivery:<root>` on a delivery */
  bill_key: string | null;
  /** ⚠️ 05 v1.0.91 QA26-9: the receipt's split plan (`lineShareOf`) */
  plan_json: string | null;
  weights_json: string | null; // ⚠️ 05 v1.0.94 D7G-1
  returned_json: string;
  payments_json: string;
}

interface InvoiceDoc {
  lines: InvoiceCreditedPayload['lines'];
  service_charge: InvoiceCreditedPayload['service_charge'];
  taxes: InvoiceCreditedPayload['taxes'];
  mixed_rule: InvoiceCreditedPayload['mixed_rule'];
  payment_ids: string[];
  fiscal: InvoiceCreditedPayload['fiscal'];
}

interface Loaded {
  row: InvoiceRow;
  doc: InvoiceDoc;
  input: ReturnInvoiceInput;
  /** units already returned per line */
  prior: Map<string, number>;
}

/**
 * ⚠️ DB-12: a sale invoice's frozen inputs for the ONE recompute (`invoiceAfterReturn`): its lines, tax rows, class,
 * price mode, charge (at the bill's rate) and its snapshot's rounding rule. 0 statements. Exported for ReopenBill (a
 * reopen credits the remaining live part only).
 */
export function returnInputOf(row: Pick<InvoiceRow, 'business_date' | 'prices_include_tax' | 'payment_class' | 'currency_code' | 'subtotal_minor' | 'discount_minor' | 'service_charge_minor' | 'rounding_minor' | 'total_minor'> & { sc_bp: number }, doc: Pick<InvoiceDoc, 'lines' | 'service_charge' | 'taxes' | 'fiscal'>): ReturnInvoiceInput {
  return {
    business_date: row.business_date,
    prices_include_tax: row.prices_include_tax === 1,
    payment_class: row.payment_class,
    rounding: { ...doc.fiscal.rounding },
    currency_exponent: currencyExponent(row.currency_code),
    service_charge_bp: row.sc_bp,
    lines: doc.lines,
    service_charge: doc.service_charge,
    subtotal_minor: row.subtotal_minor,
    discount_minor: row.discount_minor,
    service_charge_minor: row.service_charge_minor,
    taxes: doc.taxes,
    rounding_minor: row.rounding_minor,
    total_minor: row.total_minor,
  };
}

/** Σ returned units per line (bill.ts's, ⚠️ DB-25 shared with the bill reads). */
export { returnedUnitsOf };

/** The invoice and the DB-12 state checks, at raise, in `apply` and in the preview. 1 statement. */
function loadReturnable(db: Database.Database, invoice_id: string): Loaded {
  const row = db.prepare(INVOICE_FOR_RETURN).get(invoice_id, { charge_item_id: deliveryChargeItemId() }) as InvoiceRow | undefined; // 1
  if (row === undefined) throw new DomainError('INVOICE_NOT_FOUND', { invoice_id });
  if (row.credited_by !== null) throw new DomainError('INVOICE_NOT_RETURNABLE', { reason: 'credited' });
  if (row.bill_state !== 'closed') throw new DomainError('INVOICE_NOT_RETURNABLE', { reason: 'bill_open' });
  const doc = JSON.parse(row.doc_json) as InvoiceDoc;
  return { row, doc, input: returnInputOf(row, doc), prior: returnedUnitsOf(row.returned_json) };
}

/** DB-12: each line on the invoice with units ≤ what is left; 'all' → every line with units left. 0 statements. */
function resolveLines(l: Loaded, lines: ReturnPayload['lines']): Array<{ order_item_id: string; units: number }> {
  const left = (id: string): number => (l.doc.lines.find((x) => x.order_item_id === id)?.units ?? 0) - (l.prior.get(id) ?? 0);
  if (lines === 'all') {
    const all = l.doc.lines.map((x) => ({ order_item_id: x.order_item_id, units: left(x.order_item_id) })).filter((x) => x.units > 0);
    if (all.length === 0) throw new DomainError('INVOICE_NOT_RETURNABLE', { reason: 'nothing_left' });
    return all;
  }
  for (const x of lines) {
    const returnable_units = Math.max(0, left(x.order_item_id));
    if (x.units > returnable_units) throw new DomainError('RETURN_UNITS_EXCEEDED', { order_item_id: x.order_item_id, returnable_units });
  }
  return lines.map((x) => ({ order_item_id: x.order_item_id, units: x.units }));
}

/** J-1 (as ReopenBill): a credit the original's adapter cannot issue is refused before anything is asked. */
function requireCreditable(l: Loaded): void {
  if ((l.row.outbox_state === 'pending' || l.row.outbox_state === 'acked') && !canCredit(l.doc.fiscal as FiscalSnapshot)) {
    throw new DomainError('BILL_REOPEN_NOT_SUPPORTED', { invoice_id: l.row.invoice_id });
  }
}

/**
 * ⚠️ 05 v1.0.86 QA23-7: THE Whole bill rule — the ask returns every unit left on its receipt and the bill had no approved
 * return before it (Whole bill on one receipt, or each receipt's ask of Whole bill on a split bill, asked together).
 * A bill emptied by item returns, one after another, is not one. 0 statements.
 */
export function wholeBillAsk(l: Pick<Loaded, 'row' | 'doc' | 'prior'>, lines: ReadonlyArray<{ order_item_id: string; units: number }>): boolean {
  if (l.row.bill_returned === 1) return false;
  const asked = unitsMap(lines);
  return l.doc.lines.every((x) => (asked.get(x.order_item_id) ?? 0) >= x.units - (l.prior.get(x.order_item_id) ?? 0));
}

const unitsMap = (lines: ReadonlyArray<{ order_item_id: string; units: number }>): Map<string, number> => new Map(lines.map((x) => [x.order_item_id, x.units]));

/**
 * ⚠️ 05 v1.0.48 R2-Q2 (QB-2, R2-7): THE return computation — the preview, ReturnFromInvoice's credit (the request's
 * `details.amount`) and the approval's credit note and refunds all call this one function, so the cashier's figure
 * before asking, the manager card and the give-back are the same number. The invoice (1 statement) with the DB-12
 * checks, the lines resolved, the returned part from the invoice's frozen inputs. ⚠️ 05 v1.0.50 S8: the refund is
 * the credit in cash (`refunds` = one row on the branch's cash mode, kept for ItemsReturned's shape).
 */
export function quoteReturn(db: Database.Database, invoice_id: string, asked: ReturnPayload['lines']) {
  const l = loadReturnable(db, invoice_id); // 1
  const { lines, charge, last_food } = withDeliveryCharge(l, resolveLines(l, asked));
  requireCreditable(l);
  const part = returnedPart(l.input, l.prior, unitsMap(lines));
  const refunds = part.total_minor <= 0 ? [] : [{ mode_id: cashModeId(), amount_minor: part.total_minor }];
  // ⚠️ 12 v1.6 (owner D-22): the charge's own part of the return (the preview names it), when it was added
  const delivery_charge_minor = charge.length === 0 ? null : returnedPart(l.input, l.prior, unitsMap(charge)).total_minor;
  // ⚠️ 12 v1.6 (owner D-26 "B"): the last food line back while the charge sits on another receipt — named, never added
  const delivery_charge_elsewhere = last_food && l.row.charge_elsewhere_ref !== null ? { invoice_ref: l.row.charge_elsewhere_ref } : null;
  return { l, lines, part, credit_minor: part.total_minor, refunds, delivery_charge_minor, delivery_charge_elsewhere };
}

/**
 * ⚠️ 12 v1.6 (QA 2026-12-21, R3-24; owner D-22 2026-12-21 20:03: "when the last food line of a paid delivery is returned,
 * the delivery charge is refunded in the same give-back (by the mode the cashier picks, per D-10) and the order closes"):
 * on a delivery bill, when this return takes the last food unit of the invoice and no other live sale invoice of the bill
 * has a food unit left, the invoice's delivery-charge line (its units left) joins the return — one credit note, one
 * request amount, one give-back. A partial food return, or a return already naming the charge, is unchanged. 0 statements.
 */
function withDeliveryCharge(l: Loaded, lines: Array<{ order_item_id: string; units: number }>): { lines: Array<{ order_item_id: string; units: number }>; charge: Array<{ order_item_id: string; units: number }>; last_food: boolean } {
  const item = deliveryChargeItemId();
  if (item === null || l.row.bill_key === null || !l.row.bill_key.startsWith('delivery:') || l.row.other_food_left === 1) return { lines, charge: [], last_food: false };
  const asked = unitsMap(lines);
  const units = new Map<string, { units: number; charge: boolean }>(); // a doc may list a line twice: Σ its units
  for (const x of l.doc.lines) {
    const had = units.get(x.order_item_id);
    units.set(x.order_item_id, { units: (had?.units ?? 0) + x.units, charge: x.item_id === item });
  }
  const left = (id: string, n: number) => n - (l.prior.get(id) ?? 0) - (asked.get(id) ?? 0);
  if ([...units].some(([id, x]) => !x.charge && left(id, x.units) > 0)) return { lines, charge: [], last_food: false };
  // ⚠️ 12 v1.6 (owner D-26): `last_food` = this return takes food and leaves none on the bill (a charge-only return is not one)
  const last_food = [...units].some(([id, x]) => !x.charge && (asked.get(id) ?? 0) > 0);
  const charge = [...units].filter(([id, x]) => x.charge && left(id, x.units) > 0).map(([order_item_id, x]) => ({ order_item_id, units: left(order_item_id, x.units) }));
  return charge.length === 0 ? { lines, charge, last_food } : { lines: [...lines, ...charge], charge, last_food };
}

/** ⚠️ 05 v1.0.50 S8: the branch's cash mode (the active one of kind `cash`, else the built-in `cash`). 0 statements. */
function cashModeId(): string {
  const config = branchConfig();
  const modes = config === null ? [] : hubBilling(config).settings.payment_modes;
  return (modes.find((m) => m.kind === 'cash' && m.is_active) ?? modes.find((m) => m.kind === 'cash'))?.mode_id ?? 'cash';
}

function tableCodeOf(head: BillHead): string | null {
  const table = head.seating?.primary_table_id;
  if (table === undefined || head.scope !== 'seating') return null;
  // ⚠️ 05 v1.0.60 QA7-27 (R7-27): every table of the seating ("T4 + T5"), never the primary alone
  return seatingCode(head.seating?.table_ids ?? [table]);
}

/** C8: the bill's head and orders, then the caller's `take-payment` scope. 2 statements. */
function requireBillScope(ctx: CommandCtx, bill_id: string): BillHead {
  const config = branchConfig();
  if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { head } = openBillOf(ctx.tx.db, { bill_id }, ctx.state.business_day?.business_date ?? null); // 1
  const orders = ctx.tx.db.prepare(ORDERS_OF_BILL).all(ordersOfBillParams(head)) as Array<{ placed_by: string }>; // 1
  billAccess(ctx.directory, config, ctx.actor.staffId, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);
  return head;
}

// ------------------------------------------------------------------------------------------------ ReturnFromInvoice

function returnFromInvoice(ctx: CommandCtx, p: ReturnPayload): { events: EventDraft[]; result: ReturnFromInvoiceResult } {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
  // DB-12: `other` needs a note (`{ field: 'note' }`; F §6.2's VALIDATION_FAILED status)
  if (p.reason_code === 'other' && (p.note === undefined || p.note.trim() === '')) throw new DomainError('VALIDATION_FAILED', { field: 'note' });
  const db = ctx.tx.db;
  const { l, lines, credit_minor } = quoteReturn(db, p.invoice_id, p.lines); // 1 (⚠️ 05 v1.0.48 QB-2: the one computation)
  requireDeliveryNotFrozen(db, l.row.bill_key); // ⚠️ 12 v1.5 (12 CH-5, test 43): 0 statements off a delivery, 1 on one
  const open = alerts.byDedupeKey(db, 'return_items', `return_items:${l.row.invoice_id}`); // 1
  if (open !== null) throw new DomainError('RETURN_PENDING', { alert_id: open });
  const head = requireBillScope(ctx, l.row.bill_id); // 2

  const has_note = p.note !== undefined && p.note.trim() !== '';
  const note_id = has_note ? ctx.ids.next() : null;
  const values: ReturnItemsValues = {
    return_id: ctx.ids.next(),
    credit_invoice_id: ctx.ids.next(),
    invoice_id: l.row.invoice_id,
    bill_id: l.row.bill_id,
    lines,
    reason_code: p.reason_code,
    has_note,
    note_id,
    credit_minor,
    // ⚠️ 05 v1.0.86 QA23-7: a Whole bill ask — everything left on its receipt, the bill untouched by any return before
    ...(wholeBillAsk(l, lines) ? { whole_bill: true as const } : {}),
    ...(p.disposition === undefined ? {} : { disposition: p.disposition }), // ⚠️ 12 v1.5 (05 row BL-3)
  };
  const table_code = tableCodeOf(head);
  // DB-12 details `{ amount, reason, identifier, total }`: `total` waits for 01d DN-4's AlertDetailsBase field (lane note)
  // ⚠️ 05 v1.0.47 QA-14 (F44): + item = what comes back ("1 × Soft drink"), the invoice's line names (≤ 200)
  // ⚠️ 05 v1.0.91 QA26-9: one share of a split line reads "½ of 1 × Chicken Karahi — Half" (returnLineText)
  const share = lineShareOf(l.row.plan_json === null ? null : JSON.parse(l.row.plan_json));
  const weighed = l.row.weights_json === null ? {} : (JSON.parse(l.row.weights_json) as Record<string, ['g' | 'ml', number]>);
  const item = returnItemText(
    lines.map((x) => ({
      name: l.doc.lines.find((d) => d.order_item_id === x.order_item_id)?.name ?? x.order_item_id,
      units: x.units,
      ...(weighed[x.order_item_id] === undefined ? {} : { sale_unit: weighed[x.order_item_id]![0], quantity: weighed[x.order_item_id]![1] }), // ⚠️ 05 v1.0.94 D7G-1
    })),
    share,
  );
  const details: ReturnItemsDetails = { amount: credit_minor, reason: p.reason_code, ...requestIdentifier(head, table_code), item };
  const display: AlertDisplay = { kind_label_key: 'alert.return_items.lock', table_code, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
  const raised = alerts.raise(ctx, {
    kind: 'return_items',
    subject: { stream_type: 'bill', stream_id: l.row.bill_id },
    target: { kind: 'answerers' },
    values,
    details: details as AlertDetails,
    display,
    dedupe_key: `return_items:${l.row.invoice_id}`,
    requester_staff_id: staff_id,
    request: {},
  });
  if (!raised.deduped && note_id !== null) db.prepare(`INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`).run(note_id, p.note); // 1
  return { events: raised.events, result: { pending: { alert_id: raised.alert_id }, return_id: values.return_id, credit_minor } };
}

/**
 * DB-12 `apply` (approve only): the checks again on the invoice as it is now, the credit recomputed from its frozen
 * inputs, then `InvoiceCredited` (the returned part; `return_id`) and `ItemsReturned`, with the request's ids, the
 * requester as the act's person and the answerer as approver. 2 statements. Reject → [].
 */
export function applyReturnItems(ctx: AlertApplyCtx<ReturnItemsValues, ReturnItemsDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  const requester = ctx.alert.requester_staff_id;
  if (requester === null) throw new Error(`return_items ${ctx.alert.alert_id}: a request always has a requester`);
  const today = ctx.state.business_day?.business_date ?? null;
  const config = branchConfig();
  if (today === null || config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { l, lines, part, refunds } = quoteReturn(ctx.tx.db, v.invoice_id, v.lines); // 1 (⚠️ 05 v1.0.48 QB-2)
  requireDeliveryNotFrozen(ctx.tx.db, l.row.bill_key); // ⚠️ 12 v1.5 (12 CH-5): approved during the freeze → refused, stays open

  const number = nextInvoiceNumber(ctx.tx, 'credit'); // 2 (⚠️ 05 v1.0.97 B-1: + the floor read)
  const prefix = billingAt(config, today).billing.settings.receipt.invoice_prefix;
  const invoice_ref = `${prefix}C${String(number).padStart(6, '0')}`;
  const now = ctx.clock.branchNow();
  const env = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const { row, doc } = l;
  const credit = InvoiceCreditedPayload.parse({
    invoice_id: v.credit_invoice_id,
    series: 'credit',
    number,
    invoice_ref,
    bill_id: row.bill_id,
    split_no: row.split_no,
    business_date: today,
    issued_at: now,
    // the original's (B5, H9-6)
    order_type: row.order_type,
    jurisdiction_id: row.jurisdiction_id,
    currency_code: row.currency_code,
    prices_include_tax: row.prices_include_tax === 1,
    // the returned part only (DB-12, R29 additive: `return_id` set)
    lines: part.lines,
    service_charge: part.service_charge,
    subtotal_minor: part.subtotal_minor,
    discount_minor: part.discount_minor,
    service_charge_minor: part.service_charge_minor,
    taxes: part.taxes,
    rounding_minor: part.rounding_minor,
    total_minor: part.total_minor,
    payment_class: row.payment_class,
    mixed_rule: doc.mixed_rule,
    payment_ids: doc.payment_ids,
    change_minor: 0,
    fiscal: doc.fiscal,
    has_buyer_id: row.has_buyer_id === 1,
    buyer_id_refused: row.buyer_id_refused === 1,
    closed_by: requester,
    ref_invoice_id: row.invoice_id,
    ref_invoice_ref: row.invoice_ref,
    alert_id: ctx.alert.alert_id,
    return_id: v.return_id,
  });
  const returned = ItemsReturnedPayload.parse({
    return_id: v.return_id,
    bill_id: row.bill_id,
    invoice_id: row.invoice_id,
    credit_invoice_id: v.credit_invoice_id,
    lines,
    credit_minor: part.total_minor,
    refunds, // ⚠️ 05 v1.0.48 QB-2: quoteReturn's (DB-37 cash step there)
    reason_code: v.reason_code,
    note_id: v.note_id,
    requester_staff_id: requester,
    approver_staff_id: answer.answerer_staff_id,
    alert_id: ctx.alert.alert_id,
  });
  // ⚠️ 03b v1.0.29 KQ14-1, 02a v1.1.20 DN-58 (QA14-14 MAJOR): returned food not yet served is closed in the same batch
  // (orders/refund-cancel.ts: "Refunded · don't cook"; no money). ⚠️ 05 v1.0.84 QA22-1 / 03b v1.0.38 KQ22-1: per LINE —
  // each line every live sale invoice carrying it has returned in full, on every return (was: only once the whole bill
  // was returned). +1 statement (the bill's live invoices with their returned units)
  const credited = [
    draftOf(InvoiceCredited, { stream_type: 'bill', stream_id: row.bill_id, payload: credit, ...env }),
    draftOf(ItemsReturned, { stream_type: 'bill', stream_id: row.bill_id, payload: returned, ...env }),
  ];
  // ⚠️ 12 v1.5 (05 row BL-3, 12 D-6, 04 row V-1): a delivery's returned units not yet served get 04 return-voids (refund
  // 0, the request's disposition, `none` on the charge line) so the kitchen and the Pass drop them; no OrderCancelled
  // (D3-m7) — this replaces the refunded close below for a delivery bill
  if (row.bill_key !== null && row.bill_key.startsWith('delivery:')) {
    return [...credited, ...returnVoidDrafts(ctx, lines, { disposition: v.disposition ?? 'wastage', requester_staff_id: requester, approver_staff_id: answer.answerer_staff_id, alert_id: ctx.alert.alert_id })];
  }
  const closing = returnedLines(ctx.tx.db, row.bill_id, row.invoice_id, unitsMap(lines));
  return [...credited, ...(closing.length > 0 ? refundCancelDrafts(ctx.tx.db, ctx.state, closing, env, now, ctx.alert.alert_id) : [])];
}

/** The bill's live sale invoices (not credited away), each with its lines and the units its returns took back. 1 statement. */
const LIVE_INVOICES_RETURNED = `SELECT i.bill_id, i.invoice_id, i.doc_json,
       (SELECT json_group_array(json_object('order_item_id', rl.order_item_id, 'units', rl.units))
          FROM bill_returns r JOIN bill_return_lines rl ON rl.return_id = r.return_id WHERE r.invoice_id = i.invoice_id) AS returned
  FROM invoices i WHERE i.bill_id IN (SELECT value FROM json_each(?)) AND i.series = 'sale' AND i.credited_by IS NULL`;

type LiveInvoiceRow = { bill_id: string; invoice_id: string; doc_json: string; returned: string | null };

/**
 * ⚠️ 05 v1.0.84 QA22-1, 03b v1.0.38 KQ22-1 (supersedes KQ14-1's "the bill returned in full" gate, hostile H-1 / H-2 kept):
 * the lines that every live sale invoice carrying them has returned in full — an items split, the invoice(s) holding the
 * line's units; an equal / amount split, every invoice (each carries the line whole, B15); one invoice, that one — each
 * with Σ its units over those invoices (what the bill sold of it; refundCancelDrafts closes a line only when that covers
 * its live units). `pending` = the units of the return being applied on `current` (its rows are not written yet).
 * Pure over the rows.
 */
export function fullyReturnedLines(rows: readonly LiveInvoiceRow[], current: string | null, pending: ReadonlyMap<string, number>): Array<{ order_item_id: string; units: number }> {
  const sold = new Map<string, number>();
  const open = new Set<string>();
  for (const r of rows) {
    const doc = JSON.parse(r.doc_json) as Pick<InvoiceDoc, 'lines'>;
    const back = new Map<string, number>();
    for (const x of JSON.parse(r.returned ?? '[]') as Array<{ order_item_id: string; units: number }>) back.set(x.order_item_id, (back.get(x.order_item_id) ?? 0) + x.units);
    if (r.invoice_id === current) for (const [id, n] of pending) back.set(id, (back.get(id) ?? 0) + n);
    const on = new Map<string, number>(); // a line's units on this invoice, summed (a doc may list a line twice)
    for (const x of doc.lines) on.set(x.order_item_id, (on.get(x.order_item_id) ?? 0) + x.units);
    for (const [id, units] of on) {
      sold.set(id, (sold.get(id) ?? 0) + units);
      if ((back.get(id) ?? 0) < units) open.add(id);
    }
  }
  return [...sold].filter(([id]) => !open.has(id)).map(([order_item_id, units]) => ({ order_item_id, units }));
}

/** ⚠️ 05 v1.0.84 QA22-1: `fullyReturnedLines` of one bill, with the return being applied counted. 1 statement. */
function returnedLines(db: Database.Database, bill_id: string, current: string, pending: ReadonlyMap<string, number>): Array<{ order_item_id: string; units: number }> {
  return fullyReturnedLines(db.prepare(LIVE_INVOICES_RETURNED).all(JSON.stringify([bill_id])) as LiveInvoiceRow[], current, pending);
}

/** ⚠️ 05 v1.0.84 QA22-1 (the one-off sweep): `fullyReturnedLines` per bill, every bill in 1 statement. */
export function returnedLinesOfBills(db: Database.Database, bill_ids: readonly string[]): Map<string, Array<{ order_item_id: string; units: number }>> {
  const byBill = new Map<string, LiveInvoiceRow[]>();
  for (const r of db.prepare(LIVE_INVOICES_RETURNED).all(JSON.stringify(bill_ids)) as LiveInvoiceRow[]) byBill.set(r.bill_id, [...(byBill.get(r.bill_id) ?? []), r]);
  return new Map([...byBill].map(([bill_id, rows]) => [bill_id, fullyReturnedLines(rows, null, new Map())]));
}

// 05 §3.14, PL-5 seam: module top level, a module-level function, never a closure.
registerBillKindApply('return_items', { apply: applyReturnItems });

export const ReturnFromInvoice = defineCommand({
  commandType: 'ReturnFromInvoice',
  payloadSchema: ReturnFromInvoicePayload,
  sessionKind: 'device',
  permission: 'take-payment',
  hashOmit: ['note'], // H-4, H16-7: the note never reaches payload_hash
  handle: (ctx, p) => returnFromInvoice(ctx, p),
});

// ------------------------------------------------------------------------------------------------ RecordReturnRefund

/** The return with its bill's split and whether it was refunded. 1 statement. */
const RETURN_OF = `
SELECT r.return_id, r.bill_id, r.refunds_json, r.refunded_at, i.split_no, r.credit_invoice_id
FROM bill_returns r JOIN invoices i ON i.invoice_id = r.invoice_id
WHERE r.return_id = ?`;

const MONEY_SHIFT = `SELECT ${MONEY_SHIFT_COLUMNS}`;

type ModeLike = { mode_id: string; payment_class: 'cash' | 'digital'; tax_rate_bp?: number };

const SPLIT_PAYMENTS = `SELECT mode_id, direction, amount_minor, tax_rate_bp FROM bill_payments
  WHERE bill_id = ? AND split_no = ? AND removed_at IS NULL ORDER BY added_at, payment_id`;

function recordReturnRefund(ctx: CommandCtx, p: RefundPayload): { events: EventDraft[]; result: RecordReturnRefundResult } {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
  const db = ctx.tx.db;
  const r = db.prepare(RETURN_OF).get(p.return_id) as { return_id: string; bill_id: string; refunds_json: string; refunded_at: number | null; split_no: number; credit_invoice_id: string } | undefined; // 1
  if (r === undefined) throw new DomainError('RETURN_NOT_FOUND', { return_id: p.return_id });
  // ⚠️ 05 v1.0.50 S8: the credit (Σ the return's refund rows — one cash row now; an older return's per-mode rows add up
  // to the same credit) goes back — ⚠️ 05 v1.0.103 D-10: by the mode the cashier picked
  const credit_minor = (JSON.parse(r.refunds_json) as Array<{ amount_minor: number }>).reduce((a, x) => a + x.amount_minor, 0);
  if (r.refunded_at !== null || credit_minor <= 0) throw new DomainError('RETURN_REFUNDED', { return_id: r.return_id });
  const config = branchConfig();
  const today = ctx.state.business_day?.business_date ?? null;
  if (config === null || today === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { billing } = billingAt(config, today);
  const modes = billing.settings.payment_modes;
  // ⚠️ 05 v1.0.103 D-10: the mode the cashier picked (active), else the branch's cash mode (an older client)
  const picked =
    p.mode_id === undefined
      ? (modes.find((m) => m.kind === 'cash' && m.is_active) ?? modes.find((m) => m.kind === 'cash'))
      : modes.find((m) => m.mode_id === p.mode_id && m.is_active);
  if (picked === undefined) throw new DomainError('PAYMENT_MODE_NOT_FOUND', { mode_id: p.mode_id ?? 'cash' });
  const chosen: ModeLike = picked;
  // AddPayment's rules (DB-2 (5), DB-3): a mode with no tax rate takes no payment; the reference trimmed (upper-cased on
  // a card), required by the mode's `reference_required`, held to its pattern. No duplicate check (R-Q3 is an `in`'s)
  if (p.mode_id !== undefined && chosen.tax_rate_bp === undefined) throw new DomainError('PAYMENT_MODE_TAX_NOT_SET', { mode_id: chosen.mode_id });
  const reference = normalizedReference(picked, p.reference);
  if (picked.reference_required && reference === undefined) throw new DomainError('PAYMENT_REFERENCE_REQUIRED', { mode_id: picked.mode_id });
  deskPaymentFacts(picked, { direction: 'out', reference });
  // DG-6: the caller's own open shift; cash out of a drawer held by another person is refused (D-10: cash-class only)
  const shift = db.prepare(MONEY_SHIFT).get({ device_id: ctx.actor.deviceId, staff_id }) as MoneyShiftColumns; // 1
  const shift_id = moneyShiftOf(ctx, shift, chosen.payment_class === 'cash');
  requireBillScope(ctx, r.bill_id); // 2, C8 last

  const now = ctx.clock.branchNow();
  const events: EventDraft[] = [];
  const payments: RecordReturnRefundResult['payments'] = [];
  // ⚠️ 05 v1.0.41 DB-34 (lead ruling 3): each refund reverses the tax of the payments it refunds — their frozen rates,
  // oldest first (refundRateParts); spread over two rates it is one PaymentAdded per rate. The split's live payments: 1
  const taken = (db.prepare(SPLIT_PAYMENTS).all(r.bill_id, r.split_no) as RefundRatePayment[]).slice();
  {
    const mode = chosen;
    const parts = refundRateParts(taken, mode.mode_id, credit_minor, mode.tax_rate_bp ?? 0);
    for (const part of parts) {
      const payment_id = ctx.ids.next();
      const payload = PaymentAddedPayload.parse({
        payment_id,
        bill_id: r.bill_id,
        split_no: r.split_no,
        mode_id: mode.mode_id,
        payment_class: mode.payment_class,
        direction: 'out',
        amount_minor: part.amount_minor,
        tendered_minor: null,
        change_minor: null,
        has_reference: reference !== undefined,
        taken_by_staff_id: staff_id,
        shift_id,
        return_id: r.return_id,
        tax_rate_bp: part.tax_rate_bp,
      });
      // ⚠️ 05 v1.0.103 D-10: the reference only in the hub-only payment_references (H1-20; + 1, with a reference only)
      if (reference !== undefined) db.prepare('INSERT INTO payment_references (payment_id, reference) VALUES (?, ?)').run(payment_id, reference);
      events.push(draftOf(PaymentAdded, { stream_type: 'bill', stream_id: r.bill_id, payload, occurred_at: now, actor_id: staff_id, device_id: ctx.actor.deviceId }));
      payments.push({ payment_id, mode_id: mode.mode_id, amount_minor: part.amount_minor });
      taken.push({ mode_id: mode.mode_id, direction: 'out', amount_minor: part.amount_minor, tax_rate_bp: part.tax_rate_bp });
    }
  }
  // ⚠️ 05 v1.0.50 QD-7 (R3-7): + the credit note's invoice id, the PrintBillDocument `credit_note` ref_id (additive)
  return { events, result: { return_id: r.return_id, payments, credit_invoice_id: r.credit_invoice_id } };
}

export const RecordReturnRefund = defineCommand({
  commandType: 'RecordReturnRefund',
  payloadSchema: RecordReturnRefundPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  hashOmit: ['reference'], // ⚠️ 05 v1.0.103 D-10 (H-4, H1-20): the refund's reference never reaches payload_hash
  handle: (ctx, p) => recordReturnRefund(ctx, p),
});

// ------------------------------------------------------------------------------------------------ the preview

/**
 * ⚠️ 05 v1.0.48 R2-Q2 (QB-2, R2-7): `GET /queries/return-preview?invoice_id&lines` (`lines` = 'all' or the JSON list
 * `[{ order_item_id, units }]`) → ⚠️ 05 v1.0.50 S8: `{ credit_minor }` only (cash back; no per-mode refunds) from quoteReturn (the same
 * function ReturnFromInvoice and its approval call) with the same refusals. The `take-payment` grant before any read
 * (403); 1 statement.
 */
export const ReturnPreviewQuery = z
  .object({ invoice_id: z.string().min(1), lines: z.string().min(1).max(20_000) })
  .strict()
  .transform((q, rc) => {
    if (q.lines === 'all') return { invoice_id: q.invoice_id, lines: 'all' as const };
    let parsed: unknown;
    try {
      parsed = JSON.parse(q.lines);
    } catch {
      parsed = undefined;
    }
    const r = ReturnFromInvoicePayload.shape.lines.safeParse(parsed);
    if (!r.success) {
      rc.addIssue({ code: 'custom', path: ['lines'], message: "'all' or a JSON list of { order_item_id, units }" });
      return z.NEVER;
    }
    return { invoice_id: q.invoice_id, lines: r.data };
  });

export function registerReturnItems(app: FastifyInstance): void {
  commandRegistry(app).register(ReturnFromInvoice);
  commandRegistry(app).register(RecordReturnRefund);
  queryRegistry(app).register(
    defineQuery({
      resource: 'return-preview',
      sessionKind: 'device',
      session: 'required',
      querySchema: ReturnPreviewQuery,
      handle(ctx: QueryCtx, q) {
        const staff_id = ctx.session?.staff_id ?? null;
        const grant = staff_id === null ? { grant: 'not_granted' as const } : ctx.directory.resolve(staff_id, 'take-payment');
        if (grant.grant !== 'allowed' && grant.grant !== 'requires_approval') throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: grant.grant });
        const { credit_minor, delivery_charge_minor, delivery_charge_elsewhere } = quoteReturn(ctx.db, q.invoice_id, q.lines); // 1
        // ⚠️ 12 v1.6 (owner D-22): the delivery charge that comes back with the last food line (R29 additive; absent = none)
        // ⚠️ 12 v1.6 (owner D-26): + the receipt still carrying the charge when this is the last food line (R29 additive)
        return { data: { credit_minor, ...(delivery_charge_minor === null ? {} : { delivery_charge_minor }), ...(delivery_charge_elsewhere === null ? {} : { delivery_charge_elsewhere }) } };
      },
    }),
  );
}

/** ⚠️ 05 v1.0.47 QA-14 (F44): what comes back, for the request card ("1 × Paye", ≤ 200). ⚠️ 05 v1.0.74 QA16 NIT: grouped
 *  by name in the order first named — "2 × Kulcha", never "1 × Kulcha, 1 × Kulcha" (two order lines of one item) */
export function returnItemText(rows: ReadonlyArray<{ name: string; units: number; sale_unit?: 'piece' | 'g' | 'ml'; quantity?: number | null }>, share: LineShare = null): string {
  // ⚠️ 05 v1.0.94 D7G-1: a weighed line is its own entry with its weight ("1.25 kg Fried Fish"), never summed by name
  const byName = new Map<string, { units: number; sale_unit?: 'piece' | 'g' | 'ml'; quantity?: number | null }>();
  rows.forEach((r, i) => {
    const key = r.sale_unit === 'g' || r.sale_unit === 'ml' ? `${r.name}\u0000${i}` : r.name;
    const had = byName.get(key);
    byName.set(key, had === undefined ? { units: r.units, ...(r.sale_unit === undefined ? {} : { sale_unit: r.sale_unit, quantity: r.quantity ?? null }) } : { ...had, units: had.units + r.units });
  });
  return [...byName]
    .map(([key, x]) => returnLineText(key.split('\u0000')[0]!, x.units, share, x)) // ⚠️ 05 v1.0.91 QA26-9: the one line text
    .join(', ')
    .slice(0, 200);
}
