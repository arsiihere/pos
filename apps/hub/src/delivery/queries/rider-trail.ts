// 12r v0.10 §6.11 (GH-1 – GH-5, R22): Manager tools → Rider trips. `rider-trips` = the trips of the last 30 days, newest first, 50 a
// page (2 statements); `rider-trail` = one trip on the map (3). `close-shift-for-others`. Computed when read, by `trailOf`
// (@pos/domain). Information for a manager: no money rule uses it. No phone, address or money.
import { distanceMeters, DomainError, trailOf, type LatLng, type Trail, type TrailPoint } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { joined, restaurantPoint, TRAIL_KEEP_MS } from '../track/store.js';

export const RIDER_TRIPS_PAGE = 50;
const AT_RESTAURANT_M = 150; // GH-3
const TAP_NEAR_MS = 2 * 60_000;

const TRIPS = `
SELECT t.trip_id, t.rider_staff_id, t.dispatched_at,
       (SELECT COUNT(*) FROM delivery_trip_orders s WHERE s.trip_id = t.trip_id) AS orders,
       (SELECT MIN(o.business_date) FROM delivery_trip_orders s JOIN orders o ON o.order_id = s.root_order_id WHERE s.trip_id = t.trip_id) AS business_date
  FROM delivery_trips t
 WHERE t.dispatched_at >= @from AND (t.dispatched_at, t.trip_id) < (@at, @id)
 ORDER BY t.dispatched_at DESC, t.trip_id DESC
 LIMIT ${RIDER_TRIPS_PAGE + 1}`;
const CHUNKS = 'SELECT trip_id, points_json FROM rider_track_chunks WHERE trip_id IN (SELECT value FROM json_each(?)) ORDER BY trip_id, from_ms';
const TRIP = 'SELECT trip_id, rider_staff_id, dispatched_at FROM delivery_trips WHERE trip_id = @trip_id AND dispatched_at >= @from';
// an order that was sent again keeps only its latest trip's outcome: here its state is null
const ORDERS = `
SELECT s.root_order_id AS order_id, k.state, CASE k.state WHEN 'out' THEN NULL WHEN 'came_back' THEN k.came_back_at ELSE k.delivered_at END AS at, o.token, o.business_date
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
interface OrderRow {
  order_id: string;
  state: string | null;
  at: number | null;
  token: number | null;
  business_date: string;
}
type Rider = { staff_id: string; name: string };

export interface RiderTrips {
  trips: Array<{
    trip_id: string;
    rider: Rider;
    business_date: string | null;
    dispatched_at: number;
    orders: number;
    /** false = no position at all: the rest says nothing */
    tracked: boolean;
    back_at: number | null;
    distance_m: number;
    stops: number;
    without_location_ms: number;
  }>;
}

export interface RiderTrail extends Trail {
  trip: { trip_id: string; rider: Rider; dispatched_at: number; back_at: number | null };
  restaurant: LatLng | null;
  /** `point`: where he tapped the outcome; null when the phone had no position there */
  orders: Array<{ order_id: string; token_label: string; state: string | null; at: number | null; point: LatLng | null }>;
}

/** The moment he was at the restaurant again: the first point of the trail's end there, after he had left it. */
export function backAt(points: readonly TrailPoint[], restaurant: LatLng | null): number | null {
  if (restaurant === null) return null;
  const line = [...points].sort((a, b) => a.t - b.t);
  const lastAway = line.findLastIndex((p) => distanceMeters(p, restaurant) > AT_RESTAURANT_M);
  return lastAway === -1 ? null : (line[lastAway + 1]?.t ?? null);
}

function requireManager(ctx: QueryCtx): void {
  const staff = ctx.session?.staff_id ?? null;
  if (staff === null || ctx.directory.resolve(staff, 'close-shift-for-others').grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others' });
}

const riderOf = (ctx: QueryCtx, staff_id: string): Rider => ({ staff_id, name: ctx.directory.get(staff_id)?.display_name ?? staff_id });

const encode = (t: TripRow): string => Buffer.from(JSON.stringify([t.dispatched_at, t.trip_id])).toString('base64url');
function decode(cursor: string): [at: number, id: string] {
  try {
    return z.tuple([z.number().int(), z.string()]).parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()));
  } catch {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'bad cursor' }] });
  }
}

export function riderTrips(ctx: QueryCtx, cursor: string | null): { data: RiderTrips; meta: { next_cursor: string | null } } {
  const [at, id] = cursor === null ? [Number.MAX_SAFE_INTEGER, ''] : decode(cursor);
  const rows = ctx.db.prepare(TRIPS).all({ from: ctx.now - TRAIL_KEEP_MS, at, id }) as Array<TripRow & { orders: number; business_date: string | null }>; // 1
  const page = rows.slice(0, RIDER_TRIPS_PAGE);
  const chunks = new Map<string, string[]>();
  for (const c of ctx.db.prepare(CHUNKS).all(JSON.stringify(page.map((t) => t.trip_id))) as Array<{ trip_id: string; points_json: string }>) chunks.set(c.trip_id, [...(chunks.get(c.trip_id) ?? []), c.points_json]); // 1
  const restaurant = restaurantPoint(ctx.branchConfig);
  return {
    data: {
      trips: page.map((t) => {
        const { points, gaps } = joined(chunks.get(t.trip_id) ?? []);
        const trail = trailOf(points, gaps, [], restaurant);
        return {
          trip_id: t.trip_id,
          rider: riderOf(ctx, t.rider_staff_id),
          business_date: t.business_date,
          dispatched_at: t.dispatched_at,
          orders: t.orders,
          tracked: points.length > 0,
          back_at: backAt(points, restaurant),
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
  const today = ctx.state.business_day?.business_date ?? null;
  const taps = points.filter((p) => p.tap !== undefined);
  const tappedAt = (at: number): LatLng | null => {
    const near = taps.filter((p) => Math.abs(p.t - at) <= TAP_NEAR_MS).sort((a, b) => Math.abs(a.t - at) - Math.abs(b.t - at))[0];
    return near === undefined ? null : { lat: near.lat, lng: near.lng };
  };
  return {
    trip: { trip_id, rider: riderOf(ctx, trip.rider_staff_id), dispatched_at: trip.dispatched_at, back_at: backAt(points, restaurant) },
    restaurant,
    orders: orders.map((o) => ({ order_id: o.order_id, token_label: `D${o.token ?? 0}${o.business_date === today ? '' : ` ${o.business_date}`}`, state: o.state, at: o.at, point: o.at === null ? null : tappedAt(o.at) })),
    ...trailOf(points, gaps, orders.flatMap((o) => (o.at === null ? [] : [{ order_id: o.order_id, t: o.at }])), restaurant),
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
        requireManager(ctx);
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
        requireManager(ctx);
        return { data: riderTrail(ctx, q.trip_id) };
      },
    }),
  );
}
