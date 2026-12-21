import { AlertDetailsBase, type EventDraft } from '@pos/events';
import { blacklistDrafts } from '../customers/exports.js';
import { z } from 'zod';
import { APPROVAL_TIER_STEPS, defineAlertKind, type AlertApplyCtx, type AlertKindDef, type AnswerFacts } from '../alerts/kinds.js';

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
  const book_as_owed = answer.decision_values?.book_as_owed;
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

/** 05's request-kind shape (family urgent, PIN always, answered elsewhere, holders right). */
function shape<V extends Record<string, unknown>, D extends Record<string, unknown>>(
  kind: 'blacklisted_cod' | 'rider_short' | 'blacklist_request',
  subject: 'customer' | 'shift',
  permission: 'blacklist-customer' | 'close-shift-for-others',
  apply: (ctx: AlertApplyCtx<V, D>, answer: AnswerFacts) => EventDraft[],
  family: 'urgent' | 'action' = 'urgent',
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
  ...shape<RiderShortValues, RiderShortDetails>('rider_short', 'shift', 'close-shift-for-others', applyRiderShort),
  values_schema: RiderShortValues,
  details_schema: RiderShortDetails,
});

// ⚠️ 12 v1.5 DR-16 (01d v1.3.45): family action, NOT in MANAGER_REQUEST_KINDS (never blocks the day close)
export const BLACKLIST_REQUEST = defineAlertKind<BlacklistRequestValues, BlacklistRequestDetails>({
  ...shape<BlacklistRequestValues, BlacklistRequestDetails>('blacklist_request', 'customer', 'blacklist-customer', applyBlacklistRequest, 'action'),
  values_schema: BlacklistRequestValues,
  details_schema: BlacklistRequestDetails,
});
