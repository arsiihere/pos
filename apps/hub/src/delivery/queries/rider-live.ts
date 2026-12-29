// 12r v0.10 §6.10 `rider-live` (GL-1 – GL-3, R22): where the riders are now. `take-order` or `dispatch-delivery` on a device that
// shows the Delivery screen. The open trips (a key of theirs OUT) with their stops in dispatch order: 1 statement; positions
// from memory (track/live.ts). No phone, address or money.
import { DomainError, type LatLng, type TrailGapReason } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { showsScreen } from '../../alerts/targets.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import type { RiderPositions } from '../track/live.js';
import { restaurantPoint } from '../track/store.js';

const OPEN_TRIPS = `
SELECT t.trip_id, t.rider_staff_id, t.dispatched_at, k.root_order_id, k.state,
       CASE k.state WHEN 'out' THEN NULL WHEN 'came_back' THEN k.came_back_at ELSE k.delivered_at END AS at,
       o.token, o.business_date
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
    stops: Array<{ order_id: string; token_label: string; state: string; at: number | null }>;
  }>;
}

export function riderLive(db: Database.Database, ctx: Pick<QueryCtx, 'state' | 'directory' | 'now' | 'branchConfig'>, positions: RiderPositions): RiderLive {
  const today = ctx.state.business_day?.business_date ?? null;
  const trips = new Map<string, RiderLive['trips'][number]>();
  for (const r of db.prepare(OPEN_TRIPS).all() as Row[]) {
    let trip = trips.get(r.trip_id);
    if (trip === undefined) {
      const { point = null, gap = null } = positions.of(r.trip_id) ?? {};
      trip = {
        trip_id: r.trip_id,
        rider: { staff_id: r.rider_staff_id, name: ctx.directory.get(r.rider_staff_id)?.display_name ?? r.rider_staff_id },
        dispatched_at: r.dispatched_at,
        point: point === null ? null : { lat: point.lat, lng: point.lng, acc: point.acc, at: point.t, mock: point.mock === true },
        gap: gap !== null && (point === null || gap.to > point.t) ? gap.reason : null,
        stops: [],
      };
      trips.set(r.trip_id, trip);
    }
    trip.stops.push({ order_id: r.root_order_id, token_label: `D${r.token ?? 0}${r.business_date === today ? '' : ` ${r.business_date}`}`, state: r.state, at: r.at });
  }
  return { now_ms: ctx.now, restaurant: restaurantPoint(ctx.branchConfig), trips: [...trips.values()] };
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
        const staff = ctx.session?.staff_id ?? null;
        const may = staff !== null && (['take-order', 'dispatch-delivery'] as const).some((p) => ctx.directory.resolve(staff, p).grant === 'allowed');
        if (!may || ctx.device === undefined || !showsScreen(ctx.device.device_id, 'delivery')) throw new DomainError('PERMISSION_DENIED', { permission: 'dispatch-delivery' });
        return { data: riderLive(ctx.db, ctx, positions) };
      },
    }),
  );
}
