import { z } from 'zod';
import {
  ALERT_CLOSE_REASONS,
  ALERT_FAMILIES,
  ANSWER_METHODS,
  RECIPIENT_SETS,
  REQUEST_DECISIONS,
} from '@pos/domain';
import { ALERT_RAISED_PERMISSIONS_V12 } from './events/alert/permission-lists.js';

// 01d §5.4: alert wire shapes shared by the hub and the clients (browser-safe: zod only).
// Ids are non-empty strings, as everywhere in @pos/events (directory staff ids are not always ULIDs).

const int = z.number().int();
const Id = z.string().min(1);

export const AlertFamilySchema = z.enum(ALERT_FAMILIES);
export const RecipientSetSchema = z.enum(RECIPIENT_SETS);
export const RequestDecisionSchema = z.enum(REQUEST_DECISIONS);
export const AnswerMethodSchema = z.enum(ANSWER_METHODS);
export const AlertCloseReasonSchema = z.enum(ALERT_CLOSE_REASONS);

// ------------------------------------------------------------------------------------------------- targets

// §3.4: the raised target (and the shape every step target resolves through).
export const AlertTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('person'), staff_id: Id }),
  // ⚠️ Changed by 13 v1.0 (row D-1): the permission arm reads AlertRaised's frozen list (D46), not the live PERMISSIONS.
  // ⚠️ Changed by 05 v1.0.103 FB-13: v12's list
  z.object({ kind: z.literal('permission'), permission: z.enum(ALERT_RAISED_PERMISSIONS_V12), range_of: Id.optional() }),
  z.object({ kind: z.literal('team'), lead_staff_id: Id, depth: z.enum(['direct', 'all']) }),
  z.object({ kind: z.literal('answerers') }),
  z.object({ kind: z.literal('holders_informed') }),
  z.object({ kind: z.literal('managers') }),
  z.object({ kind: z.literal('requester_lead') }),
  z.object({ kind: z.literal('always_on') }),
  z.object({ kind: z.literal('point'), point_id: Id }),
  z.object({ kind: z.literal('table_team'), table_id: Id, depth: z.enum(['owner', 'direct']).optional() }),
  z.object({ kind: z.literal('zone_order_taker'), table_id: Id }),
  z.object({ kind: z.literal('device'), device_id: Id }),
]);
export type AlertTarget = z.infer<typeof AlertTargetSchema>;

// §3.5 step `to[].target`: 'raised_target', a step kind, or a target built from the alert's values (§3.4).
const ValueKey = z.string().min(1);
export const AlertStepTargetSchema = z.union([
  z.literal('raised_target'),
  z.object({ kind: z.enum(['answerers', 'holders_informed', 'always_on', 'managers', 'requester_lead']) }),
  z.object({ kind: z.enum(['point', 'zone_order_taker']), from_value: ValueKey }),
  z.object({ kind: z.literal('table_team'), from_value: ValueKey, depth: z.enum(['owner', 'direct']).optional() }),
  // ⚠️ 01d v1.3.7 §3.4 / §5.4 (03b v1.0.16 D-7): step target only (not in AlertTargetSchema): every unrevoked device
  // whose current 05a profile `screens` include `values[screen_from_value]`; that value absent → nobody.
  z.object({ kind: z.literal('screen_devices'), screen_from_value: ValueKey }),
]);
export type AlertStepTarget = z.infer<typeof AlertStepTargetSchema>;

// ------------------------------------------------------------------------------------- display and details

// §3.12: lock-safe label parameters, never amounts, items or reasons.
const LabelParam = z.string().nullable().optional();
export const AlertDisplaySchema = z.object({
  table_code: LabelParam,
  point_code: LabelParam,
  requester_name: LabelParam,
  device_name: LabelParam,
  kind_label_key: z.string().min(1),
});
export type AlertDisplay = z.infer<typeof AlertDisplaySchema>;

// §3.12: signed-in-only approver context; a kind's details_schema picks and requires fields from it.
// The four fields of AlertRaised v1 (01d v1.1.1), kept so the v1 payload schema keeps its shape (F D46).
export const AlertDetailsBaseV1 = z.object({
  item: z.string().min(1).optional(),
  quantity: int.min(1).optional(),
  amount: int.optional(), // minor units, D47
  reason: z.string().max(200).optional(),
});
// ⚠️ Changed by 03a v1.0 (03a AD-36), 01d v1.1.2 D-1: + minutes_late and lines, for 03a's slip_warning card.
// ⚠️ Changed by 03b v1.0.1 D-2 (01d v1.2.2): frozen as V2, so AlertRaised v2 keeps the shape it was stored with (F D46).
export const AlertDetailsBaseV2 = AlertDetailsBaseV1.extend({
  minutes_late: int.min(0).optional(),
  lines: z.array(z.object({ name: z.string().min(1), quantity: int.min(1), state: z.string().min(1) })).optional(),
});
// ⚠️ Changed by 03b v1.0.1 D-2 (01d v1.2.2): + identifier, station_name, printer_name, problem (each ≤ 40) for 03b's
// ready_to_serve / served_card / kds_offline and 03c's printer_problem cards.
// ⚠️ Changed by 04 (row D-3, 01d v1.2.5): frozen as V3, so AlertRaised v3 keeps the shape it was stored with (F D46).
export const AlertDetailsBaseV3 = AlertDetailsBaseV2.extend({
  identifier: z.string().max(40).optional(),
  station_name: z.string().max(40).optional(),
  printer_name: z.string().max(40).optional(),
  problem: z.string().max(40).optional(),
});
// ⚠️ Changed by 04 (row D-3, 01d v1.2.5): + disposition (an i18n label key, ≤ 60) for 04's void_approval card.
// ⚠️ Changed by 01d v1.3.13 DN-4 (05 v1.0.41 DB-7): frozen as V4, so AlertRaised v4 – v6 keep the shape they were
// stored with (F D46).
export const AlertDetailsBaseV4 = AlertDetailsBaseV3.extend({
  disposition: z.string().max(60).optional(),
});
// ⚠️ Changed by 01d v1.3.13 DN-4 (05 v1.0.41 DB-7, owner R5): + total (the bill total the request is about, minor)
// and percent_bp (0 … 10 000) for 05's discount card "Rs {amount} off Rs {total} ({percent}%)"; AlertRaised v7.
// Kinds use AlertDetailsBase.pick(...).
// ⚠️ Changed by 01d v1.3.14 DN-7 (05 v1.0.46 DB-43, DB-44): frozen as V5, so AlertRaised v7 keeps the shape it was stored
// with (F D46).
export const AlertDetailsBaseV5 = AlertDetailsBaseV4.extend({
  total: int.min(0).optional(), // minor units, D47
  percent_bp: int.min(0).max(10_000).optional(),
});
// ⚠️ Changed by 01d v1.3.14 DN-7 (05 v1.0.46 DB-43, DB-44; lead 2026-11-29 DESK fix 3): + the requester's discounts
// today (minor, count) for 05's discount card, and counted / expected (minor) for 05's shift_variance card (the reason
// and the note are not alert details: 05 v1.0.46 DB-44 ExplainDifference, the note in bill_texts, H3-5); AlertRaised v8.
// ⚠️ Changed by 12 v1.5 (row DR-13, 01d v1.3.45): frozen as V6, so AlertRaised v8 – v10 keep the shape they were stored
// with (F D46).
export const AlertDetailsBaseV6 = AlertDetailsBaseV5.extend({
  requester_discounts_today_minor: int.min(0).optional(), // minor units, D47
  requester_discounts_today_count: int.min(0).optional(),
  counted_minor: int.min(0).optional(), // minor units, D47
  expected_minor: int.optional(), // minor units, D47; may be below 0 (more paid out than the float, §3.7)
});
// ⚠️ Changed by 12 v1.5 (row DR-13, 01d v1.3.45): + entries (≤ 2 `{ reason code, at }`, newest first) for 12's
// blacklisted_cod and blacklist_request cards; AlertRaised v11. Kinds use AlertDetailsBase.pick(...).
// ⚠️ Changed by 03b v1.0.55 (row KR4-5): frozen as V7, so AlertRaised v11 and v12 keep the shape they were stored with
// (F D46).
export const AlertDetailsBaseV7 = AlertDetailsBaseV6.extend({
  entries: z.array(z.object({ reason: z.string().min(1).max(40), at: int })).max(2).optional(),
});
// ⚠️ Changed by 03b v1.0.55 (rows KR4-3, KR4-5): a late dish on a notice. `late_since_ms` = the instant its minutes count
// from (its due time), so a card counts live and says the Pass's number; `late_more` = how many other dishes are late
// too; `late_why` = a dish cooking long, or one with nothing to cook that is not served yet. AlertRaised v13.
export const AlertDetailsBase = AlertDetailsBaseV7.extend({
  late_since_ms: int.optional(),
  late_more: int.min(1).optional(),
  late_why: z.enum(['cooking', 'not_served']).optional(),
});
export type AlertDetails = z.infer<typeof AlertDetailsBase>;

// §6 batch 3: `lock` is the display parameters with the kind's lock label key. No `details` key (§7).
export const AlertLockSchema = AlertDisplaySchema;
export type AlertLock = z.infer<typeof AlertLockSchema>;

// §6 batch 3: `card` is the full display (card label key) plus the kind's details; person staff sockets only.
export const AlertCardSchema = AlertDisplaySchema.extend({ details: AlertDetailsBase.nullable() });
export type AlertCard = z.infer<typeof AlertCardSchema>;

// AD-82: the outcome a `request_result` reports (approve / accept → approved, reject / decline → rejected, or
// the close reason). Lock-safe: never an amount, item or reason, so it may go on alert-mode frames too.
export const REQUEST_OUTCOMES = ['approved', 'rejected', 'withdrawn', 'obsolete', 'overridden'] as const;
export const RequestOutcomeSchema = z.enum(REQUEST_OUTCOMES);
export type RequestOutcome = z.infer<typeof RequestOutcomeSchema>;

// 01d v1.3 §3.13.1 / §5.4: the place in the staff app an alert is about. Ids only, so lock-safe (G1-13e, AD-81).
// The hub builds it with the strict schema (safeParse, else null) and never emits anything else.
export const AlertLinkTargetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('order_line'), order_id: Id, order_item_id: Id }).strict(), // a line of an order
  z.object({ type: z.literal('order'), order_id: Id }).strict(), // one order (a round of a seating, or a takeaway / parking order)
  z.object({ type: z.literal('table'), table_id: Id, seating_id: Id }).strict(), // a seated table: the seating and its table at raise (M1)
  z.object({ type: z.literal('zone_item'), zone_id: Id, item_id: Id }).strict(), // a zone stock row
  z.object({ type: z.literal('devices') }).strict(), // the device list, Waiting group (05a §3.10, §8) ⚠️ Changed by 05a (row D-3)
]);
export type AlertLinkTarget = z.infer<typeof AlertLinkTargetSchema>;

// §6 batch 3 `alert` frame body; §3.8 route `send(alert: AlertView, …)`.
// AD-23 (additive): `answers`, `needs_pin`, `silent` belong to the signed-in view only (they travel with `card`);
// lock text and alert-mode frames never carry them (G1-13 e; the hub's strict lock schemas refuse them).
// AD-82 (additive): `outcome` on a `request_result`, absent on every other kind.
// AD-165 (additive): `raised_device_id` on the signed-in view of a request only (the client compares it with its
// own device id to show "Approve here", §8.1); never on lock frames, alert-mode frames or `alerts_open`.
// v1.3 §3.13.1 (additive, M2): `target` on every view, lock and card alike. Absent (a hub before v1.3) → undefined,
// read as null; an unknown `type` or a bad shape → null, and the frame still parses (its banner, sound, row kept).
export const AlertViewSchema = z.object({
  alert_id: Id,
  kind: z.string().min(1),
  family: AlertFamilySchema,
  step: int.min(0),
  escalation: z.boolean(),
  set: RecipientSetSchema,
  for_staff_id: Id.nullable(),
  lock: AlertLockSchema,
  card: AlertCardSchema.optional(),
  raised_at: int,
  outcome: RequestOutcomeSchema.nullable().optional(),
  // ⚠️ 01d v1.3.15 (05 v1.0.47 F32, additive): on a `request_result`, who answered (or closed) it by name; absent elsewhere
  by_name: z.string().nullable().optional(),
  // ⚠️ 01d v1.3.24 (05 v1.0.62 QA9-8, R9-8; additive, lock-safe: a label key only): on a `request_result`, the REQUEST's own
  // lock label key (its stored display's, e.g. a drop's `alert.cash_drop.lock`), so the result names what it answers
  // ("Cash to safe · Rejected by Imran"); absent elsewhere
  request_label_key: z.string().nullable().optional(),
  // ⚠️ 03b v1.0.55 KR4-3 (additive, lock-safe: an instant and a word, never the item): on a late dish's notice
  // (`line_cooking_long`), since when its minutes count and why; the kitchen's and the Pass's screens get the lock view only
  late: z.object({ since_ms: int, why: z.enum(['cooking', 'not_served']) }).optional(),
  answers: z.array(RequestDecisionSchema).nullable().optional(),
  needs_pin: z.enum(['always', 'never']).nullable().optional(),
  silent: z.boolean().optional(),
  raised_device_id: Id.optional(),
  target: AlertLinkTargetSchema.nullable().optional().catch(null),
});
export type AlertView = z.infer<typeof AlertViewSchema>;

// ------------------------------------------------------------------------------------------ command payloads

/** ⚠️ 12r v0.9 (row K-2; 01d v1.3.52): what a kind's answer may carry — `rider_short`: loss or debt; `door_payment_return`: whose the cash was. */
export const DecisionValuesSchema = z.union([z.object({ book_as_owed: z.boolean() }).strict(), z.object({ cash_whose: z.enum(['customer', 'rider']) }).strict()]);
export type DecisionValues = z.infer<typeof DecisionValuesSchema>;

// §6.2. PIN pattern 01b §3 rule 4; pin required iff method ∈ pin, in_person; answerer_staff_id iff in_person.
export const AnswerRequestPayload = z
  .object({
    alert_id: Id,
    decision: RequestDecisionSchema,
    method: AnswerMethodSchema,
    answerer_staff_id: Id.optional(),
    pin: z.string().regex(/^\d{4,6}$/).optional(),
    // ⚠️ Changed by 12 v1.3 (row D-1 b; 01d v1.3.44, R29 additive): the manager's decision on a rider_short approve
    // (book the short as the rider's debt, or as a loss). Allowed only for rider_short, required on its approve:
    // checked by AnswerRequest against the kind (§6.2 (2)).
    // ⚠️ Changed by 12r v0.9 (row K-2; 01d v1.3.52): each kind declares its own; `door_payment_return`: whose the cash was.
    decision_values: DecisionValuesSchema.optional(),
  })
  .superRefine((p, ctx) => {
    const inPerson = p.method === 'in_person';
    if (inPerson !== (p.answerer_staff_id !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['answerer_staff_id'],
        message: inPerson ? 'answerer_staff_id is required for in_person' : 'answerer_staff_id is only for in_person',
      });
    }
    const needsPin = p.method === 'pin' || inPerson;
    if (needsPin !== (p.pin !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['pin'],
        message: needsPin ? 'pin is required for this method' : 'pin is not allowed with session',
      });
    }
  });
export type AnswerRequestPayload = z.infer<typeof AnswerRequestPayload>;

// §6.3
export const WithdrawRequestPayload = z.object({ alert_id: Id });
export type WithdrawRequestPayload = z.infer<typeof WithdrawRequestPayload>;

// §6.4
export const MarkAlertsSeenPayload = z.object({ alert_ids: z.array(Id).min(1).max(50) });
export type MarkAlertsSeenPayload = z.infer<typeof MarkAlertsSeenPayload>;

// §6.5
export const SendTestAlertPayload = z.object({
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('person'), staff_id: Id }),
    z.object({ kind: z.literal('team'), lead_staff_id: Id, depth: z.enum(['direct', 'all']).default('direct') }),
    z.object({ kind: z.literal('device'), device_id: Id }),
    z.object({ kind: z.literal('point'), point_id: Id }),
  ]),
});
export type SendTestAlertPayload = z.infer<typeof SendTestAlertPayload>;

// §6.6
export const SetPresencePayload = z.object({ staff_ids: z.array(Id).min(1).max(100), present: z.boolean() });
export type SetPresencePayload = z.infer<typeof SetPresencePayload>;

// ------------------------------------------------------------------------------------------ command results

export const AnswerRequestResult = z.object({ alert_id: Id, decision: RequestDecisionSchema, answered_at: int });
export const WithdrawRequestResult = z.object({ alert_id: Id });
export const MarkAlertsSeenResult = z.object({ seen: z.array(Id) });
export const SendTestAlertResult = z.object({ alert_id: Id });
export const SetPresenceResult = z.object({ business_day_id: Id, staff_ids: z.array(Id), present: z.boolean() });

// ----------------------------------------------------------------------------------------- query responses

/**
 * ⚠️ 05 v1.0.57 P9 / P10 / P11 (R6-11, R6-13, R6-14): a money request's facts read NOW (never stored on the alert):
 * a petty card's direction (`in` / `out` / `advance` / `drop`), a drop's drawer as it is (⚠️ 05 v1.0.59 QA7-5: the shift's
 * expected cash — what the approval checks), the discount a discount request replaces (the bill's applied one). Absent = none.
 */
export const RequestMoneyNow = z
  .object({
    direction: z.enum(['in', 'out', 'advance', 'drop']).optional(),
    drawer_minor: int.optional(),
    replaces: z.object({ kind: z.enum(['amount', 'percent']), value: int.min(0) }).optional(),
    /** ⚠️ 14 v0.3 P-24: whose money it is: the name, what is owed now (below 0 = an advance), the bills it was given for */
    supplier: z.object({ name: z.string(), owed_minor: int, bills: z.array(z.object({ kind: z.enum(['delivery', 'bill', 'opening']), date: z.string(), amount_minor: int })) }).optional(),
  })
  .strict();

// §6.7 (F §6.1 envelope, F §6.3 paging). AD-22 (additive): the inbox lists today's closed alerts too, so each
// row carries its state and close reason.
export const AlertInboxRow = AlertViewSchema.extend({
  seen_by_me: z.boolean(),
  moved_to_name: z.string().nullable(),
  for_staff_name: z.string().nullable(),
  state: z.enum(['open', 'closed']),
  close_reason: AlertCloseReasonSchema.nullable(),
  // ⚠️ 01d v1.3.24 (05 v1.0.62 QA9-8, R9-8; additive): a closed request's answer and who closed it, so a reload or a hub
  // restart keeps "Rejected by Imran" (the live alert_closed frame carried them; the catch-up row did not)
  decision: RequestDecisionSchema.nullable().optional(),
  closed_by_name: z.string().nullable().optional(),
  // ⚠️ 01d v1.3.24 (05 v1.0.76 QA17 NIT 28; additive): when it closed, so "Approved by Imran" reads the answer's time,
  // never the request's
  closed_at: z.number().int().nullable().optional(),
  // ⚠️ 14 v0.3 P-24 (08e P7-28; additive): a supplier's payment, or the answer to one, names the supplier; else absent
  money: RequestMoneyNow.optional(),
});
export const AlertsInboxResponse = z.object({
  data: z.object({ alerts: z.array(AlertInboxRow) }),
  meta: z.object({ next_cursor: z.string().nullable() }),
});

// BF-4 / AD-5 (additive): the business date of an alert raised before the current business day's `opened_at`,
// else null; the client lists such a row without a re-notify, marked "from <date>" (§8.1).
const FromBusinessDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

// §6 batch 3 `alerts` catch-up part (H-7): the socket's open alerts, each with `seen_by_me` (§8.3) and
// `from_business_day` (BF-4); `card` and the AD-23 fields only on the person's own rows on a staff socket.
export const AlertsCatchUpRow = AlertViewSchema.extend({ seen_by_me: z.boolean(), from_business_day: FromBusinessDay });
export const AlertsCatchUpPart = z.object({ alerts: z.array(AlertsCatchUpRow) });
export type AlertsCatchUpPart = z.infer<typeof AlertsCatchUpPart>;

// §6.8; request states §3.3.
export const RequestStateSchema = z.enum(['pending', 'approved', 'rejected', 'withdrawn', 'closed']);
export const MyRequestRow = z.object({
  alert_id: Id,
  kind: z.string().min(1),
  state: RequestStateSchema,
  close_reason: AlertCloseReasonSchema.nullable(),
  decision: RequestDecisionSchema.nullable(),
  answerer_name: z.string().nullable(),
  raised_at: int,
  waiting_ms: int.min(0),
  ask_in_person: z.boolean(),
  lock: AlertLockSchema,
  /** ⚠️ 01d v1.3.41 QA26-5 (additive): a pending request's people who may answer it now, signed in (`waitingFor`), by name */
  waiting_for: z.array(z.string()).optional(),
});
export const MyRequestsResponse = z.object({ data: z.object({ requests: z.array(MyRequestRow) }) });

/**
 * ⚠️ 12r v0.9 (row B-2; 01d v1.3.52): what the manager checks before he approves a return — the payment's number, the amount
 * the cashier saw, the phone's price, the picture, what the rider tapped; who gets how much. With `ask_whose` he answers whose
 * the cash was, and the two amounts say what each answer pays. A lifted charge or extra cash has no payment here (nulls).
 */
export const DoorReturnNow = z
  .object({
    door_payment_id: Id.nullable(),
    mode_id: Id.nullable(),
    reference: z.string().nullable(),
    seen_minor: int.nullable(),
    /** the phone's price; null = nobody recorded it on a phone */
    shown_minor: int.nullable(),
    /** ⚠️ QA R-40 (additive): what the order costs in that method, when no phone showed a price; null = not known */
    price_minor: int.nullable().optional(),
    /** the method he tapped; the cashier may have corrected it (`mode_id`) */
    shown_mode_id: Id.nullable(),
    /** when the picture came; null = none */
    photo_at: int.nullable(),
    /** ⚠️ 12r v0.12 second round (PH-2, QA R-58), additive: the rider's phone still has to send it */
    photo_due: z.boolean().optional(),
    /** who rode that trip, and what the order's last rider said about the money */
    trip_rider_name: z.string().nullable(),
    rider_said: z.enum(['cash', 'already_paid']).nullable(),
    /** this payment's trip is the order's last one: `rider_said` is that same rider's word (QA R-37) */
    last_trip: z.boolean(),
    /** what pays the order already, not in cash: the payments he must compare this one with (QA R-51) */
    paid_by: z.array(z.object({ mode_id: Id, reference: z.string().nullable(), amount_minor: int }).strict()),
    customer_name: z.string().nullable(),
    /** whose cash paid the order, or would get it back */
    rider_name: z.string().nullable(),
    order_cash_minor: int.min(0),
    ask_whose: z.boolean(),
    to: z.enum(['customer', 'rider']).nullable(),
    cash_minor: int.min(0),
    customer_minor: int.min(0),
    rider_minor: int.min(0),
  })
  .strict();
export type DoorReturnNow = z.infer<typeof DoorReturnNow>;

// §6.9: rows I may answer now (can_answer true) plus read-only inbox rows with my latest set; BF-4
// `from_business_day` (AD-5, additive).
export const RequestToAnswerRow = AlertViewSchema.extend({
  can_answer: z.boolean(),
  seen_by_me: z.boolean(),
  from_business_day: FromBusinessDay,
  money: RequestMoneyNow.optional(),
  /** ⚠️ 12 v1.6 D-1 (a): a rider_short's reason note, to an answerer only (D5-m8, D6-m3) */
  note_now: z.string().max(200).optional(),
  /** ⚠️ 12r v0.9 (row B-2; 01d v1.3.52): a door payment's return, to an answerer only; read now, never stored on the alert */
  door_return: DoorReturnNow.optional(),
});
export const RequestsToAnswerResponse = z.object({ data: z.object({ requests: z.array(RequestToAnswerRow) }) });

// §6.10: per step recipients and routes; delivered / seen per person and device. `for_staff_name` and
// `no_route` on recipients are additive (task 36, proposed AD row).
const ReceiptRoute = z.string().min(1); // 'screen' | 'alert_connection' | a registered route (§3.8)
export const AlertReceiptsResponse = z.object({
  data: z.object({
    alert_id: Id,
    kind: z.string().min(1),
    steps: z.array(
      z.object({
        step: int.min(0),
        recipients: z.array(
          z.object({
            staff_id: Id.nullable(),
            staff_name: z.string().nullable(),
            device_id: Id.nullable(),
            device_name: z.string().nullable(),
            for_staff_id: Id.nullable(),
            for_staff_name: z.string().nullable(), // task 36 (additive): the "for <person>" name on a lead's row
            set: RecipientSetSchema,
            no_route: z.boolean(), // task 36 (additive): no route in this step's routes (§3.4.3 "Owner: no route")
          }),
        ),
        routes: z.array(z.object({ staff_id: Id.nullable(), route: ReceiptRoute, ref: z.string() })),
      }),
    ),
    receipts: z.array(
      z.object({
        kind: z.enum(['delivered', 'seen']),
        step: int.min(0).nullable(), // null for seen
        staff_id: z.string().nullable(), // the bound person for an alert_connection receipt
        staff_name: z.string().nullable(),
        device_id: Id,
        device_name: z.string().nullable(),
        route: ReceiptRoute,
        at: int,
      }),
    ),
  }),
});
