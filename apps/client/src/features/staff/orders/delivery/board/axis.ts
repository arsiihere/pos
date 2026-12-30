// 12 v1.5 §8 Board, DR-2 (Q1 riders[].trip: dispatched_at, stops, back_by): the rider-lane time axis of the canvas
// (Board_1920_en, Board_1280_en, BoardRoad_800_en, Board_1920_ur). Client-only: every input is already in Q1.
// One window for all lanes (now − 65 … now + 45 min), quarter-hour ticks in branch-local time with the tick nearest now
// replaced by the now label, stops at their promise spread apart when closer than a gap (they stay one tap each), the
// home mark at back-by (or now once behind), never on top of the last stop.

const MIN = 60_000;
const BEFORE = 65 * MIN;
const AFTER = 45 * MIN;
const QUARTER = 15 * MIN;
/** a quarter tick this close to now gives way to the now label */
const NEAR_NOW = 7.5 * MIN;

import { carriedTag } from '../../../../../i18n/token-label';

export interface AxisWindow {
  start: number;
  end: number;
}

export type AxisDensity = 'wide' | 'compact';
/** the canvas's gaps in % of the track: kiosk 1920 wide, landscape tablet 1280 / portrait 800 compact */
const STOP_GAP: Record<AxisDensity, number> = { wide: 9.5, compact: 13 };
const HOME_GAP: Record<AxisDensity, number> = { wide: 8, compact: 11.5 };
/**
 * A stop's width in px with a little air (staff-12-delivery.css: `.dl-stop` min-width 58 px wide, 50 px on `dl--l`, plus
 * padding for "D123"). A mark's inline start is its leading edge, so two stops need this much track between their
 * starts, and the home mark this much after the last stop. On a narrow track (the 1280 tablet's road column) the canvas
 * percentages are fewer px than a button and two stops would cover each other's tap (found by e2e 12-delivery-b).
 */
export const STOP_PX: Record<AxisDensity, number> = { wide: 76, compact: 66 };
export const HOME_PX = 34;
/** 12r QA R-38: an order's own width by what stands on it: a tick ("✓ D240"), a carried date ("D240 · Carried · 30 Dec") */
const LETTER_PX: Record<AxisDensity, number> = { wide: 12.5, compact: 11.5 };
const stopPx = (s: TrackStop, density: AxisDensity): number => Math.max(STOP_PX[density], STOP_PX[density] + LETTER_PX[density] * (carriedTag(s.token_label).length + (s.done ? 2 : 0) - 4));

/**
 * 12 delivery QA ui (owner QA round 2, bug 41): the end reaches the latest stop / back-by (`latestMs`) plus a quarter,
 * rounded up to a quarter hour, when that is past now + 45 min — a promise beyond the window was clamped back and the
 * stops before it were pushed left by up to 20 min, so the axis showed wrong times.
 */
export function axisWindow(nowMs: number, latestMs?: number | null): AxisWindow {
  const end = latestMs === undefined || latestMs === null || latestMs + QUARTER <= nowMs + AFTER ? nowMs + AFTER : Math.ceil((latestMs + QUARTER) / QUARTER) * QUARTER;
  return { start: nowMs - BEFORE, end };
}

/** time → % of the track, clamped to 0 … 100 */
export function pctOf(w: AxisWindow, ms: number): number {
  const p = ((ms - w.start) / (w.end - w.start)) * 100;
  return Math.min(100, Math.max(0, p));
}

export interface AxisTick {
  ms: number;
  pct: number;
  now?: true;
}

/** a time label ("12:45 AM", 14 px) and the now label, with a little air */
const LABEL_PX = 66;
const NOW_PX = 80;

/** quarter hours strictly inside the window (branch-local), then the now label. `trackPx` (12r QA R-38): the track is only so wide — whole
 *  steps of a quarter are left out until no label lies over another */
export function axisTicks(w: AxisWindow, nowMs: number, utcOffsetMs: number, trackPx?: number): AxisTick[] {
  const out: AxisTick[] = [];
  const msPerPx = trackPx === undefined || trackPx <= 0 ? 0 : (w.end - w.start) / trackPx;
  const step = Math.max(1, Math.ceil((LABEL_PX * msPerPx) / QUARTER)) * QUARTER;
  const nearNow = Math.max(NEAR_NOW, ((LABEL_PX + NOW_PX) / 2) * msPerPx);
  const firstLocal = Math.floor((w.start + utcOffsetMs) / step) * step + step;
  for (let local = firstLocal; local - utcOffsetMs < w.end; local += step) {
    const ms = local - utcOffsetMs;
    if (ms <= w.start || Math.abs(ms - nowMs) < nearNow) continue;
    out.push({ ms, pct: pctOf(w, ms) });
  }
  out.push({ ms: nowMs, pct: pctOf(w, nowMs), now: true });
  return out;
}

/**
 * Natural places (%) in dispatch order → places at least `gap` apart, still in that order. Stops closer than the gap
 * join one group spread evenly around the mean of their natural places (the canvas: 29 / 31 → 25.25 / 34.75 at 9.5);
 * a group is kept inside 0 … `max`.
 */
export function spreadStops(natural: readonly number[], gap: number, max = 100): number[] {
  type Group = { from: number; n: number; sum: number };
  const groups: Group[] = [];
  const startOf = (g: Group) => clampStart(g.sum / g.n - ((g.n - 1) * gap) / 2, g.n, gap, max);
  for (let i = 0; i < natural.length; i += 1) {
    groups.push({ from: i, n: 1, sum: natural[i]! });
    while (groups.length > 1) {
      const b = groups[groups.length - 1]!;
      const a = groups[groups.length - 2]!;
      if (startOf(b) >= startOf(a) + a.n * gap - 1e-9) break;
      groups.splice(groups.length - 2, 2, { from: a.from, n: a.n + b.n, sum: a.sum + b.sum });
    }
  }
  const out: number[] = [];
  for (const g of groups) {
    const s = startOf(g);
    for (let k = 0; k < g.n; k += 1) out.push(s + k * gap);
  }
  return out;
}

function clampStart(start: number, n: number, gap: number, max: number): number {
  const span = (n - 1) * gap;
  if (span >= max) return 0;
  return Math.min(max - span, Math.max(0, start));
}

export interface TrackStop {
  order_id: string;
  token_label: string;
  promised_at: number;
  late: boolean;
  done: boolean;
}

export interface LaneTrack {
  /** false: no dispatch time (a round-1 hub, or no open trip) — the lane keeps its stops in the row */
  onAxis: boolean;
  bar: { from: number; width: number; over: boolean } | null;
  /** `low` (12r QA R-38): a stop or the home mark stands there, so the leaving time goes under it */
  leg: { pct: number; ms: number; low?: true } | null;
  home: number | null;
  stops: Array<TrackStop & { pct: number }>;
}

/** one rider lane on the axis: the trip's bar from dispatch to back-by (to now once behind), its stops, home */
export function laneTrack(
  lane: { out_at: number | null; back_by: number | null; behind: boolean; stops: readonly TrackStop[] },
  w: AxisWindow,
  nowMs: number,
  density: AxisDensity,
  /** the track's measured width; absent or 0 (not laid out yet) → the canvas percentages alone */
  trackPx?: number,
): LaneTrack {
  const none: LaneTrack = { onAxis: false, bar: null, leg: null, home: null, stops: [] };
  if (lane.out_at === null || lane.back_by === null) return none;
  const px = trackPx !== undefined && trackPx > 0 ? (n: number) => (n / trackPx) * 100 : () => 0;
  const gap = Math.max(STOP_GAP[density], px(STOP_PX[density]));
  const wide = lane.stops.map((s) => Math.max(gap, px(stopPx(s, density))));
  const homeGap = Math.max(HOME_GAP[density], px(STOP_PX[density]), px(lane.stops.length === 0 ? 0 : stopPx(lane.stops[lane.stops.length - 1]!, density)));
  // what the wider ones before a stop take more than the gap: spread without it, then add it again
  const more = wide.map((_, i) => wide.slice(0, i).reduce((a, x) => a + x - gap, 0));
  const moreAll = more[more.length - 1] ?? 0;
  // every stop plus the home mark must fit on the track, else the lane keeps its stops in the row
  if (lane.stops.length > 0 && (lane.stops.length - 1) * gap + moreAll + homeGap + px(HOME_PX) > 100) return none;
  const from = pctOf(w, lane.out_at);
  const endPct = pctOf(w, lane.behind ? nowMs : lane.back_by);
  const room = 100 - homeGap - px(HOME_PX) - moreAll;
  const places = spreadStops(
    lane.stops.map((s, i) => pctOf(w, s.promised_at) - more[i]!),
    gap,
    room,
  ).map((at, i) => at + more[i]!);
  const stops = lane.stops.map((s, i) => ({ ...s, pct: places[i]! }));
  const last = places.length === 0 ? -Infinity : places[places.length - 1]!;
  const home = Math.min(100 - px(HOME_PX), Math.max(endPct, last + homeGap));
  const under = (at: number, width: number) => at < from + px(LABEL_PX) && at + width > from;
  const low = places.some((at, i) => under(at, wide[i]!)) || under(home, px(HOME_PX));
  return {
    onAxis: true,
    bar: { from, width: Math.max(0, endPct - from), over: lane.behind },
    leg: { pct: from, ms: lane.out_at, ...(low && trackPx !== undefined && trackPx > 0 ? { low: true as const } : {}) },
    home,
    stops,
  };
}
