import { trailOf, type LatLng, type TrailGapReason, type TrailPoint } from '@pos/domain';
import type Database from 'better-sqlite3';
import { readBody, type TrackBody } from './store.js';

// 12r v0.10 §5.2, §6.10: the points of each open trip, in memory, so `rider-live` reads no trail. After a restart they are
// read once from the stored chunks of the trips that are still open.

const FORGET_MS = 24 * 3_600_000; // far past GT-1's 4 h

export interface LivePosition {
  last: TrailPoint | null;
  /** why nothing newer came, when the phone told: a gap that ended after the last point */
  gap: TrailGapReason | null;
  /** 12-Q69: where he stood for 3 min or more, the latest; `still` = he had not left it at his last point. Not the restaurant. */
  stop: { from: number; to: number; still: boolean } | null;
  points: TrailPoint[];
}

const OPEN_CHUNKS = `
SELECT c.chunk_id, c.trip_id, c.points_json FROM rider_track_chunks c
 WHERE c.trip_id IN (SELECT trip_id FROM delivery_keys WHERE state = 'out' AND state NOT IN ('settled', 'cancelled'))`;

export class RiderPositions {
  /** trip → chunk → its points: a chunk that is sent again counts once */
  private readonly trips = new Map<string, Map<string, TrackBody>>();

  constructor(db: Database.Database) {
    for (const c of db.prepare(OPEN_CHUNKS).all() as Array<{ chunk_id: string; trip_id: string; points_json: string }>) this.note(c.trip_id, c.chunk_id, readBody(c.points_json));
  }

  /** True when the trip's last position, or its reason, is newer than before; a backlog moves nobody. */
  note(trip_id: string, chunk_id: string, track: TrackBody): boolean {
    let chunks = this.trips.get(trip_id);
    if (chunks === undefined) this.trips.set(trip_id, (chunks = new Map()));
    if (chunks.has(chunk_id)) return false;
    const before = newest([...chunks.values()]);
    chunks.set(chunk_id, track);
    return newest([track]) > before;
  }

  of(trip_id: string, restaurant: LatLng | null = null): LivePosition | undefined {
    const chunks = this.trips.get(trip_id);
    if (chunks === undefined) return undefined;
    const points = [...chunks.values()].flatMap((c) => c.points);
    const gaps = [...chunks.values()].flatMap((c) => c.gaps);
    const last = points.reduce<TrailPoint | null>((l, p) => (l === null || p.t > l.t ? p : l), null);
    const gap = gaps.reduce<(typeof gaps)[number] | null>((l, g) => (l === null || g.to > l.to ? g : l), null);
    const stop = trailOf(points, gaps, [], restaurant).stops.filter((s) => s.name?.kind !== 'restaurant').at(-1);
    return {
      last,
      gap: gap !== null && (last === null || gap.to > last.t) ? gap.reason : null,
      stop: stop === undefined ? null : { from: stop.from, to: stop.to, still: stop.to === last?.t },
      points,
    };
  }

  forgetOld(now: number): void {
    for (const [trip_id, chunks] of this.trips) if (newest([...chunks.values()]) < now - FORGET_MS) this.trips.delete(trip_id);
  }
}

const newest = (tracks: readonly TrackBody[]): number => tracks.reduce((t, c) => Math.max(t, ...c.points.map((p) => p.t), ...c.gaps.map((g) => g.to)), 0);
