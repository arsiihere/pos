// ⚠️ 05 v1.0.56 L3 (lead 2026-12-02, R5-45; 01d v1.3.17 DN-10): `GET /queries/request-note?alert_id=` — the reason
// code and the note the cashier gave for a manager request, for the approver's card (every manager request that has
// one: a payment removal, a discount, a service-charge removal, a reopen, a comp removal, closing without a buyer
// id, petty cash, a petty settle, a return; a cash difference reads DB-44's `variance-reason`, folded in here so one
// read serves every card). Notes stay in the hub-only `bill_texts` (H3-5): the alert's values carry the note's key
// (`note_id`, a petty entry's `entry_id`, a removal's `payment_id`) and `has_note`, never the text.
// Permission: the request's requester, or a person who may answer it now (01d §3.3 `mayAnswer` over the stored
// request part); anyone else → 403 PERMISSION_DENIED, after the request is found. Not a 05 manager request → 404
// ALERT_NOT_FOUND. Statements: the request (1), its note (1, only with a note), ⚠️ 05 v1.0.58 QA6-12 a removal's
// payment (1) = 1 – 3 (a cash difference: DB-44's 2 / 3); ⚠️ 05 v1.0.59 QA7-11 a discount's bill now / after (≤ 10, below);
// ⚠️ 05 v1.0.61 QA8-16 a return's paid-by modes (1).
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { mayAnswer, type AlertRequestPart } from '../../alerts/targets.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { openBillOf } from '../commands/ensure-bill.js';
import { priceOf } from '../commands/discount.js';
import { hubBilling } from '../defaults.js';
import { varianceReason } from './variance-reason.js';
import { invoiceModeIdsSql } from './invoice-modes.js';

export const RequestNoteQuery = z.object({ alert_id: z.string().min(1).max(64) }).strict();

export interface RequestNote {
  alert_id: string;
  kind: string;
  /** the request's reason code as asked (a removal's `wrong_amount`, …); null when the kind has none */
  reason_code: string | null;
  /** the note's text (bill_texts); null without one */
  note: string | null;
  /**
   * ⚠️ 05 v1.0.58 QA6-12 (R6-12; additive, R29): a payment removal's payment — its method (the mode as the owner named
   * it, with its kind) and who took it, so the approver's card says "Cash · taken by Ali · Rs 500". Only on
   * `remove_payment`; absent on every other kind.
   */
  payment?: { mode_id: string; mode_name: string; mode_kind: string | null; wallet: string | null; amount_minor: number; taken_by_name: string | null; taken_at: number; /** ⚠️ 05 v1.0.106 PC-6 (R29): only on a give-back */ direction?: 'out' };
  /**
   * ⚠️ 05 v1.0.59 QA7-11 (R7-11; additive, R29): a discount request's bill as it is now and with this discount instead
   * of the one it has (the hub's own compute, cash totals): "Replaces the Rs 500 discount · Bill Rs now → Rs after".
   * Only on `discount` while its bill is open; absent otherwise.
   */
  /** ⚠️ 05 v1.0.61 QA8-24 (additive): `base_minor` = the pre-tax subtotal the card's percent is of (05 v1.0.47 QA-15) */
  discount?: { now_minor: number; after_minor: number; discount_minor: number; replaces_minor: number | null; base_minor: number };
  /**
   * ⚠️ 05 v1.0.61 QA8-16 (R8-16; additive, R29): a return's bill was paid by — each method once, in the order taken (the
   * mode as the owner named it, with its kind), so the card says "Paid by Card · HBL". Only on `return_items` and
   * (⚠️ 05 v1.0.65 QA10-4) `reopen_bill`.
   */
  paid_by?: Array<{ mode_id: string; mode_name: string; mode_kind: string | null; wallet: string | null }>;
}

/** the key the kind's note is stored under in `bill_texts`, from the request's values */
const NOTE_KEY: Readonly<Record<string, (v: Record<string, unknown>) => unknown>> = {
  discount: (v) => v.note_id,
  remove_service_charge: (v) => v.note_id,
  reopen_bill: (v) => v.note_id,
  remove_comp: (v) => v.note_id,
  close_without_buyer_id: (v) => v.note_id,
  petty_settle: (v) => v.note_id,
  return_items: (v) => v.note_id,
  petty_cash: (v) => v.entry_id,
  remove_payment: (v) => v.payment_id,
};

/**
 * ⚠️ 05 v1.0.88 QA23-8 (rest): the ONE rule "the note of this request" — its `bill_texts` key, or null (no note typed,
 * or a kind without one). The approver's dialog (request-note below) and the Activity log's "Money request asked" row
 * (audit/queries.ts) both read it, so the row shows the note the dialog showed.
 */
export function requestNoteKey(kind: string, values: Record<string, unknown>): string | null {
  const key = values.has_note === true && Object.hasOwn(NOTE_KEY, kind) ? NOTE_KEY[kind]!(values) : null;
  return typeof key === 'string' ? key : null;
}

const REQUEST = `SELECT kind, values_json, request_json, requester_staff_id FROM alerts WHERE alert_id = ?`;
const NOTE = `SELECT text FROM bill_texts WHERE subject_id = ? AND field = 'note'`;
/** ⚠️ 14 v0.3 P-24: a supplier's payment keeps its note in `supplier_texts` (08e P7-03) */
const SUPPLIER_NOTE = `SELECT text FROM supplier_texts WHERE subject_id = ? AND field = 'note'`;
const PAYMENT = `SELECT mode_id, amount_minor, direction, taken_by_staff_id, added_at FROM bill_payments WHERE payment_id = ?`;
// ⚠️ 05 v1.0.61 QA8-16: the modes a bill was paid by, each once, first taken first (a reopen: the whole bill)
const PAID_BY = `SELECT mode_id FROM bill_payments WHERE bill_id = ? AND direction = 'in' AND removed_at IS NULL GROUP BY mode_id ORDER BY MIN(added_at), mode_id`;
// ⚠️ 05 v1.0.88 QA24-13: a return names the payment of the receipt it returns (invoice-modes.ts, the desk's rule too)
const RECEIPT_PAID_BY = invoiceModeIdsSql('?');

export function requestNote(ctx: QueryCtx, alert_id: string): RequestNote {
  const row = ctx.db.prepare(REQUEST).get(alert_id) as { kind: string; values_json: string; request_json: string | null; requester_staff_id: string | null } | undefined; // 1
  if (row === undefined || row.request_json === null || (row.kind !== 'shift_variance' && !Object.hasOwn(NOTE_KEY, row.kind))) {
    throw new DomainError('ALERT_NOT_FOUND', { alert_id });
  }
  if (row.kind === 'shift_variance') {
    const v = varianceReason(ctx, alert_id);
    return { alert_id, kind: row.kind, reason_code: v.reason_code, note: v.note };
  }
  const caller = ctx.session?.staff_id ?? null;
  const request = JSON.parse(row.request_json) as AlertRequestPart;
  if (caller === null || (caller !== row.requester_staff_id && !mayAnswer(ctx.directory, request, row.requester_staff_id, caller).ok)) {
    throw new DomainError('PERMISSION_DENIED', { permission: 'answer-request' });
  }
  const values = JSON.parse(row.values_json) as Record<string, unknown>;
  const reason_code = typeof values.reason_code === 'string' ? values.reason_code : null;
  const key = requestNoteKey(row.kind, values);
  const note = key !== null ? ((ctx.db.prepare(NOTE).pluck().get(key) as string | undefined) ?? null) : null; // 2
  if (row.kind === 'petty_cash' && typeof values.supplier_id === 'string') return { alert_id, kind: row.kind, reason_code, note: (ctx.db.prepare(SUPPLIER_NOTE).pluck().get(values.entry_id) as string | undefined) ?? null }; // 2
  if (row.kind === 'discount') return { alert_id, kind: row.kind, reason_code, note, ...discountNow(ctx, values) };
  // ⚠️ 05 v1.0.65 QA10-4 (R10-4): a reopen names the bill's payment methods too ("Paid by Card · HBL"), the same read
  if ((row.kind === 'return_items' || row.kind === 'reopen_bill') && typeof values.bill_id === 'string') {
    // QA8-16: the money the return reverses, named as paid (+1 statement, a return / a reopen only)
    const ids = (row.kind === 'return_items' && typeof values.invoice_id === 'string' ? ctx.db.prepare(RECEIPT_PAID_BY).pluck().all(values.invoice_id) : ctx.db.prepare(PAID_BY).pluck().all(values.bill_id)) as string[]; // 3
    const modes = ctx.branchConfig === null ? [] : hubBilling(ctx.branchConfig).settings.payment_modes;
    const paid_by = ids.map((mode_id) => {
      const mode = modes.find((m) => m.mode_id === mode_id);
      return { mode_id, mode_name: mode?.name ?? mode_id, mode_kind: mode?.kind ?? null, wallet: (mode as { wallet?: string } | undefined)?.wallet ?? null };
    });
    return { alert_id, kind: row.kind, reason_code, note, paid_by };
  }
  if (row.kind !== 'remove_payment' || typeof values.payment_id !== 'string') return { alert_id, kind: row.kind, reason_code, note };
  // QA6-12: the payment's method and payer (+1 statement, a removal only)
  const pay = ctx.db.prepare(PAYMENT).get(values.payment_id) as { mode_id: string; amount_minor: number; direction: 'in' | 'out'; taken_by_staff_id: string; added_at: number } | undefined; // 3
  if (pay === undefined) return { alert_id, kind: row.kind, reason_code, note };
  const mode = ctx.branchConfig === null ? undefined : hubBilling(ctx.branchConfig).settings.payment_modes.find((m) => m.mode_id === pay.mode_id);
  return {
    alert_id,
    kind: row.kind,
    reason_code,
    note,
    payment: {
      mode_id: pay.mode_id,
      mode_name: mode?.name ?? pay.mode_id,
      mode_kind: mode?.kind ?? null,
      wallet: (mode as { wallet?: string } | undefined)?.wallet ?? null,
      amount_minor: pay.amount_minor,
      taken_by_name: ctx.directory.get(pay.taken_by_staff_id)?.display_name ?? null,
      taken_at: pay.added_at,
      ...(pay.direction === 'out' ? { direction: 'out' as const } : {}),
    },
  };
}

/**
 * ⚠️ 05 v1.0.59 QA7-11 (R7-11): the discount request's bill now and after, priced as ApplyDiscount prices it
 * (`priceOf`, the bill's own pricing): openBillOf (1, + ≤ 1) and priceOf (3, + 1 reopened) once for the asked discount
 * and once for the bill's own (only when it has one) — ≤ 10 statements, whatever the bill's size. A bill no longer open,
 * or a discount the compute refuses now → nothing (the card shows the request's own amount).
 */
function discountNow(ctx: QueryCtx, values: Record<string, unknown>): { discount?: NonNullable<RequestNote['discount']> } {
  const { bill_id, kind, value } = values;
  if (typeof bill_id !== 'string' || (kind !== 'amount' && kind !== 'percent') || typeof value !== 'number') return {};
  try {
    const { head, missing } = openBillOf(ctx.db, { bill_id }, ctx.state.business_day?.business_date ?? null);
    if (missing || head.state === 'closed' || head.absorbed) return {};
    const asked = priceOf(ctx.db, head, false, { kind, value });
    const own = head.discount === null ? null : priceOf(ctx.db, head, false, { kind: head.discount.kind, value: head.discount.value });
    return { discount: { now_minor: own === null ? asked.total_before_minor : own.totals.total_minor, after_minor: asked.totals.total_minor, discount_minor: asked.amount_minor, replaces_minor: own === null ? null : own.amount_minor, base_minor: asked.base_before_minor } };
  } catch {
    return {};
  }
}

export function registerRequestNoteQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'request-note',
      sessionKind: 'device',
      session: 'required',
      querySchema: RequestNoteQuery,
      handle(ctx: QueryCtx, q) {
        return { data: requestNote(ctx, q.alert_id) };
      },
    }),
  );
}
