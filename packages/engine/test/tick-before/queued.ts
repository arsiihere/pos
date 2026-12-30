// The tick as it stood before 03a v1.2.27 (LR-1), copied unchanged from src; only next-due-once.test.ts reads it. A later
// rule change of the tick makes that comparison meaningless: delete this folder and the test's first part with it.
// ⚠️ 03a v1.2.20 EF-1 (owner ruling 10 Dec 2026; the base of "Smart kitchen priority"): queued vs scheduled.
// A waiting line (placed, not fired) is QUEUED at t when it is late only because of its station's queue: nothing
// else holds it back, so a free unit (a slot; a free batch station) may fire it now. Otherwise it is SCHEDULED: it is
// timed on purpose, and keeps its planned fire. A line is scheduled when
//   - its order is a held round (planned only at its send), is not yet placed whole (awaiting > 0) or not yet placed;
//   - it waits for a pickup: the order has a pickup time (not boosted) and its group lands no later than it;
//   - it finishes together with a slower line: another open line of its sync group needs longer from t to land than
//     this one would if it fired now (a naan timed to a karahi). Equal times: both are queued.
// An immediate line is its own group. Pure; read at the caller's t.
import { effectiveCapacity } from '../../src/capacity';
import { liveInterval } from './live';
import { occupancy } from '../../src/profile';
import type { EngineLine, EngineState } from '../../src/state';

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
  for (const id of group.line_ids) {
    if (id === line.order_item_id) continue;
    const other = state.lines[id];
    if (other === undefined) continue;
    const land = earliestLand(state, other, t);
    if (land !== null && land > own) return false;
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
  for (const id of group.line_ids) {
    const other = state.lines[id];
    if (id === line.order_item_id || other === undefined) continue;
    const land = earliestLand(state, other, t);
    if (land !== null && land > own) out.push(t + (land - own));
  }
  return out;
}
