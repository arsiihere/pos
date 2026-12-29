import type { TrailGap, TrailPoint } from '@pos/domain';
import type Database from 'better-sqlite3';
import { readBody, type TrackBody } from './store.js';

// 12r v0.10 §5.2, §6.10: the last known position of each open trip, in memory. After a restart it is read once from the
// stored chunks of the trips that are still open.

const FORGET_MS = 24 * 3_600_000; // far past GT-1's 4 h

export interface LivePosition {
  point: TrailPoint | null;
  /** the newest gap the phone told of; it explains a silence only while it is newer than the point */
  gap: TrailGap | null;
}

const OPEN_CHUNKS = `
SELECT c.trip_id, c.points_json FROM rider_track_chunks c
 WHERE c.trip_id IN (SELECT trip_id FROM delivery_keys WHERE state = 'out' AND state NOT IN ('settled', 'cancelled'))`;

export class RiderPositions {
  private readonly live = new Map<string, LivePosition>();

  constructor(db: Database.Database) {
    for (const row of db.prepare(OPEN_CHUNKS).all() as Array<{ trip_id: string; points_json: string }>) this.note(row.trip_id, readBody(row.points_json));
  }

  /** True when the trip's last position, or its reason, is newer than before; a backlog changes nothing. */
  note(trip_id: string, { points, gaps }: TrackBody): boolean {
    const before = this.live.get(trip_id) ?? { point: null, gap: null };
    const point = points.reduce((last, p) => (last === null || p.t > last.t ? p : last), before.point);
    const gap = gaps.reduce((last, g) => (last === null || g.to > last.to ? g : last), before.gap);
    if (point === before.point && gap === before.gap) return false;
    this.live.set(trip_id, { point, gap });
    return true;
  }

  of(trip_id: string): LivePosition | undefined {
    return this.live.get(trip_id);
  }

  forgetOld(now: number): void {
    for (const [trip_id, { point, gap }] of this.live) if (Math.max(point?.t ?? 0, gap?.to ?? 0) < now - FORGET_MS) this.live.delete(trip_id);
  }
}
