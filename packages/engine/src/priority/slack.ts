// 03d v1.0 §3.0 words (lane-05 step 0 prototype): land, partner, partner wait, promise slack σP, hold slack σH and slack
// σ = min(σP, σH) (OQ-6), the padding reserve of a group, and the smart anchor of a moved booking. Pure; read at t.
import { liveInterval } from '../live.js';
import { stationPolicy } from '../replan.js';
import type { EngineLine, EngineState } from '../state.js';
import { holdOf, smartOf } from './config.js';
import { requiredSlack } from './adaptive.js';

// land(L): a done line's Done + carry; a cooking or fired line's live end + carry; an unfired placed line's planned
// booking end (its load's for a batch member) + carry; null for anything else (ended, or not placed yet).
export function landOf(state: EngineState, line: EngineLine, t: number): number | null {
  if (line.stage === 'done' || line.stage === 'served') return line.done_at === null ? null : line.done_at + line.carry_ms;
  if (line.stage === 'cooking' || (line.stage === 'added' && line.fired_at !== null)) {
    const iv = liveInterval(state, line.order_item_id, t);
    return iv === null ? null : Math.max(iv.end, t) + line.carry_ms;
  }
  if (line.stage !== 'added' || line.fire_ms === null) return null;
  if (line.booked !== null) return line.booked.end + line.carry_ms;
  const load = line.load_id === null ? undefined : state.stations[line.station_id]?.loads[line.load_id];
  return load === undefined ? null : load.booked.end + line.carry_ms;
}

// §3.0 Partner: another open line (added, cooking or done, not served) of L's sync group; an immediate line has none.
export function partnersOf(state: EngineState, line: EngineLine): EngineLine[] {
  if (line.serve_mode !== 'sync') return [];
  const g = state.orders[line.order_id]?.groups[line.group_id];
  if (g === undefined) return [];
  const out: EngineLine[] = [];
  for (const id of g.line_ids) {
    if (id === line.order_item_id) continue;
    const p = state.lines[id];
    if (p !== undefined && p.serve_mode === 'sync' && p.units > 0 && (p.stage === 'added' || p.stage === 'cooking' || p.stage === 'done')) out.push(p);
  }
  return out;
}

// The group's promise P(g) (the group's own, else the order's) and target T(g); null with no group / no promise.
export function promiseOf(state: EngineState, line: Pick<EngineLine, 'order_id' | 'group_id'>): { P: number; T: number } | null {
  const order = state.orders[line.order_id];
  const g = order?.groups[line.group_id];
  if (order === undefined || g === undefined) return null;
  const P = g.promise_ms === undefined ? order.promise_ms : g.promise_ms;
  return P === null ? null : { P, T: g.target_land_ms };
}

// §2.4, PL-1: the reserve a group keeps: min(smart_padding_reserve_ms, its padding P − T) (never below 0).
export function reserveOf(state: EngineState, line: Pick<EngineLine, 'order_id' | 'group_id'>): number {
  const pt = promiseOf(state, line);
  if (pt === null) return 0;
  return Math.max(0, Math.min(smartOf(state).padding_reserve_ms, pt.P - pt.T));
}

// σ(L, t) = min(σP, σH) with L landing at `land` (03d §3.0): σP = P − reserve − group land; σH = min over L's cooking or
// done partners p of h(p) − (land − land(p)). `lands` overrides partners' lands (a trial plan). +∞ with no promise.
export function slackAt(state: EngineState, line: EngineLine, land: number, t: number, lands?: ReadonlyMap<string, number>): { slack: number; partner: string | null } {
  const pt = promiseOf(state, line);
  let group = land;
  let sigmaH = Number.POSITIVE_INFINITY;
  let partner: string | null = null;
  for (const p of partnersOf(state, line)) {
    const lp = lands?.get(p.order_item_id) ?? landOf(state, p, t);
    if (lp === null) continue;
    group = Math.max(group, lp);
    if (p.stage === 'cooking' || p.stage === 'done' || p.fired_at !== null) {
      const h = holdOf(p) - (land - lp);
      if (h < sigmaH) {
        sigmaH = h;
        partner = p.order_item_id;
      }
    }
  }
  const sigmaP = pt === null ? Number.POSITIVE_INFINITY : pt.P - reserveOf(state, line) - group;
  return sigmaH < sigmaP ? { slack: sigmaH, partner } : { slack: sigmaP, partner: null };
}

// 03d §4.2: slackOf(state, line, t) — σ of the line if it fires at t (its land = t + prep + cook (its booking's length) +
// carry; a fired / cooking line: its live land).
export function slackOf(state: EngineState, line: EngineLine, t: number): number {
  const dur = line.booked !== null ? line.booked.end - line.booked.start : line.cook_ms;
  const land = line.stage === 'added' && line.fired_at === null ? t + line.prep_ms + dur + line.carry_ms : (landOf(state, line, t) ?? t);
  return slackAt(state, line, land, t).slack;
}

// Step 0 reading (reported): a booking a smart placement or a tick backfill moved keeps T and P, and its stored deadline
// becomes its new fire + the station's keep, so 03a pass 1 (latestFit ≤ d − keep) keeps it where the smart rule put it
// and never re-places it into the slot it gave away.
export function smartAnchor(state: EngineState, line: EngineLine): number {
  return line.fire_ms! + stationPolicy(state, line.station_id).keep_ms;
}

// Owner ruling step 0.5 (2): a station with an overrun in progress (a cooking line past its start + prep + cook at t).
export function overrunOn(state: EngineState, station_id: string, t: number): boolean {
  for (const l of Object.values(state.lines)) {
    if (l.station_id === station_id && l.stage === 'cooking' && l.started_at !== null && t > l.started_at + l.prep_ms + l.cook_ms) return true;
  }
  return false;
}

// The latest a moved booking's group may land (B-2 (c)): P − reserve; on a station with an overrun in progress no
// padding is spent at all (owner ruling step 0.5 (2)): T, or the land it had (the callers keep "no worse than before").
// EXPERIMENT: `gain_ms` = what the move saves the moved group; read only by the adaptive reserve (P − the least slack
// it accepts for that gain; the overrun guard stays on top). Absent policy: the fixed reserve exactly.
export function landCap(state: EngineState, line: EngineLine, t: number, gain_ms = 0): number {
  const pt = promiseOf(state, line);
  if (pt === null) return Number.POSITIVE_INFINITY;
  const ad = smartOf(state).adaptive;
  if (ad !== undefined) {
    const max = ad.max_moves;
    if (max !== undefined && pushesOf(state, line) >= max) return Number.NEGATIVE_INFINITY;
    const cap = pt.P - requiredSlack(ad, gain_ms, line.station_id);
    return overrunOn(state, line.station_id, t) ? Math.min(pt.T, cap) : cap;
  }
  return overrunOn(state, line.station_id, t) ? Math.min(pt.T, pt.P - reserveOf(state, line)) : pt.P - reserveOf(state, line);
}

// EXPERIMENT (F5): how often a smart move pushed this group later (written only when adaptive.max_moves is set).
export function pushesOf(state: EngineState, line: Pick<EngineLine, 'order_id' | 'group_id'>): number {
  const g = state.orders[line.order_id]?.groups[line.group_id] as { smart_pushes?: number } | undefined;
  return g?.smart_pushes ?? 0;
}
export function countPush(state: EngineState, order_item_id: string): EngineState {
  if (smartOf(state).adaptive?.max_moves === undefined) return state;
  const l = state.lines[order_item_id];
  const o = l === undefined ? undefined : state.orders[l.order_id];
  const g = l === undefined ? undefined : o?.groups[l.group_id];
  if (l === undefined || o === undefined || g === undefined) return state;
  const next = { ...g, smart_pushes: pushesOf(state, l) + 1 } as typeof g;
  return { ...state, orders: { ...state.orders, [o.order_id]: { ...o, groups: { ...o.groups, [l.group_id]: next } } } };
}

// EXPERIMENT: the red team's decision log. Null in every host and every test but the red-team harness; it never feeds
// back into a decision.
export type Decision = { where: 'tick' | 'placement'; t: number; mover: string; pushed: string; station_id: string; s_ms: number; g_ms: number; allowed: boolean };
export const probe: { sink: ((d: Decision) => void) | null } = { sink: null };
