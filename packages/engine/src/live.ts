// 03a §3.3 "In-flight lines" (F §4.7 D33, D42; §4.5 F-20; P-5). Pure: t is the event's recorded_at or the
// caller's now. The station profile stores only planned bookings (unfired lines, AD-7: a fire, Start, Done,
// serve, remove or void takes the line's booked interval off it); the in-flight lines are laid over it here,
// at each read, so every placement path (planOrder, calculateETA, the fold, later the re-plan and the tick)
// sees the same occupancy at the same t.
//   - COOKING: [started + prep, max(started + prep + cook, t)), started = min(started_at, recorded_at).
//   - Fired, not started: packed per station in (fire_ms, order_item_id) order. Each gets
//     [s + prep, s + prep + cook) with s, its packed Start, the earliest instant ≥ max(fire_ms, t) at which that
//     interval fits within effective capacity beside the COOKING lines and the fired lines packed before it
//     (prep begins at the Start tap, so a line not started at t occupies nothing before t + prep, v0.6.3 N-1).
//     The packing reads only the in-flight lines, never the planned profile.
//   - Every other placed line: its planned (booked) interval; a done / served / removed / voided / returned line
//     and a placeholder (AD-8) occupy nothing.
//   - §3.3: a line of an order out of the engine at t (isOrderInEngine; abandoned before its physical removal)
//     occupies nothing. Only in-flight lines can belong to such an order (an exited order has no unfired line).
// Cook lengths and units are the AD-4 occupancy at the station's effective capacity.
// Batch stations (task 13, §3.3 "a batch station: its fired-not-started loads, each as one unit of placement"):
// a load holds the whole station (F §4.7, batch.ts), so the in-flight lines are grouped by load_id (a line fired
// without a load is its own group). A group with a COOKING member occupies [its earliest started + prep, the latest
// member end) — a COOKING member's live end, a not-started member's max(fire, t) + prep + cook (proposed
// (implementer, overnight) L1); a group with no COOKING member is packed like a fired line, from max(fire, t) with
// its largest prep and cook. Either way with every unit of the station, except a line with no load (§3.11): its own.
// An unfired member occupies its load's booking (Load.booked, AD-7 for loads). §3.11: a load fired on a station that has
// since become slot is still a load, so it holds the whole station too, as it did unfired (packStation).
import { effectiveCapacity } from './capacity.js';
import { orderInEngine } from './lifecycle.js';
import { addInterval, earliestFit, occupancy, occupiedCook } from './profile.js';
import type { EngineLine, EngineState, Interval, Profile, StationRuntime } from './state.js';


type Booking = { start: number; end: number; units: number };

function isCooking(line: EngineLine): boolean {
  return line.stage === 'cooking';
}

function isFiredNotStarted(line: EngineLine): boolean {
  return line.stage === 'added' && line.fired_at !== null;
}

// §3.3 COOKING: [started + prep, max(started + prep + cook, t)). started_at is stored as min(started_at,
// recorded_at) by the ItemStarted fold.
function cookingBooking(line: EngineLine, cap: number, t: number): Booking {
  const occ = occupancy(line.units, cap, line.cook_ms);
  const start = (line.started_at ?? t) + line.prep_ms;
  return { start, end: Math.max(start + occ.cook_ms, t), units: occ.units };
}

// §3.3: whether the line's order is in the engine at t, memoised per order for one read.
function inEngineAt(state: EngineState, line: EngineLine, t: number, memo: Map<string, boolean>): boolean {
  let v = memo.get(line.order_id);
  if (v === undefined) {
    const order = state.orders[line.order_id];
    v = order !== undefined && orderInEngine(state, order, t);
    memo.set(line.order_id, v);
  }
  return v;
}

type Packed = { pack: Profile; bookings: Map<string, Booking> };

// ⚠️ 03a v1.2.27 LR-1: what the reads of ONE state share, so that a pass over many lines and instants reads the in-flight
// lines once and packs a station once per instant. It belongs to the caller's pass and ends with it; it is never kept
// with the state or in the module, and the state must not change under it. The values are those of a read without it.
export type LiveReads = {
  readonly state: EngineState;
  /** the in-flight lines (COOKING, fired-not-started) per station, in the order of state.lines */
  inFlight: Map<string, EngineLine[]> | null;
  readonly at: Map<number, { inEngine: Map<string, boolean>; packed: Map<string, Packed | null> }>;
};
export function liveReads(state: EngineState): LiveReads {
  return { state, inFlight: null, at: new Map() };
}

function inFlightOf(state: EngineState): Map<string, EngineLine[]> {
  const out = new Map<string, EngineLine[]>();
  for (const line of Object.values(state.lines)) {
    if (!(isCooking(line) || isFiredNotStarted(line))) continue;
    const list = out.get(line.station_id);
    if (list === undefined) out.set(line.station_id, [line]);
    else list.push(line);
  }
  return out;
}

// The station's in-flight lines at t whose order is in the engine, packed; null when there are none.
function packedAt(r: LiveReads, station: StationRuntime, station_id: string, t: number): Packed | null {
  const at = readsAt(r, t);
  let v = at.packed.get(station_id);
  if (v === undefined) {
    r.inFlight ??= inFlightOf(r.state);
    const lines = (r.inFlight.get(station_id) ?? []).filter((l) => inEngineAt(r.state, l, t, at.inEngine));
    v = lines.length === 0 ? null : packStation(station, lines, t);
    at.packed.set(station_id, v);
  }
  return v;
}

function readsAt(r: LiveReads, t: number): { inEngine: Map<string, boolean>; packed: Map<string, Packed | null> } {
  let v = r.at.get(t);
  if (v === undefined) {
    v = { inEngine: new Map(), packed: new Map() };
    r.at.set(t, v);
  }
  return v;
}

// One station's live bookings at t: the COOKING lines, then the fired-not-started ones packed in
// (fire_ms, order_item_id) order. O(fired lines × their boundaries): each fit and insert scans only the pack.
function packSlot(lines: readonly EngineLine[], cap: number, t: number): Packed {
  let pack: Profile = { t: [], u: [] };
  const bookings = new Map<string, Booking>();
  const fired: EngineLine[] = [];
  for (const line of lines) {
    if (!isCooking(line)) {
      fired.push(line);
      continue;
    }
    const b = cookingBooking(line, cap, t);
    pack = addInterval(pack, b, b.units);
    bookings.set(line.order_item_id, b);
  }
  const fireOf = (l: EngineLine): number => l.fire_ms ?? l.fired_at!;
  fired.sort((a, b) => fireOf(a) - fireOf(b) || (a.order_item_id < b.order_item_id ? -1 : a.order_item_id > b.order_item_id ? 1 : 0));
  for (const line of fired) {
    const occ = occupancy(line.units, cap, line.cook_ms);
    const s = earliestFit(pack, Math.max(fireOf(line), t), line.prep_ms, line.cook_ms, line.units, cap);
    const b = { start: s + line.prep_ms, end: s + line.prep_ms + occ.cook_ms, units: occ.units };
    pack = addInterval(pack, b, b.units);
    bookings.set(line.order_item_id, b);
  }
  return { pack, bookings };
}

// One batch station's live bookings at t (header): one booking per load group, all `cap` units.
function packBatch(lines: readonly EngineLine[], cap: number, t: number): Packed {
  const groups = new Map<string, EngineLine[]>();
  for (const line of lines) {
    const key = line.load_id === null ? `\u0000${line.order_item_id}` : line.load_id;
    const g = groups.get(key);
    if (g === undefined) groups.set(key, [line]);
    else g.push(line);
  }
  const fireOf = (l: EngineLine): number => l.fire_ms ?? l.fired_at!;
  let pack: Profile = { t: [], u: [] };
  const bookings = new Map<string, Booking>();
  const fired: Array<{ members: EngineLine[]; fire: number; first: string; prep: number; cook: number; width: number }> = [];
  for (const members of groups.values()) {
    // AD-29 Q11 P4 (AD-4): a load's rounds are the ones stored at its fire (occupiedCook), never recounted from the members
    // still in flight. §3.11: a line fired with no load was placed as a slot line before a type change; it keeps its own
    // units and cook.
    const single = members[0]!.load_id === null;
    const cookOf = (l: EngineLine): number => occupiedCook(l, cap);
    const width = single ? occupancy(members[0]!.units, cap, members[0]!.cook_ms).units : cap;
    if (!members.some(isCooking)) {
      fired.push({
        members,
        fire: Math.min(...members.map(fireOf)),
        first: members.map((m) => m.order_item_id).sort()[0]!,
        prep: Math.max(...members.map((m) => m.prep_ms)),
        cook: Math.max(...members.map(cookOf)),
        width,
      });
      continue;
    }
    let start = Number.POSITIVE_INFINITY;
    let end = Number.NEGATIVE_INFINITY;
    for (const m of members) {
      if (isCooking(m)) {
        const st = (m.started_at ?? t) + m.prep_ms;
        start = Math.min(start, st);
        end = Math.max(end, st + cookOf(m), t);
      } else {
        end = Math.max(end, Math.max(fireOf(m), t) + m.prep_ms + cookOf(m));
      }
    }
    const b = { start, end, units: width };
    pack = addInterval(pack, b, b.units);
    for (const m of members) bookings.set(m.order_item_id, b);
  }
  fired.sort((a, b) => a.fire - b.fire || (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  for (const g of fired) {
    const s = earliestFit(pack, Math.max(g.fire, t), g.prep, g.cook, g.width, cap);
    const b = { start: s + g.prep, end: s + g.prep + g.cook, units: g.width };
    pack = addInterval(pack, b, b.units);
    for (const m of g.members) bookings.set(m.order_item_id, b);
  }
  return { pack, bookings };
}

// Exported for slip.ts (BF-14 (a)): the slip crossing of a fired-not-started line reads the same packing.
export function packStation(station: StationRuntime, lines: readonly EngineLine[], t: number): Packed {
  const cap = effectiveCapacity(station);
  return station.type === 'batch' || lines.some((l) => l.load_id !== null) ? packBatch(lines, cap, t) : packSlot(lines, cap, t);
}

// Pointwise sum of two canonical profiles in one linear sweep; the result is canonical (profile.ts).
function sumProfiles(a: Profile, b: Profile): Profile {
  if (b.t.length === 0) return a;
  if (a.t.length === 0) return b;
  const t: number[] = [];
  const u: number[] = [];
  let i = 0;
  let j = 0;
  let ua = 0;
  let ub = 0;
  let prev = 0;
  while (i < a.t.length || j < b.t.length) {
    const x = Math.min(i < a.t.length ? a.t[i]! : Infinity, j < b.t.length ? b.t[j]! : Infinity);
    if (i < a.t.length && a.t[i] === x) ua = a.u[i++]!;
    if (j < b.t.length && b.t[j] === x) ub = b.u[j++]!;
    if (ua + ub !== prev) {
      prev = ua + ub;
      t.push(x);
      u.push(prev);
    }
  }
  return { t, u };
}

// The live profiles of the given stations at t: each station's planned profile plus its in-flight lines'
// live intervals. The one read of in-flight lines for every placement path (§3.3).
export function liveProfiles(state: EngineState, station_ids: Iterable<string>, t: number, reads: LiveReads = liveReads(state)): Record<string, Profile> {
  const ids = new Set(station_ids);
  const out: Record<string, Profile> = {};
  for (const id of ids) {
    const station = state.stations[id];
    if (station === undefined) continue;
    const packed = packedAt(reads, station, id, t);
    out[id] = packed === null ? station.profile : sumProfiles(station.profile, packed.pack);
  }
  return out;
}

export function liveProfile(state: EngineState, station_id: string, t: number): Profile {
  return liveProfiles(state, [station_id], t)[station_id] ?? { t: [], u: [] };
}

// P-5 (spec: liveInterval(line, t)): the occupancy of a line at t, or null when it occupies nothing.
export function liveInterval(state: EngineState, order_item_id: string, t: number, reads: LiveReads = liveReads(state)): Interval | null {
  const line = state.lines[order_item_id];
  if (line === undefined) return null;
  const station = state.stations[line.station_id];
  if (station === undefined || !inEngineAt(state, line, t, readsAt(reads, t).inEngine)) return null;
  if (isCooking(line) && station.type !== 'batch' && line.load_id === null) {
    const b = cookingBooking(line, effectiveCapacity(station), t);
    return { start: b.start, end: b.end };
  }
  if (isCooking(line) || isFiredNotStarted(line)) {
    const b = packedAt(reads, station, line.station_id, t)!.bookings.get(order_item_id)!;
    return { start: b.start, end: b.end };
  }
  if (line.stage === 'added' && line.booked !== null) return { start: line.booked.start, end: line.booked.end };
  // An unfired member of a batch load occupies the load's booking.
  const load = line.stage === 'added' && line.load_id !== null ? station.loads[line.load_id] : undefined;
  if (load !== undefined && load.order_item_ids.includes(order_item_id)) return { start: load.booked.start, end: load.booked.end };
  return null;
}
