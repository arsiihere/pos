// ⚠️ 05 v1.0.41 DB-4, DB-5 (owner 2026-11-29 DESK-BUILD; R2, R3): the manager's money checks of the cash desk.
// - `VerifyPayment { payment_id, outcome, note? }` (DB-4; `close-shift-for-others` allowed — the pipeline, 403 before any
//   read): 404 PAYMENT_NOT_FOUND (unknown) → 403 PERMISSION_DENIED { reason: 'own_payment' } (the payment's own taker)
//   → 409 PAYMENT_NOT_VERIFIABLE { reason: 'removed' | 'not_to_verify' } (removed; not a static QR `in`) → the same
//   outcome as the current one → `{ changed: false }` (nothing written) → `PaymentVerified` (a later answer replaces an
//   earlier one: "flagged" can become "verified"). Statements ≤ 3: the payment with its answer (1), the note (1).
//   ⚠️ DB-28 (round 2, G-23) "Not received": a `flagged` answer also raises the `reopen_bill` request for the payment's
//   bill with reason `payment_not_received` (reopen-bill.ts notReceivedReopen: holders of `reopen-bill`, never the
//   flagger; skipped when a reopen request for the bill is open or the bill cannot reopen) — + ≤ 5 and 01d's raise.
// - ⚠️ 05 v1.0.50 S1: `RecordCardSettlement { mode_id, typed_total_minor, note? }` per card METHOD (was per machine:
//   `{ machine_id, machine_total_minor }`; event `CardMethodSettlementRecorded`). Below, read "machine" as "card method".
// - `RecordCardSettlement { machine_id, machine_total_minor, note? }` (DB-5; `close-shift-for-others` allowed; business
//   day open): 422 CONFIG_REFERENCE_INVALID { field: 'machine_id' } (not a card machine of the branch) →
//   ⚠️ DB-28: a non-zero difference with no note → 400 VALIDATION_FAILED { field: 'note' } (after the POS total) →
//   `CardSettlementRecorded` with `pos_total` = Σ net card-kind payments of the day session on that machine (1
//   statement); re-recording before the close replaces it. Statements ≤ 2: the total (1), the note (1).
//   ⚠️ 05 v1.0.47 R-Q4 (QA-6; F27, F28, F33, F48): `outcome: 'not_received'` with `reason_code` (`not_in_account` |
//   `wrong_amount` | `other`, required; `other` needs a note) does it all in this one transaction, past the same
//   refusals: the bill, when the payment's split is closed (a CLOSED bill, or a closed split of a PARTLY_PAID one), is
//   reopened directly by the verifier (reopen-bill.ts reopenNotReceived: a corrections reopen with its credit note, no
//   request; its refusals refuse the answer), then `PaymentRemoved` v2 { reason_code: 'payment_not_received',
//   not_received_reason } (its note in `bill_texts` under the payment_id, as every removal's): the bill is back in To
//   pay with that amount due, the shift / To verify / X / Z drop it (the removed payment's folds), and the audit row is
//   `payment_not_received`. No PaymentVerified, no request. Statements: the payment (1), the note (1), the reopen (5).
// Notes go to the hub-only `bill_texts` under `note_id` (H3-5), never hashed (`hashOmit`).
import { DomainError, VERIFY_OUTCOMES } from '@pos/domain';
import {
  CardMethodSettlementRecorded,
  CardMethodSettlementRecordedPayload,
  draftOf,
  NOT_RECEIVED_REASONS,
  PaymentRemovedPayloadV2,
  PaymentRemovedV2,
  PaymentVerified,
  PaymentVerifiedPayload,
  type EventDraft,
} from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { posCardTotal } from '../queries/desk-money.js';
import { notReceivedReopen, reopenNotReceived } from './reopen-bill.js';

/** H16-13: money caps scaled for any currency. */
const MAX_MINOR = Math.min(1e12, Number.MAX_SAFE_INTEGER);
const Note = z.string().min(1).max(200).optional();

function noteOf(ctx: CommandCtx, note: string | undefined): string | null {
  const text = note?.trim();
  if (text === undefined || text === '') return null;
  const note_id = ctx.ids.next();
  ctx.tx.db.prepare(`INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`).run(note_id, text);
  return note_id;
}

// ------------------------------------------------------------------------------------------------ VerifyPayment

/** ⚠️ 05 v1.0.47 R-Q4: + `not_received` (with its required `reason_code`; `other` needs a note). */
export const VerifyPaymentPayload = z
  .object({
    payment_id: z.string().min(1),
    outcome: z.enum([...VERIFY_OUTCOMES, 'not_received']),
    reason_code: z.enum(NOT_RECEIVED_REASONS).optional(),
    note: Note,
  })
  .strict()
  .superRefine((p, rc) => {
    if (p.outcome === 'not_received' && p.reason_code === undefined) rc.addIssue({ code: 'custom', path: ['reason_code'], message: 'reason_code is required for not_received' });
    if (p.outcome !== 'not_received' && p.reason_code !== undefined) rc.addIssue({ code: 'custom', path: ['reason_code'], message: 'reason_code only with not_received' });
    if (p.reason_code === 'other' && (p.note === undefined || p.note.trim() === '')) rc.addIssue({ code: 'custom', path: ['note'], message: "note is required when reason_code is 'other'" });
  });
export type VerifyPaymentPayload = z.infer<typeof VerifyPaymentPayload>;

// ⚠️ 05 v1.0.47 R-Q4: + the payment's facts PaymentRemoved copies (R-44) and its split's state — still 1 statement
const PAYMENT_TO_VERIFY = `
SELECT p.payment_id, p.bill_id, p.taken_by_staff_id, p.removed_at, p.verify_state, v.outcome,
       p.split_no, p.shift_id, p.mode_id, p.payment_class, p.direction, p.amount_minor, p.tendered_minor,
       b.state AS bill_state, s.state AS split_state
  FROM bill_payments p LEFT JOIN payment_verifications v ON v.payment_id = p.payment_id
  JOIN bills b ON b.bill_id = p.bill_id
  LEFT JOIN bill_splits s ON s.bill_id = p.bill_id AND s.split_no = p.split_no
 WHERE p.payment_id = ?`;

interface ToVerifyRow {
  payment_id: string;
  bill_id: string;
  taken_by_staff_id: string;
  removed_at: number | null;
  verify_state: string | null;
  outcome: string | null;
  split_no: number;
  shift_id: string;
  mode_id: string;
  payment_class: 'cash' | 'digital';
  direction: 'in' | 'out';
  amount_minor: number;
  tendered_minor: number | null;
  bill_state: 'open' | 'partly_paid' | 'closed';
  /** null: the bill has one implicit split (no bill_splits row) */
  split_state: 'open' | 'closed' | null;
}

/**
 * ⚠️ 05 v1.0.47 R-Q4: "Not received" — the reopen (when the payment's split is closed) then the removal, one
 * transaction. The verifier is the actor of both.
 */
function notReceived(ctx: CommandCtx, row: ToVerifyRow, staff_id: string, p: VerifyPaymentPayload): EventDraft[] {
  const splitClosed = row.bill_state === 'closed' || row.split_state === 'closed';
  const reopen = splitClosed ? reopenNotReceived(ctx, row.bill_id, staff_id) : []; // 5
  const note = p.note?.trim();
  const has_note = note !== undefined && note !== '';
  // H3-5: the note in bill_texts under the payment_id, as every removal's; the event carries has_note only
  if (has_note) ctx.tx.db.prepare(`INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`).run(row.payment_id, note); // +1
  const payload = PaymentRemovedPayloadV2.parse({
    payment_id: row.payment_id,
    bill_id: row.bill_id,
    split_no: row.split_no,
    reason_code: 'payment_not_received',
    not_received_reason: p.reason_code,
    has_note,
    shift_id: row.shift_id,
    mode_id: row.mode_id,
    payment_class: row.payment_class,
    direction: row.direction,
    amount_minor: row.amount_minor,
    change_minor: row.tendered_minor === null ? 0 : row.tendered_minor - row.amount_minor,
    taken_by_staff_id: row.taken_by_staff_id,
    approver_staff_id: null,
    alert_id: null,
  });
  const removed = draftOf(PaymentRemovedV2, { stream_type: 'bill', stream_id: row.bill_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId });
  return [...reopen, removed];
}

export const VerifyPayment = defineCommand({
  commandType: 'VerifyPayment',
  payloadSchema: VerifyPaymentPayload,
  sessionKind: 'device',
  permission: 'close-shift-for-others',
  hashOmit: ['note'],
  handle(ctx, p) {
    const staff_id = ctx.actor.staffId;
    if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others', grant: 'not_granted' });
    const row = ctx.tx.db.prepare(PAYMENT_TO_VERIFY).get(p.payment_id) as ToVerifyRow | undefined; // 1
    if (row === undefined) throw new DomainError('PAYMENT_NOT_FOUND', { payment_id: p.payment_id });
    if (row.taken_by_staff_id === staff_id) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others', reason: 'own_payment' });
    if (row.removed_at !== null) throw new DomainError('PAYMENT_NOT_VERIFIABLE', { reason: 'removed' });
    if (row.verify_state === null) throw new DomainError('PAYMENT_NOT_VERIFIABLE', { reason: 'not_to_verify' });
    // ⚠️ 05 v1.0.47 R-Q4: "Not received" removes the payment (and reopens its closed bill) — no PaymentVerified
    if (p.outcome === 'not_received') return { events: notReceived(ctx, row, staff_id, p), result: { payment_id: row.payment_id, outcome: p.outcome, changed: true } };
    if (row.outcome === p.outcome) return { events: [], result: { payment_id: row.payment_id, outcome: p.outcome, changed: false } };
    const note_id = noteOf(ctx, p.note); // +1
    const payload = PaymentVerifiedPayload.parse({ payment_id: row.payment_id, bill_id: row.bill_id, outcome: p.outcome, by_staff_id: staff_id, note_id });
    const event = draftOf(PaymentVerified, { stream_type: 'bill', stream_id: row.bill_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId });
    // ⚠️ DB-28 "Not received": a flag also raises the bill's reopen request (≤ 5 + 01d's raise; none when one is open)
    const reopen = p.outcome === 'flagged' ? notReceivedReopen(ctx, row.bill_id, staff_id) : [];
    return { events: [event, ...reopen], result: { payment_id: row.payment_id, outcome: p.outcome, changed: true } };
  },
});

// ------------------------------------------------------------------------------------------------ RecordCardSettlement

// ⚠️ 05 v1.0.50 S1 (replaces `{ machine_id, machine_total_minor }`): one typed total per card METHOD
export const RecordCardSettlementPayload = z
  .object({ mode_id: z.string().min(1), typed_total_minor: z.number().int().min(0).max(MAX_MINOR), note: Note })
  .strict();
export type RecordCardSettlementPayload = z.infer<typeof RecordCardSettlementPayload>;

export const RecordCardSettlement = defineCommand({
  commandType: 'RecordCardSettlement',
  payloadSchema: RecordCardSettlementPayload,
  sessionKind: 'device',
  permission: 'close-shift-for-others',
  hashOmit: ['note'],
  handle(ctx, p) {
    const staff_id = ctx.actor.staffId;
    if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others', grant: 'not_granted' });
    const day = ctx.state.business_day;
    const config = branchConfig();
    if (day === null || day.closed_at !== null || config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    const settings = hubBilling(config).settings;
    // ⚠️ 05 v1.0.50 S1: a card method of the branch (any `card`-kind mode, active or not: a method switched off today
    // may still hold the day's payments)
    if (!settings.payment_modes.some((m) => m.kind === 'card' && m.mode_id === p.mode_id)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'mode_id' });
    const pos_total_minor = posCardTotal(ctx.tx.db, settings, { day: day.business_date, opened_at: day.opened_at }, p.mode_id); // 1
    // ⚠️ DB-28: a difference needs a reason (it need not be zero)
    if (p.typed_total_minor !== pos_total_minor && (p.note === undefined || p.note.trim() === '')) {
      throw new DomainError('VALIDATION_FAILED', { field: 'note', issues: [{ path: 'note', message: 'a note is required when the typed total differs from the POS total' }] });
    }
    const note_id = noteOf(ctx, p.note); // +1
    const payload = CardMethodSettlementRecordedPayload.parse({
      business_date: day.business_date,
      mode_id: p.mode_id,
      pos_total_minor,
      typed_total_minor: p.typed_total_minor,
      difference_minor: p.typed_total_minor - pos_total_minor,
      by_staff_id: staff_id,
      note_id,
    });
    const event = draftOf(CardMethodSettlementRecorded, { stream_type: 'hub', stream_id: ctx.branch.branchId, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId });
    const { business_date, mode_id, typed_total_minor, difference_minor } = payload;
    return { events: [event], result: { business_date, mode_id, pos_total_minor, typed_total_minor, difference_minor, flagged: difference_minor !== 0 } };
  },
});

export function registerDeskMoneyCommands(app: FastifyInstance): void {
  commandRegistry(app).register(VerifyPayment);
  commandRegistry(app).register(RecordCardSettlement);
}
