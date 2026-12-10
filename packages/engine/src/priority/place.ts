// 03d v1.0 R1 E-2 at placement and R2 B-1 / B-2 at placement (lane-05 step 0 prototype): a new order's sync group may
// land earlier than today's hold-and-fire T when older hidden bookings on smart slot stations are moved within their
// bounds — pushed later (backfill: partner's hold, P − reserve, no partner: within padding − reserve; keep spendable,
// B-3) or pulled earlier (early pull: the dish then waits ≤ its own hold, E-2). A re-plan of the placement: no event for
// the moved bookings (D13, B-4); they keep T and P. Pure over (state, t), so planOrder at now and the fold at recorded_at
// reach the same placement (§3.5.1).
//
// Search (step 0 reading): candidate T ascending from the earliest T the group could take with every movable booking
// out of the way, on a 30 s grid (every scenario time is on it) up to today's T (exclusive). At each candidate the group
// is placed exactly as today's trial at T (trySyncAt, R4 included), then every movable booking is put back, in its old
// fire order, at its old fire when it still fits, else at the nearest fire inside its window (a tie goes later). The
// first candidate where every booking fits and every bound holds wins (the earliest land; with it, the least move).
import { earliestFit, latestFit } from '../profile.js';
import { addInterval, removeInterval } from '../profile.js';
import { bookingAt, isFifo, stationPolicy, type Move } from '../replan.js';
import type { RouteOption } from '../route.js';
import type { EngineLine, EngineState, Profile } from '../state.js';
import { batchFloors, batchWindows, r4Stations, trySyncAt, type Loads, type PlanLine, type Routed } from '../plan.js';
import { routeCtx } from '../route.js';
import type { NewLine } from '../replan.js';
import { holdOf, smartOf, smartStation } from './config.js';
import { landCap, landOf, partnersOf, probe, promiseOf } from './slack.js';
import { adaptiveAllowsAll } from './adaptive.js';

const GRID = 30_000;

type Flex = {
  line: EngineLine;
  station_id: string;
  cap: number;
  fire: number; // current (after pass 1) fire
  booked: { start: number; end: number; units: number };
  lo: number; // earliest fire allowed
  hi: number; // latest fire allowed
};

// A booking R2 / R1 may move at placement (B-2 (a), E-3, E-4, CT-3): hidden at t after pass 1, on a smart slot station,
// not priority, boosted, expedited, a return, a held round's or a pickup order's line.
function movable(state: EngineState, line: EngineLine, fire: number, t: number): boolean {
  const order = state.orders[line.order_id];
  if (order === undefined || order.boosted || order.held === true || order.pickup_at_ms !== null) return false;
  if (line.priority_at !== null || line.expedited || line.return_of !== null || line.mark === 'boost' || line.mark === 'pulled') return false;
  return fire > t + stationPolicy(state, line.station_id).freeze_ms;
}

function planLands(state: EngineState, moves: ReadonlyMap<string, Move>, t: number): (l: EngineLine) => number | null {
  return (l) => {
    const mv = moves.get(l.order_item_id);
    return mv !== undefined ? mv.booked.end + l.carry_ms : landOf(state, l, t);
  };
}

// The window of a movable booking: [lo, hi] fires (03d B-2 (b)–(d), B-3, E-2, E-4).
function windowOf(state: EngineState, line: EngineLine, fire: number, booked: Flex['booked'], t: number, land: (l: EngineLine) => number | null, gain = Number.POSITIVE_INFINITY): { lo: number; hi: number } {
  const pol = smartOf(state);
  const len = booked.end - booked.start;
  const toFire = (l: number): number => l - line.carry_ms - len - line.prep_ms;
  const partners = partnersOf(state, line);
  let others = Number.NEGATIVE_INFINITY;
  let holdCap = Number.POSITIVE_INFINITY;
  for (const p of partners) {
    const lp = land(p);
    if (lp === null) continue;
    others = Math.max(others, lp);
    holdCap = Math.min(holdCap, lp + holdOf(p));
  }
  // E-2 / E-4: earlier only within its own hold (h = 0: never); a line with no partner may go as early as t
  const h = holdOf(line);
  let lo = fire;
  if (pol.early_pull && h > 0) lo = others === Number.NEGATIVE_INFINITY ? t : Math.max(t, toFire(others - h));
  // B-2 (b)–(d): later only within the partner's hold and P − reserve
  const pt = promiseOf(state, line);
  let hiLand = Number.NEGATIVE_INFINITY;
  if (pt !== null) {
    const cap = landCap(state, line, t, gain);
    hiLand = others === Number.NEGATIVE_INFINITY ? cap : Math.min(cap, Math.max(others, holdCap));
    if (!pol.keep_spendable) hiLand -= stationPolicy(state, line.station_id).keep_ms;
  }
  return { lo: Math.min(lo, fire), hi: Math.max(fire, toFire(hiLand)) };
}

export type SmartGroupResult = { T: number; placements: Map<string, Routed>; profiles: Record<string, Profile>; loads: Loads; moves: Map<string, Move> };

// The smart placement of one new sync group (03d QP-1), or null when it lands no earlier than today's T0.
export function smartGroup(
  state: EngineState,
  t: number,
  lines: ReadonlyArray<PlanLine & NewLine>,
  options: ReadonlyMap<string, readonly RouteOption[]>,
  order: ReadonlyArray<PlanLine & NewLine>,
  profiles: Readonly<Record<string, Profile>>,
  loads: Readonly<Loads>,
  T0: number,
  moves: ReadonlyMap<string, Move>,
): SmartGroupResult | null {
  const fifo = routeCtx(state).fifo;
  const sids = new Set<string>();
  for (const l of lines) for (const o of options.get(l.order_item_id)!) {
    if (fifo.has(o.station_id) || isFifo(state, o.station_id)) return null;
    sids.add(o.station_id);
  }
  const pol = smartOf(state);
  const land = planLands(state, moves, t);
  const flex: Flex[] = [];
  const free: Record<string, Profile> = { ...profiles };
  for (const sid of sids) {
    const st = state.stations[sid];
    if (st === undefined || st.type !== 'slot' || !smartStation(state, sid)) continue;
    const cap = Math.max(1, st.capacity_override ?? st.capacity);
    for (const id of st.unfired) {
      const l = state.lines[id];
      if (l === undefined || l.stage !== 'added' || l.fired_at !== null || l.fire_ms === null) continue;
      const mv = moves.get(id);
      if (mv?.to !== undefined) continue;
      const fire = mv?.fire ?? l.fire_ms;
      const booked = mv?.booked ?? l.booked;
      if (booked === null || !movable(state, l, fire, t)) continue;
      const w = windowOf(state, l, fire, booked, t, land);
      if (w.lo === fire && w.hi === fire) continue;
      flex.push({ line: l, station_id: sid, cap, fire, booked, ...w });
      free[sid] = removeInterval(free[sid]!, booked, booked.units, () => undefined);
    }
  }
  if (flex.length === 0) return null;
  flex.sort((a, b) => a.fire - b.fire || (a.line.order_item_id < b.line.order_item_id ? -1 : 1));
  const windows = batchWindows(state);
  const r4 = r4Stations(state);
  const bf = batchFloors(state);
  // The earliest T with every movable booking out of the way (the hold-and-fire loop's start).
  let Tlo = Number.NEGATIVE_INFINITY;
  for (const l of lines) {
    let least = Number.POSITIVE_INFINITY;
    for (const o of options.get(l.order_item_id)!) {
      const fire = earliestFit(free[o.station_id]!, t, l.prep_ms, l.cook_ms, windows.has(o.station_id) ? Math.max(l.units, o.cap) : l.units, o.cap);
      least = Math.min(least, bookingAt(windows.has(o.station_id) ? { ...l, units: Math.max(l.units, o.cap) } : l, o.cap, fire).end + o.carry_ms);
    }
    Tlo = Math.max(Tlo, least);
  }
  if (!(Tlo < T0)) return null;
  const cands = new Set<number>([Tlo]);
  for (let x = Tlo + GRID; x < T0; x += GRID) cands.add(x);
  for (let x = Math.ceil(Tlo / GRID) * GRID; x < T0; x += GRID) cands.add(x);
  for (const T of [...cands].sort((a, b) => a - b)) {
    const r = trySyncAt(free, order, options, fifo, T, t, loads, windows, false, r4, bf);
    if (!r.ok) continue;
    // EXPERIMENT: the adaptive reserve depends on the gain (today's T − this candidate), so each candidate has its own window
    const gain = T0 - T;
    const fx = pol.adaptive === undefined ? flex : flex.map((f) => ({ ...f, ...windowOf(state, f.line, f.fire, f.booked, t, land, gain) }));
    const put = reinsert(state, fx, r.profiles, t, land, gain, lines[0]!.order_item_id);
    if (put === null) continue;
    return { T, placements: r.placements, profiles: put.profiles, loads: r.loads, moves: put.moves };
  }
  return null;
}

function reinsert(
  state: EngineState,
  flex: readonly Flex[],
  base: Record<string, Profile>,
  t: number,
  land0: (l: EngineLine) => number | null,
  gain: number,
  mover: string,
): { profiles: Record<string, Profile>; moves: Map<string, Move> } | null {
  const cur: Record<string, Profile> = { ...base };
  const moves = new Map<string, Move>();
  for (const f of flex) {
    const p = cur[f.station_id]!;
    const len = f.booked.end - f.booked.start;
    const prep = f.booked.start - f.fire;
    const at = (fire: number): boolean => latestFit(p, fire + prep, fire + prep, 0, len, f.booked.units, f.cap) === fire + prep;
    let fire: number | null = null;
    if (at(f.fire)) fire = f.fire;
    else {
      const later = earliestFit(p, f.fire + prep, 0, len, f.booked.units, f.cap) - prep;
      const earlier = latestFit(p, f.lo + prep, f.fire + prep, 0, len, f.booked.units, f.cap);
      const e = earlier === null ? null : earlier - prep;
      const okLater = later <= f.hi;
      if (!okLater && probe.sink !== null) probeRefused(state, f, later, t, land0, gain, mover);
      if (okLater && (e === null || later - f.fire <= f.fire - e)) fire = later;
      else if (e !== null) fire = e;
    }
    if (fire === null) return null;
    const booked = { start: fire + prep, end: fire + prep + len, units: f.booked.units };
    cur[f.station_id] = addInterval(p, booked, booked.units);
    if (fire !== f.fire) moves.set(f.line.order_item_id, { fire, booked, capped: false });
  }
  // B-2 (b)–(e), E-2 with the final positions: every moved booking's group lands by P − reserve (unless it did not
  // before), and no line of those groups waits past its hold longer than it did before the move.
  const land = (l: EngineLine): number | null => {
    const mv = moves.get(l.order_item_id);
    return mv !== undefined ? mv.booked.end + l.carry_ms : land0(l);
  };
  const seen = new Set<string>();
  const ad = smartOf(state).adaptive;
  const pushed: Array<{ s_ms: number; station_id: string }> = [];
  for (const id of moves.keys()) {
    const l = state.lines[id]!;
    const key = `${l.order_id}|${l.group_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const group = [l, ...partnersOf(state, l)];
    const before = group.map((x) => land0(x));
    const after = group.map((x) => land(x));
    const gb = Math.max(...before.map((x) => x ?? Number.NEGATIVE_INFINITY));
    const ga = Math.max(...after.map((x) => x ?? Number.NEGATIVE_INFINITY));
    const pt = promiseOf(state, l);
    if (pt !== null && ga > gb) {
      const ok = ga <= landCap(state, l, t, gain);
      probe.sink?.({ where: 'placement', t, mover, pushed: id, station_id: l.station_id, s_ms: pt.P - ga, g_ms: gain, allowed: ok });
      if (!ok) return null;
      pushed.push({ s_ms: pt.P - ga, station_id: l.station_id });
    }
    for (let i = 0; i < group.length; i++) {
      if (group[i]!.serve_mode !== 'sync' || after[i] === null) continue;
      const wa = ga - after[i]!;
      const wb = before[i] === null ? 0 : gb - before[i]!;
      if (wa > holdOf(group[i]!) && wa > wb) return null;
    }
  }
  if (ad?.sum_groups === true && !adaptiveAllowsAll(ad, pushed, gain)) return null;
  return { profiles: cur, moves };
}

// EXPERIMENT (log only, never read by a decision): a push the reserve (and not the hold) refused at placement.
function probeRefused(state: EngineState, f: Flex, later: number, t: number, land: (l: EngineLine) => number | null, gain: number, mover: string): void {
  const l = f.line;
  const pt = promiseOf(state, l);
  if (pt === null) return;
  const own = later + l.prep_ms + (f.booked.end - f.booked.start) + l.carry_ms;
  const ps = partnersOf(state, l).map((x) => ({ land: land(x), hold: holdOf(x) })).filter((x): x is { land: number; hold: number } => x.land !== null);
  const ga = Math.max(own, ...ps.map((x) => x.land));
  const gb = Math.max(land(l) ?? Number.NEGATIVE_INFINITY, ...ps.map((x) => x.land));
  if (ps.some((x) => ga - x.land > x.hold) || ga <= gb || ga <= landCap(state, l, t, gain)) return;
  probe.sink?.({ where: 'placement', t, mover, pushed: l.order_item_id, station_id: l.station_id, s_ms: pt.P - ga, g_ms: gain, allowed: false });
}
