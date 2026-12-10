// 03d v1.0 R1 (queued / early pull at a tick), R2 (backfill at a tick), R5 (who gets a freed unit) and the "why" of a
// smart fire (RC-2), on a smart slot station (lane-05 step 0 prototype). Replaces 03a's auto-fill (D16 / EF-1 A1) on
// that station when the switch is ON (03d §3.10 "Early fill EF-1 … Replaced on smart stations by R1–R5"). Pure.
//
// Candidates (§3.6): the lines 03a's auto-fill lists (eligible at d − max_early_ms, or queued by R3's isQueued); each
// fires now when its whole cook from now fits beside the other bookings (A1), or by a backfill (B-2: hidden bookings it
// overlaps pushed later within their bounds; frozen, priority, boosted and pickup lines never). One per free unit, in
// R5's order: priority lines (PR-4 order); σ ≤ ε by σ; then least σ, a higher level first only when every other
// candidate keeps σ ≥ 0 (Q-4); ties by arrival, then id. Then, while a unit is still free, early pulls (E-2): a
// scheduled line whose dish would wait ≤ its own hold, only when that lets a queued line of the station start earlier.
import { effectiveCapacity } from '../capacity.js';
import { isQueued } from '../queued.js';
import { addInterval, earliestFit, latestFit, removeInterval } from '../profile.js';
import { bookingAt, byArrival, stationPolicy } from '../replan.js';
import { memberOrder } from '../priority.js';
import type { EngineLine, EngineState, Profile, StationRuntime } from '../state.js';
import { holdOf, levelOf, levelRank, smartOf } from './config.js';
import { landCap, landOf, partnersOf, probe, promiseOf, slackAt } from './slack.js';
import { adaptiveAllowsAll } from './adaptive.js';

export type Why = {
  rule: 'planned' | 'queued' | 'early_pull' | 'backfill' | 'near_zero' | 'least_slack' | 'level' | 'priority' | 'promise_guard';
  slack_ms: number | null;
  partner_order_item_id: string | null;
  displaced: Array<{ order_item_id: string; by_ms: number }>;
  // §3.3a BF-5 (promise_guard only)
  policy?: string;
  members?: number;
  missing?: number;
};
export type SmartFill = { line: EngineLine; why: Why };

function unitsAt(p: Profile, x: number): number {
  let u = 0;
  for (let i = 0; i < p.t.length && p.t[i]! <= x; i++) u = p.u[i]!;
  return u;
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// B-2 at a tick: the line fired now; every hidden booking of the station its interval overlaps is pushed later, in
// fire order, to its earliest fit within its window (P − reserve, the partner's hold; frozen / priority / boosted /
// pickup / held never). Returns the profile after the moves and the displaced list, or null.
function backfill(state: EngineState, W: Profile, line: EngineLine, now: number, cap: number): { W: Profile; displaced: Why['displaced'] } | null {
  const station = state.stations[line.station_id]!;
  const freeze = stationPolicy(state, line.station_id).freeze_ms;
  const own = bookingAt(line, cap, now);
  const hit: EngineLine[] = [];
  for (const id of station.unfired) {
    const b = state.lines[id];
    if (b === undefined || id === line.order_item_id || b.booked === null || b.fired_at !== null || b.stage !== 'added') continue;
    if (b.booked.end <= own.start) continue; // every later booking: a push may chain into it
    hit.push(b);
  }
  if (hit.length === 0) return null;
  hit.sort((a, b) => a.fire_ms! - b.fire_ms! || byId(a.order_item_id, b.order_item_id));
  let w = W;
  for (const b of hit) w = removeInterval(w, b.booked!, b.booked!.units, () => undefined);
  if (earliestFit(w, now, line.prep_ms, line.cook_ms, line.units, cap) !== now) return null;
  w = addInterval(w, own, own.units);
  const displaced: Why['displaced'] = [];
  // EXPERIMENT: g = the minutes this fire saves the moved line (its planned fire − now)
  const gain = (line.fire_ms ?? now) - now;
  const ad = smartOf(state).adaptive;
  const pushed: Array<{ s_ms: number; station_id: string }> = [];
  for (const b of hit) {
    const bk = b.booked!;
    const len = bk.end - bk.start;
    const at = latestFit(w, bk.start, bk.start, 0, len, bk.units, cap) === bk.start;
    if (at) {
      w = addInterval(w, bk, bk.units);
      continue;
    }
    const order = state.orders[b.order_id];
    if (order === undefined || order.boosted || order.pickup_at_ms !== null || order.held === true || b.priority_at !== null || b.expedited || b.return_of !== null) return null;
    if (b.fire_ms! <= now + freeze) return null;
    const start = earliestFit(w, bk.start, 0, len, bk.units, cap);
    const by = start - bk.start;
    // bounds: the group's land after the move ≤ P − reserve (or no worse), every partner's wait within its hold
    const newLand = bk.end + by + b.carry_ms;
    const partners = partnersOf(state, b);
    const lands = partners.map((p) => landOf(state, p, now));
    const others = Math.max(Number.NEGATIVE_INFINITY, ...lands.map((x) => x ?? Number.NEGATIVE_INFINITY));
    const pt = promiseOf(state, b);
    const g = Math.max(others, newLand);
    const g0 = Math.max(others, bk.end + b.carry_ms);
    if (pt !== null && g > g0) {
      const ok = g <= landCap(state, b, now, gain);
      probe.sink?.({ where: 'tick', t: now, mover: line.order_item_id, pushed: b.order_item_id, station_id: b.station_id, s_ms: pt.P - g, g_ms: gain, allowed: ok });
      if (!ok) return null;
      pushed.push({ s_ms: pt.P - g, station_id: b.station_id });
    }
    if (!smartOf(state).keep_spendable && pt !== null && g > landCap(state, b, now, gain) - stationPolicy(state, b.station_id).keep_ms && g > g0) return null;
    for (let i = 0; i < partners.length; i++) {
      if (lands[i] === null) continue;
      const wait = g - lands[i]!;
      if (wait > holdOf(partners[i]!) && wait > g0 - lands[i]!) return null;
    }
    w = addInterval(w, { start: bk.start + by, end: bk.end + by }, bk.units);
    displaced.push({ order_item_id: b.order_item_id, by_ms: by });
  }
  if (ad?.sum_groups === true && !adaptiveAllowsAll(ad, pushed, gain)) return null;
  return { W: w, displaced };
}

// σ of a candidate if it fires now (its land from now).
function sigmaNow(state: EngineState, line: EngineLine, now: number, cap: number): { slack: number; partner: string | null } {
  const b = bookingAt(line, cap, now);
  return slackAt(state, line, b.end + line.carry_ms, now);
}

export function smartFillStation(state: EngineState, station: StationRuntime, W0: Profile, cands: readonly EngineLine[], now: number): SmartFill[] {
  const cap = effectiveCapacity(station);
  const pol = smartOf(state);
  let W = W0;
  const out: SmartFill[] = [];
  const taken = new Set<string>();
  const arrival = byArrival(state);
  const prio = memberOrder(state);
  const typeOf = (l: EngineLine) => state.orders[l.order_id]?.order_type ?? 'dine_in';
  for (;;) {
    if (unitsAt(W, now) >= cap) break;
    type Opt = { line: EngineLine; W: Profile; displaced: Why['displaced']; slack: number; partner: string | null; level: number };
    const opts: Opt[] = [];
    for (const line of cands) {
      if (taken.has(line.order_item_id)) continue;
      const without = removeInterval(W, line.booked!, line.booked!.units, () => undefined);
      const s = sigmaNow(state, line, now, cap);
      const level = levelRank(levelOf(state, station.station_id, typeOf(line)));
      if (earliestFit(without, now, line.prep_ms, line.cook_ms, line.units, cap) === now) {
        const b = bookingAt(line, cap, now);
        opts.push({ line, W: addInterval(without, b, b.units), displaced: [], ...s, level });
        continue;
      }
      const bf = backfill(state, without, line, now, cap);
      if (bf !== null) opts.push({ line, W: bf.W, displaced: bf.displaced, ...s, level });
    }
    if (opts.length === 0) break;
    const tie = (a: Opt, b: Opt): number => a.slack - b.slack || arrival(a.line, b.line) || byId(a.line.order_item_id, b.line.order_item_id);
    let pick: Opt;
    let rule: Why['rule'];
    const pr = opts.filter((o) => o.line.priority_at !== null).sort((a, b) => prio(a.line, b.line));
    const near = opts.filter((o) => o.slack <= pol.epsilon_ms).sort(tie);
    if (pr.length > 0) {
      pick = pr[0]!;
      rule = 'priority';
    } else if (near.length > 0) {
      pick = near[0]!;
      rule = 'near_zero';
    } else {
      const sorted = [...opts].sort(tie);
      const y = sorted[0]!;
      pick = y;
      rule = 'least_slack';
      // Q-4: a higher level goes first only if, taking it now, every other candidate keeps σ ≥ 0 when it starts at the
      // next free unit (now when a unit stays free, else at the end of the chosen line's cook)
      const better = sorted.filter((x) => x.level < y.level).sort((a, b) => a.level - b.level || tie(a, b));
      for (const x of better) {
        const next = unitsAt(x.W, now) < cap ? now : now + x.line.prep_ms + (x.line.booked!.end - x.line.booked!.start);
        const safe = opts.every((z) => z === x || sigmaNow(state, z.line, next, cap).slack >= 0);
        if (safe) {
          pick = x;
          rule = 'level';
          break;
        }
      }
    }
    // why.rule names the reason of the choice; a move it needed is in why.displaced (a least-slack pick that needed
    // one is a backfill, §3.3 R2)
    if (pick.displaced.length > 0 && rule === 'least_slack') rule = 'backfill';
    else if (rule === 'least_slack' && isQueued(state, pick.line, now)) rule = 'queued';
    W = pick.W;
    taken.add(pick.line.order_item_id);
    out.push({ line: pick.line, why: { rule, slack_ms: pick.slack === Number.POSITIVE_INFINITY ? null : pick.slack, partner_order_item_id: pick.partner, displaced: pick.displaced } });
    if (pick.displaced.length > 0) break; // one backfill per pass: the moved bookings are folded before the next decision
  }
  if (!pol.early_pull) return out;
  // E-2: early pulls onto a unit still free
  const queued = station.unfired
    .map((id) => state.lines[id])
    .filter((l): l is EngineLine => l !== undefined && !taken.has(l.order_item_id) && l.booked !== null && l.stage === 'added' && l.fired_at === null && isQueued(state, l, now));
  if (queued.length === 0) return out;
  for (const id of station.unfired) {
    if (unitsAt(W, now) >= cap) break;
    const L = state.lines[id];
    if (L === undefined || taken.has(id) || L.booked === null || L.stage !== 'added' || L.fired_at !== null || L.fire_ms! <= now) continue;
    const order = state.orders[L.order_id];
    if (order === undefined || order.awaiting !== 0 || order.held === true || order.pickup_at_ms !== null || order.boosted || L.priority_at !== null || holdOf(L) <= 0) continue;
    if (queued.some((q) => q.order_item_id === id)) continue;
    const partners = partnersOf(state, L);
    if (partners.length === 0) continue;
    const without = removeInterval(W, L.booked, L.booked.units, () => undefined);
    if (earliestFit(without, now, L.prep_ms, L.cook_ms, L.units, cap) !== now) continue;
    const b = bookingAt(L, cap, now);
    const land = b.end + L.carry_ms;
    const others = Math.max(...partners.map((p) => landOf(state, p, now) ?? Number.NEGATIVE_INFINITY));
    if (others - land > holdOf(L)) continue;
    const W1 = addInterval(without, b, b.units);
    const gain = queued.some((q) => {
      const w0 = removeInterval(W, q.booked!, q.booked!.units, () => undefined);
      const w1 = removeInterval(W1, q.booked!, q.booked!.units, () => undefined);
      return earliestFit(w1, now, q.prep_ms, q.cook_ms, q.units, cap) < earliestFit(w0, now, q.prep_ms, q.cook_ms, q.units, cap);
    });
    if (!gain) continue;
    W = W1;
    taken.add(id);
    const s = slackAt(state, L, land, now);
    out.push({ line: L, why: { rule: 'early_pull', slack_ms: s.slack === Number.POSITIVE_INFINITY ? null : s.slack, partner_order_item_id: s.partner, displaced: [] } });
  }
  return out;
}

// The instants after t at which an early pull may become allowed with no event (its dish's wait falls to its hold):
// group land − hold − (prep + cook + carry), per scheduled line of the station (nextDueAt candidates).
export function earlyPullCandidates(state: EngineState, station: StationRuntime, t: number): number[] {
  if (!smartOf(state).early_pull) return [];
  const out: number[] = [];
  for (const id of station.unfired) {
    const L = state.lines[id];
    if (L === undefined || L.booked === null || L.fire_ms === null || L.fire_ms <= t || holdOf(L) <= 0) continue;
    const partners = partnersOf(state, L);
    if (partners.length === 0) continue;
    const others = Math.max(...partners.map((p) => landOf(state, p, t) ?? Number.NEGATIVE_INFINITY));
    const x = others - holdOf(L) - L.prep_ms - (L.booked.end - L.booked.start) - L.carry_ms;
    if (x > t && x < L.fire_ms) out.push(x);
  }
  return out;
}
