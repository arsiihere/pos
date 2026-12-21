// ⚠️ 05 v1.0.41 DB-16 (owner 2026-11-29 DESK-BUILD, R9, G-28; 03c v1.0.17 SL-5): a reprint is counted — `n` = 1 + the
// document's earlier print jobs (its `bill_print_jobs` rows, read inside the invoice statement: +0) — and prints the
// inverse `DUPLICATE #n` bar with "Reprinted by {name} - {time}"; the stored job's Doc carries `duplicate: { n,
// by_staff_id, by_name, at }` (the reprint audit: 03c's `document` job list, no event). `reprintCountOf` /
// `REPRINT_COUNT_SQL` give a bill's reprint count for 05 DB-11 `bills-today`.
// 05 §6.22 `PrintBillDocument { doc: 'receipt' | 'credit_note', ref_id, printer_id? }` and §6.23 `RetargetBillPrint
// { job_id, printer_id }` (task 27), §3.16, B18, B19, B21, R-55, row P-5. A reprint is a print, not a money event: no
// event (§6.22: the audit of reprints is 03c's `document` job list), one 03c job + its `bill_print_jobs` row.
// The invoice is the one the hub holds: its own event (the fiscal outbox row's `ord`), never today's settings for the
// invoice's facts (H9-6); the Doc's fiscal state is the outbox row's, with the number and QR payload that
// `FiscalNumberAssigned` folded into `invoices` (4b; R-55: the builder leaves out a QR the printer cannot encode).
// B19 / Q-2 / Q-3: no full buyer ID ever enters this file. The receipt carries 4b's fill block (the mask only), which
// 03c's worker fills at send through 05's filler (close-split.ts `buyerIdFiller`) from `invoice_buyers` by the
// invoice id — so only that customer's receipt is filled; the credit note prints the original's last 4 (Q-3). SQLite
// hands back the last 4 only (`substr`), and the caller cuts it again with `slice(-4)` (4b's DocBuyerMask contract).
import {
  buildCreditNoteDoc,
  buildReceiptDoc,
  DomainError,
  type Doc,
  type DocBuyerMask,
  type DocContext,
  type DocFiscalState,
} from '@pos/domain';
import type { InvoiceCreditedPayload, InvoiceIssuedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { hubTime } from '../../lib/hub-time.js';
import { receiptLabels } from '../print/ready-times.js';
import { lineFreeSql, lineOptionsSql, lineWeightsSql, parseFreeLines, parseLineOptions, parseLineWeights } from '../print/line-options.js';
import type Database from 'better-sqlite3';
import type { EngineState } from '@pos/engine';
import { billPrinterFor, printDocument } from '../../print/api.js';
import { retargetDocumentJob } from '../../print/document-jobs.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { billAccess, ORDERS_OF_BILL, ordersOfBillParams } from '../queries/bill.js';
import { deliveryChargeItemId } from '../delivery-locks.js';
import { docPayment, receiptChange } from './close-split.js';
import { creditCause } from '../print/folds.js';
import { openBillOf } from './ensure-bill.js';
import { activePrinter } from './print-check-bill.js';

export const PrintBillDocumentPayload = z
  // ⚠️ 05 v1.0.54 QA5-50 (R5-50): `once` = print only a document that never printed (the give-back's credit note: the
  // hub printed it when the credit was issued, so the give-back prints nothing — DUPLICATE is a real reprint only)
  .object({ doc: z.enum(['receipt', 'credit_note']), ref_id: z.string().min(1), printer_id: z.string().min(1).optional(), once: z.literal(true).optional() })
  .strict();

export const RetargetBillPrintPayload = z.object({ job_id: z.string().min(1), printer_id: z.string().min(1) }).strict();

/** §6.22 Result (as `PrintCheckBill`'s print fields): no printer routed → `printed: false` and nulls (R8). */
export interface PrintBillDocumentResult {
  printed: boolean;
  job_id: string | null;
  printer_name: string | null;
  /** ⚠️ 05 v1.0.54 QA5-50: `once` and the document printed before — nothing printed */
  already_printed?: true;
}

type Log = Pick<FastifyInstance['log'], 'info'>;

// The invoice of `ref_id` in the asked series, as the hub holds it: its own event (the outbox row's `ord`, by the
// events (branch_id, seq) index), the outbox state and the folded fiscal number / QR; for a credit its original's ref;
// the buyer's type and last 4 from `invoice_buyers` (a credit: its original's row, Q-3). 1 statement.
const INVOICE = `
SELECT i.invoice_id, i.bill_id, i.series, f.state AS fiscal_state, f.ord, i.fiscal_number, i.qr_payload, e.event_type, e.payload,
       b.id_type AS buyer_type, substr(b.id_value, -4) AS buyer_last4,
       (SELECT COUNT(*) FROM bill_print_jobs j WHERE j.ref_id = i.invoice_id AND j.doc_kind = @doc_kind) AS earlier_prints,
       -- ⚠️ 05 v1.0.54 QA5-56 (R5-56): the credit notes issued against a sale invoice (a reprint names them)
       (SELECT json_group_array(json_object('ref', c.invoice_ref, 'amount_minor', c.total_minor)) FROM invoices c
         WHERE c.ref_invoice_id = i.invoice_id AND c.series = 'credit') AS credits_json,
       -- ⚠️ 05 v1.0.69 DQ2-1: each invoice line's plain options, from its order line (the event carries none)
       ${lineOptionsSql('e.payload')} AS line_options_json,
       ${lineFreeSql('e.payload')} AS free_lines_json,
       ${lineWeightsSql('e.payload')} AS line_weights_json, -- ⚠️ 05 v1.0.94 D7G-1
       -- ⚠️ 05 v1.0.79 QA18-24: one part of a split bill (its service charge is a share)
       (SELECT COUNT(*) FROM bill_splits s WHERE s.bill_id = i.bill_id) > 1 AS split_part,
       -- ⚠️ 05 v1.0.71 QA13-20: a credit note's return — who asked for it and who paid its cash out (the give-back's row)
       (SELECT r.requester_staff_id FROM bill_returns r WHERE r.credit_invoice_id = i.invoice_id) AS returned_by,
       (SELECT p.taken_by_staff_id FROM bill_returns r JOIN bill_payments p ON p.return_id = r.return_id AND p.direction = 'out' AND p.removed_at IS NULL
         WHERE r.credit_invoice_id = i.invoice_id ORDER BY p.added_at LIMIT 1) AS paid_out_by,
       -- ⚠️ 05 v1.0.103 D-10b: the give-back's mode (the paper names it, never its reference)
       (SELECT p.mode_id FROM bill_returns r JOIN bill_payments p ON p.return_id = r.return_id AND p.direction = 'out' AND p.removed_at IS NULL
         WHERE r.credit_invoice_id = i.invoice_id ORDER BY p.added_at LIMIT 1) AS paid_out_mode_id
FROM invoices i
LEFT JOIN fiscal_outbox f ON f.invoice_id = i.invoice_id
LEFT JOIN events e ON e.branch_id = @branch_id AND e.seq = f.ord
LEFT JOIN invoice_buyers b ON b.invoice_id = COALESCE(i.ref_invoice_id, i.invoice_id)
WHERE i.invoice_id = @invoice_id AND i.series = @series`;
interface InvoiceRow {
  invoice_id: string;
  bill_id: string;
  series: 'sale' | 'credit';
  fiscal_state: string | null;
  ord: number | null;
  fiscal_number: string | null;
  qr_payload: string | null;
  event_type: string | null;
  payload: string | null;
  buyer_type: string | null;
  buyer_last4: string | null;
  /** DB-16: the document's print jobs before this one */
  earlier_prints: number;
  /** ⚠️ 05 v1.0.54 QA5-56 */
  credits_json: string;
  line_options_json: string | null; // ⚠️ 05 v1.0.69 DQ2-1
  line_weights_json: string | null; // ⚠️ 05 v1.0.94 D7G-1
  free_lines_json: string | null; // ⚠️ 03c v1.0.35 PQ24-16
  split_part: 0 | 1; // ⚠️ 05 v1.0.79 QA18-24
  /** ⚠️ 05 v1.0.71 QA13-20: a credit's return requester and the give-back's payer (null: not paid out yet) */
  returned_by: string | null;
  paid_out_by: string | null;
  /** ⚠️ 05 v1.0.103 D-10b: the give-back's mode (null: not paid out yet) */
  paid_out_mode_id: string | null;
}

// The receipt's payments: the invoice's `payment_ids` joined by id, in the invoice's order, regardless of `removed_at`
// (G-6: a reopen clears `bill_payments.invoice_id`). ⚠️ 05 v1.0.31 (R-92): with `since_reopen` — the payment's
// `PaymentAdded` comes after the bill's latest `BillReopened` before the invoice's own `InvoiceIssued` (`@ord`, the
// outbox row's seq; every one on a never-reopened bill) — so the Reprint's Change is the figure the close printed
// (close-split.ts `changeSinceReopen`), from stored events only. 1 statement whatever their number (`events_stream`).
const PAYMENTS = `
WITH r AS (SELECT COALESCE(MAX(seq), 0) AS seq FROM events
           WHERE stream_type = 'bill' AND stream_id = @bill_id AND event_type = 'BillReopened' AND seq < @ord),
     a AS (SELECT json_extract(e.payload, '$.payment_id') AS payment_id FROM events e, r
           WHERE e.stream_type = 'bill' AND e.stream_id = @bill_id AND e.event_type = 'PaymentAdded' AND e.seq > r.seq AND e.seq < @ord)
SELECT p.mode_id, p.payment_class, p.direction, p.amount_minor, p.tendered_minor, r.reference,
       p.payment_id IN (SELECT payment_id FROM a) AS since_reopen
FROM json_each(@payment_ids) j
JOIN bill_payments p ON p.payment_id = j.value
LEFT JOIN payment_references r ON r.payment_id = p.payment_id ORDER BY j.key`;
interface PaymentRow {
  mode_id: string;
  payment_class: 'cash' | 'digital';
  direction: 'in' | 'out';
  amount_minor: number;
  tendered_minor: number | null;
  reference: string | null;
  since_reopen: 0 | 1;
}

/** 4b: the outbox row's state as the Doc takes it; `acked` carries the folded number and QR payload. Also the credit-note fold's. */
export function docFiscalState(row: Pick<InvoiceRow, 'invoice_id' | 'fiscal_state' | 'fiscal_number' | 'qr_payload'>): DocFiscalState {
  switch (row.fiscal_state) {
    case 'not_required':
    case 'pending':
    case 'rejected':
      return { state: row.fiscal_state };
    case 'acked':
      if (row.fiscal_number === null) throw new Error(`PrintBillDocument: acked invoice ${row.invoice_id} has no fiscal number`);
      return { state: 'acked', fiscal_number: row.fiscal_number, qr_payload: row.qr_payload };
    default:
      throw new Error(`PrintBillDocument: invoice ${row.invoice_id} has no fiscal outbox row state (${String(row.fiscal_state)})`);
  }
}

const SERIES = { receipt: 'sale', credit_note: 'credit' } as const;
const DOC_KIND = { receipt: 'receipt', credit_note: 'credit' } as const;

/**
 * §6.22. Permission `take-payment` (registry, resolved before the handler: the grant first; a non-approvable command,
 * so `requires_approval` is refused by 00). Then: the invoice of that series (`404 INVOICE_NOT_FOUND`; 1) → its bill
 * (1) and orders (1) — the receipt's labels and the scope → the receipt's payments (1) → printer: payload `printer_id`
 * (active, else `404 PRINTER_NOT_FOUND`; 1) else the device's bill route → default (`billPrinterFor`, 1) and its row
 * (1) → scope covering the bill (C8, last; 0) → `printDocument` (2) + `bill_print_jobs` (1). No printer routed → the
 * reprint is skipped, logged with ids, `printed: false` (R8). Statements ≤ 9 (a routed receipt), fixed whatever the
 * number of lines or payments.
 */
function printBillDocumentCommand(log: Log) {
  return defineCommand({
    commandType: 'PrintBillDocument',
    payloadSchema: PrintBillDocumentPayload,
    sessionKind: 'device',
    permission: 'take-payment',
    handle(ctx, p): { events: []; result: PrintBillDocumentResult } {
      const db = ctx.tx.db;
      const branch_id = ctx.config.provisioned?.branch_id ?? null;
      const row = db.prepare(INVOICE).get({ invoice_id: p.ref_id, series: SERIES[p.doc], branch_id, doc_kind: DOC_KIND[p.doc] }) as InvoiceRow | undefined; // 1
      if (row === undefined) throw new DomainError('INVOICE_NOT_FOUND', { invoice_id: p.ref_id });
      const wanted = row.series === 'sale' ? 'InvoiceIssued' : 'InvoiceCredited';
      if (row.event_type !== wanted || row.payload === null) throw new Error(`PrintBillDocument: invoice ${row.invoice_id} has no ${wanted} event at its outbox ord`);
      const config = branchConfig();
      if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');

      const { head } = openBillOf(db, { bill_id: row.bill_id }, ctx.state.business_day?.business_date ?? null); // 2
      const orders = db.prepare(ORDERS_OF_BILL).all(ordersOfBillParams(head)) as Array<{
        order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery'; // ⚠️ 05 v1.0.99 BL-6
        placed_by: string;
        token: number | null;
        car_number: string | null;
        ready_at_ms: number | null; // ⚠️ 05 v1.0.56 L1
      }>; // 3
      const invoice = JSON.parse(row.payload) as InvoiceIssuedPayload | InvoiceCreditedPayload;
      const payments =
        invoice.series === 'sale'
          ? (db.prepare(PAYMENTS).all({ payment_ids: JSON.stringify(invoice.payment_ids), bill_id: row.bill_id, ord: row.ord }) as PaymentRow[])
          : []; // 4 (receipt)

      let printer: ReturnType<typeof activePrinter>;
      if (p.printer_id !== undefined) {
        printer = activePrinter(db, p.printer_id); // 5
        if (printer === null) throw new DomainError('PRINTER_NOT_FOUND', { printer_id: p.printer_id });
      } else {
        const routed = billPrinterFor(db, { device_id: ctx.actor.deviceId }); // 5
        printer = routed === null ? null : activePrinter(db, routed); // 6
      }
      // C8: the scope of the take-payment grant over the invoice's bill, last (the grant itself was resolved by 00)
      billAccess(ctx.directory, config, ctx.actor.staffId, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);

      // ⚠️ 05 v1.0.54 QA5-50 (R5-50): printed once already → nothing (never a DUPLICATE the person did not ask for)
      // ⚠️ 05 v1.0.73 QA15-19 (MAJOR; supersedes v1.0.72 QA14-9's paid-out slip, which printed a second original): a
      // return's credit note prints once, at its give-back (the billing_prints fold, final wording), so the desk's `once`
      // after it prints nothing; never printed (no printer then) → `once` prints it. A second copy is only a Reprint,
      // marked DUPLICATE #n.
      if (p.once === true && row.earlier_prints > 0) return { events: [], result: { printed: false, job_id: null, printer_name: null, already_printed: true } };
      const ids = { bill_id: row.bill_id, invoice_id: row.invoice_id, doc: p.doc, command_type: 'PrintBillDocument' };
      if (printer === null) {
        log.info(ids, 'reprint skipped: no bill printer routed');
        return { events: [], result: { printed: false, job_id: null, printer_name: null } };
      }

      const billing = hubBilling(config);
      const types = (billing.jurisdiction.rules ?? []).flatMap((r) => r.buyer_id.accepted_types);
      const buyer: DocBuyerMask | null =
        row.buyer_type === null || row.buyer_last4 === null
          ? null
          : { type_label: types.find((t) => t.type === row.buyer_type)?.label ?? row.buyer_type, last4: row.buyer_last4.slice(-4) };
      const docCtx: DocContext = {
        width_cols: printer.paper_width_mm === 58 ? 32 : 48,
        currency_exponent: billing.jurisdiction.currency_exponent,
        utc_offset_ms: hubTime(ctx.clock).utc_offset_ms,
        branch_name: ctx.config.provisioned?.branch_name ?? '',
        template: billing.settings.receipt,
      };
      const fiscal = docFiscalState(row);
      const cashier_name = ctx.directory.get(invoice.closed_by)?.display_name ?? null;
      // DB-16: a document printed before is a duplicate — n = 1 + its earlier print jobs; who and when (the reprinter)
      const at = ctx.clock.branchNow();
      const by_name = (ctx.actor.staffId === null ? null : ctx.directory.get(ctx.actor.staffId)?.display_name) ?? 'staff';
      // ⚠️ 05 v1.0.48 QB-17 (R2-36): n = the earlier prints of this document (the original is print 0): the first reprint
      // is DUPLICATE #1 — the same counter as the desk's "Print again (DUPLICATE #n)" (bills-today `reprint_count` + 1)
      const duplicate = row.earlier_prints > 0 ? { n: row.earlier_prints, by_name, at } : null;
      let doc: Doc;
      if (invoice.series === 'sale') {
        const modeName = new Map(billing.settings.payment_modes.map((m) => [m.mode_id, m.name]));
        const modeKind = new Map(billing.settings.payment_modes.map((m) => [m.mode_id, m.kind as string])); // ⚠️ 05 v1.0.48 QB-19
        doc = buildReceiptDoc(
          {
            invoice,
            // ⚠️ 05 v1.0.61 QA8-22 (R8-22): the reprint prints what the close printed — carried payments as "Already paid",
            // the change of this close's cash only (supersedes 05 v1.0.57 P5 / R6-18)
            payments: payments.map((x) => docPayment({ ...x, carried: x.since_reopen === 0 }, modeName, modeKind)),
            change_minor: receiptChange(payments.filter((x) => x.since_reopen === 1)),
            cashier_name,
            // SL-4: the type line, the waiter, the token block (the state at the reprint)
            ...receiptLabels({ head, config, orders, state: ctx.state as EngineState, invoice, utc_offset_ms: docCtx.utc_offset_ms, now: ctx.clock.branchNow() }, (id) => ctx.directory.get(id)?.display_name ?? null),
            fiscal,
            buyer, // the fill block's mask; the worker fills the full ID at send for this invoice only (row P-5)
            duplicate,
            credits: JSON.parse(row.credits_json) as Array<{ ref: string; amount_minor: number }>, // ⚠️ 05 v1.0.54 QA5-56
            line_options: parseLineOptions(row.line_options_json), // ⚠️ 05 v1.0.69 DQ2-1: the same options as the original
            line_weights: parseLineWeights(row.line_weights_json), // ⚠️ 05 v1.0.94 D7G-1
            free_lines: parseFreeLines(row.free_lines_json), // ⚠️ 03c v1.0.35 PQ24-16: the same "Free" as the original
            split_part: row.split_part === 1, // ⚠️ 05 v1.0.79 QA18-24
            charge_item_id: deliveryChargeItemId(), // ⚠️ 05 v1.0.103 D-15: the delivery charge's own totals row (memory)
          },
          docCtx,
        );
      } else {
        // ⚠️ 05 v1.0.71 QA13-20: once paid out, the credit note names who returned and who paid the cash out
        const nameOf = (id: string | null) => (id === null ? null : (ctx.directory.get(id)?.display_name ?? null));
        // ⚠️ 05 v1.0.103 D-10b: and how it went back ("Refunded - Card"), the mode named from the settings (memory)
        const mode_name = row.paid_out_mode_id === null ? undefined : (billing.settings.payment_modes.find((m) => m.mode_id === row.paid_out_mode_id)?.name ?? row.paid_out_mode_id);
        const give_back = row.paid_out_by === null ? undefined : { returned_by: nameOf(row.returned_by), paid_out_by: nameOf(row.paid_out_by), ...(mode_name === undefined ? {} : { mode_name }) };
        doc = buildCreditNoteDoc({ invoice, buyer_id: buyer, fiscal, duplicate, cashier_name, cause: creditCause(invoice), line_options: parseLineOptions(row.line_options_json), line_weights: parseLineWeights(row.line_weights_json), split_part: row.split_part === 1, ...(give_back === undefined ? {} : { give_back }) }, docCtx); // Q-3: the last 4 ⚠️ 05 v1.0.57 P5; ⚠️ 05 v1.0.69 DQ2-1
      }
      if (duplicate !== null) doc = { ...doc, duplicate: { ...duplicate, by_staff_id: ctx.actor.staffId } };

      const { job_id } = printDocument(ctx.tx, printer.printer_id, doc, { kind_label: p.doc === 'receipt' ? 'Receipt' : 'Credit note' }); // +2
      db.prepare(`INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, ?, ?, ?, ?)`).run(job_id, row.bill_id, DOC_KIND[p.doc], row.invoice_id, ctx.clock.branchNow()); // +1
      return { events: [], result: { printed: true, job_id, printer_name: printer.name } };
    },
  });
}

/**
 * §6.23, B18. Permission `take-order` (registry; `allowed` only — a non-approvable command). The job is a bill
 * document (`bill_print_jobs` row, else `404 PRINT_JOB_NOT_FOUND`; 1) → 03c `retargetDocumentJob` (1; +1 naming a
 * refusal: `409 PRINT_JOB_NOT_PENDING` printed / being sent / cancelled, `404 PRINTER_NOT_FOUND` unknown or archived).
 * Printers are branch-wide and the job names no table to scope (§6.23 lists no scope check). No event. Statements ≤ 3.
 * Result: the job's new status.
 */
export const retargetBillPrintCommand = defineCommand({
  commandType: 'RetargetBillPrint',
  payloadSchema: RetargetBillPrintPayload,
  sessionKind: 'device',
  permission: 'take-order',
  handle(ctx, p) {
    const known = ctx.tx.db.prepare('SELECT 1 FROM bill_print_jobs WHERE job_id = ?').get(p.job_id); // 1
    if (known === undefined) throw new DomainError('PRINT_JOB_NOT_FOUND', { job_id: p.job_id });
    return { events: [], result: retargetDocumentJob(ctx.tx, p.job_id, p.printer_id) }; // 1 (+1 on a refusal)
  },
});

/**
 * ⚠️ 05 v1.0.41 DB-16, DB-11: a bill's reprint count — its RECEIPT print jobs beyond the first of each receipt (the
 * desk's "Print again (DUPLICATE #n)" is about the receipt). ⚠️ 05 v1.0.52 QA4-13 (R4-13): a credit note's prints never
 * count (a give-back prints its credit note — the receipt went to "DUPLICATE #2" with no reprint). A scalar SQL
 * expression over a row with a `bill_id` column aliased `b` (embed it: 0 extra statements).
 */
export const REPRINT_COUNT_SQL = `(SELECT COUNT(*) - COUNT(DISTINCT j.ref_id) FROM bill_print_jobs j
   WHERE j.bill_id = b.bill_id AND j.doc_kind = 'receipt')`;

/** DB-16: `REPRINT_COUNT_SQL` for a list of bills, 1 statement whatever their number; a bill with none → 0. */
export function reprintCountOf(db: Database.Database, bill_ids: readonly string[]): Map<string, number> {
  const rows = db
    .prepare(`SELECT b.bill_id, ${REPRINT_COUNT_SQL} AS n FROM (SELECT DISTINCT value AS bill_id FROM json_each(?)) b`)
    .all(JSON.stringify(bill_ids)) as Array<{ bill_id: string; n: number }>;
  return new Map(rows.map((r) => [r.bill_id, r.n]));
}

export function registerPrintDocs(app: FastifyInstance): void {
  commandRegistry(app).register(printBillDocumentCommand(app.log));
  commandRegistry(app).register(retargetBillPrintCommand);
}
