// ⚠️ 05 v1.0.41 DB-4, DB-5 (owner 2026-11-29 DESK-BUILD; R2, R3): the manager's money checks of the cash desk.
// - `VerifyPayment { payment_id, outcome, note? }` (DB-4; `close-shift-for-others` allowed — the pipeline, 403 before any
//   read): 404 PAYMENT_NOT_FOUND (unknown) → 403 PERMISSION_DENIED { reason: 'own_payment' } (the payment's own taker)
//   → 409 PAYMENT_NOT_VERIFIABLE { reason: 'removed' | 'not_to_verify' } (removed; not a static QR `in`) → the same
//   outcome as the current one → `{ changed: false }` (nothing written) → `PaymentVerified` (a later answer replaces an
//   earlier one: "flagged" can become "verified"). Statements ≤ 3: the payment with its answer (1), the note (1).
//   ⚠️ 05 v1.0.50 S5: DB-28's reopen request on a `flagged` answer is removed (Not received never reopens a bill).
// - ⚠️ 05 v1.0.50 S1: `RecordCardSettlement { mode_id, typed_total_minor, note? }` per card METHOD (was per machine:
//   `{ machine_id, machine_total_minor }`; event `CardMethodSettlementRecorded`). Below, read "machine" as "card method".
// - `RecordCardSettlement { machine_id, machine_total_minor, note? }` (DB-5; `close-shift-for-others` allowed; business
//   day open): 422 CONFIG_REFERENCE_INVALID { field: 'machine_id' } (not a card machine of the branch) →
//   ⚠️ DB-28: a non-zero difference with no note → 400 VALIDATION_FAILED { field: 'note' } (after the POS total) →
//   `CardSettlementRecorded` with `pos_total` = Σ net card-kind payments of the day session on that machine (1
//   statement); re-recording before the close replaces it. Statements ≤ 2: the total (1), the note (1).
//   ⚠️ 05 v1.0.50 S5 (owner 2026-11-30, DESK simplify; replaces 05 v1.0.47 R-Q4's reopen + removal): `outcome:
//   'not_received'` with `reason_code` (`not_in_account` | `wrong_amount` | `other`, required; `other` needs a note),
//   past the same refusals, is `PaymentVerified` v2 { outcome: 'not_received', reason_code, amount_minor }: the payment
//   is marked (never removed), the bill stays as it is (a closed bill stays closed; Bills paid and the average keep
//   it), and the amount is a shortage on the shift that took it (shift view `not_received_minor`, its count's expected
//   and difference, the X / Z `not_received` line). One trail row `payment_not_received`. No reopen, no request.
//   Statements: the payment (1), the note (1).
// Notes go to the hub-only `bill_texts` under `note_id` (H3-5), never hashed (`hashOmit`).
import { DomainError, VERIFY_OUTCOMES } from '@pos/domain';
import {
  CardMethodSettlementRecorded,
  CardMethodSettlementRecordedPayload,
  draftOf,
  NOT_RECEIVED_REASONS,
  PaymentVerifiedPayloadV2,
  PaymentVerifiedV2,
} from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { posCardSplit } from '../queries/desk-money.js';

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

// ⚠️ 05 v1.0.50 S5: + the amount (the not-received answer's trail row) — 1 statement
const PAYMENT_TO_VERIFY = `
SELECT p.payment_id, p.bill_id, p.taken_by_staff_id, p.removed_at, p.verify_state, v.outcome, p.amount_minor,
       p.shift_id, (SELECT s.closed_at FROM shifts s WHERE s.shift_id = p.shift_id) AS shift_closed_at
  FROM bill_payments p LEFT JOIN payment_verifications v ON v.payment_id = p.payment_id
 WHERE p.payment_id = ?`;

interface ToVerifyRow {
  payment_id: string;
  bill_id: string;
  taken_by_staff_id: string;
  removed_at: number | null;
  verify_state: string | null;
  outcome: string | null;
  amount_minor: number;
  /** ⚠️ 05 v1.0.57 P8 */
  shift_id: string | null;
  shift_closed_at: number | null;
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
    if (row.outcome === p.outcome) return { events: [], result: { payment_id: row.payment_id, outcome: p.outcome, changed: false } };
    const note_id = noteOf(ctx, p.note); // +1
    // ⚠️ 05 v1.0.50 S5: "Not received" marks the payment (reason + amount, for the shift's shortage and the one trail
    // row); never a reopen, never a request
    const payload = PaymentVerifiedPayloadV2.parse({
      payment_id: row.payment_id,
      bill_id: row.bill_id,
      outcome: p.outcome,
      by_staff_id: staff_id,
      note_id,
      ...(p.outcome === 'not_received' ? { reason_code: p.reason_code, amount_minor: row.amount_minor } : {}),
    });
    const event = draftOf(PaymentVerifiedV2, { stream_type: 'bill', stream_id: row.bill_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId });
    // ⚠️ 05 v1.0.59 QA7-1 (R7-1, lead: simplified): Not received after its shift closed is an "After close" line on that
    // shift (its figures never change), read from this mark — the manager who marks it IS the sign-off; no request
    return { events: [event], result: { payment_id: row.payment_id, outcome: p.outcome, changed: true } };
  },
});

// ------------------------------------------------------------------------------------------------ RecordCardSettlement

// ⚠️ 05 v1.0.50 S1 (replaces `{ machine_id, machine_total_minor }`): one typed total per card METHOD
// ⚠️ 12 v1.6 R3-28 note (owner ruling 2026-12-21 21:20): + the optional `typed_refunds_minor` — the slip's "Card
// refunds" line; with it `typed_total_minor` is the slip's "Card sales" line (both ≥ 0), each matched on its own
export const RecordCardSettlementPayload = z
  .object({ mode_id: z.string().min(1), typed_total_minor: z.number().int().min(0).max(MAX_MINOR), typed_refunds_minor: z.number().int().min(0).max(MAX_MINOR).optional(), note: Note })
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
    const pos = posCardSplit(ctx.tx.db, settings, { day: day.business_date, opened_at: day.opened_at }, p.mode_id); // 1
    const pos_total_minor = pos.total;
    // ⚠️ 12 v1.6 R3-28: the slip's net = sales − refunds (an older client sends one total: refunds 0)
    const refunds = p.typed_refunds_minor;
    const net_minor = p.typed_total_minor - (refunds ?? 0);
    // ⚠️ DB-28: a difference needs a reason (it need not be zero); ⚠️ R3-28: with two lines, a difference on either
    const differs = refunds === undefined ? net_minor !== pos_total_minor : p.typed_total_minor !== pos.sales || refunds !== pos.refunds;
    if (differs && (p.note === undefined || p.note.trim() === '')) {
      throw new DomainError('VALIDATION_FAILED', { field: 'note', issues: [{ path: 'note', message: 'a note is required when the typed total differs from the POS total' }] });
    }
    const note_id = noteOf(ctx, p.note); // +1
    const payload = CardMethodSettlementRecordedPayload.parse({
      business_date: day.business_date,
      mode_id: p.mode_id,
      pos_total_minor,
      typed_total_minor: p.typed_total_minor,
      ...(refunds === undefined ? {} : { typed_refunds_minor: refunds }),
      difference_minor: net_minor - pos_total_minor,
      by_staff_id: staff_id,
      note_id,
    });
    const event = draftOf(CardMethodSettlementRecorded, { stream_type: 'hub', stream_id: ctx.branch.branchId, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId });
    const { business_date, mode_id, difference_minor } = payload;
    // ⚠️ R3-28: `typed_total_minor` in the reply is the slip's net (as the card-settlement read and the X / Z show it)
    return { events: [event], result: { business_date, mode_id, pos_total_minor, typed_total_minor: net_minor, difference_minor, flagged: difference_minor !== 0 } };
  },
});

export function registerDeskMoneyCommands(app: FastifyInstance): void {
  commandRegistry(app).register(VerifyPayment);
  commandRegistry(app).register(RecordCardSettlement);
}
