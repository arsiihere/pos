import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { deviceProfile } from '../../auth/device-profile.js';
import type { HubDeps } from '../../server.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { wsHubFor } from '../../ws/server.js';
import type { RiderPositions } from './live.js';
import { trackingOn, type TrackBody } from './store.js';

// 12r v0.10 §6.9 `POST /delivery/track` (R19): the points of a rider's trip, from his phone. The device token is enough: an
// ended session must not lose the trail. Never an event; no coordinate is logged or put into a frame (§7).

const SLACK_MS = 60_000; // the phone's clock against the hub's
const MAX_ACC_M = 2_000;
const MOVED_EVERY_MS = 5_000;
const LONGEST_MS = 4 * 3_600_000; // GT-1
const AFTER_LAST_MS = 3_600_000; // GT-1
const TRIP_MAX = 10_000; // points and gaps of one trip: more than 40 h at one every 15 s

const Id = z.string().min(1).max(64);
const Time = z.number().int();
const Point = z.object({ t: Time, lat: z.number(), lng: z.number(), acc: z.number().nonnegative(), spd: z.number().optional(), mock: z.boolean().optional(), tap: Id.optional() }).strict();
const Gap = z.object({ from: Time, to: Time, reason: z.enum(['location_off', 'battery_saver', 'app_closed', 'no_gps']) }).strict();
const Chunk = z.object({ chunk_id: Id, trip_id: Id, staff_id: Id, points: z.array(Point).max(100), gaps: z.array(Gap).max(100) }).strict();
const Body = z.object({ chunks: z.array(Chunk).min(1).max(5) }).strict();

// each trip of the call, how much of it is kept, and which chunks of this call are kept already
// `signed_in`: he has had a session on this phone; `done_at`: his last outcome, once every order of the trip has one
const TRIPS = `
SELECT t.trip_id, t.rider_staff_id, t.dispatched_at,
       (SELECT COALESCE(SUM(json_array_length(c.points_json, '$.points') + json_array_length(c.points_json, '$.gaps')), 0) FROM rider_track_chunks c WHERE c.trip_id = t.trip_id) AS size,
       (SELECT json_group_array(c.chunk_id) FROM rider_track_chunks c WHERE c.trip_id = t.trip_id AND c.chunk_id IN (SELECT value ->> 'chunk_id' FROM json_each(@chunks))) AS known,
       EXISTS (SELECT 1 FROM staff_sessions s WHERE s.staff_id = t.rider_staff_id AND s.device_id = @device_id) AS signed_in,
       (SELECT CASE WHEN COUNT(*) = COUNT(CASE WHEN k.state <> 'out' THEN 1 END) THEN NULLIF(MAX(MAX(COALESCE(k.delivered_at, 0), COALESCE(k.came_back_at, 0))), 0) END
          FROM delivery_trip_orders o LEFT JOIN delivery_keys k ON k.root_order_id = o.root_order_id AND k.trip_id = o.trip_id
         WHERE o.trip_id = t.trip_id) AS done_at
  FROM delivery_trips t WHERE t.trip_id IN (SELECT value ->> 'trip_id' FROM json_each(@chunks))`;
const INSERT = `
INSERT OR IGNORE INTO rider_track_chunks (chunk_id, trip_id, rider_staff_id, from_ms, to_ms, points_json, received_at)
SELECT value ->> 'chunk_id', value ->> 'trip_id', value ->> 'staff_id', value ->> 'from_ms', value ->> 'to_ms', value ->> 'points_json', @now
  FROM json_each(@rows)`;

export function registerRiderTrack(app: FastifyInstance, deps: Pick<HubDeps, 'readDb' | 'writer' | 'clock'>, positions: RiderPositions): void {
  let movedAt = -Infinity;
  /** Contentless, to the devices that show the Delivery screen; they read `rider-live` again (and every 15 s anyway). */
  function moved(now: number): void {
    if (now - movedAt < MOVED_EVERY_MS) return;
    movedAt = now;
    const ws = wsHubFor(app);
    const sessions = ws
      .connectedSessions()
      .filter((c) => c.kind === 'staff' && deviceProfile(c.deviceId)?.screens.includes('delivery') === true)
      .map((c) => c.sessionId);
    if (sessions.length > 0) ws.sendToSessions(sessions, { type: 'rider_moved' });
  }

  app.withTypeProvider<ZodTypeProvider>().post('/delivery/track', { config: { group: 'device' }, schema: { body: Body } }, async (request) => {
    const device_type = request.device?.device_type;
    if (device_type !== 'rider') throw new DomainError('DEVICE_TYPE_NOT_ALLOWED', { device_type: device_type ?? null, allowed: ['rider'] });
    if (!trackingOn(branchConfig())) throw new DomainError('RIDER_TRACKING_OFF');
    const now = deps.clock.branchNow();
    const { chunks } = request.body;
    const rows = deps.readDb.prepare(TRIPS)
      .all({ device_id: request.device!.device_id, chunks: JSON.stringify(chunks.map(({ chunk_id, trip_id }) => ({ chunk_id, trip_id }))) }) as Array<{ trip_id: string; rider_staff_id: string; dispatched_at: number; size: number; known: string; signed_in: 0 | 1; done_at: number | null }>; // 1
    const trips = new Map(rows.map((t) => [t.trip_id, t]));
    const known = new Set(rows.flatMap((t) => JSON.parse(t.known) as string[]));
    const kept: Array<{ row: object; chunk_id: string; trip_id: string; track: TrackBody }> = [];
    const answer = chunks.map((c) => {
      const trip = trips.get(c.trip_id);
      if (trip === undefined || trip.rider_staff_id !== c.staff_id || trip.signed_in === 0) return { chunk_id: c.chunk_id, result: 'not_your_trip' as const };
      const end = Math.min(now, trip.dispatched_at + LONGEST_MS, trip.done_at === null ? Infinity : trip.done_at + AFTER_LAST_MS); // GT-1
      const [first, last] = [trip.dispatched_at - SLACK_MS, end + SLACK_MS];
      const points = c.points.filter((p) => p.t >= first && p.t <= last && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && p.acc <= MAX_ACC_M);
      const gaps = c.gaps.filter((g) => g.from <= g.to && g.to >= first && g.from <= last).map((g) => ({ ...g, to: Math.min(g.to, last) }));
      if ((points.length > 0 || gaps.length > 0) && !known.has(c.chunk_id)) {
        const size = trip.size + points.length + gaps.length;
        // no phone fills the table, nor makes the map slow for everybody (docs/reviews/12r_relay_attack.md F-3)
        if (size > TRIP_MAX) return { chunk_id: c.chunk_id, result: 'trip_full' as const };
        trip.size = size;
        known.add(c.chunk_id);
        const times = [...points.map((p) => p.t), ...gaps.flatMap((g) => [g.from, g.to])];
        const track = { points, gaps };
        kept.push({ chunk_id: c.chunk_id, trip_id: c.trip_id, track, row: { chunk_id: c.chunk_id, trip_id: c.trip_id, staff_id: c.staff_id, from_ms: Math.min(...times), to_ms: Math.max(...times), points_json: JSON.stringify(track) } });
      }
      return { chunk_id: c.chunk_id, result: 'stored' as const };
    });
    if (kept.length > 0) {
      const added = JSON.stringify(kept.map((k) => k.row));
      deps.writer.run((tx) => tx.db.prepare(INSERT).run({ rows: added, now })); // 1
      positions.forgetOld(now);
      if (kept.map((k) => positions.note(k.trip_id, k.chunk_id, k.track)).includes(true)) moved(now);
    }
    return { data: { chunks: answer } };
  });
}
