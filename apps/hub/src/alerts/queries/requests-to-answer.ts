import { DomainError } from '@pos/domain';
import { RequestToAnswerRow, RequestsToAnswerResponse, type BranchConfig, type DoorReturnNow } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { orderPrices, priceIn, type OrderPrices } from '../../delivery/door-prices.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { dayStartOf, FROM_DAY_COLUMN, fromBusinessDay, NOT_HIDDEN, PERSON_COLUMNS, placeOf, seenByMe } from '../catch-up.js';
import { kindOf } from '../kinds.js';
import { isListedDevice, mayAnswer, type AlertRequestPart } from '../targets.js';
import { cardRule, lockOnlyView, safeBuild, signedInView, type ViewRow } from '../ws-frames.js';

// 01d §6.9 `GET /queries/requests-to-answer` (AD-13: `data.requests`, view + can_answer + seen_by_me; BF-4 /
// AD-5 `from_business_day`).
// - Every open request I may answer now (§3.3 rules 5–6 with the directory in memory, not from the inbox; v0.5
//   #3, N3), `can_answer: true`, set = my latest step row's set, else `answerer` (a late approver has none).
// - Plus the open requests where I have an inbox row but may not answer now (informed, a lead's "for" rows, a
//   right removed after the step): read-only, `can_answer: false`, with my latest set (else `informed`).
// - ws-frames' one card rule (cardRule, AD-162 / AD-163), as the `alerts` catch-up: a row I may answer now
//   gets my signed-in view (card with details, AD-23 fields); a read-only row, or any row on a device that is
//   a device target of the request (a kiosk, an always-on tablet), gets the lock-only view. Each row + `seen_by_me`
//   (catch-up.ts seenByMe) + `from_business_day`.
// - ⚠️ Changed by 05a (row D-2; 05a §3.9 rule 3, M-5): on a device that is not `listed` (`everyone`, or no profile,
//   R-1; the in-memory `deviceProfile`, no statement), money requests (`needs_pin: 'always'`) are omitted: they
//   cannot be answered there (§3.9 rule 2).
// - Never a row hidden from this session or device (§3.10; a request is never hidden in practice, the filter
//   is the catch-up's). Order: raised_at, then alert_id (oldest waiting first).
// Statements: 2 ((1) every open request by index alerts_open_requests, with my latest set, my seen and the
// earlier day's date in the same statement; (2) my inbox rows of open requests), whatever the count; prepared
// per call (AD-125). Read-only connection; countsAsActivity false; AlertViewError on a build error (§7).

// ⚠️ 05 v1.0.57 P9 / P10 / P11 (R6-11, R6-13, R6-14): a money request's facts as they are NOW, in the same statement —
// a petty card's direction; a drop's drawer (its shift's expected cash less the OTHER drops waiting); the discount a
// discount request replaces (its bill's applied one). NULL for every other kind.
// ⚠️ 14 v0.3 P-24: the supplier of a petty cash request as it stands now, from its stored values (`v`, a column); the name
// is resolved in memory (the owner's list wins). NULL for a request without a supplier.
const supplierNow = (v: string): string => `CASE WHEN json_extract(${v}, '$.supplier_id') IS NOT NULL THEN json_object(
        'supplier_id', json_extract(${v}, '$.supplier_id'),
        'name', (SELECT s.name FROM suppliers_added s WHERE s.supplier_id = json_extract(${v}, '$.supplier_id')),
        'owed_minor', (SELECT COALESCE(SUM(l.debt_minor), 0) FROM supplier_lines l WHERE l.supplier_id = json_extract(${v}, '$.supplier_id')),
        'bills', json((SELECT json_group_array(json_object('kind', b.kind, 'date', b.date, 'amount_minor', b.amount_minor - b.reduced_minor - b.petty_minor)) FROM supplier_bills b
          WHERE b.gone = 0 AND b.amount_minor IS NOT NULL AND b.bill_id IN (SELECT value FROM json_each(${v}, '$.bill_ids'))))) END`;

/**
 * ⚠️ 14 v0.3 P-24 (08e P7-28): the same facts on an inbox row, open or answered, and on the answer that comes back to
 * who asked (`request_result`, by its request): only of a supplier's payment, NULL for every other alert.
 */
const supplierMoney = (v: string): string =>
  `CASE WHEN json_extract(${v}, '$.supplier_id') IS NOT NULL THEN json_object('direction', json_extract(${v}, '$.kind'), 'supplier', ${supplierNow(v)}) END`;
export const SUPPLIER_MONEY_COLUMN = `CASE a.kind
    WHEN 'petty_cash' THEN ${supplierMoney('a.values_json')}
    WHEN 'request_result' THEN (SELECT ${supplierMoney('q.values_json')} FROM alerts q
      WHERE q.alert_id = json_extract(a.values_json, '$.request_alert_id') AND q.kind = 'petty_cash')
  END AS money_json`;

const MONEY_NOW_COLUMN = `CASE a.kind
    WHEN 'petty_cash' THEN json_object(
      'direction', json_extract(a.values_json, '$.kind'),
      -- ⚠️ 05 v1.0.59 QA7-5 (R7-5): the drawer's expected cash now (approved drops already out) — what the approval checks
      'drawer_minor', CASE WHEN json_extract(a.values_json, '$.kind') = 'drop' THEN (
        SELECT s.expected_cash_minor FROM shifts s WHERE s.shift_id = json_extract(a.values_json, '$.shift_id')) END,
      'supplier', ${supplierNow('a.values_json')})
    WHEN 'discount' THEN (SELECT CASE WHEN b.discount_json IS NULL THEN NULL
        ELSE json_object('replaces', json_object('kind', json_extract(b.discount_json, '$.kind'), 'value', json_extract(b.discount_json, '$.value'))) END
      FROM bills b WHERE b.bill_id = json_extract(a.values_json, '$.bill_id'))
  END AS money_json`;

// ⚠️ 12 v1.6 D-1 (a) (D5-m8, D6-m3; task 10): a rider_short's reason note as it is NOW, from delivery_texts (attempt_id,
// short_reason) in the same statement (+0 statements); emitted only on a row I may answer, never stored on the alert.
const NOTE_NOW_COLUMN = `CASE a.kind
    WHEN 'rider_short' THEN (SELECT t.text FROM delivery_texts t
      WHERE t.subject_id = json_extract(a.values_json, '$.attempt_id') AND t.field = 'short_reason')
    WHEN 'petty_cash' THEN (SELECT t.text FROM supplier_texts t -- ⚠️ 14 v0.3 P-24
      WHERE t.subject_id = json_extract(a.values_json, '$.entry_id') AND t.field = 'note')
  END AS note_now`;

// ⚠️ 12r v0.10 (row B-2; 01d v1.3.52): what the manager checks before he approves a door payment's return: the number and the amount
// the cashier found (`door_return_requests`, else what is known of a counted payment), the phone's price, the picture, what
// the rider tapped; the amounts are the request's own (the approval refuses if they changed). Same statement, answerers only.
const DOOR_RETURN_COLUMN = `CASE a.kind WHEN 'door_payment_return' THEN (
    SELECT json_object('order_id', q.order_id, 'door_payment_id', q.door_payment_id, 'mode_id', COALESCE(q.mode_id, d.mode_id), 'reference', COALESCE(q.reference, (SELECT x.reference FROM delivery_door_returns r JOIN door_return_requests x ON x.alert_id = r.alert_id WHERE r.door_payment_id = d.door_payment_id AND x.reference IS NOT NULL ORDER BY r.at DESC, r.alert_id DESC LIMIT 1), p.reference),
        'seen_minor', COALESCE(q.seen_minor, d.seen_minor), 'shown_minor', CASE d.source WHEN 'rider' THEN d.shown_minor END, 'shown_mode_id', CASE d.source WHEN 'rider' THEN d.mode_id ELSE
          (SELECT x.mode_id FROM delivery_door_payments x WHERE x.root_order_id = q.order_id AND x.trip_id = t.trip_id AND x.source = 'rider' LIMIT 1) END, -- his own tap on that trip (QA R-51)
        'paid_by', json((SELECT json_group_array(json_object('mode_id', bp.mode_id, 'reference', pr.reference, 'amount_minor', bp.amount_minor))
          FROM delivery_bills db JOIN bill_payments bp ON bp.bill_id = db.bill_id LEFT JOIN payment_references pr ON pr.payment_id = bp.payment_id LEFT JOIN payment_verifications pv ON pv.payment_id = bp.payment_id
         WHERE db.bill_key = k.bill_key AND bp.direction = 'in' AND bp.removed_at IS NULL AND bp.payment_class <> 'cash' AND bp.payment_id IS NOT d.payment_id AND pv.outcome IS NOT 'not_received')),
        'photo_at', p.photo_at, 'photo_due', p.photo_due, 'trip_rider', t.rider_staff_id, 'rider_said', k.rider_said, 'last_trip', t.trip_id IS k.trip_id, 'customer_name', o.customer_name)
      FROM door_return_requests q LEFT JOIN delivery_door_payments d ON d.door_payment_id = q.door_payment_id LEFT JOIN door_payment_proofs p ON p.door_payment_id = q.door_payment_id
        LEFT JOIN delivery_trips t ON t.trip_id = json_extract(a.values_json, '$.trip_id') LEFT JOIN delivery_keys k ON k.root_order_id = q.order_id LEFT JOIN orders o ON o.order_id = q.order_id
     WHERE q.alert_id = a.alert_id) END AS door_json`;

// (1) every open request
const OPEN_SQL = `
  SELECT a.alert_id, a.kind, a.family, a.step, a.display_json, a.details_json, a.values_json, a.request_json,
         a.raised_at, a.raised_device_id, a.requester_staff_id,
         EXISTS (SELECT 1 FROM alert_recipients d WHERE d.device_id = @device_id AND d.alert_id = a.alert_id) AS to_device,
         ${PERSON_COLUMNS}, ${FROM_DAY_COLUMN}, ${MONEY_NOW_COLUMN}, ${NOTE_NOW_COLUMN}, ${DOOR_RETURN_COLUMN}
  FROM alerts a
  WHERE a.state = 'open' AND a.request_json IS NOT NULL AND a.step >= 0 AND ${NOT_HIDDEN}
  ORDER BY a.raised_at, a.alert_id`;

// (2) my inbox rows of open requests
const INBOX_SQL = `
  SELECT i.alert_id FROM alert_inbox i JOIN alerts a ON a.alert_id = i.alert_id
  WHERE i.staff_id = @staff_id AND a.state = 'open' AND a.request_json IS NOT NULL`;

interface DbRow extends ViewRow {
  step: number;
  request_json: string;
  requester_staff_id: string | null;
  to_device: 0 | 1;
  mine_json: string | null;
  seen: 0 | 1;
  from_day: string | null;
  /** ⚠️ 05 v1.0.57 P9–P11 */
  money_json: string | null;
  /** ⚠️ 12 v1.6 D-1 (a) */
  note_now: string | null;
  /** ⚠️ 12r v0.10 (row B-2) */
  door_json: string | null;
}

/** ⚠️ 12r QA R-40: a payment no phone showed a price for: the order's own price is read */
const unpriced = (d: { door_payment_id: string | null; seen_minor: number | null; shown_minor: number | null }): boolean => d.door_payment_id !== null && d.seen_minor !== null && d.shown_minor === null;

/** ⚠️ 12r v0.10 (row B-2): the payment as it is now, with who gets how much from the request's values; names in memory. */
function doorReturnNow(row: DbRow, directory: QueryCtx['directory'], prices: Map<string, OrderPrices>): { door_return?: DoorReturnNow } {
  if (row.door_json === null) return {};
  const { trip_rider, order_id, photo_due, ...found } = JSON.parse(row.door_json) as Omit<DoorReturnNow, 'trip_rider_name' | 'last_trip' | 'photo_due'> & { order_id: string; trip_rider: string | null; last_trip: 0 | 1; photo_due: 1 | null };
  const { ask_whose, to, cash_minor, customer_minor, rider_minor, order_cash_minor, rider_staff_id } = JSON.parse(row.values_json) as DoorReturnNow & { rider_staff_id: string | null };
  const nameOf = (id: string | null) => (id === null ? null : (directory.get(id)?.display_name ?? null));
  return { door_return: { ...found, ...(photo_due === 1 ? { photo_due: true } : {}), price_minor: unpriced(found) ? priceIn(prices.get(order_id), found.mode_id) : null, last_trip: found.last_trip === 1, trip_rider_name: nameOf(trip_rider), rider_name: nameOf(rider_staff_id), ask_whose, to, cash_minor, customer_minor, rider_minor, order_cash_minor } };
}

/** ⚠️ 05 v1.0.57 P9–P11: the money facts without their nulls (json_object keeps a NULL value). */
export function moneyNow(json: string | null, suppliers: BranchConfig['suppliers']): { money?: Record<string, unknown> } {
  if (json === null) return {};
  const o = Object.fromEntries(Object.entries(JSON.parse(json) as Record<string, unknown>).filter(([, v]) => v !== null));
  if (o.supplier !== undefined) {
    const { supplier_id, name, ...now } = o.supplier as { supplier_id: string; name: string | null };
    o.supplier = { ...now, name: suppliers?.find((s) => s.supplier_id === supplier_id)?.name ?? name ?? '' };
  }
  return Object.keys(o).length === 0 ? {} : { money: o };
}

function handle(ctx: QueryCtx, branchId: string): z.infer<typeof RequestsToAnswerResponse> {
  return safeBuild('requests-to-answer', () => build(ctx, branchId));
}

function build(ctx: QueryCtx, branchId: string): z.infer<typeof RequestsToAnswerResponse> {
  const session = ctx.session;
  if (session === undefined || session.staff_id === null || ctx.device === undefined) throw new DomainError('SESSION_INVALID');
  const staffId = session.staff_id;
  const open = ctx.db.prepare(OPEN_SQL).all({
    staff_id: staffId,
    session_id: session.session_id,
    device_id: ctx.device.device_id,
    day_start: dayStartOf(ctx.state),
    branch_id: branchId,
  }) as DbRow[];
  const inbox = new Set(ctx.db.prepare(INBOX_SQL).pluck().all({ staff_id: staffId }) as string[]);
  const doors = open.flatMap((r) => (r.door_json === null ? [] : [JSON.parse(r.door_json) as Parameters<typeof unpriced>[0] & { order_id: string }]));
  const prices = orderPrices(ctx.db, doors.filter(unpriced).map((d) => d.order_id)); // 0–2
  const requests: Array<z.infer<typeof RequestToAnswerRow>> = [];
  const listed = isListedDevice(ctx.device.device_id);
  for (const row of open) {
    const kind = kindOf(row.kind);
    if (kind === undefined) continue; // P-8: an unknown kind has no labels
    const request = JSON.parse(row.request_json) as AlertRequestPart;
    if (!listed && request.needs_pin === 'always') continue; // 05a §3.9 rule 3: no money request on a shared device
    const can = mayAnswer(ctx.directory, request, row.requester_staff_id, staffId).ok;
    if (!can && !inbox.has(row.alert_id)) continue;
    const place = { escalation: kind.steps[row.step]?.escalation === true, ...placeOf(row.mine_json, can ? 'answerer' : 'informed') };
    const card = cardRule({ deviceTarget: row.to_device === 1, set: place.set, for_staff_id: place.for_staff_id, for_card: false, request: true, canAnswer: can });
    requests.push(
      RequestToAnswerRow.parse({
        ...(card ? signedInView(row, kind, row.step, place) : lockOnlyView(row, kind, row.step, place)),
        can_answer: can,
        seen_by_me: seenByMe(kind, 'open', row.seen),
        from_business_day: fromBusinessDay(row.from_day, row.raised_at),
        ...(card ? moneyNow(row.money_json, ctx.branchConfig?.suppliers) : {}),
        ...(can && row.note_now !== null ? { note_now: row.note_now } : {}), // ⚠️ 12 v1.6 D-1 (a): answerers only
        ...(can ? doorReturnNow(row, ctx.directory, prices) : {}), // ⚠️ 12r v0.10 (row B-2): answerers only
      }),
    );
  }
  return { data: { requests } };
}

export function registerRequestsToAnswer(app: FastifyInstance, branchId: string): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'requests-to-answer',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({}),
      handle: (ctx) => handle(ctx, branchId),
    }),
  );
}
