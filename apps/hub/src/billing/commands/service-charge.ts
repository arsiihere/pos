// 05 §6.8 service charge, B8. ⚠️ 05 v1.0.50 S7 (owner 2026-11-30, final; replaces DB-6's one tap, QA-5's after-print
// special case and R-Q2): ONE branch setting decides the charge — on → every bill opens with it at the branch's rate
// (`ChargeApplied { source: 'rule' }`, ensure bill; frozen for the bill), off → none. The cashier never adds or removes
// it: `SetServiceCharge` and `ApplyServiceCharge` are removed (an old event `ServiceChargeSet` stays readable, R29).
// Removing it from ONE bill is a manager request like a discount: `RemoveServiceCharge { bill_ref, reason_code, note? }`
// under `remove-service-charge` (approvable) — `requires_approval` raises the `remove_service_charge` request
// (approved on the manager's own device; `apply` writes ChargeRemoved), `allowed` removes directly. Either way one
// trail row `service_charge_removed`: who asked, who approved, the amount. "Applied" = not removed and a rate above 0
// (owner R-61).
import { seatingCode } from '../identifier.js';
import { CHARGE_REMOVE_REASONS, computeBill, DomainError } from '@pos/domain';
import { ChargeRemoved, ChargeRemovedPayload, draftOf, type AlertDetails, type AlertDisplay, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { orderLines } from '../../orders/exports.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { pendingVoids } from '../../voids/exports.js';
import { requireDeliveryNotFrozen } from '../delivery-locks.js';
import { registerBillKindApply } from '../kinds/seam.js';
import type { BillRequestDetails, RemoveServiceChargeValues } from '../kinds/values.js';
import { billAccess, billComputeBase, billLines, ONE_OPEN_SPLIT, ORDERS_OF_BILL, ordersOfBillParams } from '../queries/bill.js';
import { billingForBill, BillRef, ensureBill, openBillOf, requestIdentifier, type BillHead } from './ensure-bill.js';

// ------------------------------------------------------------------------------------------------ payloads

/** §4.4: `note` ≤ 200, required whenever the reason code is `other`. */
const Note = z.string().max(200);

export const RemoveServiceChargePayload = z
  .object({ bill_ref: BillRef, reason_code: z.enum(CHARGE_REMOVE_REASONS), note: Note.optional() })
  .strict()
  .superRefine((p, rc) => {
    if (p.reason_code === 'other' && (p.note === undefined || p.note.trim() === '')) {
      rc.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: "note is required when reason_code is 'other'" });
    }
  });
type RemovePayload = z.infer<typeof RemoveServiceChargePayload>;

// ------------------------------------------------------------------------------------------------ shared steps

/** §3.2 / §9: the charge changes only on an OPEN / PARTLY_PAID bill that is not absorbed (0 statements). */
function requireOpen(head: BillHead): string {
  if (head.state === 'closed' || head.absorbed || head.bill_id === null) {
    throw new DomainError('BILL_NOT_OPEN', { bill_id: head.bill_id, state: head.absorbed ? 'absorbed' : head.state });
  }
  return head.bill_id;
}

/** Owner R-61: a charge is applied while it is not removed and its rate is above 0 (a bill opened at rate 0 has none). */
const chargeApplied = (head: BillHead): boolean => !head.sc_removed && head.sc_bp > 0;

const envelopeOf = (ctx: CommandCtx) => ({ occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });

function removedDraft(ctx: CommandCtx, p: ChargeRemovedPayload): EventDraft {
  return draftOf(ChargeRemoved, { stream_type: 'bill', stream_id: p.bill_id, payload: ChargeRemovedPayload.parse(p), ...envelopeOf(ctx) });
}

// ------------------------------------------------------------------------------------------------ RemoveServiceCharge

/** What a removal asks with when it needs a manager (QA-5): the reason code and the note (text written at raise, H3-5). */
interface RemoveAsk {
  reason_code: (typeof CHARGE_REMOVE_REASONS)[number];
  note: string | undefined;
}

const LABELS = { lock: 'alert.remove_service_charge.lock' } as const;

/** §3.12 lock-safe label: the seating's primary table by its config name (02b comp precedent); a key bill has none. */
function tableCodeOf(head: BillHead): string | null {
  const table = head.seating?.primary_table_id;
  if (table === undefined || head.scope !== 'seating') return null;
  // ⚠️ 05 v1.0.60 QA7-27 (R7-27): every table of the seating ("T4 + T5"), never the primary alone
  return seatingCode(head.seating?.table_ids ?? [table]);
}

/**
 * ⚠️ 05 v1.0.50 S7: the `remove_service_charge` request (§3.14; dedupe `remove_sc:<bill_id>`), as a discount's: values
 * ids / codes only (H3-5, H4-4), the note into `bill_texts` at raise (1 statement, a dedupe hit writes none); details =
 * the charge taken off (the trail's amount), the reason, the bill's identifier; the requester's approver roles. Answer
 * `{ bill_id, pending: { alert_id } }`.
 */
function raiseRemoval(
  ctx: CommandCtx,
  head: BillHead,
  bill_id: string,
  staff_id: string,
  ask: RemoveAsk,
  amount_minor: number,
  approver_role_ids: string[],
  events: EventDraft[],
): { events: EventDraft[]; result: unknown } {
  const has_note = ask.note !== undefined && ask.note.trim() !== '';
  const note_id = has_note ? ctx.ids.next() : null;
  const values: RemoveServiceChargeValues = { bill_id, reason_code: ask.reason_code, note_id, has_note };
  const table_code = tableCodeOf(head);
  const details: BillRequestDetails = { amount: amount_minor, reason: ask.reason_code, ...requestIdentifier(head, table_code) };
  const display: AlertDisplay = { kind_label_key: LABELS.lock, table_code, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
  const raised = alerts.raise(ctx, {
    kind: 'remove_service_charge',
    subject: { stream_type: 'bill', stream_id: bill_id },
    target: { kind: 'answerers' },
    values,
    details: details as AlertDetails,
    display,
    dedupe_key: `remove_sc:${bill_id}`,
    requester_staff_id: staff_id,
    request: { approver_role_ids },
  });
  if (!raised.deduped && note_id !== null) {
    ctx.tx.db.prepare(`INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`).run(note_id, ask.note); // 1
  }
  return { events: [...events, ...raised.events], result: { bill_id, pending: { alert_id: raised.alert_id } } };
}

/**
 * ⚠️ 05 v1.0.50 S7: removing the charge from ONE bill. Order: the grant (`remove-service-charge`, the pipeline: 403
 * not granted) → ensure bill (1) → CLOSED / absorbed → 409 BILL_NOT_OPEN → a split closed → 409 BILL_PARTLY_PAID → not
 * applied → 409 SERVICE_CHARGE_NOT_APPLIED → orders of the bill (1) → scope (C8, take-payment's rule) → orderLines,
 * pendingVoids (2) for the amount → `requires_approval`: the request; `allowed`: ChargeRemoved directly (requester =
 * the caller, no approver). ≤ 4 statements + 01d's raise (+ 1 with a note).
 */
function removeServiceCharge(ctx: CommandCtx, p: RemovePayload): { events: EventDraft[]; result: unknown } {
  const { head, events, created } = ensureBill(ctx, p.bill_ref); // 1
  const bill_id = requireOpen(head);
  requireDeliveryNotFrozen(ctx.tx.db, head.bill_key); // ⚠️ 12 v1.10 CH-5 (QA R-55): 0 statements off a delivery, 1 on one
  if (head.state === 'partly_paid') throw new DomainError('BILL_PARTLY_PAID', { bill_id });
  if (!chargeApplied(head)) throw new DomainError('SERVICE_CHARGE_NOT_APPLIED', { bill_id });
  const staff_id = ctx.actor.staffId;
  if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'remove-service-charge', grant: 'not_granted' });
  const config = branchConfig();
  if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const db = ctx.tx.db;
  const orders = db.prepare(ORDERS_OF_BILL).all({ ...ordersOfBillParams(head), bill_id: created ? null : bill_id }) as Array<{ order_id: string; placed_by: string }>; // 2
  billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);

  // the trail amount: the open part's charge taken off, default class
  const { billing, rules } = billingForBill(db, config, head);
  const order_ids = orders.map((o) => o.order_id);
  const byOrder = orderLines(db, order_ids); // 3
  const voids = pendingVoids(db, order_ids); // 4
  const { input } = billComputeBase({ head, billing, rules, lines: billLines(order_ids, byOrder), voids, splits: [ONE_OPEN_SPLIT] });
  const amount_minor = computeBill({ ...input, plan: { mode: 'none', split_no: ONE_OPEN_SPLIT.split_no }, payments: [] }).totals_default.service_charge_minor;
  const ask: RemoveAsk = { reason_code: p.reason_code, note: p.note };
  if (ctx.permission !== null && ctx.permission.grant === 'requires_approval') {
    return raiseRemoval(ctx, head, bill_id, staff_id, ask, amount_minor, ctx.permission.approver_role_ids, events);
  }
  const has_note = p.note !== undefined && p.note.trim() !== '';
  const note_id = has_note ? ctx.ids.next() : null;
  if (note_id !== null) db.prepare(`INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`).run(note_id, p.note); // +1
  events.push(
    removedDraft(ctx, { bill_id, charge: 'service', reason_code: p.reason_code, has_note, note_id, requester_staff_id: staff_id, approver_staff_id: null, alert_id: null, amount_minor }),
  );
  return { events, result: { bill_id, changed: true } };
}

export const RemoveServiceCharge = defineCommand({
  commandType: 'RemoveServiceCharge',
  payloadSchema: RemoveServiceChargePayload,
  sessionKind: 'device',
  permission: 'remove-service-charge',
  approvable: true,
  hashOmit: ['note'], // row H-4, H16-7: the note never reaches payload_hash
  handle: (ctx, p: RemovePayload) => removeServiceCharge(ctx, p),
});

/**
 * §3.14 `apply` (approve only, H6-2 / H7-5): re-checks, read-only, the bill is OPEN / PARTLY_PAID and the charge
 * still applied (1 statement, openBillOf), else throws and the answer is refused; then `ChargeRemoved` with the
 * request's reason and note, its requester, this alert's id, the answerer as approver (01d: never `actor_id`) and
 * (⚠️ 05 v1.0.50 S7) the amount the request carries. Reject → [] (0 statements).
 */
export function applyRemoveServiceCharge(ctx: AlertApplyCtx<RemoveServiceChargeValues, BillRequestDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  const requester = ctx.alert.requester_staff_id;
  if (requester === null) throw new Error(`remove_service_charge ${ctx.alert.alert_id}: a request always has a requester`);
  const { head, missing } = openBillOf(ctx.tx.db, { bill_id: v.bill_id }, ctx.state.business_day?.business_date ?? null); // 1
  if (missing) throw new DomainError('BILL_NOT_FOUND', { bill_id: v.bill_id });
  requireOpen(head);
  requireDeliveryNotFrozen(ctx.tx.db, head.bill_key); // ⚠️ 12 v1.10 CH-5 (QA R-55): refused, the request stays open
  // owner R-58 (05 v1.0.12 §9): the charge was removed meanwhile (e.g. a direct remove while this request was open)
  if (!chargeApplied(head)) throw new DomainError('SERVICE_CHARGE_NOT_APPLIED', { bill_id: v.bill_id });
  return [
    removedDraft(ctx, {
      bill_id: v.bill_id,
      charge: 'service',
      reason_code: v.reason_code,
      has_note: v.has_note,
      note_id: v.note_id,
      requester_staff_id: requester,
      approver_staff_id: answer.answerer_staff_id,
      alert_id: ctx.alert.alert_id,
      ...(ctx.alert.details === null ? {} : { amount_minor: ctx.alert.details.amount }),
    }),
  ];
}

// 05 §3.14, PL-5 seam (task 9 reviewers' rule): module top level, a module-level function, never a closure.
registerBillKindApply('remove_service_charge', { apply: applyRemoveServiceCharge });

export function registerServiceCharge(app: FastifyInstance): void {
  // ⚠️ 05 v1.0.50 S7: SetServiceCharge / ApplyServiceCharge are removed (the cashier never adds or removes the charge)
  commandRegistry(app).register(RemoveServiceCharge);
}
