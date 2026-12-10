// ⚠️ 03a v1.2.20 EF-1 (owner ruling 10 Dec 2026; the base of "Smart kitchen priority"): queued vs scheduled.
// A waiting line (placed, not fired) is QUEUED at t when it is late only because of its station's queue: nothing
// else holds it back, so a free unit (a slot; a free batch station) may fire it now. Otherwise it is SCHEDULED: it is
// timed on purpose, and keeps its planned fire. A line is scheduled when
//   - its order is a held round (planned only at its send), is not yet placed whole (awaiting > 0) or not yet placed;
//   - it waits for a pickup: the order has a pickup time (not boosted) and its group lands no later than it;
//   - it finishes together with a slower line: another open line of its sync group needs longer from t to land than
//     this one would if it fired now (a naan timed to a karahi). Equal times: both are queued.
// An immediate line is its own group. Pure; read at the caller's t.
import { effectiveCapacity } from './capacity.js';
import { liveInterval } from './live.js';
import { addInterval, earliestFit, occupancy, removeInterval } from './profile.js';
import { liveProfile } from './live.js';
import type { EngineLine, EngineState } from './state.js';
import { holdOf, smartOf, smartStation } from './priority/config.js';

// The earliest the line lands if it fires at t (prep + cook at its station's occupancy + carry); a cooking or fired
// line: its live end + carry. null: the line occupies nothing (ended).
function earliestLand(state: EngineState, line: EngineLine, t: number): number | null {
  if (line.stage === 'cooking' || (line.stage === 'added' && line.fired_at !== null)) {
    const iv = liveInterval(state, line.order_item_id, t);
    return iv === null ? null : Math.max(iv.end, t) + line.carry_ms;
  }
  if (line.stage !== 'added' || line.units <= 0) return null;
  const station = state.stations[line.station_id];
  const cap = Math.max(1, station === undefined ? 1 : effectiveCapacity(station));
  const units = station?.type === 'batch' ? Math.max(line.units, cap) : line.units;
  return t + line.prep_ms + occupancy(units, cap, line.cook_ms).cook_ms + line.carry_ms;
}

// 03d v1.0 §3.4 R3 P-1 (step 0): with the switch ON, an unfired partner's land from t is read from when it can actually
// start: its earliest fit on its station against the fixed lines (in flight, live) and every booking ahead of it in that
// station's queue (fire, then id; a batch partner: the loads ahead of its own), not t. Its own booking and every
// booking behind it are taken off the live profile. `firing` (the line asking, as if it fired at t) on the same slot
// station takes its unit from t (its booking moved to start at t): a same-station partner cannot start in the unit
// the asking line would take (R4 L-1).
function partnerLand(state: EngineState, line: EngineLine, t: number, firing: EngineLine): number | null {
  if (line.stage !== 'added' || line.fired_at !== null || line.fire_ms === null) return earliestLand(state, line, t);
  const station = state.stations[line.station_id];
  if (station === undefined || line.units <= 0) return earliestLand(state, line, t);
  // owner ruling step 0.5 (4): a batch partner lands when its load is planned to; the prototype does not re-plan the
  // load to start sooner, so a dish whose wait for that load is past its tolerance does not fire
  if (station.type === 'batch') {
    const load = line.load_id === null ? undefined : station.loads[line.load_id];
    if (load !== undefined) return load.booked.end + line.carry_ms;
  }
  const cap = Math.max(1, effectiveCapacity(station));
  const ownLoad = line.load_id === null ? undefined : station.loads[line.load_id];
  const key = ownLoad === undefined ? ([line.fire_ms, line.order_item_id] as const) : ([ownLoad.fire_ms, ownLoad.load_id] as const);
  const behind = (fire: number, id: string): boolean => fire > key[0] || (fire === key[0] && id >= key[1]);
  let p = liveProfile(state, line.station_id, t);
  for (const id of station.unfired) {
    const l = state.lines[id];
    if (l === undefined || l.booked === null || l.fire_ms === null) continue;
    if (behind(l.fire_ms, id)) p = removeInterval(p, l.booked, l.booked.units, () => undefined);
  }
  for (const load of Object.values(station.loads)) if (behind(load.fire_ms, load.load_id)) p = removeInterval(p, load.booked, load.booked.units, () => undefined);
  if (firing.station_id === line.station_id && station.type === 'slot' && firing.fired_at === null && firing.booked !== null && firing.fire_ms !== null) {
    if (!behind(firing.fire_ms, firing.order_item_id)) p = removeInterval(p, firing.booked, firing.booked.units, () => undefined);
    const start = t + firing.prep_ms;
    p = addInterval(p, { start, end: start + (firing.booked.end - firing.booked.start) }, firing.booked.units);
  }
  const units = station.type === 'batch' ? Math.max(line.units, cap) : line.units;
  const fire = earliestFit(p, t, line.prep_ms, line.cook_ms, units, cap);
  return fire + line.prep_ms + occupancy(units, cap, line.cook_ms).cook_ms + line.carry_ms;
}

// 03d R3 with the owner's tolerance (step 0.5 (1)): null = today's rule (switch OFF, or 'speed'); else the wait for a
// partner the line may take on when it fires early: 0 ('quality') or its own hold ('balanced').
function r3Tolerance(state: EngineState, line: EngineLine): number | null {
  if (!smartStation(state, line.station_id)) return null;
  const tol = smartOf(state).r3_tolerance;
  return tol === 'speed' ? null : tol === 'quality' ? 0 : holdOf(line as EngineLine & { hold_ms?: number });
}

// The partner land R3 compares with: strict ('quality', tolerance 0) — when it can start (partnerLand); 'balanced' —
// the wait the dish is expected to take on, so the later of that and the partner's planned land (its booking is not
// re-planned when the dish fires, owner ruling step 0.5 (1) / (4)).
function expectedLand(state: EngineState, other: EngineLine, t: number, line: EngineLine, tol: number): number | null {
  const can = partnerLand(state, other, t, line);
  if (tol === 0 || can === null || other.stage !== 'added' || other.fired_at !== null || other.fire_ms === null) return can;
  const load = other.load_id === null ? undefined : state.stations[other.station_id]?.loads[other.load_id];
  const planned = other.booked !== null ? other.booked.end + other.carry_ms : load !== undefined ? load.booked.end + other.carry_ms : can;
  return Math.max(can, planned);
}

export function isQueued(state: EngineState, line: EngineLine, t: number): boolean {
  if (line.stage !== 'added' || line.fired_at !== null || line.fire_ms === null) return false;
  // placed: its own booking, or a batch member's load (Load.booked)
  if (line.booked === null && (line.load_id === null || state.stations[line.station_id]?.loads[line.load_id] === undefined)) return false;
  const order = state.orders[line.order_id];
  // nothing waits before its order was placed
  if (order === undefined || order.awaiting !== 0 || order.held === true || t < order.placed_at) return false;
  const group = order.groups[line.group_id];
  if (group === undefined) return false;
  if (order.pickup_at_ms !== null && !order.boosted && group.target_land_ms <= order.pickup_at_ms) return false;
  if (line.serve_mode !== 'sync') return true;
  const own = earliestLand(state, line, t)!;
  const tol = r3Tolerance(state, line);
  for (const id of group.line_ids) {
    if (id === line.order_item_id) continue;
    const other = state.lines[id];
    if (other === undefined) continue;
    const land = tol !== null ? expectedLand(state, other, t, line, tol) : earliestLand(state, other, t);
    if (land !== null && land > own + (tol ?? 0)) return false;
  }
  return true;
}

// ⚠️ 03a v1.2.20 EF-1: the instants after t at which the line may become queued with no event (nextDueAt candidates,
// tick.ts softCandidates): its order's placement, and each instant a sync sibling's land (live end + carry, read at t)
// stops being later than this line's own land from that instant. A candidate only: the pass's own rules decide.
export function queuedCandidates(state: EngineState, line: EngineLine, t: number): number[] {
  const order = state.orders[line.order_id];
  if (order === undefined) return [];
  const out = [order.placed_at];
  const group = order.groups[line.group_id];
  if (line.serve_mode !== 'sync' || group === undefined) return out;
  const own = earliestLand(state, line, t);
  if (own === null) return out;
  const tol = r3Tolerance(state, line);
  for (const id of group.line_ids) {
    const other = state.lines[id];
    if (id === line.order_item_id || other === undefined) continue;
    const land = tol !== null ? expectedLand(state, other, t, line, tol) : earliestLand(state, other, t);
    if (land !== null && land > own + (tol ?? 0)) out.push(t + (land - own - (tol ?? 0)));
  }
  return out;
}
