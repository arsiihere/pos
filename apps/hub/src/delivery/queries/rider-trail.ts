// 12r v0.10 §6.11 (GH-1 – GH-5, R22): the board's Map → Trips and Manager tools → Rider trips. `rider-trips` = the open
// trips, then those of the last 30 days, newest first, 50 a page (2 statements); `rider-trail` = one trip on the map (3).
// Who sees the live map, or `close-shift-for-others` (12-Q69). Computed when read, by `trailOf`
// (@pos/domain). Information for a manager: no money rule uses it. No phone, address or money.
import { tokenDate } from '../../kds/token-date.js';
import { distanceMeters, DomainError, trailOf, type LatLng, type Trail, type TrailGap, type TrailGapReason, type TrailPoint } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { requireTrail } from '../track/access.js';
import { joined, restaurantPoint, tappedAt, TRAIL_KEEP_MS } from '../track/store.js';

export const RIDER_TRIPS_PAGE = 50;
const AT_RESTAURANT_M = 150; // GH-3
const RECORD_MAX_MS = 4 * 3_600_000; // GT-1: nothing is recorded later

const TRIPS = `
WITH page AS (
  SELECT * FROM (
    SELECT trip_id, rider_staff_id, dispatched_at, trip_id IN (SELECT trip_id FROM delivery_keys WHERE state = 'out' AND state NOT IN ('settled', 'cancelled')) AS open
      FROM delivery_trips WHERE dispatched_at >= @from)
   WHERE (open, dispatched_at, trip_id) < (@open, @at, @id)
   ORDER BY open DESC, dispatched_at DESC, trip_id DESC
   LIMIT ${RIDER_TRIPS_PAGE + 1})
SELECT p.*,
       (SELECT COUNT(*) FROM delivery_trip_orders s WHERE s.trip_id = p.trip_id) AS orders,
       (SELECT MAX(COALESCE(k.delivered_at, k.came_back_at)) FROM delivery_trip_orders s JOIN delivery_keys k ON k.root_order_id = s.root_order_id AND k.trip_id = s.trip_id WHERE s.trip_id = p.trip_id) AS outcome_at,
       (SELECT MIN(o.business_date) FROM delivery_trip_orders s JOIN orders o ON o.order_id = s.root_order_id WHERE s.trip_id = p.trip_id) AS business_date,
       EXISTS (SELECT 1 FROM rider_track_chunks) AS kept
  FROM page p
 ORDER BY open DESC, dispatched_at DESC, trip_id DESC`;
const CHUNKS = 'SELECT trip_id, points_json FROM rider_track_chunks WHERE trip_id IN (SELECT value FROM json_each(?)) ORDER BY trip_id, from_ms';
const TRIP = 'SELECT trip_id, rider_staff_id, dispatched_at FROM delivery_trips WHERE trip_id = @trip_id AND dispatched_at >= @from';
// an order that was sent again keeps only its latest trip's outcome: here its state is null
const ORDERS = `
SELECT s.root_order_id AS order_id, k.state, k.came_back_reason, CASE k.state WHEN 'out' THEN NULL WHEN 'came_back' THEN k.came_back_at ELSE k.delivered_at END AS at, o.token, o.business_date, o.placed_at
  FROM delivery_trip_orders s
  JOIN orders o ON o.order_id = s.root_order_id
  LEFT JOIN delivery_keys k ON k.root_order_id = s.root_order_id AND k.trip_id = s.trip_id
 WHERE s.trip_id = ?
 ORDER BY s.rowid`;

interface TripRow {
  trip_id: string;
  rider_staff_id: string;
  dispatched_at: number;
}
interface ListRow extends TripRow {
  open: 0 | 1;
  orders: number;
  outcome_at: number | null;
  business_date: string | null;
  kept: 0 | 1;
}
interface OrderRow {
  order_id: string;
  state: string | null;
  came_back_reason: string | null;
  at: number | null;
  token: number | null;
  business_date: string;
  placed_at: number;
}
type Rider = { staff_id: string; name: string };

export interface RiderTrips {
  /** the open business day's date, null when no day is open */
  today: string | null;
  /** a trail is still kept: Manager tools shows Rider trips also after tracking was switched off */
  kept: boolean;
  trips: Array<{
    trip_id: string;
    rider: Rider;
    business_date: string | null;
    dispatched_at: number;
    orders: number;
    /** an order of it is still out */
    open: boolean;
    /** false = no position at all: distance and stops say nothing */
    tracked: boolean;
    /** the reason that lasted longest */
    gap: TrailGapReason | null;
    back_at: number | null;
    last_outcome_at: number | null;
    distance_m: number;
    stops: number;
    without_location_ms: number;
  }>;
}

export interface RiderTrail extends Trail {
  trip: { trip_id: string; rider: Rider; dispatched_at: number; back_at: number | null };
  restaurant: LatLng | null;
  /** `point`: where he tapped the outcome; null when the phone had no position there */
  orders: Array<{ order_id: string; token_label: string; state: string | null; came_back_reason: string | null; at: number | null; point: LatLng | null }>;
}

/** The moment he was at the restaurant again: the first point of the trail's end there, after he had left it. */
export function backAt(points: readonly TrailPoint[], restaurant: LatLng | null): number | null {
  if (restaurant === null) return null;
  const line = [...points].sort((a, b) => a.t - b.t);
  const lastAway = line.findLastIndex((p) => distanceMeters(p, restaurant) > AT_RESTAURANT_M);
  return lastAway === -1 ? null : (line[lastAway + 1]?.t ?? null);
}

/** GH-1 (QA R-46): the time a position is expected: from leaving until he is back; else until now, or its last outcome. */
function span(dispatched_at: number, back_at: number | null, open: boolean, last_outcome_at: number | null, now: number): { from: number; to: number } {
  const end = back_at ?? (open ? now : (last_outcome_at ?? dispatched_at));
  return { from: dispatched_at, to: Math.min(end, dispatched_at + RECORD_MAX_MS) };
}

function longest(gaps: readonly TrailGap[]): TrailGapReason | null {
  return gaps.reduce<TrailGap | null>((l, g) => (l === null || g.to - g.from > l.to - l.from ? g : l), null)?.reason ?? null;
}

const riderOf = (ctx: QueryCtx, staff_id: string): Rider => ({ staff_id, name: ctx.directory.get(staff_id)?.display_name ?? staff_id });

const encode = (t: ListRow): string => Buffer.from(JSON.stringify([t.open, t.dispatched_at, t.trip_id])).toString('base64url');
function decode(cursor: string): [open: number, at: number, id: string] {
  try {
    return z.tuple([z.number().int(), z.number().int(), z.string()]).parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()));
  } catch {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'bad cursor' }] });
  }
}

export function riderTrips(ctx: QueryCtx, cursor: string | null): { data: RiderTrips; meta: { next_cursor: string | null } } {
  const [open, at, id] = cursor === null ? [2, 0, ''] : decode(cursor);
  const rows = ctx.db.prepare(TRIPS).all({ from: ctx.now - TRAIL_KEEP_MS, open, at, id }) as ListRow[]; // 1
  const page = rows.slice(0, RIDER_TRIPS_PAGE);
  const chunks = new Map<string, string[]>();
  for (const c of ctx.db.prepare(CHUNKS).all(JSON.stringify(page.map((t) => t.trip_id))) as Array<{ trip_id: string; points_json: string }>) chunks.set(c.trip_id, [...(chunks.get(c.trip_id) ?? []), c.points_json]); // 1
  const restaurant = restaurantPoint(ctx.branchConfig);
  return {
    data: {
      today: ctx.state.business_day?.business_date ?? null,
      kept: rows[0]?.kept === 1,
      trips: page.map((t) => {
        const { points, gaps } = joined(chunks.get(t.trip_id) ?? []);
        const back_at = backAt(points, restaurant);
        const trail = trailOf(points, gaps, [], restaurant, span(t.dispatched_at, back_at, t.open === 1, t.outcome_at, ctx.now));
        return {
          trip_id: t.trip_id,
          rider: riderOf(ctx, t.rider_staff_id),
          business_date: t.business_date,
          dispatched_at: t.dispatched_at,
          orders: t.orders,
          open: t.open === 1,
          tracked: points.length > 0,
          gap: longest(trail.gaps),
          back_at,
          last_outcome_at: t.outcome_at,
          distance_m: Math.round(trail.distance_m),
          stops: trail.stops.length,
          without_location_ms: trail.gaps.reduce((sum, g) => sum + g.to - g.from, 0),
        };
      }),
    },
    meta: { next_cursor: rows.length > page.length ? encode(page.at(-1)!) : null },
  };
}

export function riderTrail(ctx: QueryCtx, trip_id: string): RiderTrail {
  const trip = ctx.db.prepare(TRIP).get({ trip_id, from: ctx.now - TRAIL_KEEP_MS }) as TripRow | undefined; // 1
  if (trip === undefined) throw new DomainError('TRIP_NOT_FOUND', { trip_id });
  const orders = ctx.db.prepare(ORDERS).all(trip_id) as OrderRow[]; // 1
  const { points, gaps } = joined((ctx.db.prepare(CHUNKS).all(JSON.stringify([trip_id])) as Array<{ points_json: string }>).map((c) => c.points_json)); // 1
  const restaurant = restaurantPoint(ctx.branchConfig);
  const labelOf = (o: OrderRow) => { // ⚠️ 12 v1.8.1 SD-1, 12r v0.12: one carried over a close keeps its date, also onto the same date, as on the counter
    const date = tokenDate(ctx.state, { business_date: o.business_date, root_placed_at: o.placed_at });
    return `D${o.token ?? 0}${date === null ? '' : ` ${date}`}`;
  };
  const back_at = backAt(points, restaurant);
  const outcomes = orders.flatMap((o) => (o.at === null ? [] : [o.at]));
  const when = span(trip.dispatched_at, back_at, orders.some((o) => o.state === 'out'), outcomes.length === 0 ? null : Math.max(...outcomes), ctx.now);
  return {
    trip: { trip_id, rider: riderOf(ctx, trip.rider_staff_id), dispatched_at: trip.dispatched_at, back_at },
    restaurant,
    orders: orders.map((o) => ({ order_id: o.order_id, token_label: labelOf(o), state: o.state, came_back_reason: o.came_back_reason, at: o.at, point: o.at === null ? null : tappedAt(points, o.at) })),
    ...trailOf(points, gaps, orders.flatMap((o) => (o.at === null ? [] : [{ order_id: o.order_id, t: o.at }])), restaurant, when),
  };
}

export function registerRiderTrailQueries(app: FastifyInstance): void {
  const registry = queryRegistry(app);
  registry.register(
    defineQuery({
      resource: 'rider-trips',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({ cursor: z.string().min(1).max(200).optional() }).strict(),
      handle(ctx, q) {
        requireTrail(ctx);
        return riderTrips(ctx, q.cursor ?? null);
      },
    }),
  );
  registry.register(
    defineQuery({
      resource: 'rider-trail',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({ trip_id: z.string().min(1).max(64) }).strict(),
      handle(ctx, q) {
        requireTrail(ctx);
        return { data: riderTrail(ctx, q.trip_id) };
      },
    }),
  );
}
