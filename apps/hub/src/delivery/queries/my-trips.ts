// 12r v0.12 §6.6 Q3 `my-trips`: what a rider's phone shows. A rider device, the rider's own session, `deliver-orders`
// allowed; polling is not activity (RS-3). His trips with a key OUT, or DELIVERED and not settled, or CAME_BACK with a bag that waits (v0.12), or a float not returned
// (≤ 10 trips, ≤ 60 stops), stops in dispatch order (RT-2). The customer's name, phone, address, landmark, note and the
// items only on OUT stops (RT-3). Dues by the door's modes, as the rider slip prints them (R-6).
// Statements 6, fixed for any number of stops: trips + keys + orders 1; texts 1; lines 1; BL-0 `keyCashDue` 1 (its pricing
// read cached); the door payment of each stop's own trip 1; cash returned to him in 7 days 1. A payment's number is never sent
// back to a phone. ⚠️ v0.11 (RT-4): `rider_said` and `bag` of each stop, the key's own columns. `tracking` = the branch's setting (GT-8).
import { tokenDate } from '../../kds/token-date.js';
import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hubBilling } from '../../billing/defaults.js';
import { keyCashDue } from '../../billing/delivery-reads.js';
import { deliveryChargeItemId } from '../../billing/delivery-locks.js';
import { orderLines } from '../../orders/exports.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { doorModes } from '../door-modes.js';
import type { PhoneTrips } from '../phone-trips.js';
import { LEFT_WHILE_OFF, riderAppOn } from '../rider-app.js';
import { trackingOn } from '../track/store.js';

export const MY_TRIPS_LIMIT = 10;
export const MY_STOPS_LIMIT = 60;

// 1: his open trips (indexes delivery_keys_rider, delivery_trips_float_open), those still OUT first, then the newest, so
// old change money never pushes a trip on the road out of the answer; their stops in dispatch order (rowid). A key
// re-sent on another trip is no stop of this one any more.
const TRIPS = `
WITH mine AS (
  SELECT t.trip_id, t.dispatched_at, CASE WHEN t.float_settlement_id IS NULL THEN t.float_minor ELSE 0 END AS float_minor, -- still with him
         EXISTS (SELECT 1 FROM delivery_keys x WHERE x.rider_staff_id = @staff AND x.state = 'out' AND x.trip_id = t.trip_id) AS on_road
    FROM delivery_trips t
   WHERE t.trip_id IN (SELECT trip_id FROM delivery_keys WHERE rider_staff_id = @staff AND state IN ('out', 'delivered')
                       UNION SELECT trip_id FROM delivery_keys WHERE rider_staff_id = @staff AND state = 'came_back' AND bag = 'waiting' -- v0.12, RT-4
                       UNION SELECT trip_id FROM delivery_trips WHERE rider_staff_id = @staff AND float_minor > 0 AND float_settlement_id IS NULL)
     AND (@on = 1 OR NOT ${LEFT_WHILE_OFF('t.trip_id')}) -- SW-2, SW-4 (QA R-89)
   ORDER BY on_road DESC, t.dispatched_at DESC, t.trip_id DESC
   LIMIT ${MY_TRIPS_LIMIT + 1})
SELECT m.trip_id, m.dispatched_at, m.float_minor, k.bill_key, k.root_order_id, k.state, k.area_name, k.promised_at, k.pays_with_minor, k.rider_said, k.bag,
       o.token, o.business_date, o.placed_at, o.customer_name, o.phone,
       (SELECT json_group_array(d.order_id) FROM delivery_orders d WHERE d.bill_key = k.bill_key AND d.cancelled = 0) AS orders_json,
       NOT EXISTS (SELECT 1 FROM delivery_orders d WHERE d.bill_key = k.bill_key AND d.cancelled = 0 AND d.billed = 0) AS paid,
       (SELECT COUNT(*) FROM delivery_trip_orders y WHERE y.root_order_id = k.root_order_id) > 1 AS sent_again
  FROM mine m
  LEFT JOIN delivery_trip_orders s ON s.trip_id = m.trip_id
  LEFT JOIN delivery_keys k ON k.root_order_id = s.root_order_id AND k.trip_id = m.trip_id
  LEFT JOIN orders o ON o.order_id = k.root_order_id
 ORDER BY m.on_road DESC, m.dispatched_at DESC, m.trip_id DESC, s.rowid`;

// 1: the OUT orders' own address / landmark / note copies
const TEXTS = "SELECT subject_id, field, text FROM delivery_texts WHERE field IN ('address_text', 'landmark', 'note') AND subject_id IN (SELECT value FROM json_each(?))";

// 1: the door payment of these trips' stops (§6.6): his own tap, or the counter's row for it (DP-9); first the one the phone shows
const DOORS = `SELECT d.door_payment_id, d.root_order_id, d.trip_id, d.state, d.mode_id, d.shown_minor, p.reference IS NOT NULL AS has_reference, p.photo_at IS NOT NULL AS has_photo
  FROM delivery_door_payments d LEFT JOIN door_payment_proofs p ON p.door_payment_id = d.door_payment_id
 WHERE d.bill_key IN (SELECT value FROM json_each(@keys)) AND d.trip_id IN (SELECT value FROM json_each(@trips))
 ORDER BY d.source = 'rider' DESC, d.recorded_at, d.door_payment_id`;

export const RETURNED_DAYS = 7;
// 1: cash given back to this rider in the last 7 days (§3.7a "The rider is told"): his cash for a door payment (row 8: not always
// the one who rode that trip), what he had repaid on a lifted charge (DP-12b), his extra cash (DP-16); by the cashier who
// asked. A return of Rs 0 is not shown.
const RETURNED = `
SELECT o.token, o.business_date, o.placed_at, r.cash_minor, r.at, sh.staff_id AS by_staff_id
  FROM delivery_door_returns r JOIN orders o ON o.order_id = r.root_order_id LEFT JOIN shifts sh ON sh.shift_id = r.shift_id
 WHERE r.rider_staff_id = @staff AND r.at >= @from AND r.to_whom = 'rider' AND r.cash_minor > 0
 ORDER BY r.at DESC, r.alert_id DESC`;

interface TripRow {
  trip_id: string;
  dispatched_at: number;
  float_minor: number;
}
interface StopRow extends TripRow {
  bill_key: string;
  root_order_id: string;
  state: 'out' | 'delivered' | 'came_back' | 'settled' | 'cancelled';
  area_name: string;
  promised_at: number;
  pays_with_minor: number | null;
  rider_said: 'cash' | 'already_paid' | null;
  bag: 'waiting' | 'here' | 'missing' | null;
  token: number | null;
  business_date: string | null;
  placed_at: number | null;
  customer_name: string | null;
  phone: string | null;
  orders_json: string;
  paid: 0 | 1;
  sent_again: 0 | 1;
}

export interface MyStop {
  order_id: string;
  token_label: string;
  state: StopRow['state'];
  // RT-3: on an OUT stop only
  customer_name?: string | null;
  phone?: string | null;
  area_name: string;
  address_text?: string | null;
  landmark?: string | null;
  note?: string | null;
  promised_at: number;
  items?: Array<{ qty: number; name: string }>;
  paid: boolean;
  sent_again: boolean;
  dues: Array<{ mode_id: string; label: string; kind: string; due_minor: number }>;
  pays_with_minor: number | null;
  change_minor: number | null;
  /** the payment of this trip; no number is sent back to a phone */
  door_payment: { door_payment_id: string; state: string; mode_id: string; shown_minor: number; has_reference: boolean; has_photo: boolean } | null;
  /** 12r v0.11 RT-4: what the hub knows, so that every phone of his shows the same cash and bags */
  rider_said: StopRow['rider_said'];
  bag: StopRow['bag'];
}
export interface MyTrips {
  now_ms: number;
  tracking: boolean;
  trips: Array<{ trip_id: string; dispatched_at: number; float_minor: number; stops: MyStop[] }>;
  returned: Array<{ token_label: string; cash_minor: number; at: number; by_name: string | null }>;
}

/** Q3 body. 6 statements (fewer with nothing OUT or nothing unpaid). */
export function myTrips(db: Database.Database, ctx: Pick<QueryCtx, 'state' | 'now' | 'directory'>, staff: string): { data: MyTrips; meta: { truncated: boolean } } {
  const rows = db.prepare(TRIPS).all({ staff, on: riderAppOn() ? 1 : 0 }) as Array<StopRow | (TripRow & { bill_key: null })>; // 1
  const tripIds = [...new Set(rows.map((r) => r.trip_id))].slice(0, MY_TRIPS_LIMIT);
  const shown = rows.filter((r) => tripIds.includes(r.trip_id));
  const all = shown.filter((r): r is StopRow => r.bill_key !== null);
  const stops = all.slice(0, MY_STOPS_LIMIT);
  const truncated = shown.length < rows.length || stops.length < all.length;

  const out = stops.filter((s) => s.state === 'out');
  const texts = new Map<string, string>();
  if (out.length > 0) for (const t of db.prepare(TEXTS).all(JSON.stringify(out.map((s) => s.root_order_id))) as Array<{ subject_id: string; field: string; text: string }>) texts.set(`${t.subject_id}:${t.field}`, t.text); // 0–1
  const lines = orderLines(db, out.flatMap((s) => JSON.parse(s.orders_json) as string[])); // 0–1
  const dues = keyCashDue(db, stops.filter((s) => s.paid === 0).map((s) => s.bill_key)); // 0–1

  const doors = db.prepare(DOORS).all({ keys: JSON.stringify(stops.map((s) => s.bill_key)), trips: JSON.stringify(tripIds) }) as Array<{ door_payment_id: string; root_order_id: string; trip_id: string; state: string; mode_id: string; shown_minor: number; has_reference: 0 | 1; has_photo: 0 | 1 }>; // 1
  const back = db.prepare(RETURNED).all({ staff, from: ctx.now - RETURNED_DAYS * 86_400_000 }) as Array<{ token: number | null; business_date: string; placed_at: number; cash_minor: number; at: number; by_staff_id: string | null }>; // 1

  const config = branchConfig();
  const modes = config === null ? [] : doorModes(hubBilling(config), ctx.now, { card: config.delivery?.door_card_enabled }); // 12r v0.10 DP-2
  const charge = deliveryChargeItemId();
  const labelOf = (o: { token: number | null; business_date: string | null; placed_at: number | null }) => { // ⚠️ 12 v1.8.1 SD-1, 12r v0.12: one carried over a close keeps its date, also onto the same date, as on the counter
    const date = o.business_date === null ? null : tokenDate(ctx.state, { business_date: o.business_date, root_placed_at: o.placed_at });
    return `D${o.token ?? 0}${date === null ? '' : ` ${date}`}`;
  };
  const itemsOf = (s: StopRow): Array<{ qty: number; name: string }> => {
    const items = new Map<string, number>();
    for (const id of JSON.parse(s.orders_json) as string[]) {
      for (const l of lines.get(id) ?? []) {
        // as the slip's items, without the delivery charge: these are what is in the bag
        if (l.live_units <= 0 || l.line_kind === 'option_child' || l.line_kind === 'deal_part' || (charge !== null && l.item_id === charge)) continue;
        items.set(l.name, (items.get(l.name) ?? 0) + l.live_units);
      }
    }
    return [...items].map(([name, qty]) => ({ qty, name }));
  };
  const stopOf = (s: StopRow): MyStop => {
    const due = s.paid === 1 ? undefined : dues.get(s.bill_key);
    const door = doors.find((x) => x.root_order_id === s.root_order_id && x.trip_id === s.trip_id);
    const text = (field: string) => texts.get(`${s.root_order_id}:${field}`) ?? null;
    return {
      order_id: s.root_order_id,
      token_label: labelOf(s),
      state: s.state,
      area_name: s.area_name,
      ...(s.state === 'out' ? { customer_name: s.customer_name, phone: s.phone, address_text: text('address_text'), landmark: text('landmark'), note: text('note'), items: itemsOf(s) } : {}),
      promised_at: s.promised_at,
      paid: s.paid === 1,
      sent_again: s.sent_again === 1,
      dues: modes.flatMap((m) => {
        const d = due?.dues_by_mode.find((x) => x.mode_id === m.mode_id);
        return d === undefined ? [] : [{ mode_id: m.mode_id, label: m.name, kind: m.kind, due_minor: d.due_minor }];
      }),
      pays_with_minor: s.pays_with_minor,
      change_minor: s.pays_with_minor === null || due === undefined ? null : Math.max(0, s.pays_with_minor - due.cash_due_minor),
      door_payment: door === undefined ? null : { door_payment_id: door.door_payment_id, state: door.state, mode_id: door.mode_id, shown_minor: door.shown_minor, has_reference: door.has_reference === 1, has_photo: door.has_photo === 1 },
      rider_said: s.rider_said,
      bag: s.bag,
    };
  };
  const trips = tripIds
    .map((trip_id) => {
      const t = shown.find((r) => r.trip_id === trip_id)!;
      return { trip_id, dispatched_at: t.dispatched_at, float_minor: t.float_minor, stops: stops.filter((s) => s.trip_id === trip_id).map(stopOf) };
    })
    .sort((a, b) => a.dispatched_at - b.dispatched_at || (a.trip_id < b.trip_id ? -1 : 1));
  const returned = back.map((b) => ({ token_label: labelOf(b), cash_minor: b.cash_minor, at: b.at, by_name: b.by_staff_id === null ? null : (ctx.directory.get(b.by_staff_id)?.display_name ?? b.by_staff_id) }));
  return { data: { now_ms: ctx.now, tracking: trackingOn(branchConfig()), trips, returned }, meta: { truncated } };
}

export function registerMyTripsQuery(app: FastifyInstance, phones: PhoneTrips): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'my-trips',
      sessionKind: 'device',
      session: 'required',
      deviceTypes: ['rider'],
      countsAsActivity: false,
      querySchema: z.object({}).strict(),
      handle(ctx) {
        const staff = ctx.session?.staff_id ?? null;
        if (staff === null || ctx.directory.resolve(staff, 'deliver-orders').grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'deliver-orders' });
        const body = myTrips(ctx.db, ctx, staff);
        phones.note(staff, body.data.trips.map((t) => t.trip_id)); // Q2 `phone_has_trip`
        return body;
      },
    }),
  );
}
