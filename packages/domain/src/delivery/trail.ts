// ⚠️ 12r v0.9 §3.10 GH-1 – GH-4: a trip's trail, computed when it is read, pure (browser-safe; no node imports).
// Information for a manager: no money rule uses it (GH-4).

export interface LatLng { lat: number; lng: number }

/** GT-3: one position. `t` = hub time in ms, `acc` in metres, `tap` = the command_id of a tap made here. */
export interface TrailPoint extends LatLng { t: number; acc: number; spd?: number; mock?: boolean; tap?: string }

/** GT-4 */
export type TrailGapReason = 'location_off' | 'battery_saver' | 'app_closed' | 'no_gps';
export interface TrailGap { from: number; to: number; reason: TrailGapReason }

/** An outcome the rider tapped: it names the stop it was made in. */
export interface TrailTap { order_id: string; t: number }

export interface TrailStop extends LatLng {
  from: number;
  to: number;
  /** GH-3: null = "Stopped 18 min" and no more */
  name: { kind: 'orders'; order_ids: string[] } | { kind: 'restaurant' } | null;
}

export interface Trail {
  /** each one is drawn as a line; nothing is drawn between two of them */
  segments: TrailPoint[][];
  gaps: TrailGap[];
  stops: TrailStop[];
  distance_m: number;
  mock_count: number;
}

const LINE_MAX_MS = 2 * 60_000; // GT-4
const STOP_MIN_MS = 3 * 60_000; // GH-3
const STOP_RADIUS_M = 50; // GH-3
const OUTLIER_BACK_MS = 30_000; // a GPS jump in a stairwell
const RESTAURANT_RADIUS_M = 150; // GH-3
const DISTANCE_MAX_ACC_M = 100;
const MAX_SPEED_MPS = 150 / 3.6; // GH-1: faster is a wrong fix
const EARTH_RADIUS_M = 6_371_008.8;

/** Haversine. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * `points` and `gaps` of one trip, from any number of chunks, in any order, repeats allowed. `trip` (GH-1, QA R-46): from
 * leaving until he is back (or now); a silence before the first and after the last position counts as without location too.
 */
export function trailOf(points: readonly TrailPoint[], gaps: readonly TrailGap[], taps: readonly TrailTap[], restaurant: LatLng | null, trip: { from: number; to: number } | null = null): Trail {
  const all = inOrder(points);
  const line = withoutJumps(all);
  const reported = silences(gaps);
  const { segments, gaps: between } = cut(line, reported);
  return {
    segments,
    gaps: [...outside(line, reported), ...between, ...silentEnds(line, reported, trip)].sort((a, b) => a.from - b.from || a.to - b.to),
    stops: segments.flatMap(stopsOf).map((s) => ({ ...s, name: nameOf(s, taps, restaurant) })),
    distance_m: segments.reduce((sum, s) => sum + lengthOf(s), 0),
    mock_count: all.filter((p) => p.mock === true).length,
  };
}

/** By time; the same place at the same time is one point (the one with the tap, if any). */
function inOrder(points: readonly TrailPoint[]): TrailPoint[] {
  const sorted = [...points].sort((a, b) => a.t - b.t || a.lat - b.lat || a.lng - b.lng || Number(b.tap !== undefined) - Number(a.tap !== undefined));
  return sorted.filter((p, k) => {
    const before = sorted[k - 1];
    return before === undefined || before.t !== p.t || before.lat !== p.lat || before.lng !== p.lng;
  });
}

/** GH-1: could he have ridden from a to b? The accuracy of both is given to him: standing still, two fixes a second apart differ too. */
function canRide(a: TrailPoint, b: TrailPoint): boolean {
  const slack = Math.min(a.acc, DISTANCE_MAX_ACC_M) + Math.min(b.acc, DISTANCE_MAX_ACC_M);
  return distanceMeters(a, b) - slack <= (Math.abs(b.t - a.t) / 1000) * MAX_SPEED_MPS;
}

/**
 * GH-1 (QA R-61): a step faster than 150 km/h leads to or from a wrong fix. The line falls into runs at such steps; the runs
 * that fit one another and hold the most positions stay, so one wrong first position does not take the whole road away.
 */
function withoutJumps(line: TrailPoint[]): TrailPoint[] {
  const runs: TrailPoint[][] = [];
  for (const p of line) {
    const run = runs.at(-1);
    if (run !== undefined && canRide(run.at(-1)!, p)) run.push(p);
    else runs.push([p]);
  }
  if (runs.length < 2) return line;
  const best: { count: number; before: number }[] = [];
  runs.forEach((run, k) => {
    let mine = { count: run.length, before: -1 };
    for (let j = 0; j < k; j += 1) if (best[j]!.count + run.length > mine.count && canRide(runs[j]!.at(-1)!, run[0]!)) mine = { count: best[j]!.count + run.length, before: j };
    best.push(mine);
  });
  const kept: TrailPoint[][] = [];
  for (let k = best.reduce((top, b, i) => (b.count >= best[top]!.count ? i : top), 0); k !== -1; k = best[k]!.before) kept.unshift(runs[k]!);
  return kept.flat();
}

/**
 * GT-4 (QA R-83): the phone reports a silence while it lasts, each time from its start, and once more when it is over. What
 * overlaps is one silence, and the report that reaches furthest knows its reason best.
 */
function silences(gaps: readonly TrailGap[]): TrailGap[] {
  const out: TrailGap[] = [];
  for (const g of [...gaps].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = out.at(-1);
    if (last === undefined || g.from >= last.to) out.push({ ...g });
    else if (g.to >= last.to) Object.assign(last, { to: g.to, reason: g.reason });
  }
  return out;
}

/** GH-1 (QA R-46): what no reported gap explains between leaving and the first position, and between the last one and the end. */
function silentEnds(line: readonly TrailPoint[], reported: readonly TrailGap[], trip: { from: number; to: number } | null): TrailGap[] {
  const first = line[0];
  const last = line.at(-1);
  if (trip === null || first === undefined || last === undefined) return []; // no position at all is told by itself
  return [
    { from: trip.from, to: first.t },
    { from: last.t, to: trip.to },
  ].flatMap(({ from, to }) => {
    const out: TrailGap[] = [];
    let at = from;
    for (const g of [...reported, { from: to, to }]) {
      const until = Math.min(g.from, to);
      if (until - at > LINE_MAX_MS) out.push({ from: at, to: until, reason: 'no_gps' });
      at = Math.max(at, g.to);
    }
    return out;
  });
}

/** GT-4: no line over more than 2 min, nor over a gap the phone reported. */
function cut(line: readonly TrailPoint[], reported: readonly TrailGap[]): { segments: TrailPoint[][]; gaps: TrailGap[] } {
  const segments: TrailPoint[][] = [];
  const gaps: TrailGap[] = [];
  let before: TrailPoint | undefined;
  for (const p of line) {
    const reason = before === undefined ? null : reasonBetween(before.t, p.t, reported);
    if (before === undefined || reason !== null) segments.push([p]);
    else segments.at(-1)!.push(p);
    if (before !== undefined && reason !== null) gaps.push({ from: before.t, to: p.t, reason });
    before = p;
  }
  return { segments, gaps };
}

/** null = one line. Of several reported reasons the one that lasted longest. */
function reasonBetween(from: number, to: number, reported: readonly TrailGap[]): TrailGapReason | null {
  let reason: TrailGapReason | null = null;
  let longest = -1;
  for (const g of reported) {
    if (g.from >= to || g.to <= from) continue;
    const lasted = Math.min(g.to, to) - Math.max(g.from, from);
    if (lasted > longest) [reason, longest] = [g.reason, lasted];
  }
  return reason ?? (to - from > LINE_MAX_MS ? 'no_gps' : null);
}

/** Reported gaps before the first point and after the last (all of them when there is no point). */
function outside(line: readonly TrailPoint[], reported: readonly TrailGap[]): TrailGap[] {
  const first = line[0];
  const last = line.at(-1);
  if (first === undefined || last === undefined) return [...reported];
  return reported.flatMap((g) => [
    ...(g.from < first.t ? [{ ...g, to: Math.min(g.to, first.t) }] : []),
    ...(g.to > last.t ? [{ ...g, from: Math.max(g.from, last.t) }] : []),
  ]);
}

/** GH-3, inside one segment: a gap ends a stop. */
function stopsOf(segment: readonly TrailPoint[]): Omit<TrailStop, 'name'>[] {
  const stops: Omit<TrailStop, 'name'>[] = [];
  let anchor = segment[0]!;
  let last = anchor;
  const leave = () => {
    if (last.t - anchor.t >= STOP_MIN_MS) stops.push({ from: anchor.t, to: last.t, lat: anchor.lat, lng: anchor.lng });
  };
  const near = (p: TrailPoint) => distanceMeters(anchor, p) <= STOP_RADIUS_M;
  segment.forEach((p, k) => {
    if (near(p)) {
      last = p;
      return;
    }
    const next = segment[k + 1];
    if (next !== undefined && next.t - p.t <= OUTLIER_BACK_MS && near(next)) return; // one jump alone
    leave();
    anchor = last = p;
  });
  leave();
  return stops;
}

function nameOf(stop: Omit<TrailStop, 'name'>, taps: readonly TrailTap[], restaurant: LatLng | null): TrailStop['name'] {
  const here = taps.filter((x) => x.t >= stop.from && x.t <= stop.to).sort((a, b) => a.t - b.t);
  if (here.length > 0) return { kind: 'orders', order_ids: [...new Set(here.map((x) => x.order_id))] };
  return restaurant !== null && distanceMeters(stop, restaurant) <= RESTAURANT_RADIUS_M ? { kind: 'restaurant' } : null;
}

/** Points of poor accuracy are left out of the length, not of the line. */
function lengthOf(segment: readonly TrailPoint[]): number {
  const good = segment.filter((p) => p.acc <= DISTANCE_MAX_ACC_M);
  return good.reduce((sum, p, k) => (k === 0 ? 0 : sum + distanceMeters(good[k - 1]!, p)), 0);
}
