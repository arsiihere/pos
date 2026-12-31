// ⚠️ 12 v1.4 §6.3 Q2 `rider-cash` (H4-m5), §3.8, §3.11, §11 task 10; test 35. `settle-rider-cash` (allowed,
// session-bound). Per rider with something to settle: his OUT / DELIVERED keys (≤ 60 in all) with bill id, token,
// state, door prices per accepted method (the rider slip's, R-6 / S-12 filter), area, paid, cash due, delivered at and
// the 05 close blocker; his came-back keys; his open floats; should-bring (Σ cash due of his unpaid OUT / DELIVERED keys
// + Σ open floats); his short today (⚠️ 12 v1.6 D-17: with its outcome) and open receivables. Optional `rider_staff_id` narrows to one rider. No address
// or phone. Statements: **5** — keys (with came-back) 1; BL-0 `keyCashDue` 1 (its pricing read cached); BL-0
// `closeBlockers` 1; open floats 1; open receivables ∪ today's Σ short 1. Names from the directory (memory).
// ⚠️ Changed by 12r v0.9 §6.7 (additive): `trip_id` on both lists, `rider_said` (RC-7) on a delivery, `bag` (RC-8) on a
// came-back order. v0.10: per delivery its open door payments (every trip's) and the free extra cash named for it (DP-16, taken
// off what he should bring; an order whose door payment waits for the cashier's answer adds nothing); per rider what is owed for payments nobody used or that were too much (§3.7a); the debts less what
// was covered, never a lifted one. Statements: **6** (+1: door payments and free extra).
import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hubBilling } from '../../billing/defaults.js';
import { closeBlockers, keyCashDue, type CloseBlocker } from '../../billing/delivery-reads.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { tokenDate } from '../../kds/token-date.js';
import { doorModes } from '../door-modes.js';
import type { PhoneTrips } from '../phone-trips.js';
import { LEFT_WHILE_OFF, riderAppOn } from '../rider-app.js';
import { extraOf, shouldBring } from '../should-bring.js';

export const RIDER_CASH_LIMIT = 60;

// 1: the riders' OUT / DELIVERED keys (≤ 60 + 1) and their came-back keys still with them, with the root's token and
// whether every live order of the key is billed
const KEYS = `
SELECT k.bill_key, k.root_order_id, k.state, k.area_name, k.rider_staff_id, k.dispatched_at, k.delivered_at, k.came_back_reason, k.trip_id, k.rider_said, k.bag,
       (SELECT MAX(d.last_seen_at) FROM device_people dp JOIN devices d ON d.device_id = dp.device_id
         WHERE dp.staff_id = k.rider_staff_id AND d.device_type = 'rider' AND d.revoked_at IS NULL) AS phone_seen_at,
       @on = 1 OR k.state <> 'out' OR NOT ${LEFT_WHILE_OFF('k.trip_id')} AS on_phone, -- 12r v0.12 SW-2 (QA R-89)
       o.token, o.business_date, o.placed_at,
       NOT EXISTS (SELECT 1 FROM delivery_orders d WHERE d.bill_key = k.bill_key AND d.cancelled = 0 AND d.billed = 0) AS paid
  FROM delivery_keys k JOIN orders o ON o.order_id = k.root_order_id
 WHERE k.rider_staff_id IS NOT NULL AND k.state IN ('out', 'delivered', 'came_back') AND (@rider IS NULL OR k.rider_staff_id = @rider)
 ORDER BY k.rider_staff_id, k.dispatched_at, k.bill_key
 LIMIT ${RIDER_CASH_LIMIT + 1}`;

// 4: open floats (index delivery_trips_float_open)
const FLOATS = `SELECT trip_id, rider_staff_id, float_minor, dispatched_at FROM delivery_trips
 WHERE float_minor > 0 AND float_settlement_id IS NULL AND (@rider IS NULL OR rider_staff_id = @rider) ORDER BY dispatched_at, trip_id`;

// 5: open receivables and today's Σ short per rider (index rider_settlements_day); ⚠️ 12 v1.6 (owner D-17 → R3-09 (2)):
// with what became of today's short — `loss` (not booked), `owed` (its receivable open), `written_off` (closed with a
// write-off in it), `repaid` (closed by repayments only, never sent); one outcome when every settle agrees, else NULL.
// ⚠️ 12 v1.6 (D-17, pre-pilot item 1): "today" is this business day's session — `business_date = @today` and settled
// since the open day's `opened_at` (05 R-85, as R3-19 (3)): several business days can share one date
const MONEY = `
SELECT 'r' AS kind, rider_staff_id, receivable_id, amount_minor - repaid_minor - written_off_minor - covered_minor AS minor, business_date, kind AS outcome
  FROM rider_receivables WHERE lifted_at IS NULL AND repaid_minor + written_off_minor + covered_minor < amount_minor AND (@rider IS NULL OR rider_staff_id = @rider)
UNION ALL
SELECT 's', rider_staff_id, NULL, SUM(short_minor), business_date, CASE WHEN MIN(outcome) = MAX(outcome) AND COUNT(outcome) = COUNT(*) THEN MIN(outcome) END
  FROM (SELECT s.rider_staff_id, s.short_minor, s.business_date,
               CASE WHEN s.booked_as_owed = 0 THEN 'loss'
                    WHEN v.repaid_minor + v.written_off_minor + v.covered_minor < v.amount_minor THEN 'owed'
                    WHEN v.written_off_minor > 0 THEN 'written_off'
                    WHEN v.receivable_id IS NOT NULL THEN 'repaid' END AS outcome
          FROM rider_settlements s LEFT JOIN rider_receivables v ON v.settlement_id = s.settlement_id AND v.kind = 'short' -- 12r v0.10 row B-4
         WHERE s.business_date = @today AND s.at >= @opened_at AND s.short_minor > 0 AND (@rider IS NULL OR s.rider_staff_id = @rider))
 GROUP BY rider_staff_id
ORDER BY 2, 5, 3`;

// 6: ⚠️ 12r v0.10 §6.7: the open door payments of the asked deliveries ('o'); what is owed on any order ('w', index
// delivery_door_payments_owed): a payment nobody used, or "too much" on a ticked one; the free extra cash of a delivery ('x')
const DOORS = `
SELECT 'o' AS part, d.door_payment_id, d.root_order_id, d.trip_id, d.rider_staff_id, d.mode_id, d.shown_minor, d.seen_minor, d.state, d.reason, d.owed_to, d.owed_minor,
       p.reference, p.photo_at IS NOT NULL AS has_photo, p.photo_due, NULL AS order_state, NULL AS token, NULL AS business_date, NULL AS placed_at, d.recorded_at AS n
  FROM delivery_door_payments d LEFT JOIN door_payment_proofs p ON p.door_payment_id = d.door_payment_id
 WHERE d.bill_key IN (SELECT value FROM json_each(@keys)) AND d.state IN ('live', 'unmatched')
UNION ALL
SELECT 'w', d.door_payment_id, d.root_order_id, d.trip_id, d.rider_staff_id, d.mode_id, d.shown_minor, MAX(0, d.seen_minor - d.to_customer_minor), d.state, d.reason, d.owed_to, d.owed_minor,
       NULL, 0, NULL, k.state, o.token, o.business_date, o.placed_at, d.recorded_at
  FROM delivery_door_payments d JOIN delivery_keys k ON k.bill_key = d.bill_key JOIN orders o ON o.order_id = d.root_order_id
 WHERE (d.state = 'unmatched' OR d.owed_minor > 0) AND (@rider IS NULL OR d.rider_staff_id = @rider)
UNION ALL
SELECT 'x', NULL, x.root_order_id, NULL, x.rider_staff_id, NULL, x.amount_minor - x.used_minor, NULL, NULL, NULL, NULL, 0, NULL, 0, NULL, NULL, NULL, NULL, NULL, 0
  FROM delivery_extra_cash x WHERE x.used_minor < x.amount_minor AND x.root_order_id IN (SELECT value FROM json_each(@orders))
UNION ALL -- his own money to give back (#17): repaid on a lifted charge (DP-12b); extra cash of an order that is over (DP-16)
SELECT 'l', r.receivable_id, so.root_order_id, NULL, r.rider_staff_id, NULL, r.repaid_minor - r.returned_minor, NULL, NULL, NULL, NULL, 0, NULL, 0, NULL, NULL, o.token, o.business_date, o.placed_at, r.lifted_at
  FROM rider_receivables r JOIN delivery_settled_orders so ON so.settlement_id = r.settlement_id AND so.payment_id = r.payment_id JOIN orders o ON o.order_id = so.root_order_id
 WHERE r.lifted_at IS NOT NULL AND r.returned_minor < r.repaid_minor AND (@rider IS NULL OR r.rider_staff_id = @rider)
UNION ALL
SELECT 'e', x.settlement_id, x.root_order_id, NULL, x.rider_staff_id, NULL, x.amount_minor - x.used_minor, NULL, NULL, NULL, NULL, 0, NULL, 0, NULL, NULL, o.token, o.business_date, o.placed_at, x.rowid
  FROM delivery_extra_cash x JOIN delivery_keys k ON k.root_order_id = x.root_order_id JOIN orders o ON o.order_id = x.root_order_id
 WHERE x.used_minor < x.amount_minor AND k.state IN ('settled', 'cancelled') AND (@rider IS NULL OR x.rider_staff_id = @rider)
ORDER BY n, 2`;

interface DoorRow {
  part: 'o' | 'w' | 'x' | 'l' | 'e';
  door_payment_id: string;
  root_order_id: string;
  trip_id: string;
  rider_staff_id: string;
  mode_id: string;
  shown_minor: number;
  seen_minor: number | null;
  state: 'live' | 'unmatched' | 'settled';
  reason: string | null;
  owed_to: 'customer' | 'rider' | null;
  owed_minor: number;
  reference: string | null;
  has_photo: 0 | 1;
  photo_due: 1 | null;
  order_state: string;
  token: number | null;
  business_date: string;
  placed_at: number;
}

export type ShortTodayOutcome = 'owed' | 'written_off' | 'loss';
const OUTCOMES: ReadonlySet<string> = new Set<ShortTodayOutcome>(['owed', 'written_off', 'loss']);

interface KeyRow {
  bill_key: string;
  root_order_id: string;
  state: 'out' | 'delivered' | 'came_back';
  area_name: string;
  rider_staff_id: string;
  dispatched_at: number | null;
  delivered_at: number | null;
  came_back_reason: string | null;
  trip_id: string;
  rider_said: 'cash' | 'already_paid' | null;
  bag: 'waiting' | 'here' | 'missing' | null;
  phone_seen_at: number | null;
  on_phone: 0 | 1;
  token: number | null;
  business_date: string;
  placed_at: number;
  paid: number;
}

export interface RiderCashDelivery {
  order_id: string;
  trip_id: string;
  bill_id: string | null;
  token_label: string;
  state: 'out' | 'delivered';
  door_dues: Array<{ mode_ids: string[]; due_minor: number }>;
  area_name: string;
  paid: boolean;
  cash_due_minor: number;
  delivered_at: number | null;
  /** 12r v0.9 RC-7: what the rider said on his phone about the money; null = nothing */
  rider_said: 'cash' | 'already_paid' | null;
  /** 12r v0.10 DP-16: extra cash he already handed in for this order: he brings that much less */
  extra_minor: number;
  /** 12r v0.10 DP-5, DP-11: its open door payments, of every trip; #8 `door_payments_seen` names them all */
  door_payments: Array<{ door_payment_id: string; trip_id: string; state: 'live' | 'unmatched'; mode_id: string; shown_minor: number; reference: string | null; has_photo: boolean; /** PH-2 (QA R-58): his phone still has to send it */ photo_due?: true }>;
  blocker?: Exclude<CloseBlocker, 'BILL_NOT_OPEN'>;
}

export interface RiderCashRider {
  staff_id: string;
  name: string;
  out_since: number | null;
  out_now: number;
  /** 12r v0.10 RC-5: an OUT order's trip is on his phone, so its tap may still wait there */
  phone_has_trip: boolean;
  deliveries: RiderCashDelivery[];
  /** `bag` 12r v0.9 RC-8: `waiting` = the counter must look for it (#18) before he settles */
  came_back: Array<{ order_id: string; trip_id: string; token_label: string; area_name: string; reason: string | null; bag: 'waiting' | 'here' | 'missing' | null; /** 12r v0.10 DP-16: its cash price, for "Which order is this for?" */ cash_due_minor: number }>;
  floats: Array<{ trip_id: string; float_minor: number; dispatched_at: number }>;
  /** cash he owes now, as the settle opens: an order whose door payment must be answered first is not in it */
  should_bring_minor: number;
  short_today_minor: number;
  /** ⚠️ 12 v1.6 D-17: what became of today's short; absent when the settles differ or it was repaid */
  short_today_outcome?: ShortTodayOutcome;
  receivables: Array<{ receivable_id: string; /** 12r v0.10: a short, or a payment not received that was charged to him */ kind: 'short' | 'door_payment'; open_minor: number; business_date: string }>;
  /**
   * 12r v0.10 §3.7a: payments of his trips nobody used, and "too much" on a ticked one. `to` null = the manager decides at the
   * return. `checked` false = nobody has looked in the account yet: the amount is the phone's.
   */
  owed: Array<{ door_payment_id: string; order_id: string; trip_id: string; token_label: string; order_state: string; state: string; reason: string | null; to: 'customer' | 'rider' | null; mode_id: string; amount_minor: number; checked: boolean }>;
  /** 12r v0.10 DP-12b, DP-16: cash of his that #17 gives back: `target` is its target. Extra cash can be the customer's: the manager says */
  give_back: Array<{ target: { receivable_id: string } | { extra_settlement_id: string; order_id: string }; order_id: string; token_label: string; amount_minor: number }>;
}

function requireSettle(ctx: QueryCtx): void {
  const staff = ctx.session?.staff_id ?? null;
  if (staff !== null && ctx.directory.resolve(staff, 'settle-rider-cash').grant === 'allowed') return;
  throw new DomainError('PERMISSION_DENIED', { permission: 'settle-rider-cash' });
}

/** Q2 body. 6 statements (fewer when a rider has no key). */
export function riderCash(
  db: Database.Database,
  ctx: Pick<QueryCtx, 'state' | 'directory' | 'now'> & { device_id: string; phones?: PhoneTrips },
  rider: string | null,
): { data: { riders: RiderCashRider[] }; meta: { truncated: boolean } } {
  const today = ctx.state.business_day?.business_date ?? null;
  const rows = db.prepare(KEYS).all({ rider, on: riderAppOn() ? 1 : 0 }) as KeyRow[]; // 1
  const truncated = rows.length > RIDER_CASH_LIMIT;
  const keys = rows.slice(0, RIDER_CASH_LIMIT);
  const open = keys.filter((k) => k.state !== 'came_back');
  const unpaid = open.filter((k) => k.paid === 0).map((k) => k.bill_key);
  const dues = keyCashDue(db, keys.filter((k) => k.paid === 0).map((k) => k.bill_key)); // 1 (0 with none)
  const blockers = closeBlockers(db, unpaid, { device_id: ctx.device_id, now: ctx.now, buyer_keys: [] }); // 1 (0 with none)
  const floats = db.prepare(FLOATS).all({ rider }) as Array<{ trip_id: string; rider_staff_id: string; float_minor: number; dispatched_at: number }>; // 1
  const money = db.prepare(MONEY).all({ rider, today, opened_at: ctx.state.business_day?.opened_at ?? 0 }) as Array<{ kind: 'r' | 's'; rider_staff_id: string; receivable_id: string | null; minor: number; business_date: string; outcome: string | null }>; // 1

  const doors = db.prepare(DOORS).all({ rider, keys: JSON.stringify(open.map((k) => k.bill_key)), orders: JSON.stringify(open.map((k) => k.root_order_id)) }) as DoorRow[]; // 1

  const config = branchConfig();
  const modes = config === null ? [] : doorModes(hubBilling(config), ctx.now, { card: config.delivery?.door_card_enabled }); // 12r v0.10 DP-2
  // ⚠️ 12 v1.8.1 SD-1: also a key carried from an earlier day of the SAME date keeps its date
  const label = (k: Pick<KeyRow, 'token' | 'business_date' | 'placed_at'>) => {
    const date = tokenDate(ctx.state, { business_date: k.business_date, root_placed_at: k.placed_at });
    return `D${k.token ?? 0}${date === null ? '' : ` ${date}`}`;
  };
  const byRider = new Map<string, RiderCashRider>();
  const riderOf = (staff_id: string): RiderCashRider => {
    let r = byRider.get(staff_id);
    if (r === undefined) {
      r = { staff_id, name: ctx.directory.get(staff_id)?.display_name ?? staff_id, out_since: null, out_now: 0, phone_has_trip: false, deliveries: [], came_back: [], floats: [], should_bring_minor: 0, short_today_minor: 0, receivables: [], owed: [], give_back: [] };
      byRider.set(staff_id, r);
    }
    return r;
  };
  for (const k of keys) {
    const r = riderOf(k.rider_staff_id);
    if (k.state === 'came_back') {
      r.came_back.push({ order_id: k.root_order_id, trip_id: k.trip_id, token_label: label(k), area_name: k.area_name, reason: k.came_back_reason, bag: k.bag, cash_due_minor: k.paid === 1 ? 0 : (dues.get(k.bill_key)?.cash_due_minor ?? 0) });
      continue;
    }
    const paid = k.paid === 1;
    const due = paid ? undefined : dues.get(k.bill_key);
    const cash_due_minor = due?.cash_due_minor ?? 0;
    const groups = new Map<number, string[]>();
    for (const m of modes) {
      const d = due?.dues_by_mode.find((x) => x.mode_id === m.mode_id);
      if (d !== undefined) groups.set(d.due_minor, [...(groups.get(d.due_minor) ?? []), m.mode_id]);
    }
    const blocker = paid ? null : (blockers.get(k.bill_key) ?? null);
    r.deliveries.push({
      order_id: k.root_order_id,
      trip_id: k.trip_id,
      bill_id: due?.bill_id ?? null,
      token_label: label(k),
      state: k.state,
      door_dues: [...groups].map(([due_minor, mode_ids]) => ({ mode_ids, due_minor })),
      area_name: k.area_name,
      paid,
      cash_due_minor,
      delivered_at: k.delivered_at,
      rider_said: k.rider_said,
      extra_minor: extraOf(k, doors),
      door_payments: doors
        .filter((x) => x.part === 'o' && x.root_order_id === k.root_order_id)
        .map((x) => ({ door_payment_id: x.door_payment_id, trip_id: x.trip_id, state: x.state as 'live' | 'unmatched', mode_id: x.mode_id, shown_minor: x.shown_minor, reference: x.reference, has_photo: x.has_photo === 1, ...(x.photo_due === 1 ? { photo_due: true as const } : {}) })),
      ...(blocker === null || blocker === 'BILL_NOT_OPEN' ? {} : { blocker }),
    });
    r.should_bring_minor += shouldBring(k, cash_due_minor, doors);
    if (k.state === 'out') {
      r.out_now += 1;
      if (k.on_phone === 1 && ctx.phones?.has(k.rider_staff_id, k.trip_id, k.dispatched_at ?? 0, k.phone_seen_at) === true) r.phone_has_trip = true;
      if (k.dispatched_at !== null && (r.out_since === null || k.dispatched_at < r.out_since)) r.out_since = k.dispatched_at;
    }
  }
  for (const f of floats) {
    const r = riderOf(f.rider_staff_id);
    r.floats.push({ trip_id: f.trip_id, float_minor: f.float_minor, dispatched_at: f.dispatched_at });
    r.should_bring_minor += f.float_minor;
  }
  for (const m of money) {
    const r = riderOf(m.rider_staff_id);
    if (m.kind === 's') {
      r.short_today_minor = m.minor;
      if (m.outcome !== null && OUTCOMES.has(m.outcome)) r.short_today_outcome = m.outcome as ShortTodayOutcome;
    }
    else r.receivables.push({ receivable_id: m.receivable_id!, kind: m.outcome as 'short' | 'door_payment', open_minor: m.minor, business_date: m.business_date });
  }
  for (const x of doors) {
    if (x.part === 'l' || x.part === 'e') {
      const target = x.part === 'l' ? { receivable_id: x.door_payment_id } : { extra_settlement_id: x.door_payment_id, order_id: x.root_order_id };
      riderOf(x.rider_staff_id).give_back.push({ target, order_id: x.root_order_id, token_label: label(x), amount_minor: x.shown_minor });
    }
    if (x.part !== 'w') continue;
    const used = x.state !== 'unmatched';
    riderOf(x.rider_staff_id).owed.push({
      door_payment_id: x.door_payment_id,
      order_id: x.root_order_id,
      trip_id: x.trip_id,
      token_label: label(x),
      order_state: x.order_state,
      state: x.state,
      reason: x.reason,
      to: x.owed_to,
      mode_id: x.mode_id,
      amount_minor: used ? x.owed_minor : (x.seen_minor ?? x.shown_minor),
      checked: used || x.seen_minor !== null,
    });
  }
  const riders = [...byRider.values()].filter((r) => r.deliveries.length + r.came_back.length + r.floats.length + r.receivables.length + r.owed.length + r.give_back.length > 0 || r.short_today_minor > 0);
  riders.sort((a, b) => (a.out_since ?? Infinity) - (b.out_since ?? Infinity) || a.staff_id.localeCompare(b.staff_id));
  return { data: { riders }, meta: { truncated } };
}

export function registerRiderCashQuery(app: FastifyInstance, phones: PhoneTrips): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'rider-cash',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({ rider_staff_id: z.string().min(1).max(64).optional() }).strict(),
      handle(ctx, q) {
        requireSettle(ctx);
        return riderCash(ctx.db, { ...ctx, device_id: ctx.device?.device_id ?? '', phones }, q.rider_staff_id ?? null);
      },
    }),
  );
}
