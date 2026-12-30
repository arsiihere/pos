// 05 §6.12 `CloseSplit` (task 17): §3.3 rules 1–9 in order, the gap-free sale number (B13), `InvoiceIssued` and its
// `closed_split_units` (B15), `DiscountFrozen` at the close that takes the bill from no closed split to one (R-41 /
// G-38, R-29), at the last open split 02b `OrdersBilled` and (dine-in) 02a `BillClosed`, the stale request closes
// (H1-23, H6-2), the outbox row (task 7's fold through 28a's `outboxRowFor`, G-10), the `invoice_buyers` row (B19) and
// the receipt job (§3.16, B21). One writer transaction (`BEGIN IMMEDIATE`, the single writer): a refusal or a failed
// COMMIT leaves nothing — no event, invoice, outbox row, buyer row, print job or processed command (#36).
// Grant first (the pipeline's `take-payment`), ensure bill inside the transaction, scope last (C8). The money is the
// bill view's own reading (queries/bill.ts exports) and compute.ts (`computeBill` for the open plan, then
// `computeSplit` / `spreadLineTaxes` on this split, J-2, R-17–R-21). `fiscal.required` per R-46. The buyer object is
// never hashed, logged or echoed (H-4: `hashOmit: ['buyer']`); its ID lives in `invoice_buyers` only, and the receipt
// carries the 03c fill block (row P-5), filled at send by `buyerIdFiller` below.
// Statements (handler; the append and its folds are 00's envelope), fixed whatever the number of lines, splits,
// payments or requests: ensure bill (1), SPLITS_OF_BILL (1; none for a bill opened here), orders of the bill (1),
// orderLines (1), pendingVoids (1), alerts.listOpen (1: every open alert, filtered in memory — the bill's 05 requests
// and the orders' comp / remove_comp requests), the seating's other open bills (1, dine-in last split only), the
// number (1), alerts.closeMany (1 + its request_result raise, only when a request closes), invoice_buyers (1, with a
// buyer), billPrinterFor (1), the post-fold read (1), printDocument (2) + bill_print_jobs (1) — 13 for a dine-in last
// split with a receipt and no request to close. The empty close (§6.12 step 3, `emptyCloseDrafts`): ensure bill,
// splits, orders, the bill's cancelled orders, credits, the seating's other open bills, listOpen — 7 (+ closeMany).
import {
  buildReceiptDoc,
  BUYER_ID_FILL,
  computeBill,
  computeSplit,
  DomainError,
  isFiscalized,
  saleInvoiceRef,
  spreadLineTaxes,
  type ComputePayment,
  type ComputeSplitInput,
  type ComputeSplitLine,
  type DocFiscalState,
  type DocPayment,
  type FiscalSnapshot,
  type LineOptions,
  type LineWeights,
} from '@pos/domain';
import {
  BillClosed,
  BillClosedEmpty,
  BillClosedEmptyPayload,
  BillClosedPayload,
  DiscountFrozen,
  DiscountFrozenPayload,
  draftOf,
  InvoiceIssued,
  InvoiceIssuedPayload,
  OrdersBilled,
  OrdersBilledPayload,
  type BranchConfig,
  type EventDraft,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isBillAsk } from '../../guest/kinds.js';
import { alerts, type CloseItem } from '../../alerts/raise.js';
import type { AlertRecord } from '../../alerts/kinds.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { hubTime } from '../../lib/hub-time.js';
import { orderLines } from '../../orders/exports.js';
import type { LineView } from '../../orders/contracts.js';
import { receiptLabels } from '../print/ready-times.js';
import { freeLinesOf, lineOptionsOf, lineWeightsOf } from '../print/line-options.js';
import type { EngineState } from '@pos/engine';
import { billPrinterFor, printDocument } from '../../print/api.js';
import { registerDocumentFiller } from '../../print/worker.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { pendingVoids } from '../../voids/exports.js';
import { ruleInForce, type HubBilling } from '../defaults.js';
import { NONE_ADAPTER_KEY } from '../fiscal/none.js';
import { fiscalAdapterFor } from '../fiscal/port.js';
import { HAND_OVER_UNPAID_KIND } from '../kinds/values.js';
import {
  BILL_REQUEST_KINDS,
  billAccess,
  billNotOpen,
  closedByOf,
  billComputeBase,
  billLines,
  lineBase,
  ONE_OPEN_SPLIT,
  ORDERS_OF_BILL,
  ordersOfBillParams,
  planOf,
  SPLITS_OF_BILL,
  type PaymentRow,
  type SplitRow,
  computePayment,
} from '../queries/bill.js';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { billingForBill, BillRef, ensureBill, requestIdentifier, type BillHead } from './ensure-bill.js';
import { raiseSystemOnly, useSystemOnlyPermit } from '../system-only-permit.js';
import { seatingCode } from '../identifier.js';
import { deliveryChargeItemId, requireDeliveryNotFrozen } from '../delivery-locks.js';
import { runBillCloseAppenders } from '../close-hooks.js';
import { holdFrames, requireHoldFree, takeHold } from '../hold.js';
import { firePaidStep, unsentApplies } from '../unsent.js';
import { nextInvoiceNumber } from '../invoice-number.js';

const MAX_MINOR = Math.min(1e12, Number.MAX_SAFE_INTEGER);

/** §6.12 payload; `buyer` (B19, J-4) is never hashed, stored or echoed (H-4). */
export const CloseSplitPayload = z
  .object({
    bill_ref: BillRef,
    split_no: z.number().int().min(1).max(20),
    expected_total_minor: z.number().int().min(0).max(MAX_MINOR),
    buyer: z
      .object({
        name: z.string().min(1).max(60),
        tax_id: z.object({ type: z.string().min(1).max(20), value: z.string().min(1).max(40) }).strict(),
      })
      .strict()
      .optional(),
    // ⚠️ Changed by 12 v1.6 S-4 (05 v1.0.100 BL-4): `false` → no receipt job (the rider settle prints one settlement
    // slip for the trip instead); absent / true → the receipt as ever
    print_receipt: z.boolean().optional(),
    // ⚠️ Changed by 05 v1.0.101 (row FB-1, owner 2026-12-20): "Final with PRA" (true) / "Final bill" (false); absent →
    // the owner's default per order type (`fiscalize_by_order_type`, R-46) exactly as before
    fiscalize: z.boolean().optional(),
    // ⚠️ Changed by 05 v1.0.103 (row FB-13 (1)): the approved `close_system_only` request that allows this "Final bill"
    approval_alert_id: z.string().min(1).max(64).optional(),
  })
  .strict();
export type CloseSplitPayload = z.infer<typeof CloseSplitPayload>;

/**
 * ⚠️ Changed by 12 v1.6 S-4, S-5 (05 v1.0.100 BL-4, D5-m12 b): how an inner caller runs the close. `settle` = the rider
 * settle (12 #8): the delivery freeze is skipped (the settle is the one close allowed on a DELIVERED key, CH-5) and no
 * desk hold is taken (another device's live hold still refuses; #8 pre-checks it as `held_elsewhere`). A later option
 * (05 v1.0.101 FB-1 `fiscalize`) slots in here.
 */
export interface CloseSplitInnerOpts {
  settle?: boolean;
  /** ⚠️ 05 v1.0.103 FB-13 (1): the rider settle already holds the settle's `close_system_only` permit */
  system_only_approved?: boolean;
}

/** ⚠️ 05 v1.0.103 FB-13 (1): the request is raised, nothing else written (a bill opened here keeps its opening drafts). */
export interface PendingCloseResult {
  bill_id: string;
  pending: { alert_id: string };
}

/** §6.12 step 3 Result of the empty close. */
export interface EmptyCloseResult {
  bill_state: 'closed';
  empty: true;
}

/** §6.12 Result. */
export interface CloseSplitResult {
  invoice_id: string;
  invoice_ref: string;
  total_minor: number;
  change_minor: number;
  bill_state: 'open' | 'partly_paid' | 'closed';
  receipt: { job_id: string | null; printer_name: string | null };
  fiscal_state: 'pending' | 'not_required';
}

type Log = Pick<FastifyInstance['log'], 'info' | 'error'>;
type Rule = NonNullable<ReturnType<typeof ruleInForce>>;

// §3.15 order / §6.12 step 2: the seating's other open bill — a live bills row other than this one, or an order of
// the seating neither billed nor cancelled outside this bill's orders (a projected bill). 1 statement.
const OTHER_OPEN_ON_SEATING = `
SELECT
  (SELECT COUNT(*) FROM bills b WHERE b.seating_id = @seating_id AND b.bill_id <> @bill_id AND b.state <> 'closed' AND b.absorbed_into IS NULL)
  + (SELECT COUNT(*) FROM orders o JOIN seating_orders so ON so.order_id = o.order_id
      WHERE so.seating_id = @seating_id AND o.billed_at IS NULL AND o.cancelled_at IS NULL
        AND o.order_id NOT IN (SELECT value FROM json_each(@order_ids))) AS other_open`;

// After the append: the bill's folded state, the invoice's outbox row state (4b: the Doc's fiscal state comes from
// the row), the receipt printer's name and paper, and (R-91) the ids of the bill's payments added after its latest
// `BillReopened` (every `PaymentAdded` on the bill stream when never reopened; event seq order, `events_stream`).
// 1 statement.
const AFTER_FOLD = `
SELECT b.state AS bill_state, f.state AS fiscal_state, p.name AS printer_name, p.paper_width_mm,
  (SELECT json_group_array(json_extract(e.payload, '$.payment_id')) FROM events e
    WHERE e.stream_type = 'bill' AND e.stream_id = @bill_id AND e.event_type = 'PaymentAdded'
      AND e.seq > COALESCE((SELECT MAX(r.seq) FROM events r
                             WHERE r.stream_type = 'bill' AND r.stream_id = @bill_id AND r.event_type = 'BillReopened'), 0)) AS since_reopen_json
FROM bills b
LEFT JOIN fiscal_outbox f ON f.invoice_id = @invoice_id
LEFT JOIN printers p ON p.printer_id = @printer_id AND p.archived_at IS NULL
WHERE b.bill_id = @bill_id`;

/**
 * The bill / split refusal (§9 `{ bill_id, state }`): a closed or absorbed bill, a closed or unknown split → 'closed'.
 * ⚠️ 05 v1.0.44 DB-39: with who closed it, when and on which device (`closedByOf` over `splits`; none for absorbed).
 */
function notOpen(head: Pick<BillHead, 'bill_id' | 'absorbed' | 'state'>, splitClosed: boolean, splits: readonly SplitRow[] = [], directory?: Pick<StaffDirectory, 'get'>, split_no?: number): DomainError {
  const closer = head.absorbed || directory === undefined ? null : closedByOf(splits, directory, split_no);
  return billNotOpen(head.bill_id, head.absorbed ? 'absorbed' : splitClosed ? 'closed' : head.state, closer);
}

const blocked = (reason: 'void_pending' | 'weight_pending' | 'tax_unresolved', ids: readonly string[]) =>
  new DomainError('BILL_CLOSE_BLOCKED', { reason, order_item_ids: [...new Set(ids)].slice(0, 40) });


/**
 * §6.12 Validation (J-4): the type is one of the jurisdiction's accepted types and the value, its `strip` characters
 * removed, matches the type's pattern. The message never carries the value. Returns the stored (normalised) value.
 */
function normalisedTaxId(rule: Rule, tax_id: { type: string; value: string }): { type: string; label: string; value: string } {
  const t = rule.buyer_id.accepted_types.find((x) => x.type === tax_id.type);
  if (t === undefined) throw invalid('buyer.tax_id.type', 'not an accepted buyer tax ID type');
  const value = [...tax_id.value].filter((c) => !t.strip.includes(c)).join('');
  let ok: boolean;
  try {
    ok = new RegExp(t.pattern).test(value);
  } catch {
    ok = false; // a pattern the settings PUT let through but RegExp refuses: no value matches it
  }
  if (!ok) throw invalid('buyer.tax_id.value', `does not match the ${t.type} pattern`);
  return { type: t.type, label: t.label, value };
}

const invalid = (path: string, message: string) => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });

/** §6.12 step 6: the fiscal snapshot in force at issue (H9-6, H16-2), `required` per R-46, the payment codes (J-5). */
function fiscalSnapshot(o: {
  billing: HubBilling;
  rule: Rule;
  head: BillHead;
  now: number;
  device_id: string;
  rounding: ComputeSplitInput['rules']['rounding'];
  payments: readonly PaymentRow[];
  /** ⚠️ 05 v1.0.101 FB-1 / FB-2: the close's decision (fiscalChoice) */
  choice: FiscalChoice;
}): FiscalSnapshot {
  const { billing, rule } = o;
  const adapter_key = billing.jurisdiction.adapter_key;
  const adapter = fiscalAdapterFor(adapter_key);
  if (adapter === null) throw new Error(`CloseSplit: fiscal adapter ${adapter_key} is not registered`);
  const f = billing.settings.fiscal;
  // R-46 / G-42: fiscalize ∧ after switched_at ∧ adapter ≠ none; `switched_at` (ISO string on the wire) is turned into
  // epoch ms here only, the one place the close compares it with the issue time
  const required = o.choice.required;
  const modes = new Map(billing.settings.payment_modes.map((m) => [m.mode_id, m]));
  return {
    adapter_key,
    // R-13 / G-11: the device's mapping, else the default; outboxRowFor's throw stays the invariant
    pos_id: f.device_pos_ids.find((d) => d.device_id === o.device_id)?.pos_id ?? f.default_pos_id,
    required,
    capabilities: { ordering: adapter.capabilities.ordering, credit: adapter.capabilities.credit },
    credit_support: rule.credit_support,
    rounding: { ...o.rounding },
    receipt: {
      fiscal_number_label: rule.receipt.fiscal_number_label,
      tax_reg_labels: rule.receipt.tax_reg_labels.map((x) => ({ code: x.code, label: x.label })),
      show_qr: rule.receipt.show_qr,
      qr_url_template: rule.receipt.qr_url_template,
      buyer_id_on_receipt: rule.receipt.buyer_id_on_receipt,
    },
    seller_registrations: billing.settings.receipt.tax_registrations.map((r) => ({ code: r.code, number: r.number })),
    payment_codes: o.payments.map((p) => ({
      payment_id: p.payment_id,
      authority_code: modes.get(p.mode_id)?.authority_codes.find((c) => c.adapter_key === adapter_key)?.code ?? null,
    })),
    // ⚠️ 05 v1.0.101 FB-2: written only where fiscalization was available; `override` only on an FB-1 (b) close
    ...(o.choice.available ? { choice: required ? ('authority' as const) : ('system_only' as const) } : {}),
    ...(o.choice.override ? { override: true as const } : {}),
  };
}

/** ⚠️ 05 v1.0.101 FB-1: available, the default (R-46), the close's `required` and whether it overrides the default. */
export interface FiscalChoice {
  available: boolean;
  required: boolean;
  override: boolean;
  /** ⚠️ 05 v1.0.103 FB-13 (1): the caller's grant is requires_approval — a permit, else a `close_system_only` request */
  ask?: true;
}

/**
 * ⚠️ Changed by 05 v1.0.101 (row FB-1, owner 2026-12-20): the close's fiscal decision, after rule 1 and before rule 2.
 * available = after `switched_at` ∧ adapter ≠ none; default = `fiscalize_by_order_type[order_type]` ∧ available (R-46).
 * (a) `fiscalize: true` where not available → 422 FISCAL_NOT_AVAILABLE; (b) `fiscalize: false` over a default of
 * true needs `close-bill-system-only` allowed (a `requires_approval` grant waits for the 01d `close_system_only` kind:
 * 403 until it is built); (c) `false` over a default of false needs nothing. 0 statements (the directory is in memory).
 */
export function fiscalChoice(ctx: CommandCtx, billing: HubBilling, order_type: BillHead['order_type'], fiscalize: boolean | undefined): FiscalChoice {
  const adapter_key = billing.jurisdiction.adapter_key;
  const f = billing.settings.fiscal;
  const now = ctx.clock.branchNow();
  const available = adapter_key !== NONE_ADAPTER_KEY && (f.switched_at === null || now >= Date.parse(f.switched_at));
  const byDefault = available && f.fiscalize_by_order_type[order_type];
  if (fiscalize === undefined) return { available, required: byDefault, override: false };
  if (fiscalize) {
    if (!available) throw new DomainError('FISCAL_NOT_AVAILABLE', { adapter_key });
    return { available, required: true, override: false };
  }
  if (byDefault) {
    const staff_id = ctx.actor.staffId;
    const grant = staff_id === null ? 'not_granted' : ctx.directory.resolve(staff_id, 'close-bill-system-only').grant;
    // ⚠️ Changed by 05 v1.0.103 (row FB-13 (1)): requires_approval → the caller asks / uses its permit
    if (grant === 'requires_approval') return { available, required: false, override: true, ask: true };
    if (grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'close-bill-system-only', grant });
    return { available, required: false, override: true };
  }
  return { available, required: false, override: false };
}

function closeSplitCommand(log: Log) {
  return defineCommand({
    commandType: 'CloseSplit',
    payloadSchema: CloseSplitPayload,
    sessionKind: 'device',
    permission: 'take-payment',
    hashOmit: ['buyer'],
    handle(ctx, p) {
      return closeSplitInTx(ctx, log, p);
    },
  });
}

/**
 * ⚠️ Changed by 12 v1.6 (05 v1.0.100 BL-4): the close, run inside the caller's writer transaction — the `CloseSplit`
 * command, and 12 #8 `SettleRider` per unpaid key (`{ settle: true }`). The invoice number is taken at the ONE place
 * below (step 5), 05 v1.0.97 B-1's `nextInvoiceNumber` (max(MAX, floor) + 1): no other path takes one, so the desk close,
 * the settle close, the zero-due close and `print_receipt: false` all stay above the floor.
 */
export function closeSplitInTx(ctx: CommandCtx, log: Log, p: CloseSplitPayload, opts: CloseSplitInnerOpts = {}): { events: []; result: CloseSplitResult | EmptyCloseResult | PendingCloseResult } {
      const staff_id = ctx.actor.staffId;
      if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
      const db = ctx.tx.db;
      const { head, events: opening, created, hold } = ensureBill(ctx, p.bill_ref); // 1
      // rule 1: the bill open / partly paid, the split open
      // ⚠️ 05 v1.0.44 DB-39: a closed bill's refusal names its closer (SPLITS_OF_BILL, refusal path only)
      if (head.state === 'closed' && !head.absorbed) throw notOpen(head, false, db.prepare(SPLITS_OF_BILL).all(head.bill_id) as SplitRow[], ctx.directory, p.split_no);
      if (head.absorbed) throw notOpen(head, false);
      // ⚠️ Changed by 12 v1.6 CH-5 (05 v1.0.99 BL-1, test 43): a desk close of an OUT / DELIVERED delivery key is frozen;
      // the rider settle is exempt (1 statement on a delivery key, 0 otherwise)
      if (opts.settle !== true) requireDeliveryNotFrozen(db, head.bill_key);
      const bill_id = head.bill_id as string;
      const config = branchConfig();
      if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
      const rows = created ? [] : (db.prepare(SPLITS_OF_BILL).all(bill_id) as SplitRow[]); // 2
      const splits = rows.length === 0 ? [ONE_OPEN_SPLIT] : rows;
      const split = splits.find((s) => s.split_no === p.split_no);
      if (split === undefined || split.state !== 'open') throw notOpen(head, true, splits, ctx.directory, p.split_no);

      const { billing, rules: atDay } = billingForBill(db, config, head);
      const rule = ruleInForce(billing, head.business_date);
      if (rule === null) throw new Error(`CloseSplit: no jurisdiction rule in force on ${head.business_date}`);
      // ⚠️ 05 v1.0.101 FB-1: after rule 1, before rule 2 (0 statements)
      const choice = fiscalChoice(ctx, billing, head.order_type, p.fiscalize);
      // ⚠️ 05 v1.0.103 FB-13 (1): a requires_approval "Final bill" — the permit (used once, same person, same values),
      // else the request and nothing else (2 statements with a permit; the raise otherwise)
      if (choice.ask === true && opts.system_only_approved !== true) {
        const values = { bill_id, split_no: p.split_no, expected_total_minor: p.expected_total_minor };
        if (p.approval_alert_id !== undefined) useSystemOnlyPermit(db, p.approval_alert_id, staff_id, values);
        else {
          const table_code = head.scope === 'seating' && head.seating !== null ? seatingCode(head.seating.table_ids ?? [head.seating.primary_table_id]) : null;
          const raised = raiseSystemOnly(ctx, {
            subject: { stream_type: 'bill', stream_id: bill_id },
            dedupe_key: `close_system_only:${bill_id}:${p.split_no}`,
            values,
            details: { ...requestIdentifier(head, table_code), reason: head.order_type, amount: p.expected_total_minor },
            table_code,
          });
          ctx.tx.append([...opening, ...raised.events]);
          return { events: [], result: { bill_id, pending: { alert_id: raised.alert_id } } };
        }
      }
      // §6.12 Validation (before any rule): the buyer's tax ID against the jurisdiction's accepted types
      const buyerId = p.buyer === undefined ? null : normalisedTaxId(rule, p.buyer.tax_id);

      // step 2: orders, lines, pending voids, open requests
      const orders = db.prepare(ORDERS_OF_BILL).all({ ...ordersOfBillParams(head), bill_id: created ? null : bill_id }) as Array<{
        order_id: string;
        order_type: 'dine_in' | 'takeaway' | 'parking';
        placed_by: string;
        token: number | null;
        car_number: string | null;
        ready_at_ms: number | null; // ⚠️ 05 v1.0.56 L1
      }>; // 3
      const order_ids = orders.map((o) => o.order_id);
      // §6.12 step 3 (H7-3; integrator ruling S-1 (a): built here, `emptyCloseDrafts` reused by task 19): a bill whose
      // every order is cancelled closes empty (BillClosedEmpty), never with a Rs 0 invoice
      if (order_ids.length === 0) {
        // §6.12 step 3 (H7-3, H8-4): every order cancelled — a bill row only (never a projected one), every split's
        // balance 0 (payments in and out cancel), else the first split that still holds money is BILL_BALANCE_DUE
        if (created) throw new DomainError('BILL_NOT_FOUND', { bill_id: null });
        const { input: emptyBase } = billComputeBase({ head, billing, rules: atDay, lines: [], voids: new Map(), splits });
        const openRows = splits.filter((s) => s.state === 'open');
        const moneyOf = openRows.flatMap((s) =>
          (JSON.parse(s.payments_json) as PaymentRow[]).map((x) => computePayment(s.split_no, x)),
        );
        const r = computeBill({ ...emptyBase, plan: planOf(head, openRows), payments: moneyOf });
        const due = r.splits.find((s) => s.balance_minor !== 0);
        if (due !== undefined) throw new DomainError('BILL_BALANCE_DUE', { split_no: due.split_no, balance_minor: due.balance_minor });
        billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: [] }, ['take-payment']); // C8: scope last
        requireHoldFree({ deviceId: ctx.actor.deviceId, now: ctx.clock.branchNow(), directory: ctx.directory }, hold); // ⚠️ 05 v1.0.50 S2 (5): after the scope
        const cancelled = db.prepare(CANCELLED_ORDERS_OF_BILL).pluck().all({ bill_id, seating_id: head.seating_id, bill_key: head.bill_key }) as string[]; // 4
        ctx.tx.append(emptyCloseDrafts(ctx, { bill_id, seating: head.seating, order_ids: cancelled }));
        const result: EmptyCloseResult = { bill_state: 'closed', empty: true };
        return { events: [], result };
      }
      const byOrder = orderLines(db, order_ids); // 4
      const voids = pendingVoids(db, order_ids); // 5
      const open = alerts.listOpen(db, {}); // 6
      const lines = billLines(order_ids, byOrder);
      const lineById = new Map(lines.map((l) => [l.order_item_id, l]));

      // step 4 (computed before the rules that need it; pure): the open plan, then this split
      const { input: base, returnedUnits } = billComputeBase({ head, billing, rules: atDay, lines, voids, splits });
      const openRows = splits.filter((s) => s.state === 'open');
      const paymentsOf = new Map(openRows.map((s) => [s.split_no, JSON.parse(s.payments_json) as PaymentRow[]]));
      const computePayments: ComputePayment[] = openRows.flatMap((s) =>
        (paymentsOf.get(s.split_no) ?? []).map((x) => computePayment(s.split_no, x)),
      );
      const bill = computeBill({ ...base, plan: planOf(head, openRows), payments: computePayments });
      const mine = bill.splits.find((s) => s.split_no === p.split_no);
      if (mine === undefined) throw new Error(`CloseSplit: split ${p.split_no} missing from the compute result`);
      const payments = paymentsOf.get(p.split_no) ?? [];

      // §3.3 rules 2–9, in order (first failure throws; nothing is written)
      // 2: no pending void on the bill's orders
      if (voids.size > 0) {
        const ids: string[] = [];
        for (const list of voids.values()) for (const v of list) ids.push(v.order_item_id, ...v.touched_ids);
        throw blocked('void_pending', ids);
      }
      // ⚠️ 05 v1.0.50 S6 (replaces QB-13's 2b choice / refusal): a dine-in / parking split's food not yet sent to the
      // kitchen is fired by this close, in this transaction (unsent.ts; the tickets say PAID; engine in memory)
      const unsentDrafts = firePaidStep(ctx, { order_type: head.order_type, ids: mine.lines.filter((l) => l.units > 0).map((l) => l.order_item_id) });
      // 3: no pending weight on a line of the split
      const weightIds = mine.lines.filter((l) => l.units > 0 && lineById.get(l.order_item_id)?.line_total_minor === null).map((l) => l.order_item_id);
      if (weightIds.length > 0) throw blocked('weight_pending', weightIds);
      // 3a: every taxed line's profile (and an applied service charge's, R-1) resolves
      const unresolved = mine.blocks.filter((b) => b.reason === 'tax_unresolved').flatMap((b) => b.ids);
      if (unresolved.length > 0) throw blocked('tax_unresolved', unresolved);
      // 4: no open discount request on the bill
      const onBill = (a: (typeof open)[number]) => a.subject.stream_type === 'bill' && a.subject.stream_id === bill_id;
      const discountReq = open.find((a) => a.kind === 'discount' && onBill(a));
      if (discountReq !== undefined) throw new DomainError('DISCOUNT_PENDING', { alert_id: discountReq.alert_id });
      // 6: buyer tax ID on the whole bill's net (closed invoices + the open remainder at the default class, B19)
      const closedRows = splits.filter((s) => s.state === 'closed');
      const net = closedRows.reduce((a, s) => a + (s.inv_subtotal_minor ?? 0) - (s.inv_discount_minor ?? 0), 0) + bill.totals_default.subtotal_minor - bill.totals_default.discount_minor;
      const threshold = rule.buyer_id.threshold_minor;
      const buyerRequired = threshold !== null && net > threshold;
      if (buyerRequired && buyerId === null && !head.buyer_waived) {
        throw new DomainError('BUYER_ID_REQUIRED', { threshold_minor: threshold, net_minor: net, accepted_types: rule.buyer_id.accepted_types.map((t) => t.type) });
      }
      // 7: the total the screen showed
      const t = mine.totals.as_paid;
      if (p.expected_total_minor !== t.total_minor) throw new DomainError('BILL_TOTAL_CHANGED', { expected_minor: p.expected_total_minor, total_minor: t.total_minor });
      // 8: balance 0
      if (mine.balance_minor !== 0) throw new DomainError('BILL_BALANCE_DUE', { split_no: p.split_no, balance_minor: mine.balance_minor });
      // 8a: an amount plan's re-based last share below 1 minor unit
      if (bill.blocks.some((b) => b.reason === 'shares_sum')) throw new DomainError('BILL_SPLIT_INVALID', { reason: 'shares_sum' });
      // 9: nothing to check (each cash payment's change was fixed at AddPayment, H1-3)

      // H8-3 / R-46: on a fiscalized split every live payment's mode has a code for the branch's adapter
      const now = ctx.clock.branchNow();
      const rules = base.rules;
      const fiscal = fiscalSnapshot({ billing, rule, head, now, device_id: ctx.actor.deviceId, rounding: rules.rounding, payments, choice });
      if (isFiscalized(fiscal)) {
        const missing = fiscal.payment_codes.find((c) => c.authority_code === null);
        if (missing !== undefined) {
          const mode_id = payments.find((x) => x.payment_id === missing.payment_id)!.mode_id;
          throw new DomainError('PAYMENT_MODE_NOT_FISCAL', { mode_id, adapter_key: fiscal.adapter_key });
        }
      }

      // C8: the scope last
      billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);
      // ⚠️ 05 v1.0.50 S2 (5): after every other rule, another device's live hold refuses the close (0 statements); else
      // the caller holds the bill (the implicit start: + 1 when it held none; the close hook releases it when this close
      // ends the bill)
      requireHoldFree({ deviceId: ctx.actor.deviceId, now: ctx.clock.branchNow(), directory: ctx.directory }, hold);
      // ⚠️ 05 v1.0.52 QA4-1 (R4-1): a new holder is pushed live (the `bill_hold` frame), as StartPaying's
      // ⚠️ Changed by 12 v1.6 S-5 (D5-m12 b): the rider settle takes no desk hold
      if (opts.settle !== true && takeHold(db, bill_id, { device_id: ctx.actor.deviceId, staff_id, now: ctx.clock.branchNow() }, hold).changed) ctx.tx.onCommit(() => holdFrames([bill_id]));

      // the split's invoice lines (J-2, R-17): compute's lines of this split; amount / equal splits invoice the line's
      // live units (H1-27: the whole line freezes at each such close); ⚠️ 05 v1.0.41 DB-25: less its returned units
      const wholeUnits = head.split_mode === 'amount' || head.split_mode === 'equal';
      const ownLines: ComputeSplitLine[] = mine.lines
        .filter((l) => l.units > 0 || l.base_minor > 0)
        .map((l) => (wholeUnits ? { ...l, units: Math.max(0, (lineById.get(l.order_item_id)?.live_units ?? l.units) - (returnedUnits.get(l.order_item_id) ?? 0)) } : l));
      // ⚠️ 05 v1.0.88 QA24-16 (1): every equal / amount share's invoice lists the bill's 0-base live lines (a comped dish,
      // a deal's part) — the open part leaves them out once the first share closed them; the money is unchanged (0 base)
      const splitLines = wholeUnits ? withZeroBaseLines(ownLines, lines, returnedUnits) : ownLines;
      const splitInput: ComputeSplitInput = {
        split_no: p.split_no,
        business_date: head.business_date,
        rules,
        tax_profiles: base.tax_profiles,
        lines: splitLines,
        service_charge: base.service_charge,
        payments: computePayments.filter((x) => x.split_no === p.split_no),
        ...(base.modes === undefined ? {} : { modes: base.modes }), // ⚠️ 05 v1.0.41 DB-2: the payments' rates
        // §3.8 (owner ruling 2026-11-28): the split's total as the bill allocated it
        total_targets: mine.total_targets,
        service_charge_share: mine.service_charge_share, // ⚠️ 05 v1.0.63 SC-1: its share of the bill's one charge
      };
      const priced = computeSplit(splitInput);
      const spread = spreadLineTaxes(splitInput);
      const pt = priced.totals.as_paid;
      // the pure split recompute is the same money as the bill's (a divergence is a bug, never a silent invoice)
      if (pt.total_minor !== t.total_minor || pt.subtotal_minor !== t.subtotal_minor) throw new Error('CloseSplit: split recompute differs from the bill compute');

      // step 5: the number (B13: inside the single writer's transaction; `invoices_series_number` unique; ⚠️ 05 v1.0.97 B-1:
      // max(MAX, floor) + 1, the floor read +1). ⚠️ 12 v1.6: THE one invoice-number site of every close path (desk,
      // settle, zero-due, no receipt) — no other path takes a number
      const number = nextInvoiceNumber(ctx.tx, 'sale'); // 7, 8
      const invoice_ref = saleInvoiceRef(billing.settings.receipt.invoice_prefix, number); // ⚠️ 05 v1.0.67 SM-9: one place

      // step 6: drafts
      const firstClose = splits.every((s) => s.state === 'open');
      const lastOpen = openRows.length === 1;
      const fiscalCategory = new Map(config.tax_classes.map((c) => [c.tax_class_id, c.fiscal_category ?? null]));
      const insClasses = new Set(payments.filter((x) => x.direction === 'in').map((x) => x.payment_class));
      const invoice_id = ctx.ids.next();
      const discount_line_ids = firstClose ? lines.map((l) => l.order_item_id) : null;
      const invoice = InvoiceIssuedPayload.parse({
        invoice_id,
        series: 'sale',
        number,
        invoice_ref,
        bill_id,
        split_no: p.split_no,
        business_date: head.business_date,
        issued_at: now,
        order_type: head.order_type,
        jurisdiction_id: billing.jurisdiction.jurisdiction_id,
        currency_code: billing.jurisdiction.currency_code,
        prices_include_tax: rules.prices_include_tax,
        lines: splitLines.map((l, i) => {
          const v = lineById.get(l.order_item_id);
          return {
            order_item_id: l.order_item_id,
            item_id: v?.item_id ?? null,
            name: v?.name ?? '',
            units: l.units,
            unit_price_minor: l.unit_price_minor,
            base_minor: l.base_minor,
            discount_minor: l.discount_minor,
            tax_profile_id: l.tax_profile_id,
            fiscal_category: l.tax_profile_id === null ? null : (fiscalCategory.get(l.tax_profile_id) ?? null),
            taxes: spread.lines[i]!.taxes,
            // 05 v1.0.33 §6.29 (STAB-5): only a split line's part carries it, so an unsplit invoice is unchanged
            ...(v?.part_of === undefined || v.part_of === null ? {} : { part_of: v.part_of }),
          };
        }),
        service_charge: spread.service_charge,
        subtotal_minor: pt.subtotal_minor,
        discount_minor: pt.discount_minor,
        service_charge_minor: pt.service_charge_minor,
        taxes: pt.taxes.map((x) => ({ ...x })),
        rounding_minor: pt.rounding_minor,
        total_minor: pt.total_minor,
        // G-27: the split's class, or 'mixed' when its live `in` payments are of both classes
        payment_class: insClasses.size > 1 ? 'mixed' : priced.payment_class,
        mixed_rule: priced.mixed_rule,
        payment_ids: payments.map((x) => x.payment_id),
        change_minor: priced.change_minor,
        discount_line_ids,
        fiscal,
        has_buyer_id: buyerId !== null,
        buyer_id_refused: buyerId === null && buyerRequired && head.buyer_waived,
        closed_by: staff_id,
      });
      const env = { occurred_at: now, actor_id: staff_id, device_id: ctx.actor.deviceId };
      const drafts: EventDraft[] = [...opening, ...unsentDrafts, draftOf(InvoiceIssued, { stream_type: 'bill', stream_id: bill_id, payload: invoice, ...env })];
      if (firstClose) {
        // R-41: the whole bill's D_bill this close's compute spread (0 with no discount), right after InvoiceIssued
        const frozen = DiscountFrozenPayload.parse({ bill_id, frozen_minor: head.discount === null ? 0 : bill.discount_minor, line_ids: discount_line_ids ?? [] });
        drafts.push(draftOf(DiscountFrozen, { stream_type: 'bill', stream_id: bill_id, payload: frozen, ...env }));
      }
      if (lastOpen) {
        drafts.push(draftOf(OrdersBilled, { stream_type: 'order', stream_id: order_ids[0]!, payload: OrdersBilledPayload.parse({ order_ids, bill_id }), ...env }));
        if (head.scope === 'seating' && head.seating !== null && head.seating.state !== 'CLOSED') {
          const other = db.prepare(OTHER_OPEN_ON_SEATING).get({ seating_id: head.seating.seating_id, bill_id, order_ids: JSON.stringify(order_ids) }) as { other_open: number }; // 8
          if (other.other_open === 0) {
            drafts.push(draftOf(BillClosed, { stream_type: 'table', stream_id: head.seating.primary_table_id, payload: BillClosedPayload.parse({ seating_id: head.seating.seating_id }), ...env }));
          }
        }
        // ⚠️ Changed by 08c (05 row Q-1): the bill-close appenders, after OrdersBilled / BillClosed, same append
        drafts.push(...runBillCloseAppenders(ctx, { bill_id, order_ids }));
      }
      // H1-23, H6-2: comp / remove_comp requests on the units this split invoices; at the last close every one on the
      // bill's orders, ⚠️ run 3 (R3-M-4) every 02b hand_over_unpaid request whose named order is one of the bill's, and
      // every open 05 request on the bill — `obsolete`, note `bill_closed`; one closeMany, none for an empty set
      const invoiced = new Set(invoice.lines.filter((l) => l.units > 0).map((l) => l.order_item_id));
      const orderSet = new Set(order_ids);
      const stale: CloseItem[] = open
        .filter((a) => {
          if ((a.kind === 'comp' || a.kind === 'remove_comp') && a.subject.stream_type === 'order' && orderSet.has(a.subject.stream_id)) {
            const id = (a.values as { order_item_id?: unknown }).order_item_id;
            return lastOpen || (typeof id === 'string' && invoiced.has(id));
          }
          if (a.kind === HAND_OVER_UNPAID_KIND) return lastOpen && a.subject.stream_type === 'order' && orderSet.has(a.subject.stream_id);
          // ⚠️ 05 v1.0.50 QD-12 (F24, R2-24): a paid dine-in / parking table's "Running late" (03a slip_warning, subject the
          // slip's oldest order) closes with the bill; the fires_alerts tick raises none for it after (bill_paid)
          if (a.kind === 'slip_warning') return lastOpen && unsentApplies(head.order_type) && a.subject.stream_type === 'order' && orderSet.has(a.subject.stream_id);
          if (isBillAsk(a, head.seating?.seating_id)) return lastOpen; // 02q B-3a
          return lastOpen && onBill(a) && (BILL_REQUEST_KINDS as readonly string[]).includes(a.kind);
        })
        .map((a) => ({ alert_id: a.alert_id, reason: 'obsolete' as const, note: 'bill_closed' }));
      if (stale.length > 0) drafts.push(...alerts.closeMany(ctx, stale));

      // step 7: append (00) → the folds (billing: invoice, closed units, outbox row; shifts; 02b billed_at; 02a)
      ctx.tx.append(drafts);
      if (p.buyer !== undefined && buyerId !== null) {
        db.prepare('INSERT INTO invoice_buyers (invoice_id, buyer_name, id_type, id_value) VALUES (?, ?, ?, ?)').run(invoice_id, p.buyer.name, buyerId.type, buyerId.value);
      }
      // ⚠️ Changed by 12 v1.6 S-4: `print_receipt: false` → no printer read and no job (−4 statements)
      const printing = p.print_receipt !== false;
      const printer_id = printing ? billPrinterFor(db, { device_id: ctx.actor.deviceId }) : null;
      const after = db.prepare(AFTER_FOLD).get({ bill_id, invoice_id, printer_id }) as {
        bill_state: CloseSplitResult['bill_state'];
        fiscal_state: string | null;
        printer_name: string | null;
        paper_width_mm: number | null;
        since_reopen_json: string;
      };
      const fiscal_state: CloseSplitResult['fiscal_state'] = isFiscalized(fiscal) ? 'pending' : 'not_required';
      // R-91 / R-92: the change due now — the result's and the receipt's (the invoice keeps Σ)
      const change_now = changeSinceReopen(payments, after.since_reopen_json);
      // ⚠️ 05 v1.0.61 QA8-22 (R8-22): a payment taken before the bill's latest reopen is carried — the receipt prints it
      // inside one "Already paid" line, never as "Cash given" again
      const since = new Set(JSON.parse(after.since_reopen_json) as string[]);

      const receipt = !printing ? { job_id: null, printer_name: null } : printReceipt(ctx, log, {
        printer_id: after.printer_name === null ? null : printer_id,
        printer_name: after.printer_name,
        paper_width_mm: after.paper_width_mm,
        row_state: after.fiscal_state,
        invoice,
        bill_id,
        head,
        config,
        billing,
        payments: payments.map((x) => ({ ...x, carried: !since.has(x.payment_id) })),
        // ⚠️ 05 v1.0.61 QA8-22 (R8-22; supersedes 05 v1.0.57 P5 / R6-18's every printed cash in): the Change line is this
        // close's cash only — the carried payments are one "Already paid" line, so the paper still adds up. = the result's
        change_minor: change_now,
        orders,
        buyer: buyerId === null ? null : { type_label: buyerId.label, last4: buyerId.value.slice(-4) },
        staff_id,
        line_options: lineOptionsOf(lines), // ⚠️ 05 v1.0.69 DQ2-1: the lines already read (0 statements)
        line_weights: lineWeightsOf(lines), // ⚠️ 05 v1.0.94 D7G-1: a weighed line prints its weight (0 statements)
        free_lines: freeLinesOf(lines), // ⚠️ 03c v1.0.35 PQ24-16: the comped lines print "Free" (0 statements)
        split_part: splits.length > 1, // ⚠️ 05 v1.0.79 QA18-24: "Service charge (share)" (the splits already read)
      });

      const result: CloseSplitResult = {
        invoice_id,
        invoice_ref,
        total_minor: invoice.total_minor,
        change_minor: change_now,
        bill_state: after.bill_state,
        receipt,
        fiscal_state,
      };
      return { events: [], result };
}

/**
 * §6.12 Result (⚠️ 05 v1.0.30, R-91): the change due now — Σ (tendered − amount) of the split's live cash `in`
 * payments added after the bill's latest `BillReopened` (`since_reopen_json`, AFTER_FOLD); on a never-reopened bill
 * every one of them, so it equals `InvoiceIssued.change_minor`. The change of a payment carried across a reopen was
 * given out at the earlier close. The result and (⚠️ 05 v1.0.31, R-92) the receipt's Change line; the invoice, its
 * events, the shift and the Z keep Σ. A Reprint re-derives the same figure (print-docs.ts `PAYMENTS`).
 */
/** A receipt's Change line — Σ (tendered − amount) of the cash `in` payments given (⚠️ 05 v1.0.61 QA8-22: the reprint passes this close's only). */
export function receiptChange(payments: ReadonlyArray<Pick<PaymentRow, 'payment_class' | 'direction' | 'tendered_minor' | 'amount_minor'>>): number {
  return payments.filter((x) => x.payment_class === 'cash' && x.direction === 'in').reduce((a, x) => a + (x.tendered_minor ?? x.amount_minor) - x.amount_minor, 0);
}

function changeSinceReopen(payments: readonly PaymentRow[], since_reopen_json: string): number {
  const since = new Set(JSON.parse(since_reopen_json) as string[]);
  return payments
    .filter((x) => x.payment_class === 'cash' && x.direction === 'in' && since.has(x.payment_id))
    .reduce((a, x) => a + (x.tendered_minor ?? x.amount_minor) - x.amount_minor, 0);
}

// The bill's orders an empty close names: its own `bill_orders` (a reopened bill) and the cancelled orders of its
// seating / key (a never-closed bill: its orders were never billed). 1 statement. Exported for task 19's empty-close paths.
export const CANCELLED_ORDERS_OF_BILL = `
SELECT o.order_id FROM orders o
WHERE o.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = @bill_id)
   OR (o.cancelled_at IS NOT NULL AND o.billed_at IS NULL
       AND ((@seating_id IS NOT NULL AND o.order_id IN (SELECT order_id FROM seating_orders WHERE seating_id = @seating_id))
         OR (@bill_key IS NOT NULL AND o.bill_key = @bill_key)))
ORDER BY o.placed_at, o.order_id`;

// The credits of the bill's current reopen cycle: its credit invoices with no sale invoice of the bill issued after
// them (a reopen credits every current sale invoice at once; a never-reopened bill has none). 1 statement.
const CURRENT_CREDITS = `
SELECT c.invoice_id FROM invoices c
WHERE c.bill_id = ? AND c.series = 'credit'
  AND NOT EXISTS (SELECT 1 FROM invoices s WHERE s.bill_id = c.bill_id AND s.series = 'sale' AND s.issued_at > c.issued_at)
ORDER BY c.number`;

/**
 * §6.12 step 3, §3.10, §6.29 (H6-6, H7-3, H8-4, H8-5, H8-10): the drafts of an empty close — `BillClosedEmpty
 * { bill_id, seating_id, credit_invoice_ids }` (`seating_id` only under §6.12's BillClosed rule: dine-in, the seating
 * not CLOSED and holding no other open bill; else null), then the open-request closes of a last close (`obsolete`,
 * note `bill_closed`): every open `comp` / `remove_comp` / ⚠️ run 3 (R3-M-4) 02b `hand_over_unpaid` request on
 * `order_ids` and every open 05 request on the bill.
 * No sale invoice, `OrdersBilled`, fiscal row or receipt. The caller has checked that every order of the bill is
 * cancelled and every split's balance is 0, and appends the drafts in its own transaction. Exported for task 19's
 * order-cancelled hook and `AddPayment { out }` paths (inside an `apply`, the hook stamps `alert_id`, row Q-7).
 * Statements: credits (1), the seating's other open bills (1, dine-in on a not-CLOSED seating), alerts.listOpen (1,
 * unless `open` is given), alerts.closeMany (1 + its request_result raise, only when a request closes).
 */
export function emptyCloseDrafts(
  ctx: CommandCtx,
  o: { bill_id: string; seating: BillHead['seating']; order_ids: readonly string[]; open?: readonly AlertRecord[] },
): EventDraft[] {
  const db = ctx.tx.db;
  const credit_invoice_ids = db.prepare(CURRENT_CREDITS).pluck().all(o.bill_id) as string[];
  let seating_id: string | null = null;
  if (o.seating !== null && o.seating.state !== 'CLOSED') {
    const other = db.prepare(OTHER_OPEN_ON_SEATING).get({ seating_id: o.seating.seating_id, bill_id: o.bill_id, order_ids: JSON.stringify(o.order_ids) }) as { other_open: number };
    if (other.other_open === 0) seating_id = o.seating.seating_id;
  }
  const env = { occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const payload = BillClosedEmptyPayload.parse({ bill_id: o.bill_id, seating_id, credit_invoice_ids });
  const drafts: EventDraft[] = [draftOf(BillClosedEmpty, { stream_type: 'bill', stream_id: o.bill_id, payload, ...env })];
  const open = o.open ?? alerts.listOpen(db, {});
  const orders = new Set(o.order_ids);
  const stale: CloseItem[] = open
    .filter(
      (a) =>
        ((a.kind === 'comp' || a.kind === 'remove_comp' || a.kind === HAND_OVER_UNPAID_KIND) && a.subject.stream_type === 'order' && orders.has(a.subject.stream_id)) ||
        isBillAsk(a, o.seating?.seating_id) ||
        (a.subject.stream_type === 'bill' && a.subject.stream_id === o.bill_id && (BILL_REQUEST_KINDS as readonly string[]).includes(a.kind)),
    )
    .map((a) => ({ alert_id: a.alert_id, reason: 'obsolete' as const, note: 'bill_closed' }));
  if (stale.length > 0) drafts.push(...alerts.closeMany(ctx, stale));
  return drafts;
}

/**
 * §6.12 step 7, §3.16, B21, row P-5: the receipt at the device's bill route (→ default). The Doc's fiscal state is the
 * outbox row's (4b); the buyer block is the fill placeholder (last 4 only). A Doc that fails to build, or no printer,
 * never stops the close (R8, 4b): the receipt is skipped and logged with ids only. ≤ 3 statements.
 */
function printReceipt(
  ctx: CommandCtx,
  log: Log,
  o: {
    printer_id: string | null;
    printer_name: string | null;
    paper_width_mm: number | null;
    row_state: string | null;
    invoice: InvoiceIssuedPayload;
    bill_id: string;
    head: BillHead;
    config: BranchConfig;
    billing: HubBilling;
    /** ⚠️ 05 v1.0.61 QA8-22: `carried` = taken before the bill's latest reopen */
    payments: ReadonlyArray<PaymentRow & { carried: boolean }>;
    /** R-92: the change due now (`changeSinceReopen`), not `invoice.change_minor` (Σ) — a Reprint prints the same. */
    change_minor: number;
    orders: ReadonlyArray<{ order_type: 'dine_in' | 'takeaway' | 'parking'; placed_by: string; token: number | null; car_number: string | null; ready_at_ms: number | null }>;
    buyer: { type_label: string; last4: string } | null;
    staff_id: string;
    /** ⚠️ 05 v1.0.69 DQ2-1: each line's plain options, printed under it */
    line_options: LineOptions;
    /** ⚠️ 05 v1.0.94 D7G-1: the weighed lines' weights */
    line_weights: LineWeights;
    /** ⚠️ 03c v1.0.35 PQ24-16: the comped lines (their 0 prints "Free") */
    free_lines: readonly string[];
    /** ⚠️ 05 v1.0.79 QA18-24: the bill has more than one split */
    split_part: boolean;
  },
): CloseSplitResult['receipt'] {
  const ids = { bill_id: o.bill_id, invoice_id: o.invoice.invoice_id };
  if (o.printer_id === null) {
    log.info({ ...ids, command_type: 'CloseSplit' }, 'receipt skipped: no bill printer routed');
    return { job_id: null, printer_name: null };
  }
  let doc;
  try {
    const modeName = new Map(o.billing.settings.payment_modes.map((m) => [m.mode_id, m.name]));
    const modeKind = new Map(o.billing.settings.payment_modes.map((m) => [m.mode_id, m.kind as string]));
    const utc_offset_ms = hubTime(ctx.clock).utc_offset_ms;
    // ⚠️ 03c v1.0.17 SL-4 (05 v1.0.41 DB-17): the type line, the waiter beside the cashier, the takeaway token block
    const labels = receiptLabels(
      { head: o.head, config: o.config, orders: o.orders, state: ctx.state as EngineState, invoice: o.invoice, utc_offset_ms, now: ctx.clock.branchNow() },
      (staff_id) => ctx.directory.get(staff_id)?.display_name ?? null,
    );
    doc = buildReceiptDoc(
      {
        invoice: o.invoice,
        payments: o.payments.map((x) => docPayment(x, modeName, modeKind)),
        change_minor: o.change_minor,
        cashier_name: ctx.directory.get(o.staff_id)?.display_name ?? null,
        ...labels,
        fiscal: docFiscalState(o.row_state),
        buyer: o.buyer,
        duplicate: null,
        line_options: o.line_options,
        line_weights: o.line_weights, // ⚠️ 05 v1.0.94 D7G-1
        free_lines: o.free_lines, // ⚠️ 03c v1.0.35 PQ24-16
        split_part: o.split_part,
        charge_item_id: deliveryChargeItemId(), // ⚠️ 05 v1.0.103 D-15: the delivery charge's own totals row (memory)
      },
      {
        width_cols: o.paper_width_mm === 58 ? 32 : 48,
        currency_exponent: o.billing.jurisdiction.currency_exponent,
        utc_offset_ms,
        branch_name: ctx.config.provisioned?.branch_name ?? '',
        template: o.billing.settings.receipt,
      },
    );
  } catch (err) {
    // 4b: the builders throw on a fiscal-state mismatch (a caller bug); the close commits, the receipt is skipped
    log.error({ ...ids, command_type: 'CloseSplit', error: err instanceof Error ? err.name : 'unknown' }, 'receipt skipped: the Doc failed to build');
    return { job_id: null, printer_name: null };
  }
  const { job_id } = printDocument(ctx.tx, o.printer_id, doc, { kind_label: 'Receipt' }); // 2
  ctx.tx.db.prepare(`INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, ?, 'receipt', ?, ?)`).run(job_id, o.bill_id, o.invoice.invoice_id, ctx.clock.branchNow()); // 1
  return { job_id, printer_name: o.printer_name };
}

/**
 * ⚠️ 05 v1.0.41 DB-17 (README P6): a payment as the receipt prints it — its mode name, the cash tendered (`Cash
 * given`), a non-cash reference (the card approval code). Shared with the reprint (print-docs.ts).
 */
export function docPayment(
  x: { mode_id: string; payment_class: 'cash' | 'digital'; direction: 'in' | 'out'; amount_minor: number; tendered_minor: number | null; reference?: string | null; carried?: boolean },
  modeName: ReadonlyMap<string, string>,
  modeKind: ReadonlyMap<string, string> = new Map(),
): DocPayment {
  const mode_kind = modeKind.get(x.mode_id); // ⚠️ 05 v1.0.48 QB-19: "Reference" for a wallet, "Approval code" for a card
  return {
    ...(mode_kind === undefined ? {} : { mode_kind }),
    mode_name: modeName.get(x.mode_id) ?? x.mode_id,
    payment_class: x.payment_class,
    direction: x.direction,
    amount_minor: x.amount_minor,
    tendered_minor: x.tendered_minor,
    reference: x.payment_class === 'digital' ? (x.reference ?? null) : null,
    ...(x.carried === true ? { carried: true } : {}), // ⚠️ 05 v1.0.61 QA8-22
  };
}

/** 4b: the outbox row's state as the Doc takes it (the close writes only `pending` / `not_required`). */
function docFiscalState(row_state: string | null): DocFiscalState {
  if (row_state === 'pending') return { state: 'pending' };
  if (row_state === 'not_required') return { state: 'not_required' };
  throw new Error(`CloseSplit: unexpected outbox row state ${String(row_state)}`);
}

/**
 * Row P-5, B19 (4b contract): 03c's worker asks this at send for a `{ fill: 'buyer_id', ref: invoice_id }` block. One
 * read-only SELECT on `invoice_buyers`; `"<name>\n<type label>: <value>"`, or null with no row (→ the block's last 4).
 * The type label from the branch's accepted types (in memory), else the type code. Never logs, never throws with the
 * value.
 */
export function buyerIdFiller(db: Database.Database, ref: string): string | null {
  const r = db.prepare('SELECT buyer_name, id_type, id_value FROM invoice_buyers WHERE invoice_id = ?').get(ref) as
    | { buyer_name: string; id_type: string; id_value: string }
    | undefined;
  if (r === undefined) return null;
  const config = branchConfig();
  const types = config === null ? [] : (config.billing?.jurisdiction.rules ?? []).flatMap((x) => x.buyer_id.accepted_types);
  const label = types.find((x) => x.type === r.id_type)?.label ?? r.id_type;
  return `${r.buyer_name}\n${label}: ${r.id_value}`;
}

export function registerCloseSplit(app: FastifyInstance): void {
  commandRegistry(app).register(closeSplitCommand(app.log));
  // row P-5 (4b): the buyer block's filler (one slot per kind; registering again replaces it)
  registerDocumentFiller(BUYER_ID_FILL, buyerIdFiller);
}

/**
 * ⚠️ 05 v1.0.88 QA24-16 (1): an equal / amount share's invoice lines with the bill's 0-base live lines it does not list
 * (`lineBase` 0: a comped dish, a deal's part; never a return line), each at its live units less its returned units,
 * base 0 — in the bill's line order. The money of the invoice is unchanged (a 0 base adds no tax, no share). Pure.
 */
export function withZeroBaseLines(own: readonly ComputeSplitLine[], lines: readonly LineView[], returned: ReadonlyMap<string, number>): ComputeSplitLine[] {
  const listed = new Set(own.map((l) => l.order_item_id));
  const extra: ComputeSplitLine[] = [];
  for (const l of lines) {
    if (listed.has(l.order_item_id) || l.return_of !== null || lineBase(l) !== 0) continue;
    const units = Math.max(0, l.live_units - (returned.get(l.order_item_id) ?? 0));
    if (units === 0) continue;
    extra.push({ order_item_id: l.order_item_id, line_kind: l.line_kind, units, unit_price_minor: l.unit_price_minor ?? 0, base_minor: 0, discount_minor: 0, tax_profile_id: l.tax_profile_id });
  }
  if (extra.length === 0) return [...own];
  const at = new Map(lines.map((l, i) => [l.order_item_id, i]));
  return [...own, ...extra].sort((a, b) => (at.get(a.order_item_id) ?? -1) - (at.get(b.order_item_id) ?? -1));
}
