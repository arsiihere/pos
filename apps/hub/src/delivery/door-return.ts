// 12r v0.10 §3.7a, §6.4 steps 1 – 4: who gets how much cash back for a payment made at the door. ONE read and one plan, used by
// the ask (#17 `CloseDoorPayment`) and by the manager's approval (01d kind `door_payment_return`), so the two can never
// differ; the money itself is `doorMoney` (@pos/domain). Three targets: a door payment (rows 4 – 10; row 10 = nobody
// recorded it), money he repaid on a lifted charge (DP-12b), and named extra cash (DP-16). Read-only: 1 statement each.
import { carriedSql } from '../kds/token-date.js';
import { doorMoney, DomainError, type DoorCover, type DoorMoneyResult } from '@pos/domain';
import type Database from 'better-sqlite3';

export type ReturnTarget =
  | { door_payment_id: string; order_id?: string | undefined; trip_id?: string | undefined }
  | { receivable_id: string }
  | { extra_settlement_id: string; order_id: string };

/** What the cashier found in the account. Not needed for "too much" on a counted payment: its number and amount are known. */
export interface Found {
  mode_id?: string | undefined;
  seen_minor?: number | undefined;
}

export interface DoorReturnPlan {
  order_id: string;
  token: number | null;
  business_date: string;
  /** ⚠️ 12 v1.8.1 SD-1: 1 = carried over a day close, also onto the same date (`carriedSql`) */
  carried: number;
  /** whose money it can be: neither asks for it nor approves it */
  riders: string[];
  /** the rider it goes to, or would go to */
  rider_staff_id: string | null;
  /** rows 8, 9 and extra cash: the manager says whose the cash was; until then `to` is null and `cash_minor` 0 */
  ask_whose: boolean;
  to: 'customer' | 'rider' | null;
  cash_minor: number;
  /** what each answer pays; without a question only the payee's is set */
  customer_minor: number;
  rider_minor: number;
  /** the cash the question is about: what paid the order, or the extra */
  order_cash_minor: number;
  door: DoorPart | null;
}

interface DoorPart {
  door_payment_id: string;
  /** row 10: the approval records it */
  is_new: boolean;
  trip_id: string;
  trip_rider: string;
  /** its number and amount are known (it counts on the bill, or row 6b's second return) */
  known: boolean;
  ticked: boolean;
  mode_id: string;
  seen_minor: number;
  key: { state: string; booked: 'cash' | 'door' | 'none' | null };
  settlement_id: string | null;
  short_receivable_id: string | null;
  money: DoorMoneyResult;
}

interface LivePayment {
  id: string;
  bill: string;
  cash: 0 | 1;
  minor: number;
  outcome: 'verified' | 'flagged' | 'not_received' | null;
  /** who carries one that never came (DP-12) */
  charge: 'cashier' | 'rider' | 'restaurant' | null;
  verify: string | null;
}
interface DoorRow {
  root_order_id: string;
  state: 'waiting' | 'out' | 'delivered' | 'came_back' | 'settled' | 'cancelled';
  settled_via: string | null;
  token: number | null;
  business_date: string;
  carried: number;
  /** the trip of its last outcome */
  key_trip: string | null;
  trip_id: string | null;
  trip_rider: string | null;
  /** a payment of that trip that is still to answer; one that counts or is closed does not stop a second one (QA R-29) */
  other_id: string | null;
  row_id: string | null;
  row_state: string | null;
  row_mode: string | null;
  row_seen: number | null;
  owed_minor: number;
  payment_id: string | null;
  to_customer_minor: number;
  settlement_id: string | null;
  settle_trip: string | null;
  booked: 'cash' | 'door' | 'none' | null;
  dues_json: string | null;
  cash_back_at: number | null;
  settle_payment: string | null;
  settle_bill: string | null;
  settle_rider: string | null;
  short_minor: number | null;
  short_used_minor: number | null;
  short_receivable_id: string | null;
  short_repaid_minor: number;
  short_open_minor: number;
  payments_json: string;
}

// the live `in` payments of a delivery's bills, with the manager's answer
const PAYMENTS = `(SELECT json_group_array(json_object('id', p.payment_id, 'bill', p.bill_id, 'cash', p.payment_class = 'cash', 'minor', p.amount_minor, 'outcome', v.outcome, 'charge', v.charge, 'verify', p.verify_state))
    FROM delivery_bills b JOIN bill_payments p ON p.bill_id = b.bill_id LEFT JOIN payment_verifications v ON v.payment_id = p.payment_id
   WHERE b.bill_key = k.bill_key AND p.direction = 'in' AND p.removed_at IS NULL) AS payments_json`;

// 1: the delivery, the payment (or the trip nobody recorded one for), how its last rider settle booked it, that settle's short
// with its debt, and what pays the bill now
const DOOR = `
SELECT k.root_order_id, k.state, k.trip_id AS key_trip, k.settled_via, o.token, o.business_date, ${carriedSql('o')} AS carried,
  t.trip_id, t.rider_staff_id AS trip_rider,
  (SELECT x.door_payment_id FROM delivery_door_payments x WHERE x.bill_key = k.bill_key AND x.trip_id = @trip_id AND x.state NOT IN ('settled', 'closed') LIMIT 1) AS other_id,
  d.door_payment_id AS row_id, d.state AS row_state, d.mode_id AS row_mode, d.seen_minor AS row_seen, COALESCE(d.owed_minor, 0) AS owed_minor, d.payment_id, COALESCE(d.to_customer_minor, 0) AS to_customer_minor,
  so.settlement_id, so.trip_id AS settle_trip, so.booked, so.dues_json, so.cash_back_at, so.payment_id AS settle_payment,
  (SELECT bp.bill_id FROM bill_payments bp WHERE bp.payment_id = so.payment_id) AS settle_bill,
  rs.rider_staff_id AS settle_rider, rs.short_minor, rs.short_used_minor,
  rv.receivable_id AS short_receivable_id, COALESCE(rv.repaid_minor, 0) AS short_repaid_minor,
  COALESCE(rv.amount_minor - rv.repaid_minor - rv.written_off_minor - rv.covered_minor, 0) AS short_open_minor,
  ${PAYMENTS}
  FROM delivery_keys k
  JOIN orders o ON o.order_id = k.root_order_id
  LEFT JOIN delivery_door_payments d ON d.door_payment_id = @id
  LEFT JOIN delivery_trip_orders tr ON tr.root_order_id = k.root_order_id AND tr.trip_id = COALESCE(d.trip_id, @trip_id)
  LEFT JOIN delivery_trips t ON t.trip_id = tr.trip_id
  LEFT JOIN delivery_settled_orders so ON so.rowid = (SELECT MAX(s.rowid) FROM delivery_settled_orders s WHERE s.root_order_id = k.root_order_id)
  LEFT JOIN rider_settlements rs ON rs.settlement_id = so.settlement_id
  LEFT JOIN rider_receivables rv ON rv.settlement_id = so.settlement_id AND rv.kind = 'short'
 WHERE k.root_order_id = COALESCE((SELECT root_order_id FROM delivery_door_payments WHERE door_payment_id = @id), @order_id)`;

const notFound = (door_payment_id: string) => new DomainError('DOOR_PAYMENT_NOT_FOUND', { door_payment_id });
const changed = (state: string, reason: string) => new DomainError('DELIVERY_STATE_CHANGED', { state, reason });

/** What pays the order now, and that cash (§3.7a rows 6 – 9). A payment marked *not received* covers nothing. */
function coverOf(r: DoorRow, live: readonly LivePayment[]): { cover: DoorCover; cash_minor: number } {
  if (live.length === 0) return { cover: 'none', cash_minor: 0 };
  const booked = live.find((p) => p.id === r.settle_payment);
  if (booked !== undefined) return booked.cash === 1 ? { cover: 'rider_cash', cash_minor: booked.minor } : { cover: 'other', cash_minor: 0 };
  // the settle's payment was taken off its bill: cash on that bill took its place, and nobody but the manager knows whose.
  // An order no settle booked was paid at the counter or before dispatch: row 4
  const instead = r.settle_payment === null ? [] : live.filter((p) => p.cash === 1);
  return instead.length === 0 ? { cover: 'other', cash_minor: 0 } : { cover: 'desk_cash', cash_minor: instead.reduce((a, p) => a + p.minor, 0) };
}

type Whose = 'customer' | 'rider' | null;

function planDoor(db: Database.Database, t: Extract<ReturnTarget, { door_payment_id: string }>, found: Found, whose: Whose): DoorReturnPlan | null {
  const r = db.prepare(DOOR).get({ id: t.door_payment_id, order_id: t.order_id ?? null, trip_id: t.trip_id ?? null }) as DoorRow | undefined; // 1
  if (r === undefined) throw notFound(t.door_payment_id);
  // the client's id already names another delivery's payment
  if (r.row_id !== null && t.order_id !== undefined && (r.root_order_id !== t.order_id || r.trip_id !== t.trip_id)) throw new DomainError('DELIVERY_ID_ALREADY_EXISTS', { field: 'door_payment_id', id: t.door_payment_id });
  if (r.row_id === null) {
    if (r.trip_id === null) throw notFound(t.door_payment_id); // that trip never had this order
    if (r.other_id !== null) throw new DomainError('DELIVERY_ID_ALREADY_EXISTS', { field: 'door_payment_id', id: t.door_payment_id, door_payment_id: r.other_id });
  }
  if (r.state !== 'came_back' && r.state !== 'cancelled' && r.state !== 'settled') throw changed(r.state, 'not_settled');
  if (r.row_state === 'closed') return null;
  // settled by a rider before this module: how it was booked was not kept (#19 closes it with a note)
  if (r.state === 'settled' && r.settled_via === 'rider' && r.settlement_id === null) throw notFound(t.door_payment_id);

  const known = r.payment_id !== null || r.row_state === 'settled';
  if (known && r.owed_minor === 0) return null;
  const mode_id = known ? r.row_mode! : (found.mode_id ?? r.row_mode ?? undefined);
  const seen_minor = known ? r.row_seen! : found.seen_minor;
  if (mode_id === undefined || seen_minor === undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: mode_id === undefined ? 'mode_id' : 'seen_minor', message: 'required: what was found in the account' }] });

  // what pays the order: once a rider's settle booked it, only the bill of that settle (an add-on may have a bill of its own)
  const payments = (JSON.parse(r.payments_json) as LivePayment[]).filter((p) => r.settle_bill === null || p.bill === r.settle_bill);
  const live = payments.filter((p) => p.outcome !== 'not_received');
  // row 7: the counted one never came, so nothing pays the order: correct that one first (DP-12b, `found`). P-20: unless the
  // settled trip's rider carries it and this money is of another trip. His debt is then the cash he took at the door, if he
  // took it: the manager is asked. "The customer's" = he did, and the customer paid twice; "the rider's own" = he took none
  const allFalse = !known && r.state === 'settled' && payments.length > 0 && live.length === 0;
  if (allFalse && (r.trip_id === r.key_trip || payments.some((p) => p.charge !== 'rider') || whose === 'rider')) throw changed(r.state, 'payment_not_received');
  const { cover, cash_minor } = coverOf(r, live);
  const dues = JSON.parse(r.dues_json ?? '{}') as Record<string, number>;
  // a method the settle had no price for (added since): what is missing cannot be told, and 0 would mean "nothing was due"
  if (!known && r.state === 'settled' && cover !== 'other' && r.booked !== null && r.booked !== 'none' && dues[mode_id] === undefined) throw new DomainError('PAYMENT_MODE_INVALID', { mode_id });

  const money = (cash_whose: Whose) =>
    doorMoney({
      seen_minor,
      already_to_customer_minor: r.to_customer_minor,
      key: r.state as 'came_back' | 'cancelled' | 'settled',
      // what it counts for = what was seen − what is still owed − what was already given back
      ticked: known ? { due_minor: seen_minor - r.owed_minor - r.to_customer_minor } : null,
      cover,
      cash_minor,
      due_minor: dues[mode_id] ?? 0,
      same_settle_trip: r.settle_trip === r.trip_id,
      cash_back_done: r.cash_back_at !== null,
      short: { minor: r.short_minor ?? 0, repaid_minor: r.short_repaid_minor, used_minor: r.short_used_minor ?? 0, open_minor: r.short_open_minor },
      cash_whose,
    });
  const back = seen_minor - r.to_customer_minor;
  const m: DoorMoneyResult = allFalse
    ? { ask_whose: whose === null, to: whose, cash_minor: whose === null ? 0 : back, short_used_minor: 0, covered_minor: 0, state_after: 'closed', customer_owed_after_minor: 0 }
    : money(whose);
  if (m.to === null && !m.ask_whose) return null;
  const door: DoorPart = {
    door_payment_id: t.door_payment_id,
    is_new: r.row_id === null,
    trip_id: r.trip_id!,
    trip_rider: r.trip_rider!,
    known,
    ticked: r.payment_id !== null,
    mode_id,
    seen_minor,
    key: { state: r.state, booked: r.booked },
    settlement_id: r.settlement_id,
    short_receivable_id: r.short_receivable_id,
    money: m,
  };
  return {
    order_id: r.root_order_id,
    token: r.token,
    business_date: r.business_date,
    carried: r.carried,
    riders: [...new Set([r.trip_rider, r.settle_rider].filter((x): x is string => x !== null))],
    rider_staff_id: r.settle_rider ?? r.trip_rider,
    ask_whose: m.ask_whose,
    to: m.to,
    cash_minor: m.cash_minor,
    customer_minor: m.ask_whose ? (allFalse ? back : money('customer').cash_minor) : m.to === 'customer' ? m.cash_minor : 0,
    rider_minor: m.ask_whose ? (allFalse ? 0 : money('rider').cash_minor) : m.to === 'rider' ? m.cash_minor : 0,
    order_cash_minor: allFalse ? (dues['cash'] ?? 0) : cash_minor,
    door,
  };
}

// 1: a lifted charge with repaid money not given back yet; its order by the settle that had the payment (a payment taken
// off its bill no longer names its door payment)
const CHARGE = `
SELECT r.rider_staff_id, r.repaid_minor - r.returned_minor AS left_minor, so.root_order_id AS order_id, o.token, o.business_date, ${carriedSql('o')} AS carried
  FROM rider_receivables r
  JOIN delivery_settled_orders so ON so.settlement_id = r.settlement_id AND so.payment_id = r.payment_id
  JOIN orders o ON o.order_id = so.root_order_id
 WHERE r.receivable_id = ? AND r.lifted_at IS NOT NULL`;

function planCharge(db: Database.Database, receivable_id: string): DoorReturnPlan | null {
  const r = db.prepare(CHARGE).get(receivable_id) as { rider_staff_id: string; left_minor: number; order_id: string; token: number | null; business_date: string; carried: number } | undefined; // 1
  if (r === undefined || r.left_minor <= 0) return null;
  return { order_id: r.order_id, token: r.token, business_date: r.business_date, carried: r.carried, riders: [r.rider_staff_id], rider_staff_id: r.rider_staff_id, ask_whose: false, to: 'rider', cash_minor: r.left_minor, customer_minor: 0, rider_minor: r.left_minor, order_cash_minor: 0, door: null };
}

// 1: named extra cash and what pays its order
const EXTRA = `
SELECT x.rider_staff_id, x.amount_minor - x.used_minor AS left_minor, k.state, o.token, o.business_date, ${carriedSql('o')} AS carried, ${PAYMENTS}
  FROM delivery_extra_cash x JOIN delivery_keys k ON k.root_order_id = x.root_order_id JOIN orders o ON o.order_id = k.root_order_id
 WHERE x.settlement_id = ? AND x.root_order_id = ?`;

/** DP-16: it goes back only when the order is paid WITHOUT it: cancelled, or paid by cash, by the counter's own card or wallet, or by a payment the manager has seen. */
function planExtra(db: Database.Database, settlement_id: string, order_id: string, whose: Whose): DoorReturnPlan | null {
  const x = db.prepare(EXTRA).get(settlement_id, order_id) as { rider_staff_id: string; left_minor: number; state: string; token: number | null; business_date: string; carried: number; payments_json: string } | undefined; // 1
  if (x === undefined || x.left_minor <= 0) return null;
  const covered = x.state === 'cancelled' || (JSON.parse(x.payments_json) as LivePayment[]).some((p) => p.cash === 1 || p.verify === null || p.outcome === 'verified');
  if (!covered) throw changed(x.state, 'not_paid_without_it');
  const left = x.left_minor;
  return {
    order_id,
    token: x.token,
    business_date: x.business_date,
    carried: x.carried,
    riders: [x.rider_staff_id],
    rider_staff_id: x.rider_staff_id,
    ask_whose: whose === null,
    to: whose,
    cash_minor: whose === null ? 0 : left,
    customer_minor: whose === 'rider' ? 0 : left,
    rider_minor: whose === 'customer' ? 0 : left,
    order_cash_minor: left,
    door: null,
  };
}

/** Steps 1 – 3: payee and cash, or null = nothing to give back. 1 statement. */
export function planReturn(db: Database.Database, t: ReturnTarget, found: Found = {}, whose: Whose = null): DoorReturnPlan | null {
  if ('receivable_id' in t) return planCharge(db, t.receivable_id);
  if ('extra_settlement_id' in t) return planExtra(db, t.extra_settlement_id, t.order_id, whose);
  return planDoor(db, t, found, whose);
}

/** 12r §6.4: a request's number is kept for 31 days (it counts for 30, DP-10), an open request's as long as it is open. */
export const RETURN_REQUEST_KEEP_MS = 31 * 86_400_000;
const OLD = `FROM door_return_requests WHERE asked_at < ? AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.alert_id = door_return_requests.alert_id AND a.state = 'open')`;

/** The maintenance sweep (auth/session-sweeper.ts), in the writer only when there is something to delete. */
export function purgeReturnRequests(deps: { db: Database.Database; writer: { run<T>(fn: (tx: { db: Database.Database }) => T): { result: T } } }, now: number): number {
  const before = now - RETURN_REQUEST_KEEP_MS;
  if (deps.db.prepare(`SELECT 1 ${OLD} LIMIT 1`).get(before) === undefined) return 0;
  return deps.writer.run((tx) => tx.db.prepare(`DELETE ${OLD}`).run(before).changes).result;
}
