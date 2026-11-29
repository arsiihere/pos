// ⚠️ 05 v1.0.41 DB-4, DB-5 (owner 2026-11-29 DESK-BUILD; R2, R3): the manager's money checks of the cash desk.
// - `VerifyPayment { payment_id, outcome, note? }` (DB-4; `close-shift-for-others` allowed — the pipeline, 403 before any
//   read): 404 PAYMENT_NOT_FOUND (unknown) → 403 PERMISSION_DENIED { reason: 'own_payment' } (the payment's own taker)
//   → 409 PAYMENT_NOT_VERIFIABLE { reason: 'removed' | 'not_to_verify' } (removed; not a static QR `in`) → the same
//   outcome as the current one → `{ changed: false }` (nothing written) → `PaymentVerified` (a later answer replaces an
//   earlier one: "flagged" can become "verified"). Statements ≤ 3: the payment with its answer (1), the note (1).
//   ⚠️ DB-28 (round 2, G-23) "Not received": a `flagged` answer also raises the `reopen_bill` request for the payment's
//   bill with reason `payment_not_received` (reopen-bill.ts notReceivedReopen: holders of `reopen-bill`, never the
//   flagger; skipped when a reopen request for the bill is open or the bill cannot reopen) — + ≤ 5 and 01d's raise.
// - `RecordCardSettlement { machine_id, machine_total_minor, note? }` (DB-5; `close-shift-for-others` allowed; business
//   day open): 422 CONFIG_REFERENCE_INVALID { field: 'machine_id' } (not a card machine of the branch) →
//   ⚠️ DB-28: a non-zero difference with no note → 400 VALIDATION_FAILED { field: 'note' } (after the POS total) →
//   `CardSettlementRecorded` with `pos_total` = Σ net card-kind payments of the day session on that machine (1
//   statement); re-recording before the close replaces it. Statements ≤ 2: the total (1), the note (1).
// Notes go to the hub-only `bill_texts` under `note_id` (H3-5), never hashed (`hashOmit`).
import { DomainError, VERIFY_OUTCOMES } from '@pos/domain';
import { CardSettlementRecorded, CardSettlementRecordedPayload, draftOf, PaymentVerified, PaymentVerifiedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { posCardTotal } from '../queries/desk-money.js';
import { cardMachinesOf } from './payment-desk.js';
import { notReceivedReopen } from './reopen-bill.js';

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

export const VerifyPaymentPayload = z.object({ payment_id: z.string().min(1), outcome: z.enum(VERIFY_OUTCOMES), note: Note }).strict();
export type VerifyPaymentPayload = z.infer<typeof VerifyPaymentPayload>;

const PAYMENT_TO_VERIFY = `
SELECT p.payment_id, p.bill_id, p.taken_by_staff_id, p.removed_at, p.verify_state, v.outcome
  FROM bill_payments p LEFT JOIN payment_verifications v ON v.payment_id = p.payment_id
 WHERE p.payment_id = ?`;

export const VerifyPayment = defineCommand({
  commandType: 'VerifyPayment',
  payloadSchema: VerifyPaymentPayload,
  sessionKind: 'device',
  permission: 'close-shift-for-others',
  hashOmit: ['note'],
  handle(ctx, p) {
    const staff_id = ctx.actor.staffId;
    if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others', grant: 'not_granted' });
    const row = ctx.tx.db.prepare(PAYMENT_TO_VERIFY).get(p.payment_id) as
      | { payment_id: string; bill_id: string; taken_by_staff_id: string; removed_at: number | null; verify_state: string | null; outcome: string | null }
      | undefined; // 1
    if (row === undefined) throw new DomainError('PAYMENT_NOT_FOUND', { payment_id: p.payment_id });
    if (row.taken_by_staff_id === staff_id) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others', reason: 'own_payment' });
    if (row.removed_at !== null) throw new DomainError('PAYMENT_NOT_VERIFIABLE', { reason: 'removed' });
    if (row.verify_state === null) throw new DomainError('PAYMENT_NOT_VERIFIABLE', { reason: 'not_to_verify' });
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

export const RecordCardSettlementPayload = z
  .object({ machine_id: z.string().min(1), machine_total_minor: z.number().int().min(0).max(MAX_MINOR), note: Note })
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
    if (!cardMachinesOf(settings).some((m) => m.machine_id === p.machine_id)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'machine_id' });
    const pos_total_minor = posCardTotal(ctx.tx.db, settings, { day: day.business_date, opened_at: day.opened_at }, p.machine_id); // 1
    // ⚠️ DB-28: a difference needs a reason (it need not be zero)
    if (p.machine_total_minor !== pos_total_minor && (p.note === undefined || p.note.trim() === '')) {
      throw new DomainError('VALIDATION_FAILED', { field: 'note', issues: [{ path: 'note', message: 'a note is required when the machine total differs from the POS total' }] });
    }
    const note_id = noteOf(ctx, p.note); // +1
    const payload = CardSettlementRecordedPayload.parse({
      business_date: day.business_date,
      machine_id: p.machine_id,
      pos_total_minor,
      machine_total_minor: p.machine_total_minor,
      difference_minor: p.machine_total_minor - pos_total_minor,
      by_staff_id: staff_id,
      note_id,
    });
    const event = draftOf(CardSettlementRecorded, { stream_type: 'hub', stream_id: ctx.branch.branchId, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId });
    const { business_date, machine_id, machine_total_minor, difference_minor } = payload;
    return { events: [event], result: { business_date, machine_id, pos_total_minor, machine_total_minor, difference_minor, flagged: difference_minor !== 0 } };
  },
});

export function registerDeskMoneyCommands(app: FastifyInstance): void {
  commandRegistry(app).register(VerifyPayment);
  commandRegistry(app).register(RecordCardSettlement);
}
