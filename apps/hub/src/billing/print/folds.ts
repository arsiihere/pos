// 05 §6.4, §3.16, B17 (task 11): the live-only print folds of billing (§6.30 "live-only print folds"), 03c's job-fold
// pattern (print/tickets-projection.ts): projection `billing_prints`, forward-only (no `reset`), registered after
// `billing` and `shifts`, so it reads the bills / seating rows the earlier folds of the same event wrote. Its jobs are
// written only when mode === 'live', never in 'catchup' (D1: a replay or a rebuild never prints history). Total (R8):
// the print part runs in its own savepoint; a failure rolls back only the print, is logged with ids and never throws.
//
// ⚠️ 05 v1.0.59 QA7-4 (R7-4, R6-15, lead: simplified): 02a `BillRequested` (Ask for bill, tablet or desk) prints NOTHING
// — the old check-bill fold is deleted; only a Check bill tap (PrintCheckBill) prints.
//
// 05 §6.25, §3.16 (task 26b): `ZReportIssued { business_date, z_no, report }` → the Z at `billPrinterFor({ report:
// true })` (the `report` route, else `default`), rendered by 4a's `buildReportDoc` with the staff names of the report's
// ids read from `staff_names` at print (H16-5: the event holds ids only), dates in hub time at the event's
// `recorded_at`, amounts in the report's own currency. Its `bill_print_jobs` row (`doc_kind 'report'`, `bill_id`
// NULL, `ref_id` = the business date) is claimed first under the job id `<event_id>:z`, so the same event applied
// again prints nothing. Live only: a replay, refold or rebuild ('catchup') never prints a Z again.
//
// 05 §3.16, §6.13, B19 / Q-3 (E2E E-4): `InvoiceCredited` → the credit note, on the direct `ReopenBill` and the
// `reopen_bill` approve alike (the command never prints it, so it prints once). Printer: the event's device route
// (the envelope `device_id`: on an approval the answerer's, 01d `apply` drafts carry the answering command's actor)
// → default. Built by 4b's `buildCreditNoteDoc` from the event's own payload (the original's amounts and snapshot,
// H9-6), the credit's outbox state, and the buyer's type and last 4 of the original's `invoice_buyers` row (SQLite
// hands back `substr(…, -4)` only; no full ID enters this file). Its `bill_print_jobs` row (`doc_kind 'credit'`,
// `ref_id` = the credit invoice) is claimed first under `<event_id>:credit`. Live only, as the Z.
import { buildCreditNoteDoc, buildReportDoc, currencyExponent, dayReportNo, DomainError, type DocBuyerMask } from '@pos/domain';
import type { InvoiceCreditedPayload, PaymentAddedPayload, PosEvent, ZReportIssuedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { HubConfig } from '../../config/schema.js';
import type { WriterTx } from '../../engine-host/writer.js';
import type { Projection, ProjectionRegistry } from '../../projections/registry.js';
import { billPrinterFor, printDocument } from '../../print/api.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubTime } from '../../lib/hub-time.js';
import { hubBilling } from '../defaults.js';
import { activePrinter } from '../commands/print-check-bill.js';
import { docFiscalState } from '../commands/print-docs.js';
import { lineOptionsSql, lineWeightsSql, parseLineOptions, parseLineWeights } from './line-options.js';
import { reportStaffIds, staffNamesOf } from '../queries/reports.js';

export const BILL_PRINT_EVENT_TYPES = ['ZReportIssued', 'InvoiceCredited', 'PaymentAdded'] as const;

/** One skipped print (ids and a short reason only). */
export interface BillPrintSkip {
  event_id: string;
  event_type: string;
  seating_id: string | null;
  reason: string;
}

interface Slot {
  log: ((line: BillPrintSkip) => void) | null;
  pending: BillPrintSkip[];
  config: HubConfig | null;
}

// As kitchen_tickets: boot replays projections before the server exists, so the log and the hub config bind later.
const slots = new WeakMap<ProjectionRegistry, Slot>();

/** Binds the hub log (`billing.print_skipped`) and the hub config (the branch name on the slip); flushes earlier lines. */
export function bindBillPrints(projections: ProjectionRegistry, o: { log: (line: BillPrintSkip) => void; config: HubConfig }): void {
  const slot = slots.get(projections);
  if (slot === undefined) return;
  slot.log = o.log;
  slot.config = o.config;
  for (const line of slot.pending.splice(0)) o.log(line);
}

class Skip extends Error {}

export function billPrintsProjection(projections: ProjectionRegistry): Projection {
  const slot: Slot = { log: null, pending: [], config: null };
  slots.set(projections, slot);
  const emit = (line: BillPrintSkip): void => {
    if (slot.log === null) slot.pending.push(line);
    else slot.log(line);
  };
  return {
    name: 'billing_prints',
    eventTypes: [...BILL_PRINT_EVENT_TYPES],
    apply(tx, event, mode) {
      if (mode !== 'live') return;
      try {
        if (event.event_type === 'ZReportIssued') tx.transaction(() => printZReport(tx, event))();
        else if (event.event_type === 'InvoiceCredited') tx.transaction(() => printCreditNote(tx, event, slot.config))();
        else if (event.event_type === 'PaymentAdded') tx.transaction(() => printGiveBackNote(tx, event, slot.config))();
      } catch (error) {
        emit({ event_id: event.event_id, event_type: event.event_type, seating_id: null, reason: error instanceof Skip ? error.message : error instanceof DomainError ? error.code : 'fold_error' });
      }
    },
  };
}

const Z_JOB = `INSERT OR IGNORE INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, NULL, 'report', ?, ?)`;

/**
 * §6.25, §3.16: billPrinterFor (1) + the printer row (1) → claim the `bill_print_jobs` row (1) → the report's staff
 * names (1) → printDocument (2). 6 statements, whatever the report's size. No printer → Skip (logged, ids only).
 */
function printZReport(db: Database.Database, event: PosEvent): void {
  const p = event.payload as Partial<ZReportIssuedPayload>;
  const report = p.report;
  if (report === undefined || typeof p.business_date !== 'string') throw new Skip('bad_payload');
  const routed = billPrinterFor(db, { report: true });
  const printer = routed === null ? null : activePrinter(db, routed);
  if (printer === null) throw new Skip('no_printer');
  const job_id = `${event.event_id}:z`;
  if (db.prepare(Z_JOB).run(job_id, p.business_date, event.recorded_at).changes === 0) return; // already printed
  const doc = buildReportDoc(report, staffNamesOf(db, reportStaffIds(report)), {
    width_cols: printer.paper_width_mm === 58 ? 32 : 48,
    currency_exponent: currencyExponent(report.currency_code),
    utc_offset_ms: hubTime({ branchNow: () => event.recorded_at }).utc_offset_ms,
  });
  const { job_id: printed } = printDocument(foldTx(db, event, job_id), printer.printer_id, doc, { kind_label: `Day report ${dayReportNo(report.z_no ?? 0)}` }); // ⚠️ 05 v1.0.50 R3-Q5: no "Z"; ⚠️ v1.0.54 R5-53: the DR number
  if (printed !== job_id) throw new Error('Z report: the print job id is not the claimed one');
}

const CREDIT_JOB = `INSERT OR IGNORE INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, ?, 'credit', ?, ?)`;

// The credit's outbox state and folded number / QR (the billing fold wrote both earlier in this event), the buyer's
// type and last 4 of its original's `invoice_buyers` row (Q-3: no copy for a credit), the closer's name. 1 statement.
const CREDIT = `
SELECT i.invoice_id, f.state AS fiscal_state, i.fiscal_number, i.qr_payload,
       b.id_type AS buyer_type, substr(b.id_value, -4) AS buyer_last4, n.display_name AS cashier_name,
       -- ⚠️ 05 v1.0.69 DQ2-1: the options of the credited lines (@lines: the event's lines, as JSON)
       ${lineOptionsSql('@lines')} AS line_options_json,
       ${lineWeightsSql('@lines')} AS line_weights_json, -- ⚠️ 05 v1.0.94 D7G-1
       -- ⚠️ 05 v1.0.79 QA18-24: one part of a split bill (its service charge is a share)
       (SELECT COUNT(*) FROM bill_splits s WHERE s.bill_id = i.bill_id) > 1 AS split_part
FROM invoices i
LEFT JOIN fiscal_outbox f ON f.invoice_id = i.invoice_id
LEFT JOIN invoice_buyers b ON b.invoice_id = i.ref_invoice_id
LEFT JOIN staff_names n ON n.staff_id = i.closed_by
WHERE i.invoice_id = @id AND i.series = 'credit'`;
interface CreditRow {
  invoice_id: string;
  fiscal_state: string | null;
  fiscal_number: string | null;
  qr_payload: string | null;
  buyer_type: string | null;
  buyer_last4: string | null;
  cashier_name: string | null;
  line_options_json: string | null; // ⚠️ 05 v1.0.69 DQ2-1
  line_weights_json: string | null; // ⚠️ 05 v1.0.94 D7G-1
  split_part: 0 | 1; // ⚠️ 05 v1.0.79 QA18-24
}

/** §3.16, §6.13: `InvoiceCredited` → the credit note (a reopen's), by {@link printCreditDoc}. */
function printCreditNote(db: Database.Database, event: PosEvent, hub: HubConfig | null): void {
  const p = event.payload as Partial<InvoiceCreditedPayload>;
  if (typeof p.invoice_id !== 'string' || typeof p.bill_id !== 'string' || p.series !== 'credit') throw new Skip('bad_payload');
  const invoice = p as InvoiceCreditedPayload;
  // ⚠️ 05 v1.0.73 QA15-19 (MAJOR): one return = ONE credit note. A return's cash goes back later (RecordReturnRefund, S8)
  // and its paper names who paid it out, so it prints at the give-back (printGiveBackNote), once, final; printing it here
  // too made two originals 8 s apart. A reopen's credit (no money moves, no give-back) still prints here.
  if (creditCause(invoice) === 'return' && invoice.total_minor > 0) return;
  printCreditDoc(db, invoice, { job_id: `${event.event_id}:credit`, event, hub });
}

// ⚠️ 05 v1.0.73 QA15-19: the give-back's credit: the return's credit invoice, its own `InvoiceCredited` payload (by its
// outbox row's ord) and the names of who asked for the return and who paid it out (this give-back). 1 statement.
const GIVE_BACK = `
SELECT e.payload, rn.display_name AS returned_by, pn.display_name AS paid_out_by
FROM bill_returns r
JOIN fiscal_outbox f ON f.invoice_id = r.credit_invoice_id
JOIN events e ON e.branch_id = ? AND e.seq = f.ord AND e.event_type = 'InvoiceCredited'
LEFT JOIN staff_names rn ON rn.staff_id = r.requester_staff_id
LEFT JOIN staff_names pn ON pn.staff_id = ?
WHERE r.return_id = ?`;

/**
 * ⚠️ 05 v1.0.73 QA15-19 (§3.16): a return's give-back (`PaymentAdded { direction: 'out', return_id }`) prints its credit
 * note, once per return (the job id `<return_id>:credit` is claimed first: a give-back in two tax-rate parts prints one),
 * at the giving counter's route → default, with the final wording ("Return by …, paid out by …"). Any later copy is a
 * Reprint (PrintBillDocument: DUPLICATE #n; the desk's `once` after the give-back prints nothing more). Live only.
 */
function printGiveBackNote(db: Database.Database, event: PosEvent, hub: HubConfig | null): void {
  const p = event.payload as Partial<PaymentAddedPayload>;
  if (p.direction !== 'out' || typeof p.return_id !== 'string') return;
  const row = db.prepare(GIVE_BACK).get(event.branch_id, p.taken_by_staff_id ?? null, p.return_id) as { payload: string; returned_by: string | null; paid_out_by: string | null } | undefined;
  if (row === undefined) throw new Skip('invoice_missing');
  const invoice = JSON.parse(row.payload) as InvoiceCreditedPayload;
  // ⚠️ 05 v1.0.103 D-10b: how it went back — the out's own mode, named from the settings (memory, 0 statements)
  const config = branchConfig();
  const mode_name = config === null || typeof p.mode_id !== 'string' ? undefined : (hubBilling(config).settings.payment_modes.find((m) => m.mode_id === p.mode_id)?.name ?? p.mode_id);
  printCreditDoc(db, invoice, { job_id: `${p.return_id}:credit`, event, hub, give_back: { returned_by: row.returned_by, paid_out_by: row.paid_out_by, ...(mode_name === undefined ? {} : { mode_name }) } });
}

/**
 * §3.16, §6.13: billPrinterFor (the event's device → default, 1) + the printer row (1) → claim the `bill_print_jobs`
 * row (1) → the credit row (1) → printDocument (2). 6 statements, whatever the number of lines. No printer → Skip
 * (logged, ids only).
 */
function printCreditDoc(
  db: Database.Database,
  invoice: InvoiceCreditedPayload,
  o: { job_id: string; event: PosEvent; hub: HubConfig | null; give_back?: { returned_by: string | null; paid_out_by: string | null; mode_name?: string } },
): void {
  const { event, job_id } = o;
  const config = branchConfig();
  if (config === null) throw new Skip('no_config');
  const routed = billPrinterFor(db, { device_id: event.device_id });
  const printer = routed === null ? null : activePrinter(db, routed);
  if (printer === null) throw new Skip('no_printer');
  if (db.prepare(CREDIT_JOB).run(job_id, invoice.bill_id, invoice.invoice_id, event.recorded_at).changes === 0) return; // already printed
  const row = db.prepare(CREDIT).get({ lines: JSON.stringify({ lines: invoice.lines }), id: invoice.invoice_id }) as CreditRow | undefined;
  if (row === undefined) throw new Skip('invoice_missing');
  const billing = hubBilling(config);
  const types = (billing.jurisdiction.rules ?? []).flatMap((r) => r.buyer_id.accepted_types);
  const buyer: DocBuyerMask | null =
    row.buyer_type === null || row.buyer_last4 === null
      ? null
      : { type_label: types.find((t) => t.type === row.buyer_type)?.label ?? row.buyer_type, last4: row.buyer_last4.slice(-4) };
  const doc = buildCreditNoteDoc(
    { invoice, buyer_id: buyer, fiscal: docFiscalState(row), duplicate: null, cashier_name: row.cashier_name, cause: creditCause(invoice), line_options: parseLineOptions(row.line_options_json), line_weights: parseLineWeights(row.line_weights_json), split_part: row.split_part === 1, ...(o.give_back === undefined ? {} : { give_back: o.give_back }) }, // Q-3: the last 4; ⚠️ 05 v1.0.69 DQ2-1; ⚠️ 05 v1.0.73 QA15-19
    {
      width_cols: printer.paper_width_mm === 58 ? 32 : 48,
      currency_exponent: currencyExponent(invoice.currency_code),
      utc_offset_ms: hubTime({ branchNow: () => event.recorded_at }).utc_offset_ms,
      branch_name: o.hub?.provisioned?.branch_name ?? '',
      template: billing.settings.receipt,
    },
  );
  const { job_id: printed } = printDocument(foldTx(db, event, job_id), printer.printer_id, doc, { kind_label: 'Credit note' });
  if (printed !== job_id) throw new Error('credit note: the print job id is not the claimed one');
}

/** printDocument's transaction view inside a fold: the fold's connection, the event's time and a job id of its own. */
function foldTx(db: Database.Database, event: PosEvent, job_id: string): WriterTx {
  const refuse = (): never => {
    throw new Error('a print fold appends no event');
  };
  return {
    db,
    state: {},
    clock: { branchNow: () => event.recorded_at },
    ids: { next: () => job_id },
    branchId: event.branch_id,
    append: refuse,
    dryRun: refuse,
    onCommit: refuse,
  };
}

/** ⚠️ 05 v1.0.57 P5 (R6-18): a return's credit carries its `return_id`; a reopen's has none (no money moved). */
export function creditCause(payload: unknown): 'return' | 'reopen' {
  const id = (payload as { return_id?: unknown } | null)?.return_id;
  return typeof id === 'string' && id !== '' ? 'return' : 'reopen';
}
