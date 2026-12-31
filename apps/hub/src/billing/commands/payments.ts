// 05 §6.9 `AddPayment` (⚠️ v1.0.37 R2-1: `expected_due_minor`, `BILL_DUE_CHANGED`), §6.10 `RemovePayment` (task 16), §3.5 (7), §3.7, B10, B11, B30, H1-20, H8-3 / R-46, R-44.
// Grant first (the pipeline's `take-payment`, 403 before any read), ensure bill inside the writer transaction, the scope
// last (C8). The money is the bill view's own reading (queries/bill.ts exports) and compute.ts: the split before this
// payment gives the dues an `in` / `out` is held to, the split with it gives the result (M-7). The reference text goes
// only to the hub-only `payment_references` (H1-20); `hashOmit` keeps it (and RemovePayment's note) out of
// `payload_hash` (H-4, H16-7), and no error, event, log or result carries it.
// Statements (handler; the append and its folds are 00's envelope), fixed whatever the number of lines, splits or
// payments — AddPayment ≤ 7: ensure bill (1), SPLITS_OF_BILL (1; none for a bill opened here), the money shift (1),
// orders of the bill (1), orderLines (1), pendingVoids (1), the payment_references insert (1, with a reference only).
// ⚠️ 05 v1.0.47 R-Q3: + 1 (≤ 8) for a non-card `in` with a reference: the duplicate-reference read (REFERENCE_HELD).
// RemovePayment ≤ 2: the payment with its bill, split, shift, seating and order placers (1), the bill_texts note (1,
// with a note only).
import { carriedSql, labelDate } from '../../kds/token-date.js';
import { seatingCode, seatingTableIds, SEATING_TABLES_JSON } from '../identifier.js';
import { computeBill, DomainError, refundRateParts, type ComputeBillResult, type ComputePayment } from '@pos/domain';
import { draftOf, PaymentAdded, PaymentAddedPayload, PaymentRemovedPayload, PaymentRemovedPayloadV3, PaymentRemovedV3, type AlertDetails, type AlertDisplay, type EventDraft } from '@pos/events';
import type { EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { orderLines } from '../../orders/exports.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { pendingVoids } from '../../voids/exports.js';
import { BILL_IDENTIFIER_JSON, billIdentifierOf, tableNamesOf } from '../bill-identifier.js';
import { GIVE_BACK_LOCK } from '../kinds/index.js';
import { registerBillKindApply } from '../kinds/seam.js';
import type { BillRequestDetails, RemovePaymentValues } from '../kinds/values.js';
import {
  billAccess,
  billNotOpen,
  closedByOf,
  billComputeBase,
  billLines,
  ONE_OPEN_SPLIT,
  ORDERS_OF_BILL,
  ordersOfBillParams,
  planOf,
  SPLITS_OF_BILL,
  toTotals,
  type PaymentRow,
  type SplitRow,
  computePayment,
} from '../queries/bill.js';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { CANCELLED_ORDERS_OF_BILL, emptyCloseDrafts } from './close-split.js';
import { firePaidStep } from '../unsent.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from './money-shift.js';
import { withModesOn } from '../defaults.js';
import { billingForBill, BillRef, ensureBill, type BillHead } from './ensure-bill.js';
import { deliveryLabel, requireDeliveryNotFrozen } from '../delivery-locks.js';
import { numberCountsAt, numbersThatCount, type NumberHit } from '../number-counts.js';
import { BILL_HOLD_JSON, holdFrames, liveHold, parseHold, requireHoldFree, takeHold } from '../hold.js';
import { deskPaymentFacts, normalizedReference } from './payment-desk.js';

/** H16-13: money caps scaled for any currency. */
const MAX_MINOR = Math.min(1e12, Number.MAX_SAFE_INTEGER);
const Minor = z.number().int().min(1).max(MAX_MINOR);

// ------------------------------------------------------------------------------------------------ AddPayment

/** ⚠️ 05 v1.0.47 R-Q3: the identifier facts of the bill that already holds a reference (the refusal path only). */
const BILL_FACTS = `SELECT ${BILL_IDENTIFIER_JSON('@bill_id')} AS facts`;

/** §6.9: `reference` 1–60 (never echoed: hashOmit); `tendered_minor` only on an `in`, ≥ the amount (cash: handler). */
export const AddPaymentPayload = z
  .object({
    bill_ref: BillRef,
    split_no: z.number().int().min(1).max(20),
    mode_id: z.string().min(1),
    direction: z.enum(['in', 'out']),
    amount_minor: Minor,
    // ⚠️ 05 v1.0.37 §6.9 (owner 2026-11-28 QA-R2, R2-1; BUG-1): the due the cashier saw — the due field this payment is
    // held to, of the split before it (an in: cash_due / card_due; an out: its refund due). Required.
    expected_due_minor: z.number().int().min(0).max(MAX_MINOR),
    tendered_minor: Minor.optional(),
    reference: z.string().min(1).max(60).optional(),
    // ⚠️ 05 v1.0.40 DG-8 (owner 2026-11-29 DESK-QA, B4): the cashier confirmed a tender whose change is above the largest
    // note (TENDER_CONFIRM_REQUIRED otherwise).
    tender_confirmed: z.literal(true).optional(),
    // ⚠️ 05 v1.0.41 DB-5: the counter card machine of a card-kind payment. ⚠️ 05 v1.0.50 S1: card machines removed —
    // still ACCEPTED and IGNORED (never checked, never recorded), so a desk page loaded before the update or a queued
    // command (the Windows cashier's IndexedDB queue, D56) that still sends it is not refused under `.strict()`
    card_machine_id: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.tendered_minor === undefined) return;
    if (p.direction !== 'in') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tendered_minor'], message: 'tendered only on a cash in' });
    else if (p.tendered_minor < p.amount_minor) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tendered_minor'], message: 'tendered below the amount' });
  });
export type AddPaymentPayload = z.infer<typeof AddPaymentPayload>;

// B11, ⚠️ 05 v1.0.40 DG-6: the caller's own open shift (and the device's drawer holder, for cash) — 1 statement.
const MONEY_SHIFT = `SELECT ${MONEY_SHIFT_COLUMNS}`;

/** ⚠️ 05 v1.0.40 DG-8 (B4): the largest note, in major units; change above it is confirmed. */
export const LARGEST_NOTE_MAJOR = 5_000;

const exceeds = (balance_minor: number) => new DomainError('PAYMENT_EXCEEDS_BALANCE', { balance_minor });

/**
 * The bill / split refusal (§9 `{ bill_id, state }`): a closed or absorbed bill, a closed or unknown split → 'closed'.
 * ⚠️ 05 v1.0.44 DB-39: with who closed it, when and on which device (`closedByOf` over `splits`; none for absorbed).
 */
function notOpen(head: Pick<BillHead, 'bill_id' | 'absorbed' | 'state'>, splitClosed: boolean, splits: readonly SplitRow[] = [], directory?: Pick<StaffDirectory, 'get'>, split_no?: number): DomainError {
  const closer = head.absorbed || directory === undefined ? null : closedByOf(splits, directory, split_no);
  return billNotOpen(head.bill_id, head.absorbed ? 'absorbed' : splitClosed ? 'closed' : head.state, closer);
}

/**
 * ⚠️ Changed by 12 v1.6 S-4, S-5, S-12 (05 v1.0.100 BL-4, BL-2, D5-m12 b): how 12 #8 `SettleRider` runs the payment of
 * one unpaid key inside its transaction — `settle`: no delivery freeze (a DELIVERED key is paid only here, CH-5) and no
 * desk hold taken (another device's live hold still refuses); `collected_by_staff_id`: the rider who brought the money.
 */
export interface AddPaymentInnerOpts {
  settle?: boolean;
  collected_by_staff_id?: string;
  /**
   * ⚠️ Changed by 12r v0.10 (05 v1.0.115 row B-3, v1.0.107 row B-1 (a)): a payment taken at the door that the cashier ticked at the
   * rider's settle. A mode switched off since is priced and taken; every mode kind lands in To verify; its number was
   * checked by #8 (30 days, DP-10), so the one-day check here is skipped.
   */
  door?: boolean;
}

/** The refusal path only (nothing is written after it): the bill, or the delivery, that already holds the number. 1 statement. */
export function whereUsed(db: Database.Database, hit: NumberHit, names: ReturnType<typeof tableNamesOf>, today: string): string | null {
  if (hit.bill_id !== null) return billIdentifierOf((db.prepare(BILL_FACTS).get({ bill_id: hit.bill_id }) as { facts: string | null }).facts, names, today);
  const o = db.prepare(`SELECT o.token, o.business_date, ${carriedSql('o')} AS carried FROM orders o WHERE o.order_id = ?`).get(hit.order_id) as { token: number | null; business_date: string; carried: number } | undefined;
  return o === undefined ? null : deliveryLabel(o.token, labelDate(o, today));
}

export const AddPayment = defineCommand({
  commandType: 'AddPayment',
  payloadSchema: AddPaymentPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  hashOmit: ['reference'],
  handle(ctx, p) {
    return addPaymentInTx(ctx, p);
  },
});

/** ⚠️ Changed by 12 v1.6 (05 v1.0.100 BL-4): `AddPayment`'s handler, also run by 12 #8 inside its transaction. */
export function addPaymentInTx(ctx: CommandCtx, p: AddPaymentPayload, opts: AddPaymentInnerOpts = {}) {
    const staff_id = ctx.actor.staffId;
    if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
    const { head, events, created, hold } = ensureBill(ctx, p.bill_ref); // 1
    const db = ctx.tx.db;
    // ⚠️ 05 v1.0.44 DB-39: a closed bill's refusal names its closer (SPLITS_OF_BILL, refusal path only)
    if (head.state === 'closed' && !head.absorbed) throw notOpen(head, false, db.prepare(SPLITS_OF_BILL).all(head.bill_id) as SplitRow[], ctx.directory, p.split_no);
    if (head.absorbed) throw notOpen(head, false);
    if (opts.settle !== true) requireDeliveryNotFrozen(db, head.bill_key, { desk_payment: true }); // ⚠️ Changed by 12 v1.4 (05 v1.0.99 BL-1 (b), 12 CH-5): the delivery freeze
    const bill_id = head.bill_id as string;
    const config = branchConfig();
    if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');

    // split open (§3.3 rule 1)
    const rows = created ? [] : (db.prepare(SPLITS_OF_BILL).all(bill_id) as SplitRow[]); // 2
    const splits = rows.length === 0 ? [ONE_OPEN_SPLIT] : rows;
    const split = splits.find((s) => s.split_no === p.split_no);
    if (split === undefined || split.state !== 'open') throw notOpen(head, true, splits, ctx.directory, p.split_no);

    // mode active in settings → tender only on a cash in (H2-28)
    const { billing: live, rules: atDay } = billingForBill(db, config, head);
    const billing = opts.door === true ? withModesOn(live, [p.mode_id]) : live; // ⚠️ 12r v0.10 (05 v1.0.115 B-3)
    const mode = billing.settings.payment_modes.find((m) => m.mode_id === p.mode_id && m.is_active);
    if (mode === undefined) throw new DomainError('PAYMENT_MODE_NOT_FOUND', { mode_id: p.mode_id });
    // ⚠️ 05 v1.0.41 DB-2 (5): a mode with no tax rate takes no payment (in or out) — before every money check
    if (mode.tax_rate_bp === undefined) throw new DomainError('PAYMENT_MODE_TAX_NOT_SET', { mode_id: mode.mode_id });
    const payment_class = mode.payment_class;
    if (p.tendered_minor !== undefined && payment_class !== 'cash') {
      throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'tendered_minor', message: 'tendered only on a cash in' }] });
    }

    // ⚠️ Changed by 05 v1.0.101 (row FB-11, owner 05-Q4 2026-12-20): H7-4's refusal of a mode with no authority code at
    // a fiscal branch is lifted — the check moves to the close (FB-1: "Final with PRA" refuses PAYMENT_MODE_NOT_FISCAL,
    // "Final bill" closes it) and to FiscalizeLater (FB-10)
    const now = ctx.clock.branchNow();
    // ⚠️ 05 v1.0.41 DB-3 / DB-4 (payment-desk.ts): the reference trimmed (upper-cased on a card mode) and held to its
    // pattern after PAYMENT_REFERENCE_REQUIRED; the To verify state. ⚠️ 05 v1.0.50 S1: no card machine (and no
    // "card on the machine" refusal) any more — a card method's own pattern is the whole card rule
    const reference = normalizedReference(mode, p.reference);
    if (mode.reference_required && reference === undefined) throw new DomainError('PAYMENT_REFERENCE_REQUIRED', { mode_id: mode.mode_id });
    const desk = deskPaymentFacts(mode, { direction: p.direction, reference, door: opts.door });
    // ⚠️ 05 v1.0.47 R-Q3 (QA-8, F26): a wallet reference is unique per mode per business day — an `in` whose reference a
    // live (not removed) `in` of the same mode already holds in the open business day → 409 PAYMENT_REFERENCE_DUPLICATE
    // { mode_id, identifier } (the bill that holds it, DB-40 form). Card approval codes are not checked (+1 statement,
    // only for a non-card `in` with a reference). The key and the read: number-counts.ts, as `referenceKey` normalises them.
    // ⚠️ Changed by 12r v0.10 (DP-10; row B-1 (a)): the same one statement also asks the door side of the last 30 days: a number
    // of a ticked door payment, or of one returned (or asked back), is refused with its order's label. A card code (+1
    // statement now) is refused only when the door used it on this business day: codes are short and repeat by chance.
    if (reference !== undefined && p.direction === 'in' && opts.door !== true) {
      const opened_at = (ctx.state as EngineState).business_day?.opened_at ?? now;
      const hit = numberCountsAt(numbersThatCount(db, { mode_ids: [mode.mode_id], business_date: head.business_date, opened_at, scope: mode.kind === 'card' ? 'counter_card' : 'counter' }), mode.mode_id, reference); // +1
      if (hit !== null && (mode.kind !== 'card' || hit.today)) throw new DomainError('PAYMENT_REFERENCE_DUPLICATE', { mode_id: mode.mode_id, identifier: whereUsed(db, hit, tableNamesOf(config), head.business_date) });
    }

    // the money shift (B11; ⚠️ 05 v1.0.40 DG-6: the caller's own open shift only — never the device's drawer shift of
    // another person; cash at another person's drawer is refused)
    const shift = db.prepare(MONEY_SHIFT).get({ device_id: ctx.actor.deviceId, staff_id }) as MoneyShiftColumns; // 3
    const shift_id = moneyShiftOf(ctx, shift, payment_class === 'cash');

    // lines, pending voids, payments of the split → the split before this payment (§3.5, §3.6)
    const orders = db.prepare(ORDERS_OF_BILL).all({ ...ordersOfBillParams(head), bill_id: created ? null : bill_id }) as Array<{ order_id: string; placed_by: string }>; // 4
    const order_ids = orders.map((o) => o.order_id);
    const byOrder = orderLines(db, order_ids); // 5
    const voids = pendingVoids(db, order_ids); // 6
    const lines = billLines(order_ids, byOrder);
    const { input: base } = billComputeBase({ head, billing, rules: atDay, lines, voids, splits });
    const openRows = splits.filter((s) => s.state === 'open');
    const plan = planOf(head, openRows);
    const existing: ComputePayment[] = openRows.flatMap((s) =>
      (JSON.parse(s.payments_json) as PaymentRow[]).map((x) => computePayment(s.split_no, x)),
    );
    const before = splitOf(computeBill({ ...base, plan, payments: existing }), p.split_no);

    // ⚠️ 05 v1.0.37 §6.9 (R2-1): a stale screen (the bill changed since it was read) is refused before any amount rule;
    // nothing written. A resend with the same command_id replays the stored reply and never reaches here (00 pipeline).
    // ⚠️ 05 v1.0.41 DB-2 (3), (4): the dues are per mode (pro rata) — this mode's due / refund due
    const modeDue = before.dues_by_mode.find((d) => d.mode_id === mode.mode_id) ?? { due_minor: 0, refund_due_minor: 0 };
    const seen = p.direction === 'in' ? modeDue.due_minor : modeDue.refund_due_minor;
    if (p.expected_due_minor !== seen) throw new DomainError('BILL_DUE_CHANGED', { split_no: p.split_no, expected_minor: p.expected_due_minor, due_minor: seen });

    // §3.5 (7), H16-3, H17-1: an in only while B > 0 and ≤ its due field; an out ≤ its type's refund due
    const rounding = base.rules.rounding;
    const stepRule = rounding.applies_to === 'cash' && rounding.step_minor !== null && payment_class === 'cash';
    if (p.direction === 'in' && before.balance_minor <= 0) throw exceeds(0);
    if (p.amount_minor > seen) throw exceeds(seen);
    if (stepRule && p.amount_minor % (rounding.step_minor as number) !== 0) throw new DomainError('PAYMENT_CASH_STEP', { step_minor: rounding.step_minor });
    // ⚠️ 05 v1.0.40 DG-8 (B4): "Cash given" far above the due (more than one whole largest note of change) is a typo
    // until the cashier confirms it; nothing written.
    if (p.tendered_minor !== undefined && p.tender_confirmed !== true) {
      const change_minor = p.tendered_minor - p.amount_minor;
      const max_change_minor = LARGEST_NOTE_MAJOR * 10 ** billing.jurisdiction.currency_exponent;
      if (change_minor > max_change_minor) throw new DomainError('TENDER_CONFIRM_REQUIRED', { change_minor, max_change_minor });
    }

    // ⚠️ 05 v1.0.50 S6 (replaces QB-13's choice): the payment that completes a dine-in / parking split (an `in` leaving
    // its balance at 0) fires every line of it not yet sent to the kitchen, in this transaction (unsent.ts; the tickets
    // say PAID; engine in memory, 0 statements); a part payment is taken as before
    if (p.direction === 'in' && before.balance_minor - p.amount_minor <= 0) {
      events.push(...firePaidStep(ctx, { order_type: head.order_type, ids: before.lines.filter((l) => l.units > 0).map((l) => l.order_item_id) }));
    }

    // C8: the scope last
    billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);
    // ⚠️ 05 v1.0.50 S2 (5), (6): after every other rule (so a payment race's loser gets the paid-elsewhere refusal),
    // another device's live hold refuses it (0 statements); the implicit start is below
    requireHoldFree({ deviceId: ctx.actor.deviceId, now, directory: ctx.directory }, hold);

    const tendered = p.tendered_minor ?? null;
    // ⚠️ 05 v1.0.41 DB-27: an `in` freezes the mode's rate on the payment. ⚠️ DB-34 (lead ruling 3): an `out` reverses
    // the tax of the payment(s) it refunds — the original `in`s' frozen rates, oldest first; spread over several rates it
    // is one PaymentAdded per rate (same reference, same shift).
    const parts =
      p.direction === 'in'
        ? [{ tax_rate_bp: mode.tax_rate_bp, amount_minor: p.amount_minor }]
        : refundRateParts(existing.filter((x) => x.split_no === p.split_no).map((x) => ({ mode_id: x.mode_id ?? '', direction: x.direction, amount_minor: x.amount_minor, tax_rate_bp: x.tax_rate_bp ?? null })), mode.mode_id, p.amount_minor, mode.tax_rate_bp);
    const mineAll: ComputePayment[] = [];
    let payment_id = '';
    parts.forEach((part, i) => {
      const id = ctx.ids.next();
      if (i === 0) payment_id = id;
      const payload = PaymentAddedPayload.parse({
        payment_id: id,
        bill_id,
        split_no: p.split_no,
        mode_id: mode.mode_id,
        payment_class,
        direction: p.direction,
        amount_minor: part.amount_minor,
        tendered_minor: tendered,
        change_minor: tendered === null ? null : tendered - part.amount_minor,
        has_reference: reference !== undefined,
        taken_by_staff_id: staff_id,
        shift_id,
        ...(desk.verify_state === null ? {} : { verify_state: desk.verify_state }),
        tax_rate_bp: part.tax_rate_bp,
        // ⚠️ 12 v1.6 S-4 (05 BL-2): the rider who collected it (the settle only)
        ...(opts.collected_by_staff_id === undefined ? {} : { collected_by_staff_id: opts.collected_by_staff_id }),
      });
      if (reference !== undefined) db.prepare('INSERT INTO payment_references (payment_id, reference) VALUES (?, ?)').run(id, reference); // 7
      events.push(draftOf(PaymentAdded, { stream_type: 'bill', stream_id: bill_id, payload, occurred_at: now, actor_id: staff_id, device_id: ctx.actor.deviceId }));
      mineAll.push({ split_no: p.split_no, mode_id: mode.mode_id, tax_rate_bp: part.tax_rate_bp, payment_class, direction: p.direction, amount_minor: part.amount_minor, tendered_minor: tendered });
    });

    // the result: the split recomputed with this payment (pure; nothing re-read)
    const whole = computeBill({ ...base, plan, payments: [...existing, ...mineAll] });
    const after = splitOf(whole, p.split_no);
    // §6.9 / §3.10 (H7-3, H8-4; task 19 plan fix): an `out` that leaves a bill row whose every order is cancelled with
    // every split balance 0 also appends BillClosedEmpty (task 17's drafts). Statements (R-73, owner ruling, 05 v1.0.20):
    // ≤ 10 on this path — 8 (ensure bill, splits, money shift, orders, + the cancelled orders, credits, the seating's
    // other open bills (dine-in, seating not CLOSED), listOpen), + 1 when a `reference` is written, + 1 when closeMany
    // closes open 05 requests (01d's request_result raise inside it is 01d's own); every other path stays ≤ 7.
    const closedEmpty = p.direction === 'out' && !created && order_ids.length === 0 && whole.splits.every((s) => s.balance_minor === 0);
    if (closedEmpty) {
      const cancelled = db.prepare(CANCELLED_ORDERS_OF_BILL).pluck().all({ bill_id, seating_id: head.seating_id, bill_key: head.bill_key }) as string[];
      events.push(...emptyCloseDrafts(ctx, { bill_id, seating: head.seating, order_ids: cancelled }));
    } else {
      // ⚠️ 05 v1.0.50 S2 (5): the caller holds the bill from here (the implicit start: + 1 when it held none; never on a
      // payment that closes the bill empty)
      // ⚠️ 05 v1.0.52 QA4-1 (R4-1): a new holder is pushed live (the `bill_hold` frame), as StartPaying's
      // ⚠️ Changed by 12 v1.6 S-5 (D5-m12 b): the rider settle takes no desk hold
      if (opts.settle !== true && takeHold(db, bill_id, { device_id: ctx.actor.deviceId, staff_id, now }, hold).changed) ctx.tx.onCommit(() => holdFrames([bill_id]));
    }
    return {
      events,
      result: {
        bill_id,
        payment_id,
        split_no: p.split_no,
        totals: { as_paid: toTotals(after.totals.as_paid) },
        balance_minor: after.balance_minor,
        card_due_minor: after.card_due_minor,
        cash_due_minor: after.cash_due_minor,
        card_refund_due_minor: after.card_refund_due_minor,
        cash_refund_due_minor: after.cash_refund_due_minor,
        dues_by_mode: after.dues_by_mode, // ⚠️ 05 v1.0.41 DB-2 (4)
        rounding_minor: after.rounding_minor,
        change_due_minor: tendered === null ? 0 : tendered - p.amount_minor,
        // ⚠️ 05 v1.0.93 D7F-6: this payment closed the bill (BillClosedEmpty) — the desk closes no split after it
        ...(closedEmpty ? { bill_closed: true as const } : {}),
      },
    };
}

function splitOf(r: ComputeBillResult, split_no: number): ComputeBillResult['splits'][number] {
  const s = r.splits.find((x) => x.split_no === split_no);
  if (s === undefined) throw new Error(`AddPayment: split ${split_no} missing from the compute result`);
  return s;
}

// ------------------------------------------------------------------------------------------------ RemovePayment

/** §6.10; §4.4: `note` (≤ 200) required with reason `other` (never hashed: hashOmit). */
export const RemovePaymentPayload = z
  .object({
    payment_id: z.string().min(1),
    // ⚠️ 05 v1.0.56 L4 (S3 restored): optional — the holder's own part payment on an open bill is removed with one
    // tap and no reason (the event says `own_payment`); someone else's payment still needs one (VALIDATION_FAILED)
    reason_code: PaymentRemovedPayload.shape.reason_code.optional(),
    note: z.string().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.reason_code === 'other' && p.note === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: 'note required for other' });
  });
export type RemovePaymentPayload = z.infer<typeof RemovePaymentPayload>;

interface PaymentOfRow {
  payment_id: string;
  bill_id: string;
  split_no: number;
  mode_id: string;
  payment_class: 'cash' | 'digital';
  direction: 'in' | 'out';
  amount_minor: number;
  tendered_minor: number | null;
  taken_by_staff_id: string;
  shift_id: string;
  added_at: number;
  removed_at: number | null;
  /** ⚠️ Changed by 12 v1.4 (05 v1.0.99 BL-1 (b)): the bill's key (`delivery:` + root for a delivery) */
  bill_key: string | null;
  /** ⚠️ 05 v1.0.58 QA6-12: the shift's business date and the bill's identifier facts (BILL_IDENTIFIER_JSON) */
  shift_day: string | null;
  ident_json: string | null;
  bill_state: 'open' | 'partly_paid' | 'closed';
  absorbed_into: string | null;
  reopen_count: number;
  scope: 'seating' | 'key';
  split_state: 'open' | 'closed' | null;
  shift_state: 'open' | 'closed' | null;
  /** ⚠️ 05 v1.0.105 PC-5: 1 = the payment's split has a live `out` */
  given_back: 0 | 1;
  s_id: string | null;
  s_state: string | null;
  s_holder: string | null;
  s_primary_table_id: string | null;
  s_bill_requested_at: number | null;
  s_opened_at: number | null;
  /** ⚠️ 05 v1.0.60 QA7-27: the seating's tables (SEATING_TABLES_JSON), for the card's "T4 + T5" */
  s_table_ids: string | null;
  placed_by_json: string;
  /** ⚠️ 05 v1.0.50 S2: BILL_HOLD_JSON of the payment's bill */
  hold_json: string | null;
  /** ⚠️ 12r v0.10 DP-12b: a Rider charge stands on it (lifted when it is taken off its bill) */
  rider_charge: 0 | 1;
  /** ⚠️ 12r v0.10 §3.7a: cash of an order whose cash already went back to its rider (#17) */
  cash_given_back: 0 | 1;
}

// The payment with its bill, split, shift and seating, and the placers of the bill's orders (ORDERS_OF_BILL's
// predicate on the payment's bill, for a key bill's scope) — 1 statement.
const PAYMENT_OF = `
SELECT p.payment_id, p.bill_id, p.split_no, p.mode_id, p.payment_class, p.direction, p.amount_minor, p.tendered_minor,
       p.taken_by_staff_id, p.shift_id, p.added_at, p.removed_at,
       b.state AS bill_state, b.absorbed_into, b.reopen_count, b.scope, b.table_key AS bill_key,
       s.state AS split_state, sh.state AS shift_state,
       EXISTS (SELECT 1 FROM bill_payments g WHERE g.bill_id = p.bill_id AND g.split_no = p.split_no AND g.direction = 'out' AND g.removed_at IS NULL) AS given_back,
       st.seating_id AS s_id, st.state AS s_state, st.holder_staff_id AS s_holder, st.primary_table_id AS s_primary_table_id,
       st.bill_requested_at AS s_bill_requested_at, st.opened_at AS s_opened_at,
       ${SEATING_TABLES_JSON('st.seating_id')} AS s_table_ids,
       (SELECT json_group_array(o.placed_by) FROM orders o
         WHERE o.cancelled_at IS NULL AND (
           o.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id)
           OR (b.state <> 'closed' AND b.absorbed_into IS NULL AND b.reopen_mode IS NOT 'corrections' AND o.billed_at IS NULL
               AND ((b.seating_id IS NOT NULL AND o.order_id IN (SELECT order_id FROM seating_orders WHERE seating_id = b.seating_id))
                 OR (b.table_key IS NOT NULL AND o.bill_key = b.table_key))
               AND NOT EXISTS (SELECT 1 FROM bill_orders bo WHERE bo.order_id = o.order_id AND bo.bill_id IS NOT b.bill_id)))) AS placed_by_json,
       ${BILL_HOLD_JSON('b.bill_id')} AS hold_json,
       sh.business_date AS shift_day, ${BILL_IDENTIFIER_JSON('b.bill_id')} AS ident_json,
       EXISTS (SELECT 1 FROM rider_receivables rv WHERE rv.payment_id = p.payment_id AND rv.lifted_at IS NULL) AS rider_charge,
       (p.payment_class = 'cash' AND p.direction = 'in' AND EXISTS (
          -- the settle's own cash, or the cash that took its payment's place on that bill (row 9)
          SELECT 1 FROM bill_payments sp JOIN delivery_settled_orders so ON so.payment_id = sp.payment_id
           WHERE sp.bill_id = p.bill_id AND so.cash_back_at IS NOT NULL)) AS cash_given_back
FROM bill_payments p
JOIN bills b ON b.bill_id = p.bill_id
LEFT JOIN bill_splits s ON s.bill_id = p.bill_id AND s.split_no = p.split_no
LEFT JOIN shifts sh ON sh.shift_id = p.shift_id
LEFT JOIN seatings st ON st.seating_id = b.seating_id
WHERE p.payment_id = ?`;

/** §6.10's state checks, on the command and again in the `remove_payment` apply (DG-5). 0 statements. */
function requireRemovable(row: PaymentOfRow | undefined, payment_id: string): PaymentOfRow {
  if (row === undefined || row.removed_at !== null) throw new DomainError('PAYMENT_NOT_FOUND', { payment_id });
  const absorbed = row.absorbed_into !== null;
  if (absorbed || row.bill_state === 'closed' || row.split_state !== 'open') {
    // §9 `{ bill_id, state }` (DB-39's who / when / device is AddPayment's and CloseSplit's only)
    throw new DomainError('BILL_NOT_OPEN', { bill_id: row.bill_id, state: absorbed ? 'absorbed' : 'closed' });
  }
  // ⚠️ 05 v1.0.105 PC-5 (QA P1-32): on a bill never closed, while a give-back of the split stands, no `in` of it is removed
  if (row.direction === 'in' && row.given_back === 1 && row.reopen_count === 0) throw new DomainError('BILL_NOT_OPEN', { bill_id: row.bill_id, state: 'money_given_back' });
  // H1-9, owner R4: a payment on a closed shift is never removed (money back is an `out` on today's shift)
  if (row.shift_state !== 'open') throw new DomainError('SHIFT_NOT_OPEN', { reason: 'payment_shift_closed' });
  // ⚠️ 12r v0.10 §3.7a: that cash has left the drawer already (#17); taking it off the bill would send it out a second time
  if (row.cash_given_back === 1) throw new DomainError('DELIVERY_STATE_CHANGED', { state: 'settled', reason: 'cash_given_back' });
  return row;
}

/**
 * ⚠️ 05 v1.0.50 S3 (owner 2026-11-30, DESK simplify; replaces DG-5's 2-minute undo and R3-2): no timer. While a bill is
 * open (never closed: `reopen_count = 0`), its holder removes their own part payment directly — an `in` the caller
 * took, from the device that holds the bill (or, with no live hold, any device: S2 (5)). Everything else — another
 * person's payment, a refund, a bill closed once — asks a manager (the request / reopen as today). 0 statements.
 */
function isOwnDirect(row: PaymentOfRow, staff_id: string, deviceId: string, now: number): boolean {
  const live = liveHold(parseHold(row.hold_json), now);
  return row.direction === 'in' && row.taken_by_staff_id === staff_id && row.reopen_count === 0 && row.bill_state !== 'closed' && (live === null || live.device_id === deviceId);
}

function removedDraft(
  ctx: CommandCtx,
  row: PaymentOfRow,
  r: { reason_code: PaymentRemovedPayloadV3['reason_code']; has_note: boolean },
  who: { actor: string; approver: string | null; alert_id: string | null },
): EventDraft {
  // ⚠️ 05 v1.0.47 R-Q4: written at the latest version (⚠️ 05 v1.0.56 L4: v3, + own_payment)
  const payload = PaymentRemovedPayloadV3.parse({
    payment_id: row.payment_id,
    bill_id: row.bill_id,
    split_no: row.split_no,
    reason_code: r.reason_code,
    has_note: r.has_note,
    shift_id: row.shift_id,
    mode_id: row.mode_id,
    payment_class: row.payment_class,
    direction: row.direction,
    amount_minor: row.amount_minor,
    change_minor: row.tendered_minor === null ? 0 : row.tendered_minor - row.amount_minor,
    taken_by_staff_id: row.taken_by_staff_id,
    approver_staff_id: who.approver,
    alert_id: who.alert_id,
    // ⚠️ 12r v0.10 DP-12b: the day the charge is lifted on (12's ledger move)
    ...(row.rider_charge === 1 ? { business_date: (ctx.state as EngineState).business_day!.business_date } : {}),
  });
  return draftOf(PaymentRemovedV3, { stream_type: 'bill', stream_id: row.bill_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: who.actor, device_id: ctx.actor.deviceId });
}

/** §3.12 lock-safe label: the seating's primary table by its config name (as the other bill kinds); a key bill has none. */
function tableCodeOf(row: PaymentOfRow): string | null {
  if (row.s_primary_table_id === null || row.scope !== 'seating') return null;
  // ⚠️ 05 v1.0.60 QA7-27 (R7-27): every table of the seating ("T4 + T5"), never the primary alone
  return seatingCode(seatingTableIds(row.s_table_ids, row.s_primary_table_id));
}

export const RemovePayment = defineCommand({
  commandType: 'RemovePayment',
  payloadSchema: RemovePaymentPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  approvable: true, // ⚠️ 05 v1.0.40 DG-5: beyond the holder's own part payment (⚠️ 05 v1.0.50 S3) it raises `remove_payment`
  hashOmit: ['note'],
  handle(ctx, p) {
    const staff_id = ctx.actor.staffId;
    if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
    const db = ctx.tx.db;
    const found = db.prepare(PAYMENT_OF).get(p.payment_id) as PaymentOfRow | undefined; // 1
    if (found === undefined || found.removed_at !== null) throw new DomainError('PAYMENT_NOT_FOUND', { payment_id: p.payment_id });
    // ⚠️ 05 v1.0.54 QA5-7 (R5-7): someone else's payment is never a silent 403 — the ask goes on as DG-5's manager
    // request below (holders of close-shift-for-others approve); `not_own_payment` is no longer returned
    const row = requireRemovable(found, p.payment_id);
    requireDeliveryNotFrozen(db, row.bill_key); // ⚠️ Changed by 12 v1.4 (05 v1.0.99 BL-1 (b), 12 CH-5): the delivery freeze

    // C8: the scope last
    const config = branchConfig();
    if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    const seating =
      row.s_id === null
        ? null
        : { seating_id: row.s_id, state: row.s_state as string, holder_staff_id: row.s_holder as string, primary_table_id: row.s_primary_table_id as string, bill_requested_at: row.s_bill_requested_at, opened_at: row.s_opened_at as number };
    billAccess(ctx.directory, config, staff_id, { seating, scope: row.scope, placed_by: JSON.parse(row.placed_by_json) as string[] }, ['take-payment']);
    // ⚠️ 05 v1.0.50 S2 (5): another device's live hold refuses it (0 statements: the hold came with the payment row)
    requireHoldFree({ deviceId: ctx.actor.deviceId, now: ctx.clock.branchNow(), directory: ctx.directory }, parseHold(row.hold_json));

    const writeNote = (): void => {
      // H3-5: the note in bill_texts under the payment_id; the event carries has_note only
      if (p.note !== undefined) db.prepare(`INSERT INTO bill_texts (subject_id, field, text) VALUES (?, 'note', ?)`).run(row.payment_id, p.note); // +1
    };
    const base = { payment_id: row.payment_id, bill_id: row.bill_id, split_no: row.split_no };

    if (isOwnDirect(row, staff_id, ctx.actor.deviceId, ctx.clock.branchNow())) {
      writeNote();
      // ⚠️ 05 v1.0.56 L4: no reason asked → `own_payment` ("Removed by <name> (own payment)"), never an invented one
      return { events: [removedDraft(ctx, row, { reason_code: p.reason_code ?? 'own_payment', has_note: p.note !== undefined }, { actor: staff_id, approver: null, alert_id: null })], result: base };
    }
    // ⚠️ 05 v1.0.56 L4: someone else's payment (or a bill closed once) asks a manager — with a reason, always
    if (p.reason_code === undefined) {
      throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'reason_code', message: "a reason is needed to remove someone else's payment" }] });
    }

    // ⚠️ 05 v1.0.40 DG-5 (D-2): a manager approves (holders of close-shift-for-others); one open request per payment
    const open = alerts.byDedupeKey(db, 'remove_payment', `remove_payment:${row.payment_id}`); // +1
    if (open !== null) throw new DomainError('REMOVE_PAYMENT_PENDING', { alert_id: open });
    const values: RemovePaymentValues = { ...base, reason_code: p.reason_code, has_note: p.note !== undefined };
    const table_code = tableCodeOf(row);
    // ⚠️ 05 v1.0.58 QA6-12 (R6-12): the card names its bill on every kind — a token or a car too ("#7", "T4 + T5",
    // "PARKING …"; the phone reads "Token 7"), never only a seating's table (a token's removal card named no bill)
    const identifier = billIdentifierOf(row.ident_json, tableNamesOf(config), row.shift_day) || table_code;
    const details: BillRequestDetails = { amount: row.amount_minor, reason: p.reason_code, ...(identifier === null || identifier === '' ? {} : { identifier }) };
    const display: AlertDisplay = { kind_label_key: row.direction === 'out' ? GIVE_BACK_LOCK : 'alert.remove_payment.lock', table_code, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
    const raised = alerts.raise(ctx, {
      kind: 'remove_payment',
      subject: { stream_type: 'bill', stream_id: row.bill_id },
      target: { kind: 'answerers' },
      values,
      details: details as AlertDetails,
      display,
      dedupe_key: `remove_payment:${row.payment_id}`,
      requester_staff_id: staff_id,
      request: {},
    });
    if (!raised.deduped) writeNote();
    return { events: raised.events, result: { ...base, pending: { alert_id: raised.alert_id } } };
  },
});

/**
 * DG-5 `apply` (approve only, H7-5): re-reads the payment (1 statement) and re-runs §6.10's state checks — live
 * (`PAYMENT_NOT_FOUND`), bill / split open (`BILL_NOT_OPEN`), its shift open (`SHIFT_NOT_OPEN`) — else throws and the
 * answer is refused; then `PaymentRemoved` with the requester as actor, the answerer as approver and this alert's id.
 * Reject → [] (0 statements).
 */
export function applyRemovePayment(ctx: AlertApplyCtx<RemovePaymentValues, BillRequestDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  const requester = ctx.alert.requester_staff_id;
  if (requester === null) throw new Error(`remove_payment ${ctx.alert.alert_id}: a request always has a requester`);
  const row = requireRemovable(ctx.tx.db.prepare(PAYMENT_OF).get(v.payment_id) as PaymentOfRow | undefined, v.payment_id); // 1
  requireDeliveryNotFrozen(ctx.tx.db, row.bill_key); // ⚠️ Changed by 12 v1.4 (05 v1.0.99 BL-1 (b), 12 CH-5): the delivery freeze (refused at apply; the request stays open)
  return [removedDraft(ctx, row, { reason_code: v.reason_code, has_note: v.has_note }, { actor: requester, approver: answer.answerer_staff_id, alert_id: ctx.alert.alert_id })];
}

// 05 §3.14, PL-5 seam (task 9 reviewers' rule): module top level, a module-level function, never a closure.
registerBillKindApply('remove_payment', { apply: applyRemovePayment });

export function registerPayments(app: FastifyInstance): void {
  commandRegistry(app).register(AddPayment);
  commandRegistry(app).register(RemovePayment);
}
