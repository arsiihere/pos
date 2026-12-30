// ⚠️ 12 v1.4 §6.3 Q1 `delivery-board` (D6-n6, D3-M16), §3.11, §11 task 8; test 34. `take-order` or `dispatch-delivery`
// (allowed, session-bound). The open keys (every state but SETTLED / CANCELLED, ≤ 300 by promise time, `meta.truncated`
// when more), with their token, area, pay plan, paid, cash due, promise, late, readiness per point, rider and trip, and
// the came-back reason; and the riders out now. **No address, phone, float or short** (§3.11). Statements: **4** —
// keys ⨝ tokens (with each key's orders), 03b `allPointsReady`, 05 BL-0 `keyCashDue` (its pricing read is cached
// after the first call), open trips. Names from the directory (memory).
// ⚠️ Changed by 12 v1.5 DR-1, DR-2, DR-5, DR-15 (§11 task 11a, tests 61, 62, 79): on a device whose profile shows the
// `delivery` screen each delivery also carries the customer's name and phone, address and landmark, items count,
// placer, came-back time, ready estimate and the tender's change (owner 12-Q40 (7): 13 V-1 masking does not apply on
// that screen; no per-read audit). `riders[]` = every rider (R-1) from the day's attendance (DR-15): free / out /
// not_in, in since, out at, the open trip's stops in dispatch order, back-by (dispatched + 2 × the largest travel of
// the trip's areas + 5 min) and the cash to hand in (cash due of his OUT / DELIVERED keys + open floats). `paused_areas`
// (DR-5). Statements **6** (4 with no open key): keys, readiness, cash due, open trips, roster ∪ pauses, floats.
import { DomainError, type Permission } from '@pos/domain';
import { isOrderInEngine, type EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { keyCashDue } from '../../billing/delivery-reads.js';
import { allPointsReady } from '../../kds/exports.js';
import { showsScreen } from '../../alerts/targets.js';
import { bringDoors, shouldBring } from '../should-bring.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';

export const BOARD_LIMIT = 300;

// 1: the open keys by promise time (index delivery_keys_open), the root's token, every order of the key
const KEYS = `
SELECT k.bill_key, k.root_order_id, k.state, k.area_id, k.area_name, k.pay_plan, k.promised_at, k.rider_staff_id, k.trip_id, k.came_back_reason,
       k.came_back_at, k.delivered_at, k.pays_with_minor, k.charge_line_id, k.rider_said, k.bag,
       o.token, o.business_date, o.customer_name, o.phone, o.placed_by, o.placed_at, o.held,
       (SELECT t.text FROM delivery_texts t WHERE t.subject_id = k.root_order_id AND t.field = 'address_text') AS address_text,
       (SELECT t.text FROM delivery_texts t WHERE t.subject_id = k.root_order_id AND t.field = 'landmark') AS landmark,
       -- ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-6): the rider note on the Delivery screen too (the slip keeps printing it)
       (SELECT t.text FROM delivery_texts t WHERE t.subject_id = k.root_order_id AND t.field = 'note') AS rider_note,
       (SELECT t.text FROM delivery_texts t WHERE t.subject_id = k.came_back_id AND t.field = 'came_back_note') AS came_back_note,
       (SELECT COALESCE(SUM(l.units - l.removed_units - l.voided_units), 0) FROM order_lines l JOIN delivery_orders d ON d.order_id = l.order_id
          WHERE d.bill_key = k.bill_key AND d.cancelled = 0 AND l.order_item_id <> k.charge_line_id AND l.line_kind IN ('item', 'deal')) AS items_count,
       -- ⚠️ 12 v1.6 (QA, owner D-24, R3-26): food_open = a food line and a live unserved line (02b §6.16 abandoned's
       -- order half, deal headers left out); the engine half is the predicate in memory (0 extra statements)
       (SELECT json_group_array(json_object('order_id', d.order_id, 'cancelled', d.cancelled, 'billed', d.billed,
          'food_open', EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = d.order_id AND l.is_food = 1)
            AND EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = d.order_id AND l.line_kind <> 'deal' AND l.served_at IS NULL
                          AND l.units - l.removed_units - l.voided_units > 0)))
          FROM delivery_orders d WHERE d.bill_key = k.bill_key) AS orders_json,
       -- ⚠️ 12 v1.6 (QA round 2, bug 33): R-2 cod_blacklisted's customer half, inside this read (0 extra statements)
       (k.state = 'came_back' AND k.pay_plan = 'cod' AND k.customer_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM customer_blacklist b WHERE b.customer_id = k.customer_id AND b.lifted_at IS NULL)) AS blacklisted
  FROM delivery_keys k JOIN orders o ON o.order_id = k.root_order_id
 WHERE k.state NOT IN ('settled', 'cancelled')
 ORDER BY k.promised_at, k.bill_key
 LIMIT ${BOARD_LIMIT + 1}`;

// 4: the open trips (a key of theirs OUT) with their roots in dispatch order (TripDispatched's order_ids)
const OPEN_TRIPS = `SELECT t.trip_id, t.rider_staff_id, t.dispatched_at,
  (SELECT json_extract(e.payload, '$.order_ids') FROM events e WHERE e.stream_type = 'delivery' AND e.stream_id = t.trip_id AND e.event_type = 'TripDispatched') AS order_ids
  FROM delivery_trips t WHERE EXISTS (SELECT 1 FROM delivery_keys k WHERE k.trip_id = t.trip_id AND k.state = 'out')
  ORDER BY t.dispatched_at, t.trip_id`;
// 5: ⚠️ 12 v1.5 DR-15 the day's attendance ∪ DR-5 the running area pauses
const ROSTER = `SELECT 'a' AS k, staff_id AS id, in_since AS a, out_at AS b FROM rider_attendance WHERE business_date = @day
UNION ALL SELECT 'p' AS k, area_id AS id, until_ms AS a, NULL AS b FROM delivery_area_pauses WHERE until_ms > @now`;
// 6: open floats per rider (DR-2 to hand in)
const FLOATS = `SELECT rider_staff_id, SUM(float_minor) AS f FROM delivery_trips WHERE float_minor > 0 AND float_settlement_id IS NULL GROUP BY rider_staff_id`;

const BACK_GRACE_MS = 5 * 60_000; // DR-2 back-by: + 5 min (developer's call, 12-Q40 (8))

interface KeyRow {
  bill_key: string;
  root_order_id: string;
  state: 'waiting' | 'out' | 'delivered' | 'came_back';
  area_id: string;
  area_name: string;
  pay_plan: 'cod' | 'prepaid';
  promised_at: number;
  rider_staff_id: string | null;
  trip_id: string | null;
  came_back_reason: string | null;
  came_back_at: number | null;
  delivered_at: number | null;
  pays_with_minor: number | null;
  charge_line_id: string;
  rider_said: 'cash' | 'already_paid' | null;
  bag: 'waiting' | 'here' | 'missing' | null;
  token: number | null;
  business_date: string;
  customer_name: string | null;
  phone: string | null;
  placed_by: string;
  placed_at: number;
  address_text: string | null;
  landmark: string | null;
  rider_note: string | null;
  came_back_note: string | null;
  items_count: number;
  orders_json: string;
  blacklisted: 0 | 1;
  /** ⚠️ 12 v1.6 (R3-07, owner D-23): the root sent held (a pay-first delivery not paid yet) */
  held: 0 | 1;
}

export interface BoardDelivery {
  order_id: string;
  bill_key: string;
  token_label: string;
  state: KeyRow['state'];
  area_name: string;
  pay_plan: KeyRow['pay_plan'];
  paid: boolean;
  cash_due_minor: number;
  promised_at: number;
  late: boolean;
  ready: { points_ready: number; points: number };
  rider?: { staff_id: string; name: string };
  trip_id?: string;
  came_back_reason?: string;
  /** ⚠️ 12r RC-8 (QA R-47): the bag of a came-back key is lost; it may still be picked (cooked again) */
  bag_lost?: true;
  /** ⚠️ 12 v1.6 (QA bug 33; R-2): a came-back unpaid COD key of a blacklisted customer — DispatchTrip refuses it */
  cod_blacklisted?: true;
  /** ⚠️ 12 v1.6 (QA R3-07, owner D-23): a pay-first delivery sent held — not in the kitchen until it is paid */
  held?: true;
  /** ⚠️ 12 v1.6 (QA, owner D-24, R3-26): a WAITING key one of whose live orders the kitchen dropped (03a §3.3 abandon,
   *  `isOrderInEngine` false with an open food order); `no_tap_ms` = the branch's `order_abandon_ms` */
  kitchen_dropped?: { no_tap_ms: number };
  // ⚠️ 12 v1.5 DR-1: on a `delivery`-screen device only
  customer_name?: string | null;
  phone?: string | null;
  address_text?: string | null;
  landmark?: string | null;
  /** ⚠️ 12 v1.6 (owner D-6): the rider note (12 #1 `delivery.note`), Delivery-screen devices only */
  rider_note?: string | null;
  items_count?: number;
  placed_by_name?: string;
  placed_at?: number;
  came_back_at?: number | null;
  delivered_at?: number | null; // ⚠️ 12r v0.12 RC-2 (QA R-14)
  /** 12 delivery QA ui (bug 35; D-4): the note typed when it came back ("Other" needs one); DR-1 device only */
  came_back_note?: string | null;
  ready_eta_ms?: number | null;
  pays_with_minor?: number | null;
  change_minor?: number | null;
}

/** ⚠️ 12 v1.5 DR-2: a rider of the day. */
export interface BoardRider {
  staff_id: string;
  name: string;
  state: 'free' | 'out' | 'not_in';
  in_since?: number;
  out_at?: number;
  out_deliveries: number;
  out_since?: number;
  trip?: { trip_id: string; dispatched_at: number; stops: Array<{ order_id: string; token_label: string; area_name: string; promised_at: number; state: string }>; back_by: number };
  /** ⚠️ 12 v1.5 DR-2 (step-8 review F-m1): rider cash only on a Delivery-screen device (`full`), as DR-1's fields */
  to_hand_in_minor?: number;
}

export interface DeliveryBoard {
  deliveries: BoardDelivery[];
  riders: BoardRider[];
  paused_areas: Array<{ area_id: string; until_ms: number }>;
}

const MAY_SEE: readonly Permission[] = ['take-order', 'dispatch-delivery'];

function requireBoard(ctx: QueryCtx): void {
  const staff = ctx.session?.staff_id ?? null;
  if (staff !== null && MAY_SEE.some((p) => ctx.directory.resolve(staff, p).grant === 'allowed')) return;
  throw new DomainError('PERMISSION_DENIED', { permission: 'dispatch-delivery' });
}

/** ⚠️ 12 v1.5 DR-1: the latest planned landing of the key's live lines not done yet (engine memory); null = all ready. */
function readyEta(state: EngineState, order_ids: readonly string[]): number | null {
  let eta: number | null = null;
  for (const id of order_ids) {
    const order = state.orders[id];
    if (order === undefined) continue;
    for (const g of Object.values(order.groups)) {
      if (g.line_ids.some((l) => state.lines[l]?.stage === 'added' || state.lines[l]?.stage === 'cooking')) eta = Math.max(eta ?? 0, g.target_land_ms);
    }
  }
  return eta;
}

/** Q1 body. 6 statements (4 with no open key); ⚠️ 12 v1.11: +1 on a Delivery-screen device, the door payments and extra cash. `full` = the caller's device shows the `delivery` screen (DR-1). */
export function deliveryBoard(
  db: Database.Database,
  ctx: Pick<QueryCtx, 'state' | 'directory' | 'now' | 'branchConfig'>,
  full = false,
): { data: DeliveryBoard; meta: { truncated: boolean } } {
  const rows = db.prepare(KEYS).all() as KeyRow[]; // 1
  const truncated = rows.length > BOARD_LIMIT;
  const keys = rows.slice(0, BOARD_LIMIT);
  const ordersOf = new Map(keys.map((k) => [k.bill_key, (JSON.parse(k.orders_json) as Array<{ order_id: string; cancelled: number; billed: number; food_open: number }>).filter((o) => o.cancelled === 0)]));
  const state = ctx.state as EngineState;
  // ⚠️ 12 v1.6 (QA, owner D-24, R3-26): 03a §3.3 — the predicate, never the presence of the row
  const noTapMs = state.config?.settings.order_abandon_ms;
  const dropped = (k: KeyRow, live: ReadonlyArray<{ order_id: string; food_open: number }>) =>
    noTapMs !== undefined && k.state === 'waiting' && k.held !== 1 && live.some((o) => o.food_open === 1 && !isOrderInEngine(state, o.order_id, ctx.now));
  const today = state.business_day?.business_date ?? null;
  // ⚠️ 12 v1.6 (QA) R3-15 (02b QR2-3, owner): a key carried from an earlier session keeps its date — also when the day
  // reopened on the same date (placed before the open day's opened_at), so the day's new D3 and the carried D3 differ
  const openedAt = state.business_day?.opened_at ?? null;
  const labelOf = (k: KeyRow) => (k.business_date === today && (openedAt === null || k.placed_at >= openedAt) ? `D${k.token ?? 0}` : `D${k.token ?? 0} ${k.business_date}`);
  const nameOf = (id: string) => ctx.directory.get(id)?.display_name ?? id;
  const deliveries: BoardDelivery[] = [];
  const dues = keys.length === 0 ? new Map<string, { cash_due_minor: number }>() : keyCashDue(db, keys.map((k) => k.bill_key)); // 0–1
  if (keys.length > 0) {
    const readiness = allPointsReady(db, ctx.state as never, [...ordersOf.values()].flat().map((o) => o.order_id)); // 1
    for (const k of keys) {
      const live = ordersOf.get(k.bill_key)!;
      const ready = { points_ready: 0, points: 0 };
      for (const o of live) {
        const r = readiness.get(o.order_id);
        if (r === undefined) continue;
        ready.points_ready += r.points_ready;
        ready.points += r.points;
      }
      const paid = live.length > 0 && live.every((o) => o.billed === 1);
      const cash_due_minor = dues.get(k.bill_key)?.cash_due_minor ?? 0;
      deliveries.push({
        order_id: k.root_order_id,
        bill_key: k.bill_key,
        token_label: labelOf(k),
        state: k.state,
        area_name: k.area_name,
        pay_plan: k.pay_plan,
        paid,
        cash_due_minor,
        promised_at: k.promised_at,
        late: (k.state === 'waiting' || k.state === 'out') && ctx.now > k.promised_at,
        ready,
        ...(k.rider_staff_id === null ? {} : { rider: { staff_id: k.rider_staff_id, name: nameOf(k.rider_staff_id) } }),
        ...(k.trip_id === null ? {} : { trip_id: k.trip_id }),
        ...(k.came_back_reason === null ? {} : { came_back_reason: k.came_back_reason }),
        ...(k.state === 'came_back' && k.bag === 'missing' ? { bag_lost: true as const } : {}), // ⚠️ 12r RC-8 (QA R-47)
        ...(k.blacklisted === 1 && !paid ? { cod_blacklisted: true as const } : {}),
        ...(k.held === 1 ? { held: true as const } : {}), // ⚠️ 12 v1.6 (R3-07, owner D-23)
        ...(dropped(k, live) ? { kitchen_dropped: { no_tap_ms: noTapMs! } } : {}), // ⚠️ 12 v1.6 (owner D-24, R3-26)
        ...(full
          ? {
              customer_name: k.customer_name,
              phone: k.phone,
              address_text: k.address_text,
              landmark: k.landmark,
              rider_note: k.rider_note,
              items_count: k.items_count,
              placed_by_name: nameOf(k.placed_by),
              placed_at: k.placed_at,
              came_back_at: k.came_back_at,
              delivered_at: k.state === 'delivered' ? k.delivered_at : null,
              came_back_note: k.came_back_note,
              ready_eta_ms: readyEta(state, live.map((o) => o.order_id)),
              pays_with_minor: k.pays_with_minor,
              change_minor: k.pays_with_minor === null || paid ? null : Math.max(0, k.pays_with_minor - cash_due_minor),
            }
          : {}),
      });
    }
  }

  // DR-2 / DR-15: the riders of the day
  const trips = db.prepare(OPEN_TRIPS).all() as Array<{ trip_id: string; rider_staff_id: string; dispatched_at: number; order_ids: string | null }>; // 1
  const roster = db.prepare(ROSTER).all({ day: today ?? '', now: ctx.now }) as Array<{ k: 'a' | 'p'; id: string; a: number; b: number | null }>; // 1
  const floats = new Map((db.prepare(FLOATS).all() as Array<{ rider_staff_id: string; f: number }>).map((r) => [r.rider_staff_id, r.f])); // 1
  const attendance = new Map(roster.filter((r) => r.k === 'a').map((r) => [r.id, { in_since: r.a, out_at: r.b }]));
  const withRider = full ? keys.filter((k) => k.rider_staff_id !== null && (k.state === 'out' || k.state === 'delivered')) : [];
  const doors = full && keys.length > 0 ? bringDoors(db, withRider.map((k) => k.root_order_id)) : []; // 0–1
  const paidKeys = new Set(deliveries.filter((d) => d.paid).map((d) => d.bill_key));
  const keyOf = new Map(keys.map((k) => [k.root_order_id, k]));
  const travel = new Map((ctx.branchConfig?.delivery?.areas ?? []).map((a) => [a.area_id, a.travel_ms]));
  const riders: BoardRider[] = [];
  for (const staff of ctx.directory.list()) {
    const rider = ctx.directory.resolve(staff.staff_id, 'deliver-orders');
    const dispatcher = ctx.directory.resolve(staff.staff_id, 'dispatch-delivery');
    if (rider.grant !== 'allowed' || dispatcher.grant === 'allowed' || dispatcher.grant === 'requires_approval') continue; // R-1
    const mine = keys.filter((k) => k.rider_staff_id === staff.staff_id);
    const out = mine.filter((k) => k.state === 'out');
    const at = attendance.get(staff.staff_id);
    // ⚠️ 12 v1.5 DR-2 (step-8 review F-m17): a rider on two open trips shows one `trip`: the first trip's id and
    // dispatch time, every open trip's stops in dispatch order, the latest back-by (no trip's stops are lost)
    const myTrips = trips.filter((t) => t.rider_staff_id === staff.staff_id).sort((x, y) => x.dispatched_at - y.dispatched_at);
    const trip = myTrips[0];
    const tripStops = myTrips.map((t) => (JSON.parse(t.order_ids ?? '[]') as string[]).map((id) => keyOf.get(id)).filter((k): k is KeyRow => k !== undefined));
    const stops = tripStops.flat();
    const backBy = (t: (typeof myTrips)[number], ks: KeyRow[]) => t.dispatched_at + 2 * Math.max(0, ...ks.map((k) => travel.get(k.area_id) ?? 0)) + BACK_GRACE_MS;
    // ⚠️ 12 v1.11 (12r v0.11 row D-2): the Cash desk's sum, as the settle opens
    const to_hand_in_minor =
      withRider.filter((k) => k.rider_staff_id === staff.staff_id).reduce((sum, k) => sum + shouldBring(k, paidKeys.has(k.bill_key) ? 0 : (dues.get(k.bill_key)?.cash_due_minor ?? 0), doors), 0) + (floats.get(staff.staff_id) ?? 0);
    riders.push({
      staff_id: staff.staff_id,
      name: staff.display_name,
      state: out.length > 0 ? 'out' : at !== undefined && at.out_at === null ? 'free' : 'not_in',
      ...(at === undefined ? {} : { in_since: at.in_since }),
      ...(at?.out_at === null || at === undefined ? {} : { out_at: at.out_at }),
      out_deliveries: out.length,
      ...(out.length === 0 ? {} : { out_since: Math.min(...trips.filter((t) => t.rider_staff_id === staff.staff_id).map((t) => t.dispatched_at)) }),
      ...(trip === undefined
        ? {}
        : {
            trip: {
              trip_id: trip.trip_id,
              dispatched_at: trip.dispatched_at,
              stops: stops.map((k) => ({ order_id: k.root_order_id, token_label: labelOf(k), area_name: k.area_name, promised_at: k.promised_at, state: k.state })),
              back_by: Math.max(...myTrips.map((t, i) => backBy(t, tripStops[i]!))),
            },
          }),
      ...(full ? { to_hand_in_minor } : {}),
    });
  }
  riders.sort((a, b) => (a.out_since ?? Infinity) - (b.out_since ?? Infinity) || (a.in_since ?? Infinity) - (b.in_since ?? Infinity) || (a.staff_id < b.staff_id ? -1 : 1));
  const paused_areas = roster.filter((r) => r.k === 'p').map((r) => ({ area_id: r.id, until_ms: r.a })).sort((a, b) => (a.area_id < b.area_id ? -1 : 1));
  return { data: { deliveries, riders, paused_areas }, meta: { truncated } };
}

export function registerDeliveryBoardQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'delivery-board',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({}),
      handle(ctx) {
        requireBoard(ctx);
        // ⚠️ 12 v1.5 DR-1: the customer fields only to a device whose profile shows the Delivery screen
        return deliveryBoard(ctx.db, ctx, ctx.device !== undefined && showsScreen(ctx.device.device_id, 'delivery'));
      },
    }),
  );
}
