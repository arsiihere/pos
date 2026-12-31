import { carriedSql, labelDate } from '../kds/token-date.js';
import { DomainError } from '@pos/domain';
import { AlertDetailsBase, DoorPaymentRecorded, DoorPaymentRecordedPayload, DoorPaymentReturned, DoorPaymentReturnedPayload, draftOf, type BillingSettings, type BranchConfig, type EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { hubBilling } from '../billing/defaults.js';
import { deliveryLabel } from '../billing/delivery-locks.js';
import { numberCountsAt, numbersThatCount } from '../billing/number-counts.js';
import { blacklistDrafts } from '../customers/exports.js';
import { z } from 'zod';
import { APPROVAL_TIER_STEPS, defineAlertKind, type AlertApplyCtx, type AlertKindDef, type AnswerFacts } from '../alerts/kinds.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { planReturn, type ReturnTarget } from './door-return.js';

// ⚠️ 12 v1.3 row D-1 (01d v1.3.44), §3.5 (G1-11), §3.8 S-7, §6.4 (task 1d): the two delivery request kinds, in 05's
// request-kind shape (billing/kinds/index.ts `requestKind`): family urgent, closes on its answer / withdraw, PIN always,
// answered on another device (answer_elsewhere), right = holders of a permission. Both are in MANAGER_REQUEST_KINDS
// (@pos/domain), so an open one blocks the day close (owner 12-Q28). Defined at this module's load; server.ts imports
// delivery/index.ts statically, so the kinds exist before boot replays the `alerts` projection (01d P-8). The raising
// commands come with task 8 (blacklisted COD at dispatch / submit) and task 10 (SettleRider). Values: ids, codes,
// amounts only — never text.

const Id = z.string().min(1).max(64);
const Minor = z.number().int().min(0);

/** `blacklisted_cod`: cash on delivery for a blacklisted customer; subject `customer` / customer_id. */
export const BlacklistedCodValues = z.object({ customer_id: Id, requester_id: Id }).strict();
export type BlacklistedCodValues = z.infer<typeof BlacklistedCodValues>;
/** masked name (identifier), open entries (quantity), the newest reason code (reason); no phone, no full name */
// ⚠️ 12 v1.5 DR-13 (01d v1.3.45): + entries (the newest 2 open entries)
// ⚠️ 12 v1.6 (QA, owner 12-Q51): + amount (the order's cash due, or the counter's cart total); identifier "D12 · <masked>"
export const BlacklistedCodDetails = AlertDetailsBase.pick({ identifier: true, quantity: true, amount: true, reason: true, entries: true });
export type BlacklistedCodDetails = z.infer<typeof BlacklistedCodDetails>;

/** `rider_short`: the rider handed in less than should; subject `shift` / the settling cashier's drawer shift. */
export const RiderShortValues = z
  .object({
    rider_staff_id: Id,
    requester_id: Id,
    shift_id: Id,
    attempt_id: Id,
    order_ids: z.array(Id).max(30),
    trip_ids: z.array(Id).max(30),
    given_minor: Minor,
    should_minor: Minor,
    short_minor: Minor,
    short_reason_code: z.enum(['counted_wrong', 'change_given', 'lost', 'other']), // §5 rider_settlements
  })
  .strict();
export type RiderShortValues = z.infer<typeof RiderShortValues>;
/** rider name (identifier), short (amount), given (counted_minor), should (expected_minor), reason code (reason) */
export const RiderShortDetails = AlertDetailsBase.pick({ identifier: true, amount: true, counted_minor: true, expected_minor: true, reason: true });
export type RiderShortDetails = z.infer<typeof RiderShortDetails>;

/**
 * ⚠️ 12 v1.5 DR-16 (01d v1.3.45): `blacklist_request` — a dispatcher without `blacklist-customer` asks a holder to
 * blacklist the customer of a came-back delivery; subject `customer` / customer_id. `reason` = the D-4 mapping.
 */
export const BlacklistRequestValues = z
  .object({ customer_id: Id, requester_id: Id, order_id: Id, came_back_id: Id, reason: z.enum(['refused', 'not_found', 'wrong_address', 'fake_order', 'other']) })
  .strict();
export type BlacklistRequestValues = z.infer<typeof BlacklistRequestValues>;
/** masked name (identifier), open entries (quantity), the mapped reason (reason), the newest 2 open entries */
export const BlacklistRequestDetails = AlertDetailsBase.pick({ identifier: true, quantity: true, reason: true, entries: true });
export type BlacklistRequestDetails = z.infer<typeof BlacklistRequestDetails>;

type AnyApplyCtx = AlertApplyCtx<unknown, unknown>;

/** The open business day's date (0 statements). A request blocks the day close, so a day is open while it waits. */
function businessDate(ctx: AnyApplyCtx): string {
  const date = ctx.state.business_day?.business_date ?? null;
  if (date === null) throw new Error('delivery kinds: an answer with no open business day'); // a bug, never data
  return date;
}

/** Row F-1: the permit events go on stream `delivery`, stream_id = the request's alert_id. */
const permitDraft = (ctx: AnyApplyCtx, event_type: string, payload: Record<string, unknown>): EventDraft =>
  ({
    stream_type: 'delivery',
    stream_id: ctx.alert.alert_id,
    event_type,
    schema_version: 1,
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
    payload,
  }) as EventDraft;

/** Approve → BlacklistedCodApproved (the permit the delivery submit / dispatch consumes, task 8); reject → nothing. */
export function applyBlacklistedCod(ctx: AlertApplyCtx<BlacklistedCodValues, BlacklistedCodDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  return [permitDraft(ctx as AnyApplyCtx, 'BlacklistedCodApproved', { alert_id: ctx.alert.alert_id, customer_id: v.customer_id, requester_id: v.requester_id, business_date: businessDate(ctx as AnyApplyCtx) })];
}

/** Approve (with decision_values, required by AnswerRequest) → RiderShortApproved; reject → nothing settled. */
export function applyRiderShort(ctx: AlertApplyCtx<RiderShortValues, RiderShortDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const book_as_owed = answer.decision_values !== undefined && 'book_as_owed' in answer.decision_values ? answer.decision_values.book_as_owed : undefined;
  if (book_as_owed === undefined) throw new Error('rider_short: approve without decision_values'); // AnswerRequest refuses it first
  const v = ctx.alert.values;
  return [
    permitDraft(ctx as AnyApplyCtx, 'RiderShortApproved', {
      alert_id: ctx.alert.alert_id,
      rider_staff_id: v.rider_staff_id,
      requester_id: v.requester_id,
      shift_id: v.shift_id,
      order_ids: v.order_ids,
      trip_ids: v.trip_ids,
      given_minor: v.given_minor,
      should_minor: v.should_minor,
      short_minor: v.short_minor,
      book_as_owed,
      business_date: businessDate(ctx as AnyApplyCtx),
    }),
  ];
}

/**
 * DR-16 approve → 13 #9's drafts in the answer's transaction: the mapped reason, entry_id = the request's alert_id
 * (hub-minted, one per request; `apply` also runs in preRead, where no id can be minted), the approver
 * as actor, the request's alert_id (13 v1.2 DR-16); an open entry for this order already → no new entry (B-3).
 * Reject → nothing. ⚠️ 01d §3.5: `apply` runs on a read-only view, so the came-back note is NOT copied to the entry
 * (`customer_texts` is a write): the entry has `has_note: false` and the note stays on the delivery (`delivery_texts`)
 * — open question 12-Q48. ≤ 2 statements.
 */
export function applyBlacklistRequest(ctx: AlertApplyCtx<BlacklistRequestValues, BlacklistRequestDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  return blacklistDrafts(ctx, { customer_id: v.customer_id, entry_id: ctx.alert.alert_id, reason: v.reason, note: null, order_id: v.order_id, alert_id: ctx.alert.alert_id }).drafts;
}

// ------------------------------------------------------------------------------------------------ door_payment_return (12r)

/** ⚠️ 12r v0.10 §6.4 (rows K-1, B-2; 01d v1.3.52) `door_payment_return`: cash back for a payment made at the door; subject the root `order`. */
export const DoorReturnValues = z
  .object({
    // exactly one target; `order_id` always, `trip_id` with a door payment
    door_payment_id: Id.optional(),
    receivable_id: Id.optional(),
    extra_settlement_id: Id.optional(),
    order_id: Id,
    trip_id: Id.optional(),
    /** the drawer that pays: its close closes the request */
    shift_id: Id,
    requester_id: Id,
    rider_staff_id: Id.nullable(),
    ask_whose: z.boolean(),
    to: z.enum(['customer', 'rider']).nullable(),
    cash_minor: Minor,
    customer_minor: Minor,
    rider_minor: Minor,
    /** the cash "Whose was it?" is about */
    order_cash_minor: Minor,
  })
  .strict();
export type DoorReturnValues = z.infer<typeof DoorReturnValues>;
/** the order's label and the rider (identifier), the cash (amount; absent while the manager must say whose it was) */
export const DoorReturnDetails = AlertDetailsBase.pick({ identifier: true, amount: true });
export type DoorReturnDetails = z.infer<typeof DoorReturnDetails>;

type Mode = BillingSettings['payment_modes'][number];

/** The branch's cash: what a return is paid in. 0 statements. */
export function returnCashMode(config: BranchConfig): string {
  const cash = hubBilling(config).settings.payment_modes.find((m) => m.payment_class === 'cash' && m.is_active);
  if (cash === undefined) throw new DomainError('PAYMENT_MODE_INVALID', { mode_id: null });
  return cash.mode_id;
}

/** 12r DP-10: a number counts once in 30 days, else 409 with where it counts; an older card code is only a warning (true). 1 statement (+1 to name it). */
export function requireFreeNumber(db: Database.Database, day: { business_date: string; opened_at: number }, mode: Pick<Mode, 'mode_id' | 'kind'>, reference: string, door_payment_id: string): boolean {
  const hit = numberCountsAt(numbersThatCount(db, { mode_ids: [mode.mode_id], business_date: day.business_date, opened_at: day.opened_at, scope: 'door' }), mode.mode_id, reference, { door_payment_id }); // 1
  if (hit === null) return false;
  if (mode.kind === 'card' && !hit.today) return true;
  // a door payment by its order; a payment at the counter by its bill's first order, if it has one
  const o = db
    .prepare(`SELECT q.token, q.business_date, ${carriedSql('q')} AS carried FROM orders q WHERE q.order_id = COALESCE(?, (SELECT o.order_id FROM bills b JOIN orders o ON o.bill_key = b.table_key WHERE b.bill_id = ? ORDER BY o.placed_at, o.order_id LIMIT 1))`)
    .get(hit.order_id, hit.bill_id) as { token: number | null; business_date: string; carried: number } | undefined;
  const identifier = o === undefined ? null : hit.order_id === null ? `#${o.token ?? 0}` : deliveryLabel(o.token, labelDate(o, day.business_date));
  throw new DomainError('PAYMENT_REFERENCE_DUPLICATE', { mode_id: mode.mode_id, identifier });
}

/**
 * Approve → DoorPaymentReturned (and DoorPaymentRecorded first, for a payment nobody had recorded). Read-only (01d §3.5; it
 * runs before the PIN and again in the write): no id is made here, every draft carries the alert's id, and the number stays
 * in `door_return_requests`. Everything is computed again: another payee or amount, a used number, or a closed shift refuses
 * the answer, and the request stays open. Reject and withdraw write nothing. Statements: the shift and the asked number 1,
 * the plan 1, the used numbers 0–1.
 */
export function applyDoorPaymentReturn(ctx: AlertApplyCtx<DoorReturnValues, DoorReturnDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const db = ctx.tx.db;
  const v = ctx.alert.values;
  const { alert_id } = ctx.alert;
  const day = ctx.state.business_day;
  const config = branchConfig();
  if (day === null || day.closed_at !== null || config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const asked = db.prepare("SELECT q.mode_id, q.reference, q.seen_minor, (SELECT s.expected_cash_minor FROM shifts s WHERE s.shift_id = ? AND s.state = 'open') AS drawer_minor FROM door_return_requests q WHERE q.alert_id = ?").get(v.shift_id, alert_id) as
    | { mode_id: string | null; reference: string | null; seen_minor: number | null; drawer_minor: number | null }
    | undefined; // 1
  if (asked === undefined) throw new Error('door_payment_return: the request has no door_return_requests row');
  if (asked.drawer_minor === null) throw new DomainError('SHIFT_NOT_OPEN', { reason: 'not_open' });
  const changed = () => new DomainError('DELIVERY_STATE_CHANGED', { state: 'settled', reason: 'return_changed' });
  const whose = answer.decision_values !== undefined && 'cash_whose' in answer.decision_values ? answer.decision_values.cash_whose : null;
  const target: ReturnTarget =
    v.receivable_id !== undefined
      ? { receivable_id: v.receivable_id }
      : v.extra_settlement_id !== undefined
        ? { extra_settlement_id: v.extra_settlement_id, order_id: v.order_id }
        : { door_payment_id: v.door_payment_id!, order_id: v.order_id, trip_id: v.trip_id! };
  const plan = planReturn(db, target, { mode_id: asked.mode_id ?? undefined, seen_minor: asked.seen_minor ?? undefined }, whose); // 1
  if (plan === null || plan.ask_whose || plan.to === null) throw changed();
  // what the manager was shown is what is paid
  const shown = v.ask_whose ? { to: whose, cash_minor: whose === 'customer' ? v.customer_minor : v.rider_minor } : { to: v.to, cash_minor: v.cash_minor };
  if (shown.to !== plan.to || shown.cash_minor !== plan.cash_minor) throw changed();
  if (plan.riders.includes(answer.answerer_staff_id)) throw new DomainError('PERMISSION_DENIED', { reason: 'own_request' });
  // QA R-40: as cash to the safe (05 R7-5): only here, never at the ask, and without a figure, so the count stays blind
  if (plan.cash_minor > asked.drawer_minor) throw new DomainError('DROP_OVER_DRAWER', {});

  const door = plan.door;
  if (door !== null && !door.known) {
    const mode = hubBilling(config).settings.payment_modes.find((m) => m.mode_id === door.mode_id);
    if (mode === undefined) throw new DomainError('PAYMENT_MODE_INVALID', { mode_id: door.mode_id });
    requireFreeNumber(db, day, mode, asked.reference!, door.door_payment_id); // 1
  }
  const env = { stream_type: 'delivery' as const, stream_id: plan.order_id, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const drafts: EventDraft[] = [];
  if (door?.is_new === true) {
    const reason = door.key.state !== 'settled' ? (door.key.state as 'came_back' | 'cancelled') : door.key.booked === 'cash' ? 'settled' : 'paid';
    const recorded = DoorPaymentRecordedPayload.parse({
      door_payment_id: door.door_payment_id,
      order_id: plan.order_id,
      trip_id: door.trip_id,
      rider_staff_id: door.trip_rider,
      mode_id: door.mode_id,
      shown_minor: door.seen_minor,
      state: 'unmatched',
      reason,
      source: 'cashier',
      has_reference: true,
      recorded_at: env.occurred_at,
      alert_id,
    });
    drafts.push(draftOf(DoorPaymentRecorded, { ...env, payload: recorded }));
  }
  const m = door?.money;
  const returned = DoorPaymentReturnedPayload.parse({
    ...(door !== null ? { door_payment_id: door.door_payment_id, mode_id: door.mode_id, seen_minor: door.seen_minor, state_after: door.ticked ? 'settled' : m!.state_after } : v.receivable_id !== undefined ? { receivable_id: v.receivable_id } : { extra_settlement_id: v.extra_settlement_id }),
    order_id: plan.order_id,
    to: plan.to,
    ...(plan.to === 'rider' && plan.rider_staff_id !== null ? { rider_staff_id: plan.rider_staff_id } : {}),
    cash_minor: plan.cash_minor,
    short_used_minor: m?.short_used_minor ?? 0,
    covered_minor: m?.covered_minor ?? 0,
    ...(door === null || door.settlement_id === null ? {} : { settlement_id: door.settlement_id }),
    ...(m === undefined || m.covered_minor === 0 ? {} : { covered_receivable_id: door!.short_receivable_id }),
    owed_after_minor: m?.customer_owed_after_minor ?? 0,
    cash_mode_id: returnCashMode(config),
    shift_id: v.shift_id,
    alert_id,
    business_date: day.business_date,
  });
  drafts.push(draftOf(DoorPaymentReturned, { ...env, payload: returned }));
  return drafts;
}

/** 05's request-kind shape (family urgent, PIN always, answered elsewhere, holders right). */
function shape<V extends Record<string, unknown>, D extends Record<string, unknown>>(
  kind: 'blacklisted_cod' | 'rider_short' | 'blacklist_request' | 'door_payment_return',
  subject: 'customer' | 'shift' | 'order',
  permission: 'blacklist-customer' | 'close-shift-for-others',
  apply: (ctx: AlertApplyCtx<V, D>, answer: AnswerFacts) => EventDraft[],
  family: 'urgent' | 'action' = 'urgent',
  decision_values?: NonNullable<AlertKindDef<V, D>['request']>['decision_values'],
): Omit<AlertKindDef<V, D>, 'values_schema' | 'details_schema'> {
  return {
    kind,
    family,
    subject,
    steps: APPROVAL_TIER_STEPS,
    closes_on: 'owner',
    lead_fallback: false,
    expires_at_day_close: true, // no effect on a request kind (05's note); an open request blocks the day close
    silent: false,
    labels: { card: `alert.${kind}.card`, lock: `alert.${kind}.lock` },
    request: {
      answers: ['approve', 'reject'],
      right: { mode: 'holders', permission },
      needs_pin: 'always',
      answer_elsewhere: true,
      ...(decision_values === undefined ? {} : { decision_values }), // ⚠️ 12r v0.9 (row K-2)
      apply,
      onWithdraw: () => [], // withdraw = never asked
    },
  };
}

export const BLACKLISTED_COD = defineAlertKind<BlacklistedCodValues, BlacklistedCodDetails>({
  ...shape<BlacklistedCodValues, BlacklistedCodDetails>('blacklisted_cod', 'customer', 'blacklist-customer', applyBlacklistedCod),
  values_schema: BlacklistedCodValues,
  details_schema: BlacklistedCodDetails,
});

export const RIDER_SHORT = defineAlertKind<RiderShortValues, RiderShortDetails>({
  ...shape<RiderShortValues, RiderShortDetails>('rider_short', 'shift', 'close-shift-for-others', applyRiderShort, 'urgent', () => z.object({ book_as_owed: z.boolean() }).strict()),
  values_schema: RiderShortValues,
  details_schema: RiderShortDetails,
});

// ⚠️ 12 v1.5 DR-16 (01d v1.3.45): family action, NOT in MANAGER_REQUEST_KINDS (never blocks the day close)
export const BLACKLIST_REQUEST = defineAlertKind<BlacklistRequestValues, BlacklistRequestDetails>({
  ...shape<BlacklistRequestValues, BlacklistRequestDetails>('blacklist_request', 'customer', 'blacklist-customer', applyBlacklistRequest, 'action'),
  values_schema: BlacklistRequestValues,
  details_schema: BlacklistRequestDetails,
});

// ⚠️ 12r v0.10 (rows K-1, K-2; 01d v1.3.52): in MANAGER_REQUEST_KINDS: an open one blocks the day close and a re-send (12 R-2)
export const DOOR_PAYMENT_RETURN = defineAlertKind<DoorReturnValues, DoorReturnDetails>({
  ...shape<DoorReturnValues, DoorReturnDetails>('door_payment_return', 'order', 'close-shift-for-others', applyDoorPaymentReturn, 'urgent', (v) => (v.ask_whose ? z.object({ cash_whose: z.enum(['customer', 'rider']) }).strict() : null)),
  values_schema: DoorReturnValues,
  details_schema: DoorReturnDetails,
});
