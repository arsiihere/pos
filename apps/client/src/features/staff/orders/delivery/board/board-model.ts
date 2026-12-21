// 12 v1.4 §8 "Delivery — Board" (§11 task 11; owner sign-off of the design round 2026-12-20, docs/design/handoff/12),
// §6.3 Q1 `delivery-board`. Pure: the board's sections from one Q1 read and the snapshot's area ride times.
//   In the kitchen: WAITING keys not every point ready, by promise. Later today (GAPS-board G-B19, client-only): WAITING
//   keys promised more than LATER_MS after hub now, apart. Ready to go: Came back first, then WAITING keys every point
//   ready, grouped by area (the group with the earliest promise first) with its ride time. On the road: a lane per
//   rider with an OUT or DELIVERED key (Q1 riders' order first, then by name), its stops by promise.
// ⚠️ 12 v1.5 DR-1 / DR-2: on a Delivery-screen device Q1 adds the customer, the riders of the day and pauses.

import type { BoardDelivery, DeliveryBoardData } from '../shared/board-types';

// ⚠️ 12 v1.5 (task 11b): the Q1 contract lives in delivery/shared/board-types.ts (one copy for board, drawer, strip).
export type { BoardDelivery, BoardRider, DeliveryBoardData, DeliveryState } from '../shared/board-types';

/** G-B19: a waiting delivery promised further ahead than this is "Later today". */
export const LATER_MS = 2 * 60 * 60_000;

export interface AreaGroup {
  area_name: string;
  /** the snapshot's `delivery.areas[].travel_ms` for the area name, null when unknown */
  travel_ms: number | null;
  bags: BoardDelivery[];
}

export interface LaneStop {
  order_id: string;
  token_label: string;
  done: boolean;
  late: boolean;
  promised_at: number;
}

export interface RiderLane {
  staff_id: string;
  name: string;
  /** ⚠️ 12 v1.5 DR-2: out (a trip open) or free (marked in, no trip); a round-1 Q1 rider without state is out */
  state: 'free' | 'out';
  /** Q1 riders `out_since` (earliest dispatch of an OUT key); null when the rider has only DELIVERED keys */
  out_since: number | null;
  /** DR-15 attendance: marked in at */
  in_since: number | null;
  /** DR-2: the open trip's back-by; null with no trip */
  back_by: number | null;
  /** DR-2: the open trip's dispatch time (Q1 `trip.dispatched_at`), the start of its bar on the time axis; null with no trip */
  out_at: number | null;
  /** whole minutes past back-by ("Should be back 14 min ago"), else null */
  behind_min: number | null;
  /** the trip's stops in dispatch order (DR-2), else the lane's keys by promise */
  stops: LaneStop[];
  /** 12 delivery QA ui (bug 41): DELIVERED keys of an earlier trip, still to settle — kept off the open trip's axis */
  earlier: LaneStop[];
  /** Σ cash due of the lane's keys (Q1 `cash_due_minor`) */
  to_collect_minor: number;
  /** DR-2: cash due of his OUT / DELIVERED keys + open floats; null on a round-1 Q1 */
  to_hand_in_minor: number | null;
}

/** ⚠️ 12 v1.5 DR-15: the day's roster (Who is in today), every rider with his attendance state. */
export interface RosterRider {
  staff_id: string;
  name: string;
  state: 'free' | 'out' | 'not_in';
  in_since: number | null;
  to_hand_in_minor: number | null;
  back_by: number | null;
}

export interface BoardModel {
  /** ⚠️ 12 v1.6 (QA R3-07, owner D-23): pay-first deliveries sent held — waiting for the payment, not in the kitchen */
  toPay: BoardDelivery[];
  /** ⚠️ 12 v1.6 (QA, owner D-24, R3-26): WAITING keys the kitchen dropped (Q1 `kitchen_dropped`) — "Needs a look" at
   *  the bottom of the board, never in the kitchen, Later today or Ready to go */
  needsLook: BoardDelivery[];
  kitchen: BoardDelivery[];
  later: BoardDelivery[];
  cameBack: BoardDelivery[];
  areas: AreaGroup[];
  lanes: RiderLane[];
  roster: RosterRider[];
  /** DR-5: area id → paused until */
  paused: Map<string, number>;
  readyCount: number;
  roadCount: number;
  counts: { open: number; late: number };
  empty: boolean;
}

const allReady = (x: BoardDelivery) => x.ready.points > 0 && x.ready.points_ready >= x.ready.points;
const byPromise = (a: BoardDelivery, b: BoardDelivery) => a.promised_at - b.promised_at || (a.order_id < b.order_id ? -1 : 1);

/** 12 R-2 on the client: what may be picked for a trip — a ready WAITING bag or a CAME_BACK bag; a prepaid key that is
 *  not paid is refused by the hub (`not_paid`) and shown greyed. The hub's refusals stay the guard. */
export function pickable(x: BoardDelivery): boolean {
  if (x.held === true) return false; // ⚠️ 12 v1.6 (R3-07, D-23): not cooked, not paid
  if (x.pay_plan === 'prepaid' && !x.paid) return false;
  // ⚠️ 12 v1.6 (QA round 2, bug 33; R-2 `cod_blacklisted`): marked and not picked, so it is never refused after "sent"
  if (x.cod_blacklisted === true) return false;
  if (x.state === 'came_back') return true;
  // ⚠️ 12 v1.6 (D-24): a delivery the kitchen dropped may go as it is (Dispatch from Needs a look; the hub's R-2 agrees)
  return x.state === 'waiting' && (allReady(x) || x.kitchen_dropped !== undefined);
}

/** "Late 2 min": whole minutes past the promise of a late key (Q1 `late`), else null. */
export function lateMin(x: Pick<BoardDelivery, 'late' | 'promised_at'>, nowMs: number): number | null {
  if (!x.late) return null;
  return Math.max(0, Math.floor((nowMs - x.promised_at) / 60_000));
}

/**
 * 12 delivery QA ui (owner QA round 2, bug 31): Q1's `late` is the hub's flag when the board was read (WAITING or OUT and
 * now > promise, hub `delivery/queries/board.ts`). The board's clock ticks, so the same rule is applied at the tick —
 * a delivery turns late on an open board without a refresh. Never clears a hub `late`.
 */
export function withLate(list: readonly BoardDelivery[], nowMs: number): BoardDelivery[] {
  return list.map((x) => (x.late || !((x.state === 'waiting' || x.state === 'out') && nowMs > x.promised_at) ? x : { ...x, late: true }));
}

export function buildBoard(data: DeliveryBoardData, o: { nowMs: number; travelMs: ReadonlyMap<string, number> }): BoardModel {
  const list = withLate(data.deliveries, o.nowMs).sort(byPromise);
  const waiting = list.filter((x) => x.state === 'waiting');
  // ⚠️ 12 v1.6 (QA R3-07, owner D-23): a held pay-first delivery waits for its payment, apart (not in the kitchen)
  const toPay = waiting.filter((x) => x.held === true);
  // ⚠️ 12 v1.6 (QA, owner D-24, R3-26): dropped by the kitchen → Needs a look, apart (not counted in the kitchen)
  const needsLook = waiting.filter((x) => x.held !== true && x.kitchen_dropped !== undefined);
  const cooking = waiting.filter((x) => x.held !== true && x.kitchen_dropped === undefined);
  const kitchenAll = cooking.filter((x) => !allReady(x));
  const later = kitchenAll.filter((x) => x.promised_at - o.nowMs > LATER_MS);
  const kitchen = kitchenAll.filter((x) => !later.includes(x));
  const cameBack = list.filter((x) => x.state === 'came_back');
  const groups = new Map<string, BoardDelivery[]>();
  for (const x of cooking.filter((y) => allReady(y))) groups.set(x.area_name, [...(groups.get(x.area_name) ?? []), x]);
  const areas: AreaGroup[] = [...groups.entries()]
    .map(([area_name, bags]) => ({ area_name, travel_ms: o.travelMs.get(area_name) ?? null, bags }))
    .sort((a, b) => a.bags[0]!.promised_at - b.bags[0]!.promised_at || (a.area_name < b.area_name ? -1 : 1));
  const road = list.filter((x) => (x.state === 'out' || x.state === 'delivered') && x.rider !== undefined);
  const riderOf = new Map(data.riders.map((r) => [r.staff_id, r]));
  const lanesById = new Map<string, RiderLane>();
  const laneOf = (staff_id: string, name: string): RiderLane => {
    const r = riderOf.get(staff_id);
    const back_by = r?.trip?.back_by ?? null;
    return {
      staff_id,
      name,
      state: r?.state === 'free' ? 'free' : 'out',
      out_since: r?.out_since ?? null,
      in_since: r?.in_since ?? null,
      back_by,
      out_at: r?.trip?.dispatched_at ?? null,
      behind_min: back_by !== null && o.nowMs > back_by ? Math.floor((o.nowMs - back_by) / 60_000) : null,
      stops: [],
      earlier: [],
      to_collect_minor: 0,
      to_hand_in_minor: r?.to_hand_in_minor ?? null,
    };
  };
  for (const r of data.riders) if (r.state === undefined ? r.out_deliveries > 0 : r.state !== 'not_in') lanesById.set(r.staff_id, laneOf(r.staff_id, r.name));
  for (const x of road) {
    const r = x.rider!;
    const lane = lanesById.get(r.staff_id) ?? laneOf(r.staff_id, r.name);
    const stop: LaneStop = { order_id: x.order_id, token_label: x.token_label, done: x.state === 'delivered', late: x.late, promised_at: x.promised_at };
    // 12 delivery QA ui (bug 41; DR-2): a delivered key from an earlier trip is not a stop of the open trip
    const trip = riderOf.get(r.staff_id)?.trip;
    const earlier = trip !== undefined && x.state === 'delivered' && x.trip_id !== trip.trip_id && !trip.stops.some((s) => s.order_id === x.order_id);
    (earlier ? lane.earlier : lane.stops).push(stop);
    lane.to_collect_minor += x.cash_due_minor;
    lanesById.set(r.staff_id, lane);
  }
  for (const lane of lanesById.values()) {
    const stops = riderOf.get(lane.staff_id)?.trip?.stops;
    if (stops === undefined) continue;
    const at = new Map(stops.map((s, i) => [s.order_id, i]));
    lane.stops.sort((a, b) => (at.get(a.order_id) ?? Infinity) - (at.get(b.order_id) ?? Infinity));
  }
  const order = new Map(data.riders.map((r, i) => [r.staff_id, i]));
  const rank = (l: RiderLane) => (l.state === 'out' ? 0 : 1);
  const lanes = [...lanesById.values()].sort((a, b) => rank(a) - rank(b) || (order.get(a.staff_id) ?? Infinity) - (order.get(b.staff_id) ?? Infinity) || a.name.localeCompare(b.name));
  const roster: RosterRider[] = data.riders
    .filter((r) => r.state !== undefined)
    .map((r) => ({ staff_id: r.staff_id, name: r.name, state: r.state!, in_since: r.in_since ?? null, to_hand_in_minor: r.to_hand_in_minor ?? null, back_by: r.trip?.back_by ?? null }));
  const paused = new Map((data.paused_areas ?? []).map((p) => [p.area_id, p.until_ms]));
  return {
    toPay,
    needsLook,
    kitchen,
    later,
    cameBack,
    areas,
    lanes,
    roster,
    paused,
    readyCount: cameBack.length + areas.reduce((n, g) => n + g.bags.length, 0),
    roadCount: road.length,
    counts: { open: list.length, late: list.filter((x) => x.late).length },
    empty: list.length === 0,
  };
}

/** ⚠️ 12 v1.5 R-1 (owner 12-Q45): the riders a trip may go with — marked in today and free. */
export function sendRiders(b: Pick<BoardModel, 'lanes'>): RiderLane[] {
  return b.lanes.filter((l) => l.state === 'free');
}

/** ⚠️ 12 v1.5 DR-1 (test 75): find by phone digits, customer name, area or D-number (case and spaces ignored). */
export function findDeliveries(all: readonly BoardDelivery[], query: string): BoardDelivery[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [];
  const digits = q.replace(/\D/g, '');
  return all.filter((x) => {
    if (digits.length >= 3 && digits === q.replace(/[\s-]/g, '') && (x.phone ?? '').replace(/\D/g, '').includes(digits)) return true;
    return [x.token_label, x.customer_name ?? '', x.area_name].some((v) => v.toLowerCase().includes(q));
  });
}

/** DR-1: the first word of the customer's name ("Rania Khan" → "Rania"). */
export function firstName(name: string | null | undefined): string | null {
  const n = (name ?? '').trim();
  return n === '' ? null : n.split(/\s+/)[0]!;
}

/** DR-1: whole minutes a came-back bag has been back ("Back for 12 min"), else null. */
export function backForMin(x: Pick<BoardDelivery, 'state' | 'came_back_at'>, nowMs: number): number | null {
  if (x.state !== 'came_back' || x.came_back_at === undefined || x.came_back_at === null) return null;
  return Math.max(0, Math.floor((nowMs - x.came_back_at) / 60_000));
}

/** 12 delivery QA ui (bug 21): whole minutes the kitchen is past its estimate ("Kitchen 3 min behind"); null when
 *  unknown or not yet due — "ready in" does not just vanish when the estimate passes. */
export function readyBehindMin(x: Pick<BoardDelivery, 'ready_eta_ms'>, nowMs: number): number | null {
  if (x.ready_eta_ms === undefined || x.ready_eta_ms === null || x.ready_eta_ms > nowMs) return null;
  return Math.floor((nowMs - x.ready_eta_ms) / 60_000);
}

/** DR-1: minutes until the kitchen's estimate, rounded up ("ready in 4 min"); null when unknown or due. */
export function readyInMin(x: Pick<BoardDelivery, 'ready_eta_ms'>, nowMs: number): number | null {
  if (x.ready_eta_ms === undefined || x.ready_eta_ms === null || x.ready_eta_ms <= nowMs) return null;
  return Math.ceil((x.ready_eta_ms - nowMs) / 60_000);
}
