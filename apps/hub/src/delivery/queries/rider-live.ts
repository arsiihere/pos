// 12r v0.10 §6.10 `rider-live` (GL-1 – GL-3, R22): where the riders are now. `take-order` or `dispatch-delivery` on a device that
// shows the Delivery screen. The open trips (a key of theirs OUT) with their stops in dispatch order: 1 statement; positions
// from memory (track/live.ts). No phone, address or money.
import { tokenDate } from '../../kds/token-date.js';
import type { LatLng, TrailGapReason } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { requireLive } from '../track/access.js';
import type { LivePosition, RiderPositions } from '../track/live.js';
import { restaurantPoint, tappedAt } from '../track/store.js';

const OPEN_TRIPS = `
SELECT t.trip_id, t.rider_staff_id, t.dispatched_at, k.root_order_id, k.state,
       CASE k.state WHEN 'out' THEN NULL WHEN 'came_back' THEN k.came_back_at ELSE k.delivered_at END AS at,
       o.token, o.business_date, o.placed_at
  FROM delivery_trips t
  JOIN delivery_trip_orders s ON s.trip_id = t.trip_id
  JOIN delivery_keys k ON k.root_order_id = s.root_order_id AND k.trip_id = t.trip_id
  JOIN orders o ON o.order_id = k.root_order_id
 WHERE t.trip_id IN (SELECT trip_id FROM delivery_keys WHERE state = 'out' AND state NOT IN ('settled', 'cancelled'))
 ORDER BY t.dispatched_at, t.trip_id, s.rowid`;

interface Row {
  trip_id: string;
  rider_staff_id: string;
  dispatched_at: number;
  root_order_id: string;
  state: string;
  at: number | null;
  token: number | null;
  business_date: string;
  placed_at: number;
}

export interface RiderLive {
  now_ms: number;
  restaurant: LatLng | null;
  trips: Array<{
    trip_id: string;
    rider: { staff_id: string; name: string };
    dispatched_at: number;
    /** the last point known, however old */
    point: (LatLng & { acc: number; at: number; mock: boolean }) | null;
    /** why nothing newer came, when the phone told */
    gap: TrailGapReason | null;
    /** 12-Q69: where he stood for 3 min or more, the latest; `still` = not left at his last point */
    stop: LivePosition['stop'];
    /** `point`: where he tapped the outcome; a stop that is not done has none */
    stops: Array<{ order_id: string; token_label: string; state: string; at: number | null; point: LatLng | null }>;
  }>;
}

export function riderLive(db: Database.Database, ctx: Pick<QueryCtx, 'state' | 'directory' | 'now' | 'branchConfig'>, positions: RiderPositions): RiderLive {
  const restaurant = restaurantPoint(ctx.branchConfig);
  const trips = new Map<string, RiderLive['trips'][number]>();
  const points = new Map<string, LivePosition['points']>();
  for (const r of db.prepare(OPEN_TRIPS).all() as Row[]) {
    let trip = trips.get(r.trip_id);
    if (trip === undefined) {
      const { last = null, gap = null, stop = null, points: his = [] } = positions.of(r.trip_id, restaurant) ?? {};
      points.set(r.trip_id, his);
      trip = {
        trip_id: r.trip_id,
        rider: { staff_id: r.rider_staff_id, name: ctx.directory.get(r.rider_staff_id)?.display_name ?? r.rider_staff_id },
        dispatched_at: r.dispatched_at,
        point: last === null ? null : { lat: last.lat, lng: last.lng, acc: last.acc, at: last.t, mock: last.mock === true },
        gap,
        stop,
        stops: [],
      };
      trips.set(r.trip_id, trip);
    }
    const date = tokenDate(ctx.state, { business_date: r.business_date, root_placed_at: r.placed_at }); // ⚠️ 12 v1.8.1 SD-1, 12r v0.12: one carried over a close keeps its date, also onto the same date, as on the counter
    trip.stops.push({ order_id: r.root_order_id, token_label: `D${r.token ?? 0}${date === null ? '' : ` ${date}`}`, state: r.state, at: r.at, point: r.at === null ? null : tappedAt(points.get(r.trip_id)!, r.at) });
  }
  return { now_ms: ctx.now, restaurant, trips: [...trips.values()] };
}

export function registerRiderLiveQuery(app: FastifyInstance, positions: RiderPositions): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'rider-live',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({}).strict(),
      handle(ctx) {
        requireLive(ctx);
        return { data: riderLive(ctx.db, ctx, positions) };
      },
    }),
  );
}
