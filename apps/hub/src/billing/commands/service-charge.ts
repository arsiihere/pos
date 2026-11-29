// 05 §6.8 service charge, B8, ⚠️ 05 v1.0.41 DB-6 (owner 2026-11-29 DESK-BUILD, R4 / R2-2, G-30): the cashier adds /
// removes the charge on a dine-in bill with one tap — `SetServiceCharge { bill_ref, on }` under `take-payment`, never a
// request, always logged with who (`ServiceChargeSet`, audit `service_charge`). The rate is frozen at bill creation
// (`ChargeApplied { source: 'rule' }` when the branch sets `service_charge_default: 'on_dine_in'`, ensure bill); only
// SetServiceCharge (and the stored ChargeApplied / ChargeRemoved of older bills) moves it afterwards (`bills.sc_bp` /
// `sc_removed`, §5), never a read, print, split, merge or reopen (M-3). `RemoveServiceCharge` / `ApplyServiceCharge`
// stay registered as its aliases. The kind `remove_service_charge` is retired: nothing raises it; an open one is closed
// `obsolete` at hub start (`closeRetiredServiceChargeRequests`) and by the day-close appender; its `apply` stays for a
// stored request (01d v1.3.13 DN-5). "Applied" = not removed and a rate above 0 (owner R-61).
import { CHARGE_REMOVE_REASONS, computeBill, DomainError } from '@pos/domain';
import { ChargeRemoved, ChargeRemovedPayload, draftOf, ServiceChargeSet, ServiceChargeSetPayload, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import type { Writer } from '../../engine-host/writer.js';
import { orderLines } from '../../orders/exports.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { pendingVoids } from '../../voids/exports.js';
import { registerBillKindApply } from '../kinds/seam.js';
import type { BillRequestDetails, RemoveServiceChargeValues } from '../kinds/values.js';
import { billAccess, billComputeBase, billLines, ONE_OPEN_SPLIT, ORDERS_OF_BILL, ordersOfBillParams } from '../queries/bill.js';
import { billingAt, BillRef, ensureBill, openBillOf, type BillHead } from './ensure-bill.js';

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

/** ⚠️ 05 v1.0.41 DB-6: `{ bill_ref, on }`. */
export const SetServiceChargePayload = z.object({ bill_ref: BillRef, on: z.boolean() }).strict();
type SetPayload = z.infer<typeof SetServiceChargePayload>;

/**
 * ⚠️ 05 v1.0.41 DB-6 (owner 2026-11-29 DESK-BUILD, R4 / R2-2): the cashier's one tap. `take-payment` `allowed` or
 * `requires_approval`, never a request. Order: ensure bill (1) → dine-in only (`VALIDATION_FAILED { reason:
 * 'not_dine_in' }`: the spec's 422 is the foundation's 400, 02b AD-17 precedent) → CLOSED / absorbed → `409 BILL_NOT_OPEN` → a split closed (PARTLY_PAID) → `409 BILL_PARTLY_PAID`
 * (the charge is part of every split's base) → orders of the bill (1) → scope (C8, §6.1's take-payment rule) → already
 * in that state → `{ changed: false }` (on: also when `service_charge_bp.dine_in` is 0 now, owner R-61) → orderLines,
 * pendingVoids (2) → `ServiceChargeSet`. ≤ 4 statements; the screen re-reads the bill (owner R-60: no totals).
 */
function setServiceCharge(ctx: CommandCtx, bill_ref: BillRef, on: boolean): { events: EventDraft[]; result: unknown } {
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
  handle: (ctx, p: SetPayload) => setServiceCharge(ctx, p.bill_ref, p.on),
});

// ------------------------------------------------------------------------------------------------ the aliases

// ⚠️ 05 v1.0.41 DB-6: `RemoveServiceCharge` / `ApplyServiceCharge` stay registered as aliases of SetServiceCharge
// { on: false | true } under `take-payment` (no request). Their payloads are unchanged (old screens keep posting); the
// reason and note are not stored: ServiceChargeSet carries neither (DB-6 lists its fields).

export const RemoveServiceCharge = defineCommand({
  commandType: 'RemoveServiceCharge',
  payloadSchema: RemoveServiceChargePayload,
  sessionKind: 'device',
  permission: 'take-payment',
  approvable: true,
  hashOmit: ['note'], // row H-4, H16-7: the note never reaches payload_hash
  handle: (ctx, p: RemovePayload) => setServiceCharge(ctx, p.bill_ref, false),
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

// ------------------------------------------------------------------------------------------------ the retired kind

/** ⚠️ 05 v1.0.41 DB-6: the open `remove_service_charge` requests (1 statement, `alerts_open_kind`). */
const OPEN_RETIRED = `SELECT alert_id FROM alerts WHERE state = 'open' AND kind = 'remove_service_charge' ORDER BY raised_at, alert_id`;

/**
 * ⚠️ 05 v1.0.41 DB-6: at hub start every open `remove_service_charge` request closes `obsolete` (note
 * `service_charge_retired`): 1 read, then 01d's closeMany in the same writer transaction. Returns the closed ids.
 */
export function closeRetiredServiceChargeRequests(writer: Writer, now: number): string[] {
  return writer.run((tx) => {
    const open = tx.db.prepare(OPEN_RETIRED).all() as Array<{ alert_id: string }>; // 1
    if (open.length === 0) return [];
    tx.append(alerts.closeMany(alerts.tickCtx(tx, now), open.map((a) => ({ alert_id: a.alert_id, reason: 'obsolete' as const, note: 'service_charge_retired' }))));
    return open.map((a) => a.alert_id);
  }).result;
}

export function registerServiceCharge(app: FastifyInstance): void {
  commandRegistry(app).register(SetServiceCharge);
  commandRegistry(app).register(RemoveServiceCharge);
  commandRegistry(app).register(ApplyServiceCharge);
}
