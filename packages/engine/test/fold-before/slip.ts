// The slip upkeep as it stood before 03a HD-1 (main 26ed7838c), copied unchanged from src; only held-dishes.test.ts reads it.
// A later rule change of the slip makes that comparison meaningless: delete this folder and the first test with it.
// 03a §3.8 slip warning: the estimate per sync group, the crossing (`slipCrossing`), `slip_due` per table key with its
// minimum `next_alert_due_at` (kept by the folds, upkeepSlips), and getAlertIntents / nextAlertDueAt (§6.1g) for the
// hub's `fires_alerts` tick; §3.10's overload item. Pure: every time is the caller's `now` or a value of the state.
//
// Estimate of a line at t (F §4.7 formulas with carry, §3.8; the group's estimate is the maximum over its sync lines):
//   - COOKING: started + prep + cook + carry (fixed; cook = the AD-4 occupancy cook at the effective capacity);
//   - done / served: done_at + carry (fixed);
//   - fired, not started: s(t) + prep + cook + carry, s(t) its packed Start (§3.3, BF-14 (a): the packing of
//     liveInterval itself, live.ts packStation, so the fired lines ahead of it count);
//   - unfired: max(planned land, t + prep + cook + carry), planned land = its booking's end (a batch member: its
//     load's) + carry.
// Trigger: estimate > level, level = slips[key] ? last_estimate + slip_threshold_ms : lateLevel(P, slip_threshold_ms).
// ⚠️ 03a v1.2.17 L-1 / L-6 / L-8 (owner 2026-12-05, QA10 R10-13 / QA11 R11-10): the first level is the group's PROMISE
// P + threshold (`@pos/domain` lateLevel; was T + threshold); a group with no promise (P null: a held round) never slips.
//
// ⚠️ 03a v1.2.18 LN-3 (QA2 D2-1, desk lead 2026-12-06): the SLIP no longer searches the projection. A group crosses at
// max(placed_at, level + 1) while it has an in-flight line (groupCrossing); the item's estimate is the raise instant.
// The line crossing below is kept for §3.5.7 priority only (LN-4: the projection lives only in kitchen priority).
// Crossing of a line (the earliest t with estimate(t) > level; BF-3: carry included), never before `lo`:
//   - COOKING / done: lo when the fixed land already exceeds the level, else none;
//   - unfired: lo when the planned land already exceeds, else max(lo, level − prep − cook − carry + 1);
//   - fired, not started: found on the packing (monotone search: lo false, the first t true);
//   - none at or after its order's exit time (§3.3: from then on every reader treats the order as gone).
// The group's crossing is the minimum over its lines, the key's the minimum over its unresolved sync groups.
//
// Proposed (implementer, overnight) readings, each keeping the stated rules:
//   R1 "or the fold's recorded_at when its planned land already exceeds the level" → `lo` = the order's placed_at
//      (≤ every fold that can touch it): due in the same pass as with recorded_at, but slip_due becomes a pure
//      function of the state, so the per-key upkeep equals a full recompute (test 106) and live = replay (test 92)
//      without the value depending on which fold last touched the key. At the submit fold placed_at = recorded_at
//      (test 91's slip half).
//   R2 "> level" is strict on integer ms, so the unstarted crossing is level − prep − cook − carry + 1 (the spec's
//      "t = level − prep − cook" gives estimate = level, no slip); at it getAlertIntents has the item, at − 1 none.
//   R3 "per sync group": only groups with a sync line slip, and only their sync lines count for the estimate and for
//      resolution; an immediate line (a starter, an expedite, a return) never slips.
//   R4 a key's slip resolves when every order of slips[key].order_ids is absent, out of the engine, or has every sync
//      group resolved (every sync line done or later); a later order on the same table never un-resolves it. Any
//      fold that makes a resolved key unresolved clears resolved_at (§3.8 names ItemDoneUndone).
//   R5 BF-4 (with AD-13): for a key with an open alert and no resolution, slip_due = the latest exit time of the
//      slip's unresolved orders (the AD-13 abandon time max(last_line_fold_at + order_abandon_ms, latest planned
//      land), found from the exit predicate itself, as tick.ts abandonTime), or none when one of them cannot exit by
//      time alone (an unfired line); getAlertIntents then lists the key in `resolved`.
//   R6 the slip item: the key's sync groups whose crossing is reached at now; order_ids = their orders, oldest first
//      (placed_at, order_id); estimate = the largest group estimate at now; target = that group's T; promise = that
//      T + its order's padding (promise_ms − target_land_ms of the order: the state keeps no per-group promise).
//   R7 overload (§3.10): every station, sorted by id; waiting = the orders in the engine with a line on the station
//      not yet done (unfired, fired or COOKING); capped = an unfired line of the station has `capped` (AD-15 / 16).
//   R8 upkeep: the touched keys are found by comparing the fold's input and output (copy-on-write, so a changed line,
//      order or slip is a new object), over the lines and orders the fold names (task 18p, §7.1; lifecycle.ts FoldScope;
//      a re-plan compares the whole maps): the keys of every changed order and of every changed line's order, every
//      changed slip key; BF-14 (b) generalised — a changed in-flight line (fired-not-started or COOKING, before or
//      after) also touches the keys of every fired-not-started line of its station, and an effective-capacity change
//      counts as a change of every order with a line on that station (its exit time moves); a changed slip_threshold_ms or order_abandon_ms (or the first config) touches
//      every key. The recompute is O(lines of the touched keys). Two reads remain beyond §7.1's terms, since v3 keeps no
//      index for them: the fired-not-started lines of a station (one pass over the lines, at most once per fold, only
//      when an in-flight line changed or a touched key has a fired-not-started line) and a key's orders (one read of
//      each present order's table_key, ordersByKey).
import { effectiveCapacity } from '../../src/capacity.js';
import { ORDER_EXIT_AFTER_SERVED_MS, orderInEngine, type FoldScope } from '../../src/lifecycle.js';
import { liveProfiles, packStation } from '../../src/live.js';
import { pressureBp, pressureWindowOf } from '../../src/pressure.js';
import { occupiedCook } from '../../src/profile.js';
import { lateLevel } from '@pos/domain';
import type { ItemsReleasedPayload, LinePrioritizedPayload } from '@pos/events';
import type { EngineLine, EngineOrder, EngineState, SlipRecord } from '../../src/state.js';

export interface AlertIntents {
  slips: Array<{ table_key: string; order_ids: string[]; estimate: number; target: number; promise: number }>;
  resolved: Array<{ table_key: string; alert_id: string }>;
  overload: Array<{ station_id: string; pressure_bp: number; waiting: number; capped: boolean }>;
  // ⚠️ 03a v1.2.10 §3.5.7 PR-3 (STAB-7): one LinePrioritized per due group whose waiting line drives its delay at now,
  // and the due groups that fail condition 3 at now, each with its pure recheck_at (the host parks them, §6.2a step 7).
  prioritized: LinePrioritizedDraft[];
  priority_waits: Array<{ group_id: string; recheck_at: number | null }>;
}

// The draft as the other engine drafts (tick.ts): no envelope ids or times; the host stamps them.
export type LinePrioritizedDraft = { stream_type: 'order'; stream_id: string; event_type: 'LinePrioritized'; schema_version: 1; payload: LinePrioritizedPayload };

// 03a v1.2.10 §3.5.7 PR-1 (re-review F-1, review M-10): the effective limit of a "No limit" line (30 min), exported like
// ORDER_EXIT_AFTER_SERVED_MS.
export const MAX_DELAY_NO_LIMIT_MS = 1_800_000;

const INF = Number.POSITIVE_INFINITY;
const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const ENDED: ReadonlySet<EngineLine['stage']> = new Set(['done', 'served', 'removed', 'voided', 'returned']);

function thresholdOf(state: EngineState): number | null {
  return state.config?.settings.slip_threshold_ms ?? null;
}

// AD-8: a listed line not yet filled by its ItemAdded is not a line.
function isPlaceholder(line: EngineLine): boolean {
  return line.units === 0 && line.fire_ms === null && line.booked === null;
}

function isFiredNotStarted(line: EngineLine): boolean {
  return line.stage === 'added' && line.fired_at !== null;
}

function isInFlight(line: EngineLine): boolean {
  return line.stage === 'cooking' || isFiredNotStarted(line);
}

// ---- reading context: lazily built per call, never stored ----------------------------------------------------------

// The in-flight lines of every station, one pass over the lines (the exit filter is applied per t).
function inFlightByStation(lines: EngineState['lines']): Map<string, EngineLine[]> {
  const out = new Map<string, EngineLine[]>();
  for (const id in lines) {
    const l = lines[id]!;
    if (!isInFlight(l)) continue;
    const list = out.get(l.station_id);
    if (list === undefined) out.set(l.station_id, [l]);
    else list.push(l);
  }
  return out;
}

class Ctx {
  private exits = new Map<string, number>();

  // `flight`: the pass over state.lines when the caller has already made it.
  constructor(
    readonly state: EngineState,
    private flight: Map<string, EngineLine[]> | null = null,
  ) {}

  private inFlight(station_id: string): readonly EngineLine[] {
    this.flight ??= inFlightByStation(this.state.lines);
    return this.flight.get(station_id) ?? [];
  }

  // BF-14 (a): the end of a fired-not-started line's packed interval at t (liveInterval's packing), or null when its
  // order is out of the engine at t.
  packedEnd(line: EngineLine, t: number): number | null {
    const station = this.state.stations[line.station_id];
    if (station === undefined) return null;
    const memo = new Map<string, boolean>();
    const live = this.inFlight(line.station_id).filter((l) => {
      let v = memo.get(l.order_id);
      if (v === undefined) {
        const o = this.state.orders[l.order_id];
        v = o !== undefined && orderInEngine(this.state, o, t);
        memo.set(l.order_id, v);
      }
      return v;
    });
    if (!live.includes(line)) return null;
    return packStation(station, live, t).bookings.get(line.order_item_id)?.end ?? null;
  }

  exitAt(order: EngineOrder): number {
    let e = this.exits.get(order.order_id);
    if (e === undefined) {
      e = exitTime(this.state, order);
      this.exits.set(order.order_id, e);
    }
    return e;
  }
}

// §3.3: the earliest t at which the order is out of the engine by time alone (served rule or the AD-13 abandon rule),
// INF when never (an unfired line, a listed line not yet seen, no config). Found from the exit predicate itself, as
// tick.ts abandonTime, so there is no second copy of the planned-land rule.
function exitTime(state: EngineState, order: EngineOrder): number {
  const served = order.last_served_at === null ? INF : order.last_served_at + ORDER_EXIT_AFTER_SERVED_MS;
  return Math.min(served, abandonTime(state, order));
}

function abandonTime(state: EngineState, order: EngineOrder): number {
  const ms = state.config?.settings.order_abandon_ms;
  if (ms === undefined || order.awaiting > 0) return INF;
  for (const id of order.line_ids) {
    const l = state.lines[id];
    if (l !== undefined && l.stage === 'added' && l.fired_at === null) return INF;
  }
  const o = order.last_served_at === null ? order : { ...order, last_served_at: null };
  const gone = (t: number): boolean => !orderInEngine(state, o, t);
  const lo = order.last_line_fold_at + ms;
  if (gone(lo)) return lo;
  let span = 1;
  while (!gone(lo + span)) {
    span *= 2;
    if (span > 2 ** 46) return INF;
  }
  let a = lo + span / 2;
  let b = lo + span;
  while (b - a > 1) {
    const m = a + Math.floor((b - a) / 2);
    if (gone(m)) b = m;
    else a = m;
  }
  return b;
}

// ---- groups ---------------------------------------------------------------------------------------------------------

type SyncGroup = { order: EngineOrder; target: number; promise: number | null; lines: EngineLine[] };

// ⚠️ 03a v1.2.17 L-8: a group with a stored promise_ms of null has no P (held, not promised) and never slips.
// ⚠️ 03a v1.2.18 LN-3 (lane lead, hostile review H-3, QA2 D2-9): ONE promise per round — the P of every promised group
// is the ROUND's promise, the one orders.ready_at_ms stores (05 L1 readyAtAccept): EngineOrder.promise_ms (the max group
// promise at accept, never moved; a sent held round: HeldOrderSent.promise_ms, LN-7), capped by the latest stored group
// promise (the takeaway pickup cap, L-8 H-2 (a): the token's ready-by). A group added after accept (open row O-2)
// never moves it. So a lime group planned earlier than the karahi never alerts before the round's "Food at". Absent
// group fields (a v1.2.16 snapshot) → EngineOrder.promise_ms.
function orderPromise(order: EngineOrder): number {
  let p: number | null = null;
  for (const gid in order.groups) {
    const v = order.groups[gid]!.promise_ms;
    if (v !== undefined && v !== null && (p === null || v > p)) p = v;
  }
  return p === null ? order.promise_ms : Math.min(order.promise_ms, p);
}

function groupPromise(order: EngineOrder, g: EngineOrder['groups'][string]): number | null {
  return g.promise_ms === null ? null : orderPromise(order);
}

// R3: the order's groups with a sync line, each with its sync lines (placeholders and absent ids left out).
export function isSlipLine(order: EngineOrder, line: EngineLine): boolean {
  return line.serve_mode === 'sync' ||
    (order.pickup_at_ms !== null && !order.boosted && line.return_of === null && !line.expedited);
}

function slipGroups(state: EngineState, order: EngineOrder): SyncGroup[] {
  const out: SyncGroup[] = [];
  for (const gid of Object.keys(order.groups).sort(byId)) {
    const g = order.groups[gid]!;
    const lines: EngineLine[] = [];
    for (const id of g.line_ids) {
      const l = state.lines[id];
      if (l !== undefined && l.order_id === order.order_id && isSlipLine(order, l) && !isPlaceholder(l)) lines.push(l);
    }
    if (lines.length > 0) out.push({ order, target: g.target_land_ms, promise: groupPromise(order, g), lines });
  }
  return out;
}

function groupResolved(g: SyncGroup): boolean {
  return g.lines.every((l) => ENDED.has(l.stage));
}

// R4: every sync group resolved; an order still awaiting listed lines is not.
function orderResolved(state: EngineState, order: EngineOrder): boolean {
  return order.awaiting === 0 && slipGroups(state, order).every(groupResolved);
}

// ---- estimate and crossing (slipCrossing) ---------------------------------------------------------------------------

function capOf(state: EngineState, line: EngineLine): number {
  const station = state.stations[line.station_id];
  const cap = station === undefined ? 0 : effectiveCapacity(station);
  return cap >= 1 ? cap : Math.max(1, line.units);
}

function cookingLand(state: EngineState, line: EngineLine): number {
  return line.started_at! + line.prep_ms + occupiedCook(line, capOf(state, line)) + line.carry_ms;
}

// An unfired line's planned interval: its booking, or its load's (a batch member, AD-7 for loads).
function plannedInterval(state: EngineState, line: EngineLine): { start: number; end: number } | null {
  if (line.booked !== null) return line.booked;
  const load = line.load_id === null ? undefined : state.stations[line.station_id]?.loads[line.load_id];
  return load !== undefined && load.order_item_ids.includes(line.order_item_id) ? load.booked : null;
}

// The line's estimate at t, or null when it lands nothing (ended without a land, unplaced, out of the engine).
function lineEstimate(ctx: Ctx, line: EngineLine, t: number): number | null {
  const state = ctx.state;
  switch (line.stage) {
    case 'cooking':
      return cookingLand(state, line);
    case 'done':
    case 'served':
      return line.done_at === null ? null : line.done_at + line.carry_ms;
    case 'added': {
      if (line.fired_at !== null) {
        const end = ctx.packedEnd(line, t);
        return end === null ? null : end + line.carry_ms;
      }
      const iv = plannedInterval(state, line);
      if (iv === null) return null;
      return Math.max(iv.end, t + line.prep_ms + (iv.end - iv.start)) + line.carry_ms;
    }
    default:
      return null;
  }
}

// ⚠️ 03a v1.2.16 EQ1-1 (D1-5): for the §3.8 SLIP only an IN-FLIGHT line crosses (fired, not started; or COOKING). An
// unfired line (planned or held), a done / served / ended line and a line waiting for a weight (EQ1-8) never cross, so
// a group slips only from its fired lines. The §3.5.7 priority crossing (PR-3) is unchanged: it reads every waiting
// line from its planned land (`lineCrossing`).
const inFlight = (line: EngineLine): boolean => line.weight_pending !== true && (line.stage === 'cooking' || (line.stage === 'added' && line.fired_at !== null));

function lineCrossing(ctx: Ctx, line: EngineLine, level: number, lo: number, exit: number): number {
  const state = ctx.state;
  let c = INF;
  switch (line.stage) {
    case 'cooking':
      if (cookingLand(state, line) > level) c = lo;
      break;
    case 'done':
    case 'served':
      if (line.done_at !== null && line.done_at + line.carry_ms > level) c = lo;
      break;
    case 'added': {
      if (line.fired_at !== null) {
        c = firedCrossing(ctx, line, level, lo, exit);
        break;
      }
      const iv = plannedInterval(state, line);
      if (iv === null) break;
      c = iv.end + line.carry_ms > level ? lo : Math.max(lo, level - line.prep_ms - (iv.end - iv.start) - line.carry_ms + 1);
      break;
    }
    default:
      break;
  }
  return c < exit ? c : INF;
}

// BF-14 (a): the first t ≥ lo at which the packed estimate exceeds the level. s(t) ≥ max(fire, t), so at
// hi = level − prep − cook − carry + 1 the estimate exceeds it whenever the line still packs; a range cut by the exit
// that never crosses gives none. Binary search keeps "lo false, hi true", so the result r has estimate(r) > level and
// estimate(r − 1) ≤ level.
// Assumption: the packed estimate is non-decreasing in t (each packed Start is the earliest fit ≥ max(fire, t) beside
// fixed COOKING intervals); then the result is the earliest crossing. The packing is non-monotone when an order ahead
// exits (it leaves the engine and frees its unit), and then the result is still an instant r with estimate(r) > level
// and estimate(r − 1) ≤ level and a pure function of the state, so per-key = full recompute, live = replay and test
// 92's item / no-item pair hold regardless.
function firedCrossing(ctx: Ctx, line: EngineLine, level: number, lo: number, exit: number): number {
  const pred = (t: number): boolean => {
    const e = ctx.packedEnd(line, t);
    return e !== null && e + line.carry_ms > level;
  };
  if (lo >= exit) return INF;
  if (pred(lo)) return lo;
  let hi = Math.max(lo + 1, level - line.prep_ms - line.cook_ms - line.carry_ms + 1);
  if (hi >= exit) hi = exit - 1;
  if (hi <= lo || !pred(hi)) return INF;
  // Nothing ahead pushes the line at hi − 1 (the usual case: s(t) = max(t, a constant)): hi is the first crossing,
  // since the estimate is non-decreasing in t. Otherwise search [lo, hi).
  if (hi - 1 === lo || !pred(hi - 1)) return hi;
  let a = lo;
  hi -= 1;
  while (hi - a > 1) {
    const m = a + Math.floor((hi - a) / 2);
    if (pred(m)) hi = m;
    else a = m;
  }
  return hi;
}

// L-1: never below the group's own P + threshold; a re-raise also waits for the last estimate + threshold (F §4.7
// D44). Per group, so a later round on a key with an older slip record is measured against its own promise (review
// H-1). L-8: no P → no level (never slips).
function levelOf(g: SyncGroup, slip: SlipRecord | undefined, th: number): number | null {
  if (g.promise === null) return null;
  const own = lateLevel(g.promise, th);
  return slip === undefined ? own : Math.max(own, slip.last_estimate + th);
}

// slipCrossing: the group's crossing time (INF when none). The one function behind slip_due and getAlertIntents.
// ⚠️ 03a v1.2.18 LN-3 (QA2 D2-1): no longer searched on the projection. A group with a promise (level non-null) and at
// least one IN-FLIGHT line (EQ1-1 / EQ1-8, `inFlight`) crosses at `max(placed_at, level + 1)` — the first instant NOW is
// strictly past P + threshold (or the re-raise level) — when that is before the order's exit; else none. A constant of
// the state (R1: placed_at, never a fold time), so the per-key upkeep equals a full recompute (test 106) and live =
// replay (test 92); in-flight changes only by folds (R8 unchanged).
function groupCrossing(ctx: Ctx, g: SyncGroup, level: number | null): number {
  if (level === null || !g.lines.some(inFlight)) return INF;
  const c = Math.max(g.order.placed_at, level + 1);
  return c < ctx.exitAt(g.order) ? c : INF;
}

// R5 (BF-4): the latest exit time of the slip's unresolved orders, or null.
function abandonDue(ctx: Ctx, slip: SlipRecord): number | null {
  let due = Number.NEGATIVE_INFINITY;
  for (const id of slip.order_ids) {
    const order = ctx.state.orders[id];
    if (order === undefined || orderResolved(ctx.state, order)) continue;
    const e = ctx.exitAt(order);
    if (e === INF) return null;
    due = Math.max(due, e);
  }
  return due === Number.NEGATIVE_INFINITY ? null : due;
}

// §3.8 slip_due[key]: (a) resolved_at of a resolved slip with an open alert; BF-4 the abandon time of an open alert's
// unresolved orders; (b) with no open alert, the crossing of the key's unresolved sync groups; else null.
function keyDue(ctx: Ctx, key: string, orders: readonly EngineOrder[]): number | null {
  const th = thresholdOf(ctx.state);
  if (th === null) return null;
  const slip = ctx.state.slips[key];
  if (slip !== undefined && slip.alert_id !== null) return slip.resolved_at ?? abandonDue(ctx, slip);
  let best = INF;
  for (const order of orders) {
    if (order.awaiting > 0) continue;
    for (const g of slipGroups(ctx.state, order)) {
      if (!groupResolved(g)) best = Math.min(best, groupCrossing(ctx, g, levelOf(g, slip, th)));
    }
  }
  return best === INF ? null : best;
}

// The present orders of the given keys (all keys when `only` is undefined), oldest first (placed_at, order_id).
function ordersByKey(state: EngineState, only?: ReadonlySet<string>): Map<string, EngineOrder[]> {
  const out = new Map<string, EngineOrder[]>();
  for (const id in state.orders) {
    const o = state.orders[id]!;
    if (only !== undefined && !only.has(o.table_key)) continue;
    const list = out.get(o.table_key);
    if (list === undefined) out.set(o.table_key, [o]);
    else list.push(o);
  }
  for (const list of out.values()) list.sort((a, b) => a.placed_at - b.placed_at || byId(a.order_id, b.order_id));
  return out;
}

// The full recompute of slip_due (test 106: the per-key upkeep must equal it after every fold).
export function slipDueOf(state: EngineState): Record<string, number> {
  const byKey = ordersByKey(state);
  const keys = new Set<string>([...byKey.keys(), ...Object.keys(state.slips)]);
  const ctx = new Ctx(state);
  const out: Record<string, number> = {};
  for (const key of [...keys].sort(byId)) {
    const v = keyDue(ctx, key, byKey.get(key) ?? []);
    if (v !== null) out[key] = v;
  }
  return out;
}

// Per unresolved sync group of the key at t (orders in the engine, none awaiting): its level, crossing and estimate at
// t. A pure reader of the same slipCrossing / estimate as getAlertIntents (the test oracle of test 92).
export function slipGroupsAt(state: EngineState, key: string, t: number): Array<{ order_id: string; placed_at: number; level: number | null; crossing: number; estimate: number; in_flight_estimate: number }> {
  const th = thresholdOf(state);
  if (th === null) return [];
  const ctx = new Ctx(state);
  const slip = state.slips[key];
  const out: Array<{ order_id: string; placed_at: number; level: number | null; crossing: number; estimate: number; in_flight_estimate: number }> = [];
  for (const order of ordersByKey(state, new Set([key])).get(key) ?? []) {
    if (order.awaiting > 0 || !orderInEngine(state, order, t)) continue;
    for (const g of slipGroups(state, order)) {
      if (groupResolved(g)) continue;
      const level = levelOf(g, slip, th);
      let est = Number.NEGATIVE_INFINITY;
      let flying = Number.NEGATIVE_INFINITY; // EQ1-1: the estimate of the lines that can cross (in flight)
      for (const l of g.lines) {
        const e = lineEstimate(ctx, l, t) ?? Number.NEGATIVE_INFINITY;
        est = Math.max(est, e);
        if (inFlight(l)) flying = Math.max(flying, e);
      }
      out.push({ order_id: order.order_id, placed_at: order.placed_at, level, crossing: groupCrossing(ctx, g, level), estimate: est, in_flight_estimate: flying });
    }
  }
  return out;
}

// ---- 03a v1.2.10 §3.5.7 PR-2, PR-3: max delay → priority (STAB-7) ---------------------------------------------------
//
// A group g of the order (every group: an immediate line is its own group, §3.2), its lines without placeholders:
//   E_w(g, t) = max over g's waiting lines (stage added, not fired; hidden or frozen) of lineEstimate (§3.8);
//   F(g, t)   = max over g's fired-not-started (lineEstimate, packed), COOKING (max(planned land, t + carry): an overrun
//               counts, re-review R-2) and done-not-served (done_at + carry) lines; −∞ when none;
//   level(g)  = T(g) + limit(g), limit(g) = min over the waiting lines with priority_at null of max_delay_ms ??
//               MAX_DELAY_NO_LIMIT_MS; no level (condition 1 fails) when there is no such line.
// priority_due[g] = the level crossing (condition 2 only, monotone between folds): lineCrossing over g's waiting lines
// from the order's placed_at (re-review R-3), none at or after its exit. Condition 3 (E_w > F) is checked at the draft.
// Proposed (implementer) reading: an order still awaiting listed lines has no entry (as keyDue: its plan is not made).

type PGroup = { order: EngineOrder; group_id: string; target: number; lines: EngineLine[] };

function isWaiting(l: EngineLine): boolean {
  return l.stage === 'added' && l.fired_at === null;
}

function pGroup(state: EngineState, order: EngineOrder, group_id: string): PGroup | null {
  const g = order.groups[group_id];
  if (g === undefined) return null;
  const lines: EngineLine[] = [];
  for (const id of g.line_ids) {
    const l = state.lines[id];
    if (l !== undefined && l.order_id === order.order_id && !isPlaceholder(l)) lines.push(l);
  }
  return lines.length === 0 ? null : { order, group_id, target: g.target_land_ms, lines };
}

// The order of a group id (`order_id:index`, §3.3).
function orderIdOfGroup(group_id: string): string {
  const k = group_id.lastIndexOf(':');
  return k < 0 ? group_id : group_id.slice(0, k);
}

function priorityLevel(g: PGroup): number | null {
  let limit = INF;
  for (const l of g.lines) if (isWaiting(l) && l.priority_at === null) limit = Math.min(limit, l.max_delay_ms ?? MAX_DELAY_NO_LIMIT_MS);
  return limit === INF ? null : g.target + limit;
}

function waitingEstimate(ctx: Ctx, g: PGroup, t: number): number {
  let e = Number.NEGATIVE_INFINITY;
  for (const l of g.lines) if (isWaiting(l)) e = Math.max(e, lineEstimate(ctx, l, t) ?? Number.NEGATIVE_INFINITY);
  return e;
}

function fixedLand(ctx: Ctx, g: PGroup, t: number): number {
  let f = Number.NEGATIVE_INFINITY;
  for (const l of g.lines) {
    if (isFiredNotStarted(l)) f = Math.max(f, lineEstimate(ctx, l, t) ?? Number.NEGATIVE_INFINITY);
    else if (l.stage === 'cooking') f = Math.max(f, cookingLand(ctx.state, l), t + l.carry_ms);
    else if (l.stage === 'done' && l.done_at !== null) f = Math.max(f, l.done_at + l.carry_ms);
  }
  return f;
}

function priorityCrossing(ctx: Ctx, g: PGroup): number {
  if (g.order.awaiting > 0) return INF;
  const level = priorityLevel(g);
  if (level === null) return INF;
  const exit = ctx.exitAt(g.order);
  let c = INF;
  for (const l of g.lines) if (isWaiting(l)) c = Math.min(c, lineCrossing(ctx, l, level, g.order.placed_at, exit));
  return c;
}

// The full recompute of priority_due (test 106: the per-group upkeep equals it after every fold; test 177).
export function priorityDueOf(state: EngineState): Record<string, number> {
  const ctx = new Ctx(state);
  const out: Record<string, number> = {};
  for (const oid of Object.keys(state.orders).sort(byId)) {
    const order = state.orders[oid]!;
    for (const gid of Object.keys(order.groups).sort(byId)) {
      const g = pGroup(state, order, gid);
      if (g === null) continue;
      const c = priorityCrossing(ctx, g);
      if (c !== INF) out[gid] = c;
    }
  }
  return out;
}

// §3.5.7 PR-2 at t, for the fold (priority_delay_ms = delay(g, recorded_at)) and the views (PR-8): E_w − T, and the
// live F(g, t) (the PR-4 floor). Absent group → null.
export function priorityTerms(state: EngineState, order_id: string, group_id: string, t: number): { waiting: number; fixed: number; target: number } | null {
  const order = state.orders[order_id];
  const g = order === undefined ? null : pGroup(state, order, group_id);
  if (g === null) return null;
  const ctx = new Ctx(state);
  return { waiting: waitingEstimate(ctx, g, t), fixed: fixedLand(ctx, g, t), target: g.target };
}

// PR-3 "The search": the first t > now, t < exit, with E_w(g, t) > F(g, t) on the current state, or null. Breakpoints:
// the knees of g's lines (an unfired line's estimate rises from its booking start − prep, a COOKING line's overrun term
// from planned land − carry), the fires of the in-flight lines on the stations of g's fired lines and the ends of their
// COOKING lines (where a packing may step), and (final check FC-3) the exit instants of the orders with in-flight lines
// there. Proposed (implementer) reading of "on each piece E_w − F is linear, so its first instant > 0 is closed form": on
// each piece the difference is tested for linearity at both ends and the middle; a piece that is not linear (a packing
// step the breakpoints did not name) is halved until it is, so the result is still the first instant on the state.
function recheckAt(ctx: Ctx, g: PGroup, now: number): number | null {
  const exit = ctx.exitAt(g.order);
  const diff = (t: number): number => {
    const e = waitingEstimate(ctx, g, t);
    if (e === Number.NEGATIVE_INFINITY) return Number.NEGATIVE_INFINITY;
    const f = fixedLand(ctx, g, t);
    return f === Number.NEGATIVE_INFINITY ? INF : e - f;
  };
  const points = new Set<number>();
  const stations = new Set<string>();
  for (const l of g.lines) {
    if (isWaiting(l)) {
      const iv = plannedInterval(ctx.state, l);
      if (iv !== null) points.add(iv.start - l.prep_ms);
    } else if (l.stage === 'cooking') {
      points.add(cookingLand(ctx.state, l) - l.carry_ms);
    } else if (isFiredNotStarted(l)) {
      stations.add(l.station_id);
    }
  }
  if (stations.size > 0) {
    const seen = new Set<string>();
    for (const id in ctx.state.lines) {
      const l = ctx.state.lines[id]!;
      if (!stations.has(l.station_id) || !isInFlight(l)) continue;
      if (l.fire_ms !== null) points.add(l.fire_ms);
      if (l.stage === 'cooking') points.add(cookingLand(ctx.state, l) - l.carry_ms);
      if (!seen.has(l.order_id)) {
        seen.add(l.order_id);
        const o = ctx.state.orders[l.order_id];
        if (o !== undefined) points.add(ctx.exitAt(o));
      }
    }
  }
  const HORIZON = 2 ** 40;
  const end = exit === INF ? Math.max(now + 1, ...[...points].filter((p) => p !== INF)) + HORIZON : exit;
  const cuts = [...points].filter((p) => p > now + 1 && p < end).sort((a, b) => a - b);
  const bounds = [now + 1, ...cuts, end];
  // First t in [a, b) with diff(t) > 0 on a piece assumed linear unless shown otherwise.
  const first = (a: number, b: number): number | null => {
    if (b <= a) return null;
    const fa = diff(a);
    if (fa > 0) return a;
    if (b - a <= 2) return b - a === 2 && diff(a + 1) > 0 ? a + 1 : null;
    const z = b - 1;
    const m = a + Math.floor((z - a) / 2);
    const fm = diff(m);
    const fz = diff(z);
    // A waiting line's estimate is defined wherever its order is in the engine, and t < exit here: −∞ only when g has no
    // placed waiting line, which no t changes.
    if (fa === Number.NEGATIVE_INFINITY) return null;
    if (fm === INF || fz === INF) return first(a + 1, m + 1) ?? (fz === INF ? z : null);
    const k1 = (fm - fa) / (m - a);
    const k2 = (fz - fm) / (z - m);
    if (k1 === k2 && Number.isInteger(k1)) {
      if (k1 <= 0) return null;
      const c = a + Math.floor(-fa / k1) + 1;
      if (c >= b) return null;
      if (diff(c) > 0 && diff(c - 1) <= 0) return c;
    }
    return first(a + 1, m + 1) ?? first(m + 1, b);
  };
  for (let i = 0; i + 1 < bounds.length; i++) {
    const r = first(bounds[i]!, bounds[i + 1]!);
    if (r !== null) return r;
  }
  return null;
}

// PR-3 the draft and the waits at now (part of getAlertIntents): the groups with priority_due ≤ now whose order is in the
// engine; drafted when E_w(g, now) > F(g, now) (condition 3), else listed with recheck_at. Groups in id order.
function priorityIntents(state: EngineState, now: number): Pick<AlertIntents, 'prioritized' | 'priority_waits'> {
  const prioritized: LinePrioritizedDraft[] = [];
  const priority_waits: AlertIntents['priority_waits'] = [];
  const due = Object.keys(state.priority_due)
    .filter((k) => state.priority_due[k]! <= now)
    .sort(byId);
  if (due.length === 0) return { prioritized, priority_waits };
  const ctx = new Ctx(state);
  for (const gid of due) {
    const order = state.orders[orderIdOfGroup(gid)];
    if (order === undefined || order.awaiting > 0 || !orderInEngine(state, order, now)) continue;
    const g = pGroup(state, order, gid);
    if (g === null || priorityLevel(g) === null) continue;
    const e = waitingEstimate(ctx, g, now);
    if (!(e > fixedLand(ctx, g, now))) {
      priority_waits.push({ group_id: gid, recheck_at: recheckAt(ctx, g, now) });
      continue;
    }
    const inGroup = new Set(g.lines.map((l) => l.order_item_id));
    const order_item_ids = order.line_ids.filter((id) => inGroup.has(id) && state.lines[id]!.stage === 'added');
    prioritized.push({
      stream_type: 'order',
      stream_id: order.order_id,
      event_type: 'LinePrioritized',
      schema_version: 1,
      payload: { order_id: order.order_id, group_id: gid, order_item_ids, delay_ms: e - g.target, at_ms: now },
    });
  }
  return { prioritized, priority_waits };
}

// ⚠️ 03a v1.2.10 §3.5.7 PR-8: the view's priority of a line — on a priority line not yet started only: since_ms =
// priority_at, minutes_late = max(0, ceil((estimate(g, now) − T(g)) / 60 000)), the group's estimate the §3.8 maximum of
// its lines' estimates (its sync lines; an immediate group's own line). `ctx` is reused by a caller listing many lines.
export type LinePriority = { since_ms: number; minutes_late: number };
export function priorityOfLine(state: EngineState, line: EngineLine, now: number, memo?: Map<string, number>): LinePriority | undefined {
  if (line.priority_at === null || line.stage !== 'added') return undefined;
  const order = state.orders[line.order_id];
  const g = order === undefined ? null : pGroup(state, order, line.group_id);
  if (g === null) return undefined;
  let late = memo?.get(line.group_id);
  if (late === undefined) {
    const ctx = new Ctx(state);
    const sync = g.lines.some((l) => l.serve_mode === 'sync');
    let e = Number.NEGATIVE_INFINITY;
    for (const l of g.lines) if (!sync || l.serve_mode === 'sync') e = Math.max(e, lineEstimate(ctx, l, now) ?? Number.NEGATIVE_INFINITY);
    late = e === Number.NEGATIVE_INFINITY ? 0 : Math.max(0, Math.ceil((e - g.target) / 60_000));
    memo?.set(line.group_id, late);
  }
  return { since_ms: line.priority_at, minutes_late: late };
}

// PR-3 recheck_at of one group at now (pure; the host's parking and test 168 read it).
export function priorityRecheckAt(state: EngineState, group_id: string, now: number): number | null {
  const order = state.orders[orderIdOfGroup(group_id)];
  const g = order === undefined ? null : pGroup(state, order, group_id);
  return g === null ? null : recheckAt(new Ctx(state), g, now);
}

// PR-3 upkeep (slip_due's): the groups of the touched keys' orders recomputed, and the entries of absent orders dropped.
function upkeepPriority(ctx: Ctx, due: Record<string, number>, byKey: ReadonlyMap<string, readonly EngineOrder[]>): Record<string, number> {
  let out = due;
  const set = (gid: string, v: number): void => {
    const old = out[gid];
    if (v === INF ? old === undefined : old === v) return;
    if (out === due) out = { ...due };
    if (v === INF) delete out[gid];
    else out[gid] = v;
  };
  for (const gid in due) if (ctx.state.orders[orderIdOfGroup(gid)] === undefined) set(gid, INF);
  for (const orders of byKey.values()) {
    for (const order of orders) {
      for (const gid in order.groups) {
        const g = pGroup(ctx.state, order, gid);
        set(gid, g === null ? INF : priorityCrossing(ctx, g));
      }
    }
  }
  return out;
}

// ---- fold-side upkeep (apply-event.ts calls it after every handled fold) --------------------------------------------

// Visits (before, after) of each entry that is a different object in `next`: the named ids only, or every id when the
// fold compares the whole maps (`named` null). Same map, not written in place → nothing changed. AD-28: inside a batch
// `prev` may be the map the fold wrote, so every "before" comes from `map`. A key `prev` holds only because this fold added
// it reads undefined, and is no entry of "before".
type BeforeMap<V> = { before(prev: Record<string, V>, id: string): V | undefined; readonly wroteInPlace: boolean };

function eachChanged<V>(map: BeforeMap<V>, prev: Record<string, V>, next: Record<string, V>, named: ReadonlySet<string> | null, visit: (a: V | undefined, b: V | undefined) => void): void {
  if (prev === next && !map.wroteInPlace) return;
  if (named !== null) {
    for (const id of named) {
      const a = map.before(prev, id);
      if (a !== next[id]) visit(a, next[id]);
    }
    return;
  }
  for (const id in next) {
    const a = map.before(prev, id);
    if (a !== next[id]) visit(a, next[id]);
  }
  for (const id in prev) {
    if (next[id] !== undefined) continue;
    const a = map.before(prev, id);
    if (a !== undefined) visit(a, undefined);
  }
}

function touchedKeys(prev: EngineState, next: EngineState, named: FoldScope): { keys: Set<string>; flight: Map<string, EngineLine[]> | null } {
  const keys = new Set<string>();
  const pc = prev.config;
  const nc = next.config;
  if (
    pc !== nc &&
    (pc === null ||
      nc === null ||
      pc.settings.slip_threshold_ms !== nc.settings.slip_threshold_ms ||
      pc.settings.order_abandon_ms !== nc.settings.order_abandon_ms)
  ) {
    for (const id in prev.orders) {
      const o = named.orders.before(prev.orders, id);
      if (o !== undefined) keys.add(o.table_key);
    }
    for (const k in prev.slips) keys.add(k);
    for (const id in next.orders) keys.add(next.orders[id]!.table_key);
    for (const k in next.slips) keys.add(k);
    return { keys, flight: null };
  }
  if (prev.slips !== next.slips) {
    for (const k in prev.slips) if (prev.slips[k] !== next.slips[k]) keys.add(k);
    for (const k in next.slips) if (prev.slips[k] !== next.slips[k]) keys.add(k);
  }
  const flight = new Set<string>();
  // A changed order may change its exit time without changing a line (last_line_fold_at: OrderBoosted / ItemsReleased
  // via foldNamesOrder), and that moves the packing of the lines behind its in-flight lines: their stations count as
  // in-flight changes (review, task 15).
  const orderFlight = (o: EngineOrder, lineOf: (id: string) => EngineLine | undefined): void => {
    keys.add(o.table_key);
    for (const lid of o.line_ids) {
      const l = lineOf(lid);
      if (l !== undefined && isInFlight(l)) flight.add(l.station_id);
    }
  };
  eachChanged(named.orders, prev.orders, next.orders, named.whole ? null : named.orderIds, (a, b) => {
    if (b !== undefined) orderFlight(b, (id) => next.lines[id]);
    if (a !== undefined) orderFlight(a, (id) => named.lines.before(prev.lines, id));
  });
  const lineChanged = (l: EngineLine): void => {
    const o = next.orders[l.order_id] ?? named.orders.before(prev.orders, l.order_id);
    if (o !== undefined) keys.add(o.table_key);
    if (isInFlight(l)) flight.add(l.station_id);
  };
  eachChanged(named.lines, prev.lines, next.lines, named.whole ? null : named.lineIds, (a, b) => {
    if (b !== undefined) lineChanged(b);
    if (a !== undefined) lineChanged(a);
  });
  const capChanged = new Set<string>();
  if (prev.stations !== next.stations) {
    for (const sid in next.stations) {
      const a = prev.stations[sid];
      const b = next.stations[sid]!;
      if (a !== undefined && a !== b && effectiveCapacity(a) !== effectiveCapacity(b)) capChanged.add(sid);
    }
  }
  const addKey = (l: EngineLine): void => {
    const o = next.orders[l.order_id];
    if (o !== undefined) keys.add(o.table_key);
  };
  // A capacity change moves the AD-4 cook of the station's lines, so their orders' planned land and exit time, with no
  // line or order changed: each of those orders counts as a changed order (the keys packed behind its in-flight lines,
  // on any station).
  if (capChanged.size > 0) {
    const seen = new Set<string>();
    for (const id in next.lines) {
      const l = next.lines[id]!;
      if (!capChanged.has(l.station_id) || seen.has(l.order_id)) continue;
      seen.add(l.order_id);
      const o = next.orders[l.order_id];
      if (o !== undefined) orderFlight(o, (lid) => next.lines[lid]);
    }
  }
  if (flight.size === 0) return { keys, flight: null };
  const byStation = inFlightByStation(next.lines);
  for (const sid of flight) {
    for (const l of byStation.get(sid) ?? []) if (isFiredNotStarted(l)) addKey(l);
  }
  return { keys, flight: byStation };
}

// R4 at the fold's recorded_at: every order of the slip absent, out of the engine, or with every sync group resolved.
function slipResolved(state: EngineState, slip: SlipRecord, t: number): boolean {
  return slip.order_ids.every((id) => {
    const o = state.orders[id];
    return o === undefined || !orderInEngine(state, o, t) || orderResolved(state, o);
  });
}

// §3.8 Slip state and slip_due upkeep for the keys the fold touched (prev = the fold's input, next = its output, t =
// its recorded_at, named = what the fold names, §7.1): a resolving fold sets resolved_at = t when the alert is open, else drops slips[key]; a fold that
// un-resolves clears resolved_at; then slip_due[key] is recomputed for those keys only and next_alert_due_at is its
// minimum. Nothing changed → `next` itself (slip_due and next_alert_due_at keep their references, test 106).
export function upkeepSlips(prev: EngineState, next: EngineState, t: number, named: FoldScope): EngineState {
  if (prev === next) return next;
  const { keys: touched, flight } = touchedKeys(prev, next, named);
  if (touched.size === 0) return next;
  let slips = next.slips;
  for (const key of touched) {
    const slip = slips[key];
    if (slip === undefined) continue;
    const resolved = slipResolved(next, slip, t);
    if (resolved && slip.alert_id === null) {
      slips = { ...slips };
      delete slips[key];
    } else if (resolved && slip.resolved_at === null) {
      slips = { ...slips, [key]: { ...slip, resolved_at: t } };
    } else if (!resolved && slip.resolved_at !== null) {
      slips = { ...slips, [key]: { ...slip, resolved_at: null } };
    }
  }
  const state = slips === next.slips ? next : { ...next, slips };
  const ctx = new Ctx(state, flight); // `slips` is all that differs from `next`, so the pass over next.lines holds
  const byKey = ordersByKey(state, touched);
  let due = state.slip_due;
  for (const key of touched) {
    const v = keyDue(ctx, key, byKey.get(key) ?? []);
    const old = due[key];
    if (v === null ? old === undefined : old === v) continue;
    if (due === state.slip_due) due = { ...due };
    if (v === null) delete due[key];
    else due[key] = v;
  }
  // 03a v1.2.10 §3.5.7 PR-3 (review B-1): priority_due beside slip_due, the same touched set, independent of every slip
  // term; next_alert_due_at = min(min(slip_due), min(priority_due)), null when both are empty.
  const priority_due = upkeepPriority(ctx, state.priority_due, byKey);
  let min: number | null = null;
  for (const k in due) if (min === null || due[k]! < min) min = due[k]!;
  for (const k in priority_due) if (min === null || priority_due[k]! < min) min = priority_due[k]!;
  if (due === state.slip_due && priority_due === state.priority_due && min === state.next_alert_due_at) return state;
  return { ...state, slip_due: due, next_alert_due_at: min, priority_due };
}

// ---- readers (§6.1g) ------------------------------------------------------------------------------------------------

// R6: the slip item of a due key with no open alert, or null when no group's crossing is reached at now.
// ⚠️ 03a v1.2.18 LN-3: the item is the crossed group furthest past its own promise — the smallest P (now − P largest);
// ties keep the first (orders oldest first, groups by id). Its `estimate` is the raise instant `now` (no projection:
// the card's minutes are lateMinutes(now, P), and the D44 re-raise comes slip_threshold_ms after this raise).
function slipItem(ctx: Ctx, key: string, orders: readonly EngineOrder[], th: number, now: number): AlertIntents['slips'][number] | null {
  const slip = ctx.state.slips[key];
  const ids = new Set<string>();
  let best: { target: number; promise: number } | null = null;
  for (const order of orders) {
    if (order.awaiting > 0 || !orderInEngine(ctx.state, order, now)) continue;
    for (const g of slipGroups(ctx.state, order)) {
      if (groupResolved(g) || groupCrossing(ctx, g, levelOf(g, slip, th)) > now) continue;
      ids.add(order.order_id);
      const p = g.promise!;
      if (best === null || p < best.promise) best = { target: g.target, promise: p };
    }
  }
  if (best === null) return null;
  return {
    table_key: key,
    order_ids: orders.filter((o) => ids.has(o.order_id)).map((o) => o.order_id),
    estimate: now,
    target: best.target,
    promise: best.promise, // L-1 / R6: the group's P (a crossed group always has one)
  };
}

// R7: §3.10's per-station inputs of the overload check.
function overloadItems(state: EngineState, now: number): AlertIntents['overload'] {
  const ids = Object.keys(state.stations).sort(byId);
  if (ids.length === 0) return [];
  const profiles = liveProfiles(state, ids, now);
  const waiting = new Map<string, Set<string>>();
  const capped = new Set<string>();
  const memo = new Map<string, boolean>();
  for (const id in state.lines) {
    const l = state.lines[id]!;
    if ((l.stage !== 'added' && l.stage !== 'cooking') || isPlaceholder(l)) continue;
    let v = memo.get(l.order_id);
    if (v === undefined) {
      const o = state.orders[l.order_id];
      v = o !== undefined && orderInEngine(state, o, now);
      memo.set(l.order_id, v);
    }
    if (!v) continue;
    const w = waiting.get(l.station_id);
    if (w === undefined) waiting.set(l.station_id, new Set([l.order_id]));
    else w.add(l.order_id);
    if (l.capped && l.stage === 'added' && l.fired_at === null) capped.add(l.station_id);
  }
  return ids.map((sid) => ({
    station_id: sid,
    pressure_bp: pressureBp(profiles[sid]!, effectiveCapacity(state.stations[sid]!), pressureWindowOf(state, sid), now),
    waiting: waiting.get(sid)?.size ?? 0,
    capped: capped.has(sid),
  }));
}

// §6.1g: pure; the same result twice. A key is due when now ≥ slip_due[key]: an open alert's key is listed in
// `resolved` (closed `done`; resolved_at set, or BF-4 every unresolved order out of the engine), any other due key
// gives one slip item (§3.8 one per table key). Keys and stations in id order.
export function getAlertIntents(state: EngineState, now: number): AlertIntents {
  const slips: AlertIntents['slips'] = [];
  const resolved: AlertIntents['resolved'] = [];
  const th = thresholdOf(state);
  const due = Object.keys(state.slip_due)
    .filter((k) => state.slip_due[k]! <= now)
    .sort(byId);
  if (due.length > 0 && th !== null) {
    const ctx = new Ctx(state);
    const byKey = ordersByKey(state, new Set(due));
    for (const key of due) {
      const slip = state.slips[key];
      if (slip !== undefined && slip.alert_id !== null) {
        resolved.push({ table_key: key, alert_id: slip.alert_id });
        continue;
      }
      const item = slipItem(ctx, key, byKey.get(key) ?? [], th, now);
      if (item !== null) slips.push(item);
    }
  }
  return { slips, resolved, overload: overloadItems(state, now), ...priorityIntents(state, now) };
}

// §6.1g: state.next_alert_due_at; with `exclude` (the host's skipped keys, §3.8) the same minimum without those keys.
// ⚠️ 03a v1.2.10 §3.5.7 PR-3 "Host" (re-review R-2): with `parked` (the host's priority_parked) a parked group counts at
// its recheck_at (null: nothing). The priority term ignores `exclude`. Pure, in memory.
export function nextAlertDueAt(state: EngineState, exclude?: ReadonlySet<string>, parked?: ReadonlyMap<string, number | null>): number | null {
  if ((exclude === undefined || exclude.size === 0) && (parked === undefined || parked.size === 0)) return state.next_alert_due_at;
  const a = nextSlipDueAt(state, exclude);
  const b = nextPriorityDueAt(state, parked);
  return a === null ? b : b === null ? a : Math.min(a, b);
}

// The slip half of nextAlertDueAt: the minimum of slip_due without the `exclude` keys (fires_alerts' own due, §6.2a).
export function nextSlipDueAt(state: EngineState, exclude?: ReadonlySet<string>): number | null {
  let min: number | null = null;
  for (const k in state.slip_due) {
    if (exclude?.has(k) === true) continue;
    const v = state.slip_due[k]!;
    if (min === null || v < min) min = v;
  }
  return min;
}

// The priority half (§6.2a step 7): the minimum of priority_due, a parked group at its recheck_at.
export function nextPriorityDueAt(state: EngineState, parked?: ReadonlyMap<string, number | null>): number | null {
  let min: number | null = null;
  for (const g in state.priority_due) {
    const v = parked?.has(g) === true ? parked.get(g)! : state.priority_due[g]!;
    if (v !== null && (min === null || v < min)) min = v;
  }
  return min;
}

// ---- §6.1m split send (D11, D12; task 15b) ----------------------------------------------------------------------------

// A line as goesWith reads it: ItemAdded.item_id (null for a line with no menu item) and ItemAdded.category_id.
export type GoesWithLine = { item_id: string | null; category_id: string };
// One row of 01a v2.1 A-13 `goes_with_links` as the config snapshot (schema 3) carries it in `goes_with[]`.
export type GoesWithLink = { source_kind: 'category' | 'item'; source_id: string; target_kind: 'category' | 'item'; target_id: string; excluded: boolean };

// D12: does lineB go with lineA (lineA released, lineB a candidate to pre-tick)? A row matches when its source is
// lineA's item (item rows) or category (category rows) and its target lineB's item or category. A-13: a category row is
// the category's default, an item row adds to it, and an item row with `excluded` removes a default.
// Proposed (implementer, overnight): the most specific matching row decides — item source over category source, then
// item target over category target (so an item's exclude of a whole category is undone for one item it adds back);
// on a tie an exclude wins. No matching row (nothing configured) → false.
export function goesWith(lineA: GoesWithLine, lineB: GoesWithLine, links: ReadonlyArray<GoesWithLink>): boolean {
  let best = -1;
  let ok = false;
  for (const l of links) {
    const src = l.source_kind === 'item' ? lineA.item_id !== null && l.source_id === lineA.item_id : l.source_id === lineA.category_id;
    if (!src) continue;
    const tgt = l.target_kind === 'item' ? lineB.item_id !== null && l.target_id === lineB.item_id : l.target_id === lineB.category_id;
    if (!tgt) continue;
    const rank = (l.source_kind === 'item' ? 2 : 0) + (l.target_kind === 'item' ? 1 : 0);
    if (rank > best) {
      best = rank;
      ok = !l.excluded;
    } else if (rank === best && l.excluded) {
      ok = false;
    }
  }
  return ok;
}

// The draft as the other engine drafts (tick.ts): no envelope ids or times; the host stamps them.
export type ItemsReleasedDraft = { stream_type: 'order'; stream_id: string; event_type: 'ItemsReleased'; schema_version: 1; payload: ItemsReleasedPayload };

// §3.8 / §6.1m: one ItemsReleased per order with work, in order_ids order (an absent order or one with nothing to send
// gives none): released = the order's done sync lines (go now, no hold), expedite = its open (added / cooking) sync
// lines that are ticked; lines in line_ids order. ticks.released narrows released to the ticked done lines.
// Proposed (implementer, overnight): the engine state carries no goes-with links (§3.11's EngineConfigApplied has no
// goes_with field) nor a line's item / category, so planRelease pre-ticks nothing by itself: the caller (the
// slip_warning apply, 02's table view) computes D12's pre-ticks with goesWith over the snapshot's goes_with and passes
// them as ticks.expedite; with no ticks nothing is expedited (D12: "none configured → none"). alert_id = the open
// slip alert of the order's table key (slips[table_key].alert_id), else null.
export function planRelease(state: EngineState, order_ids: string[], ticks?: { released?: string[]; expedite?: string[] }): ItemsReleasedDraft[] {
  const rel = ticks?.released === undefined ? null : new Set(ticks.released);
  const exp = new Set(ticks?.expedite ?? []);
  const out: ItemsReleasedDraft[] = [];
  const seen = new Set<string>();
  for (const order_id of order_ids) {
    if (seen.has(order_id)) continue;
    seen.add(order_id);
    const order = state.orders[order_id];
    if (order === undefined) continue;
    const released: string[] = [];
    const expedite: string[] = [];
    for (const id of order.line_ids) {
      const l = state.lines[id];
      if (l === undefined || isPlaceholder(l) || l.serve_mode !== 'sync') continue;
      if (l.stage === 'done') {
        if (rel === null || rel.has(id)) released.push(id);
      } else if ((l.stage === 'added' || l.stage === 'cooking') && exp.has(id)) {
        expedite.push(id);
      }
    }
    if (released.length + expedite.length === 0) continue;
    const alert_id = state.slips[order.table_key]?.alert_id ?? null;
    out.push({ stream_type: 'order', stream_id: order_id, event_type: 'ItemsReleased', schema_version: 1, payload: { order_id, alert_id, released, expedite } });
  }
  return out;
}
