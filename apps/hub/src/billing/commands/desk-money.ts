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
//   ⚠️ Changed by 12r v0.10 (DP-12, DP-12b; 05 v1.0.107 row B-1 (c) – (e)): a payment taken at the door (a
//   `delivery_door_payments.payment_id` names it). *Not received* needs `charge`: `cashier` (her shift's shortage, as
//   above), `rider` (12's ledger: the order's cash price of that settle + "too much" already handed out, less the free extra
//   cash he brought for it) or `restaurant` (a loss). Any answer may be changed at any time; every change away from Rider
//   lifts his charge. An answer that makes the number count again checks it (DP-10). `found`: it came under another number,
//   its own typed wrong or this order's other payment; money of another trip than the settled one only after the manager
//   asked whether that rider took cash (P-20). 409 PAYMENT_NOT_VERIFIABLE { reason: 'number_used' (+ identifier) |
//   'door_payment_low' | 'door_payment_changed' | 'rider_said_cash' }. Statements: the payment (1), the note (0–1), the
//   numbers (0–1; + 1 to name the bill of a refusal), the free extra (0–1, Rider), the number written (0–2, `found`).
// Notes go to the hub-only `bill_texts` under `note_id` (H3-5), never hashed (`hashOmit`); a number neither, and never in an event.
import { DomainError, VERIFY_OUTCOMES } from '@pos/domain';
import {
  CardMethodSettlementRecorded,
  CardMethodSettlementRecordedPayload,
  draftOf,
  DoorPaymentChargedToRider,
  DoorPaymentChargedToRiderPayload,
  DoorPaymentChargeLifted,
  DoorPaymentChargeLiftedPayload,
  NOT_RECEIVED_REASONS,
  PaymentVerifiedPayloadV3,
  PaymentVerifiedV3,
  VERIFY_CHARGES,
  type EventDraft,
} from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { tableNamesOf } from '../bill-identifier.js';
import { numberCountsAt, numbersThatCount, referenceKey } from '../number-counts.js';
import { posCardSplit } from '../queries/desk-money.js';
import { deskPaymentFacts, normalizedReference } from './payment-desk.js';
import { whereUsed } from './payments.js';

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
    // ⚠️ 12r v0.10 DP-12: who carries a door payment that never came
    charge: z.enum(VERIFY_CHARGES).optional(),
    // ⚠️ 12r v0.10 DP-12b: received, but under another number (`door_payment_id` = this order's other payment)
    found: z
      .object({
        reference: z.string().trim().min(1).max(40),
        seen_minor: z.number().int().min(1).max(MAX_MINOR),
        door_payment_id: z.string().min(1).max(64).optional(),
        rider_took_cash: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((p, rc) => {
    if (p.outcome === 'not_received' && p.reason_code === undefined) rc.addIssue({ code: 'custom', path: ['reason_code'], message: 'reason_code is required for not_received' });
    if (p.outcome !== 'not_received' && p.reason_code !== undefined) rc.addIssue({ code: 'custom', path: ['reason_code'], message: 'reason_code only with not_received' });
    if (p.reason_code === 'other' && (p.note === undefined || p.note.trim() === '')) rc.addIssue({ code: 'custom', path: ['note'], message: "note is required when reason_code is 'other'" });
    if (p.charge !== undefined && p.outcome !== 'not_received') rc.addIssue({ code: 'custom', path: ['charge'], message: 'charge only with not_received' });
    if (p.found !== undefined && p.outcome !== 'verified') rc.addIssue({ code: 'custom', path: ['found'], message: 'found only with verified' });
  });
export type VerifyPaymentPayload = z.infer<typeof VerifyPaymentPayload>;

// ⚠️ 05 v1.0.50 S5: + the amount (the not-received answer's trail row) — 1 statement
// ⚠️ 12r v0.10: + its door payment, the settle that booked it (its trip, rider and prices), what the settled trip's rider said
// on his phone, how often the order went out, and the open Rider charge
const PAYMENT_TO_VERIFY = `
SELECT p.payment_id, p.bill_id, p.mode_id, p.taken_by_staff_id, p.removed_at, p.verify_state, v.outcome, v.charge, p.amount_minor,
       p.shift_id, (SELECT s.closed_at FROM shifts s WHERE s.shift_id = p.shift_id) AS shift_closed_at,
       (SELECT r.reference FROM payment_references r WHERE r.payment_id = p.payment_id) AS reference,
       d.door_payment_id, d.root_order_id, d.seen_minor, d.to_customer_minor,
       so.settlement_id, so.trip_id AS settled_trip_id, so.dues_json, st.rider_staff_id,
       (SELECT k.rider_said FROM delivery_keys k WHERE k.root_order_id = d.root_order_id) AS rider_said,
       (SELECT COUNT(*) FROM delivery_trip_orders t WHERE t.root_order_id = d.root_order_id) AS trips,
       rc.receivable_id, rc.repaid_minor, rc.extra_json,
       f.root_order_id AS found_order_id, f.trip_id AS found_trip_id, f.state AS found_state
  FROM bill_payments p LEFT JOIN payment_verifications v ON v.payment_id = p.payment_id
  LEFT JOIN delivery_door_payments d ON d.payment_id = p.payment_id
  LEFT JOIN delivery_settled_orders so ON so.root_order_id = d.root_order_id AND so.payment_id = p.payment_id
  LEFT JOIN rider_settlements st ON st.settlement_id = so.settlement_id
  LEFT JOIN rider_receivables rc ON rc.payment_id = p.payment_id AND rc.lifted_at IS NULL
  LEFT JOIN delivery_door_payments f ON f.door_payment_id = @found_id
 WHERE p.payment_id = @payment_id`;

interface ToVerifyRow {
  payment_id: string;
  bill_id: string;
  mode_id: string;
  taken_by_staff_id: string;
  removed_at: number | null;
  verify_state: string | null;
  outcome: string | null;
  charge: string | null;
  amount_minor: number;
  /** ⚠️ 05 v1.0.57 P8 */
  shift_id: string | null;
  shift_closed_at: number | null;
  reference: string | null;
  /** ⚠️ 12r v0.10: null = not taken at the door */
  door_payment_id: string | null;
  root_order_id: string | null;
  seen_minor: number | null;
  to_customer_minor: number | null;
  settlement_id: string | null;
  settled_trip_id: string | null;
  dues_json: string | null;
  rider_staff_id: string | null;
  rider_said: 'cash' | 'already_paid' | null;
  trips: number;
  receivable_id: string | null;
  repaid_minor: number | null;
  extra_json: string | null;
  found_order_id: string | null;
  found_trip_id: string | null;
  found_state: string | null;
}
type DoorRow = ToVerifyRow & { door_payment_id: string; root_order_id: string; settlement_id: string; settled_trip_id: string; dues_json: string; rider_staff_id: string };

const notVerifiable = (reason: string, more: Record<string, unknown> = {}) => new DomainError('PAYMENT_NOT_VERIFIABLE', { reason, ...more });
const only = (path: string, message: string) => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });

/** 12r v0.10 DP-12b, DP-10: the number this answer lets count; refused when it counts elsewhere. Statements 1 (+ 1 on a refusal). */
function checkNumber(ctx: CommandCtx, row: DoorRow, reference: string, found: boolean): void {
  const config = branchConfig();
  const day = ctx.state.business_day;
  const mode = config === null ? undefined : hubBilling(config).settings.payment_modes.find((m) => m.mode_id === row.mode_id);
  if (mode === undefined || day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  if (found) deskPaymentFacts(mode, { direction: 'in', reference, door: true }); // DB-3: the mode's pattern
  const book = numbersThatCount(ctx.tx.db, { mode_ids: [row.mode_id], business_date: day.business_date, opened_at: day.opened_at, scope: 'door' }); // 1
  const hit = numberCountsAt(book, row.mode_id, reference, { payment_id: row.payment_id, door_payment_id: row.door_payment_id });
  if (hit !== null && (mode.kind !== 'card' || hit.today)) throw notVerifiable('number_used', { identifier: whereUsed(ctx.tx.db, hit, tableNamesOf(config), day.business_date) });
}

/** 12r v0.10 DP-12b: this order's other payment, or a number typed wrong; before anything is written. 0 statements. */
function checkFound(row: DoorRow, found: NonNullable<VerifyPaymentPayload['found']>): void {
  if (found.seen_minor < row.amount_minor) throw notVerifiable('door_payment_low');
  const named = found.door_payment_id !== undefined;
  if (named && (row.found_order_id !== row.root_order_id || (row.found_state !== 'unmatched' && row.found_state !== 'not_counted'))) throw notVerifiable('door_payment_changed');
  // P-20: money of another trip: the settled trip's rider may have taken cash; he is asked, as at the settle (DP-5)
  const otherTrip = named ? row.found_trip_id !== row.settled_trip_id : row.trips > 1;
  if (otherTrip && (row.rider_said === 'cash' || found.rider_took_cash !== false)) throw notVerifiable('rider_said_cash');
}

// 0–1: the free extra cash he brought for this order (DP-16), oldest settle first
const FREE_EXTRA = `SELECT settlement_id, amount_minor - used_minor AS free_minor FROM delivery_extra_cash
 WHERE root_order_id = ? AND rider_staff_id = ? AND used_minor < amount_minor ORDER BY rowid`;

/** 12r v0.10 DP-12, 12-Q67: he owes the cash price of that settle + what the customer already got back, less his free extra. */
function chargeRider(ctx: CommandCtx, row: DoorRow, business_date: string): DoorPaymentChargedToRiderPayload {
  const amount_minor = (JSON.parse(row.dues_json) as { cash: number }).cash + (row.to_customer_minor ?? 0);
  let need = amount_minor;
  const extra_used: Array<{ settlement_id: string; amount_minor: number }> = [];
  for (const x of ctx.tx.db.prepare(FREE_EXTRA).all(row.root_order_id, row.rider_staff_id) as Array<{ settlement_id: string; free_minor: number }>) {
    const used = Math.min(need, x.free_minor);
    if (used > 0) extra_used.push({ settlement_id: x.settlement_id, amount_minor: used });
    need -= used;
  } // 1
  return DoorPaymentChargedToRiderPayload.parse({
    door_payment_id: row.door_payment_id,
    payment_id: row.payment_id,
    order_id: row.root_order_id,
    receivable_id: ctx.ids.next(),
    rider_staff_id: row.rider_staff_id,
    settlement_id: row.settlement_id,
    amount_minor,
    extra_used,
    business_date,
  });
}

export const VerifyPayment = defineCommand({
  commandType: 'VerifyPayment',
  payloadSchema: VerifyPaymentPayload,
  sessionKind: 'device',
  permission: 'close-shift-for-others',
  hashOmit: ['note', 'found'],
  handle(ctx, p) {
    const staff_id = ctx.actor.staffId;
    if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others', grant: 'not_granted' });
    const db = ctx.tx.db;
    const row = db.prepare(PAYMENT_TO_VERIFY).get({ payment_id: p.payment_id, found_id: p.found?.door_payment_id ?? null }) as ToVerifyRow | undefined; // 1
    if (row === undefined) throw new DomainError('PAYMENT_NOT_FOUND', { payment_id: p.payment_id });
    if (row.taken_by_staff_id === staff_id) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others', reason: 'own_payment' });
    if (row.removed_at !== null) throw notVerifiable('removed');
    if (row.verify_state === null) throw notVerifiable('not_to_verify');
    const door = row.door_payment_id === null ? null : (row as DoorRow);
    if (door === null && p.charge !== undefined) throw only('charge', 'only for a payment taken at the door');
    if (door === null && p.found !== undefined) throw only('found', 'only for a payment taken at the door');
    if (door !== null && p.outcome === 'not_received' && p.charge === undefined) throw only('charge', 'who carries it: the cashier, the rider or the restaurant');
    const reference = door === null || p.found === undefined ? undefined : normalizedReference({ kind: hubBilling(branchConfig()!).settings.payment_modes.find((m) => m.mode_id === row.mode_id)?.kind ?? 'wallet' }, p.found.reference);
    if (reference === undefined && row.outcome === p.outcome && row.charge === (p.charge ?? null)) return { events: [], result: { payment_id: row.payment_id, outcome: p.outcome, changed: false } };
    if (door !== null && p.found !== undefined) checkFound(door, p.found);
    // DP-10: a number marked "not received" was free meanwhile; it may count elsewhere by now
    const counts = reference ?? (p.outcome !== 'not_received' && row.outcome === 'not_received' ? row.reference : null);
    if (door !== null && counts !== null) checkNumber(ctx, door, counts, reference !== undefined); // 0–1

    const note_id = noteOf(ctx, p.note); // 0–1
    const seen_minor = p.found?.seen_minor ?? row.seen_minor ?? row.amount_minor;
    // ⚠️ 05 v1.0.50 S5: "Not received" marks the payment (reason + amount, for the shift's shortage and the one trail
    // row); never a reopen, never a request
    const payload = PaymentVerifiedPayloadV3.parse({
      payment_id: row.payment_id,
      bill_id: row.bill_id,
      outcome: p.outcome,
      by_staff_id: staff_id,
      note_id,
      ...(p.outcome === 'not_received' ? { reason_code: p.reason_code, amount_minor: row.amount_minor } : {}),
      ...(door === null
        ? {}
        : {
            ...(p.charge === undefined ? {} : { charge: p.charge }),
            ...(p.outcome === 'not_received' && (row.to_customer_minor ?? 0) > 0 ? { given_back_minor: row.to_customer_minor! } : {}), // ⚠️ 12-Q70
            door_owed_minor: p.outcome === 'not_received' ? 0 : Math.max(0, seen_minor - row.amount_minor - (row.to_customer_minor ?? 0)),
            shift_closed_at: row.shift_closed_at,
            ...(p.found === undefined ? {} : { door_seen_minor: p.found.seen_minor, ...(p.found.door_payment_id === undefined ? {} : { found_door_payment_id: p.found.door_payment_id }) }),
          }),
    });
    const envelope = { occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId };
    // ⚠️ 05 v1.0.59 QA7-1 (R7-1, lead: simplified): Not received after its shift closed is an "After close" line on that
    // shift (its figures never change), read from this mark — the manager who marks it IS the sign-off; no request
    const events: EventDraft[] = [draftOf(PaymentVerifiedV3, { stream_type: 'bill', stream_id: row.bill_id, payload, ...envelope })];
    const business_date = ctx.state.business_day?.business_date;
    if (door !== null && business_date !== undefined) {
      const stream = { stream_type: 'delivery' as const, stream_id: door.root_order_id, ...envelope };
      if (door.receivable_id !== null && p.charge !== 'rider') {
        const extra = JSON.parse(door.extra_json ?? '[]') as Array<{ settlement_id: string; amount_minor: number }>;
        const lifted = DoorPaymentChargeLiftedPayload.parse({
          receivable_id: door.receivable_id,
          door_payment_id: door.door_payment_id,
          payment_id: door.payment_id,
          order_id: door.root_order_id,
          rider_staff_id: door.rider_staff_id,
          repaid_minor: door.repaid_minor ?? 0,
          extra_released: extra.map((x) => ({ settlement_id: x.settlement_id, amount_minor: x.amount_minor })),
          business_date,
        });
        events.push(draftOf(DoorPaymentChargeLifted, { ...stream, payload: lifted }));
      }
      if (door.receivable_id === null && p.charge === 'rider') events.push(draftOf(DoorPaymentChargedToRider, { ...stream, payload: chargeRider(ctx, door, business_date) })); // 1
      if (reference !== undefined) {
        // DP-12b: its number replaces the old one; the proof of the ticked row and of the one it was found on say the same
        db.prepare('INSERT INTO payment_references (payment_id, reference) VALUES (?, ?) ON CONFLICT (payment_id) DO UPDATE SET reference = excluded.reference').run(row.payment_id, reference); // 1
        db.prepare(
          `INSERT INTO door_payment_proofs (door_payment_id, reference, reference_key) SELECT value, @reference, @key FROM json_each(@ids) WHERE true
           ON CONFLICT (door_payment_id) DO UPDATE SET reference = excluded.reference, reference_key = excluded.reference_key`,
        ).run({ ids: JSON.stringify([door.door_payment_id, ...(p.found?.door_payment_id === undefined ? [] : [p.found.door_payment_id])]), reference, key: referenceKey(reference) }); // 1
      }
    }
    return { events, result: { payment_id: row.payment_id, outcome: p.outcome, changed: true } };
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
