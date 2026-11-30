// 05 §6.8 service charge, B8, ⚠️ 05 v1.0.41 DB-6 (owner 2026-11-29 DESK-BUILD, R4 / R2-2, G-30): the cashier adds /
// removes the charge on a dine-in bill with one tap — `SetServiceCharge { bill_ref, on }` under `take-payment`, never a
// request, always logged with who (`ServiceChargeSet`, audit `service_charge`). The rate is frozen at bill creation
// (`ChargeApplied { source: 'rule' }` when the branch sets `service_charge_default: 'on_dine_in'`, ensure bill); only
// SetServiceCharge (and the stored ChargeApplied / ChargeRemoved of older bills) moves it afterwards (`bills.sc_bp` /
// `sc_removed`, §5), never a read, print, split, merge or reopen (M-3). `RemoveServiceCharge` / `ApplyServiceCharge`
// stay registered as its aliases. "Applied" = not removed and a rate above 0 (owner R-61).
// ⚠️ 05 v1.0.47 R-Q2 / QA-5 (F15 BLOCKER): REMOVING the charge after the check bill was printed (`check_printed_at`
// set) raises the `remove_service_charge` request again (01d DN-5 kept it registered; its `apply` writes ChargeRemoved);
// a manager's answer applies it. Before the check bill it stays one tap; adding stays one tap; a holder of the approval
// right (`remove-service-charge` `allowed`) removes directly. The hub-start close of v1.0.41 is gone (the kind is live).
import { CHARGE_REMOVE_REASONS, computeBill, DomainError } from '@pos/domain';
import { ChargeRemoved, ChargeRemovedPayload, draftOf, ServiceChargeSet, ServiceChargeSetPayload, type AlertDetails, type AlertDisplay, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { tableLabel } from '../../kds/details.js';
import { orderLines } from '../../orders/exports.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { pendingVoids } from '../../voids/exports.js';
import { registerBillKindApply } from '../kinds/seam.js';
import type { BillRequestDetails, RemoveServiceChargeValues } from '../kinds/values.js';
import { billAccess, billComputeBase, billLines, ONE_OPEN_SPLIT, ORDERS_OF_BILL, ordersOfBillParams } from '../queries/bill.js';
import { billingAt, BillRef, ensureBill, openBillOf, requestIdentifier, type BillHead } from './ensure-bill.js';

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

export const ApplyServiceChargePayload = z.object({ bill_ref: BillRef, note: Note.optional() }).strict();
type ApplyPayload = z.infer<typeof ApplyServiceChargePayload>;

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

// ------------------------------------------------------------------------------------------------ SetServiceCharge

/**
 * ⚠️ 05 v1.0.41 DB-6: `{ bill_ref, on }`. ⚠️ 05 v1.0.47 QA-5 (additive): `reason_code?` / `note?` — the reason a removal
 * after the check bill asks with (as RemoveServiceCharge's; `other` needs a note); absent → the request's reason is
 * `other` with no note. Ignored when no request is raised (ServiceChargeSet carries neither, DB-6).
 */
export const SetServiceChargePayload = z
  .object({ bill_ref: BillRef, on: z.boolean(), reason_code: z.enum(CHARGE_REMOVE_REASONS).optional(), note: Note.optional() })
  .strict()
  .superRefine((p, rc) => {
    if (p.reason_code === 'other' && (p.note === undefined || p.note.trim() === '')) {
      rc.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: "note is required when reason_code is 'other'" });
    }
  });
type SetPayload = z.infer<typeof SetServiceChargePayload>;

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
  const name = branchConfig()?.floors.flatMap((f) => f.tables).find((t) => t.table_id === table)?.name ?? table;
  return tableLabel(name).slice(0, 40);
}

/**
 * ⚠️ 05 v1.0.47 R-Q2 / QA-5: the `remove_service_charge` request (§3.14; dedupe `remove_sc:<bill_id>`): values ids /
 * codes only (H3-5, H4-4), the note into `bill_texts` at raise (1 statement, a dedupe hit writes none); details =
 * the charge taken off, the reason, the bill's identifier. The requester's `remove-service-charge` grant
 * `requires_approval` → its approver roles; any other grant → the holders of `remove-service-charge` (the shape
 * VerifyPayment's reopen uses, DB-28). Answer `{ bill_id, pending: { alert_id } }`.
 */
function raiseRemoval(
  ctx: CommandCtx,
  head: BillHead,
  bill_id: string,
  staff_id: string,
  ask: RemoveAsk,
  amount_minor: number,
  events: EventDraft[],
): { events: EventDraft[]; result: unknown } {
  const has_note = ask.note !== undefined && ask.note.trim() !== '';
  const note_id = has_note ? ctx.ids.next() : null;
  const values: RemoveServiceChargeValues = { bill_id, reason_code: ask.reason_code, note_id, has_note };
  const table_code = tableCodeOf(head);
  const details: BillRequestDetails = { amount: amount_minor, reason: ask.reason_code, ...requestIdentifier(head, table_code) };
  const display: AlertDisplay = { kind_label_key: LABELS.lock, table_code, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
  const grant = ctx.directory.resolve(staff_id, 'remove-service-charge');
  const raised = alerts.raise(ctx, {
    kind: 'remove_service_charge',
    subject: { stream_type: 'bill', stream_id: bill_id },
    target: { kind: 'answerers' },
    values,
    details: details as AlertDetails,
    display,
    dedupe_key: `remove_sc:${bill_id}`,
    requester_staff_id: staff_id,
    request: grant.grant === 'requires_approval' ? { approver_role_ids: grant.approver_role_ids } : { holders: true },
  });
  if (!raised.deduped && note_id !== null) {
    ctx.tx.db.prepare(`INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`).run(note_id, ask.note); // 1
  }
  return { events: [...events, ...raised.events], result: { bill_id, pending: { alert_id: raised.alert_id } } };
}

/**
 * ⚠️ 05 v1.0.41 DB-6 (owner 2026-11-29 DESK-BUILD, R4 / R2-2): the cashier's one tap. `take-payment` `allowed` or
 * `requires_approval`, never a request. Order: ensure bill (1) → dine-in only (`VALIDATION_FAILED { reason:
 * 'not_dine_in' }`: the spec's 422 is the foundation's 400, 02b AD-17 precedent) → CLOSED / absorbed → `409 BILL_NOT_OPEN` → a split closed (PARTLY_PAID) → `409 BILL_PARTLY_PAID`
 * (the charge is part of every split's base) → orders of the bill (1) → scope (C8, §6.1's take-payment rule) → already
 * in that state → `{ changed: false }` (on: also when `service_charge_bp.dine_in` is 0 now, owner R-61) → orderLines,
 * pendingVoids (2) → `ServiceChargeSet`. ≤ 4 statements; the screen re-reads the bill (owner R-60: no totals).
 * ⚠️ 05 v1.0.47 R-Q2 / QA-5: `on: false` after the check bill by a tapper without `remove-service-charge` `allowed` →
 * the `remove_service_charge` request in place of the event (4 + 01d's raise, + 1 with a note).
 */
function setServiceCharge(ctx: CommandCtx, bill_ref: BillRef, on: boolean, ask: RemoveAsk = { reason_code: 'other', note: undefined }): { events: EventDraft[]; result: unknown } {
  const { head, events, created } = ensureBill(ctx, bill_ref); // 1
  if (head.order_type !== 'dine_in') throw new DomainError('VALIDATION_FAILED', { reason: 'not_dine_in' });
  const bill_id = requireOpen(head);
  if (head.state === 'partly_paid') throw new DomainError('BILL_PARTLY_PAID', { bill_id });
  const staff_id = ctx.actor.staffId;
  if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
  const config = branchConfig();
  if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const db = ctx.tx.db;
  const orders = db.prepare(ORDERS_OF_BILL).all({ ...ordersOfBillParams(head), bill_id: created ? null : bill_id }) as Array<{ order_id: string; placed_by: string }>; // 2
  billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);

  const { billing, rules } = billingAt(config, head.business_date);
  const rate_bp = billing.settings.service_charge_bp.dine_in;
  if (on === chargeApplied(head) || (on && rate_bp === 0)) return { events, result: { bill_id, changed: false } };

  // the trail amount: the open part's charge put on (after the change) or taken off (before it), default class
  const order_ids = orders.map((o) => o.order_id);
  const byOrder = orderLines(db, order_ids); // 3
  const voids = pendingVoids(db, order_ids); // 4
  const charged: BillHead = on ? { ...head, sc_bp: rate_bp, sc_removed: false } : head;
  const { input } = billComputeBase({ head: charged, billing, rules, lines: billLines(order_ids, byOrder), voids, splits: [ONE_OPEN_SPLIT] });
  const amount_minor = computeBill({ ...input, plan: { mode: 'none', split_no: ONE_OPEN_SPLIT.split_no }, payments: [] }).totals_default.service_charge_minor;
  // ⚠️ 05 v1.0.47 R-Q2 / QA-5: a removal after the check bill asks a manager, unless the tapper holds the right (+ the
  // raise, and the note's 1 statement with a note)
  if (!on && head.check_printed_at !== null && ctx.directory.resolve(staff_id, 'remove-service-charge').grant !== 'allowed') {
    return raiseRemoval(ctx, head, bill_id, staff_id, ask, amount_minor, events);
  }
  const payload = ServiceChargeSetPayload.parse({ bill_id, on, rate_bp: on ? rate_bp : head.sc_bp, amount_minor, by_staff_id: staff_id, device_id: ctx.actor.deviceId });
  events.push(draftOf(ServiceChargeSet, { stream_type: 'bill', stream_id: bill_id, payload, ...envelopeOf(ctx) }));
  return { events, result: { bill_id, changed: true } };
}

export const SetServiceCharge = defineCommand({
  commandType: 'SetServiceCharge',
  payloadSchema: SetServiceChargePayload,
  sessionKind: 'device',
  permission: 'take-payment',
  approvable: true, // DB-6: `requires_approval` sets it directly too (never a request)
  hashOmit: ['note'], // ⚠️ 05 v1.0.47 QA-5: the note never reaches payload_hash (row H-4)
  handle: (ctx, p: SetPayload) => setServiceCharge(ctx, p.bill_ref, p.on, { reason_code: p.reason_code ?? 'other', note: p.note }),
});

// ------------------------------------------------------------------------------------------------ the aliases

// ⚠️ 05 v1.0.41 DB-6: `RemoveServiceCharge` / `ApplyServiceCharge` stay registered as aliases of SetServiceCharge
// { on: false | true } under `take-payment` (no request). Their payloads are unchanged (old screens keep posting); the
// reason and note are not stored: ServiceChargeSet carries neither (DB-6 lists its fields). ⚠️ 05 v1.0.47 QA-5: a
// removal after the check bill asks a manager with them (the request's values / `bill_texts`).

export const RemoveServiceCharge = defineCommand({
  commandType: 'RemoveServiceCharge',
  payloadSchema: RemoveServiceChargePayload,
  sessionKind: 'device',
  permission: 'take-payment',
  approvable: true,
  hashOmit: ['note'], // row H-4, H16-7: the note never reaches payload_hash
  handle: (ctx, p: RemovePayload) => setServiceCharge(ctx, p.bill_ref, false, { reason_code: p.reason_code, note: p.note }),
});

export const ApplyServiceCharge = defineCommand({
  commandType: 'ApplyServiceCharge',
  payloadSchema: ApplyServiceChargePayload,
  sessionKind: 'device',
  permission: 'take-payment',
  approvable: true,
  hashOmit: ['note'], // row H-4, H16-7
  handle: (ctx, p: ApplyPayload) => setServiceCharge(ctx, p.bill_ref, true),
});

/**
 * §3.14 `apply` (approve only, H6-2 / H7-5): re-checks, read-only, the bill is OPEN / PARTLY_PAID and the charge
 * still applied (1 statement, openBillOf), else throws and the answer is refused; then `ChargeRemoved` with the
 * request's reason and note, its requester, this alert's id and the answerer as approver (01d: never `actor_id`).
 * Reject → [] (0 statements).
 */
export function applyRemoveServiceCharge(ctx: AlertApplyCtx<RemoveServiceChargeValues, BillRequestDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  const requester = ctx.alert.requester_staff_id;
  if (requester === null) throw new Error(`remove_service_charge ${ctx.alert.alert_id}: a request always has a requester`);
  const { head, missing } = openBillOf(ctx.tx.db, { bill_id: v.bill_id }, ctx.state.business_day?.business_date ?? null); // 1
  if (missing) throw new DomainError('BILL_NOT_FOUND', { bill_id: v.bill_id });
  requireOpen(head);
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
    }),
  ];
}

// 05 §3.14, PL-5 seam (task 9 reviewers' rule): module top level, a module-level function, never a closure.
registerBillKindApply('remove_service_charge', { apply: applyRemoveServiceCharge });

export function registerServiceCharge(app: FastifyInstance): void {
  commandRegistry(app).register(SetServiceCharge);
  commandRegistry(app).register(RemoveServiceCharge);
  commandRegistry(app).register(ApplyServiceCharge);
}
