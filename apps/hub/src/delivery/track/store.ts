import type { LatLng, TrailGap, TrailPoint } from '@pos/domain';
import type { BranchConfig } from '@pos/events';

// 12r v0.10 §3.10: what is kept of a trail, and the branch's two settings of it.

/** GH-5: trails, and the list of trips, reach back 30 days. */
export const TRAIL_KEEP_MS = 30 * 86_400_000;

export interface TrackBody {
  points: TrailPoint[];
  gaps: TrailGap[];
}

export const readBody = (points_json: string): TrackBody => JSON.parse(points_json) as TrackBody;

/** All chunks of a trip as one. */
export function joined(rows: readonly string[]): TrackBody {
  const bodies = rows.map(readBody);
  return { points: bodies.flatMap((b) => b.points), gaps: bodies.flatMap((b) => b.gaps) };
}

const TAP_NEAR_MS = 2 * 60_000;

/** GH-2: where he tapped an outcome; null when the phone had no position there. */
export function tappedAt(points: readonly TrailPoint[], at: number): LatLng | null {
  const near = points.filter((p) => p.tap !== undefined && Math.abs(p.t - at) <= TAP_NEAR_MS).sort((a, b) => Math.abs(a.t - at) - Math.abs(b.t - at))[0];
  return near === undefined ? null : { lat: near.lat, lng: near.lng };
}

/** GT-8; absent = off. */
export const trackingOn = (config: BranchConfig | null): boolean => config?.delivery?.rider_tracking_enabled === true;

/** MP-3: the restaurant's own point. */
export function restaurantPoint(config: BranchConfig | null): LatLng | null {
  const { branch_lat, branch_lng } = config?.delivery ?? {};
  return branch_lat == null || branch_lng == null ? null : { lat: branch_lat, lng: branch_lng };
}
