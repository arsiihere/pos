// 12 v1.4 §8 "Delivery — Board" (§11 task 11; owner sign-off of the design round 2026-12-20, docs/design/handoff/12),
// §6.3 Q1 `delivery-board`. Pure: the board's sections from one Q1 read and the snapshot's area ride times.
//   In the kitchen: WAITING keys not every point ready, by promise. Later today (GAPS-board G-B19, client-only): WAITING
//   keys promised more than LATER_MS after hub now, apart. Ready to go: Came back first, then WAITING keys every point
//   ready, grouped by area (the group with the earliest promise first) with its ride time. On the road: a lane per
//   rider with an OUT or DELIVERED key (Q1 riders' order first, then by name), its stops by promise.
// Q1 carries no address, phone, float or short (§3.11): nothing here shows them.

export type DeliveryState = 'waiting' | 'out' | 'delivered' | 'came_back';

/** One Q1 `deliveries[]` row (apps/hub/src/delivery/queries/board.ts BoardDelivery). */
export interface BoardDelivery {
  order_id: string;
  bill_key: string;
  token_label: string;
  state: DeliveryState;
  area_name: string;
  pay_plan: 'cod' | 'prepaid';
  paid: boolean;
  cash_due_minor: number;
  promised_at: number;
  late: boolean;
  ready: { points_ready: number; points: number };
  rider?: { staff_id: string; name: string };
  trip_id?: string;
  came_back_reason?: string;
}

export interface BoardRider {
  staff_id: string;
  name: string;
  out_deliveries: number;
  out_since: number;
}

/** Q1 `data`. */
export interface DeliveryBoardData {
  deliveries: BoardDelivery[];
  riders: BoardRider[];
}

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
  /** Q1 riders `out_since` (earliest dispatch of an OUT key); null when the rider has only DELIVERED keys */
  out_since: number | null;
  stops: LaneStop[];
  /** Σ cash due of the lane's keys (Q1 `cash_due_minor`) */
  to_collect_minor: number;
}

export interface BoardModel {
  kitchen: BoardDelivery[];
  later: BoardDelivery[];
  cameBack: BoardDelivery[];
  areas: AreaGroup[];
  lanes: RiderLane[];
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
  if (x.pay_plan === 'prepaid' && !x.paid) return false;
  if (x.state === 'came_back') return true;
  return x.state === 'waiting' && allReady(x);
}

/** "Late 2 min": whole minutes past the promise of a late key (Q1 `late`), else null. */
export function lateMin(x: Pick<BoardDelivery, 'late' | 'promised_at'>, nowMs: number): number | null {
  if (!x.late) return null;
  return Math.max(0, Math.floor((nowMs - x.promised_at) / 60_000));
}

export function buildBoard(data: DeliveryBoardData, o: { nowMs: number; travelMs: ReadonlyMap<string, number> }): BoardModel {
  const list = [...data.deliveries].sort(byPromise);
  const waiting = list.filter((x) => x.state === 'waiting');
  const kitchenAll = waiting.filter((x) => !allReady(x));
  const later = kitchenAll.filter((x) => x.promised_at - o.nowMs > LATER_MS);
  const kitchen = kitchenAll.filter((x) => !later.includes(x));
  const cameBack = list.filter((x) => x.state === 'came_back');
  const groups = new Map<string, BoardDelivery[]>();
  for (const x of waiting.filter(allReady)) groups.set(x.area_name, [...(groups.get(x.area_name) ?? []), x]);
  const areas: AreaGroup[] = [...groups.entries()]
    .map(([area_name, bags]) => ({ area_name, travel_ms: o.travelMs.get(area_name) ?? null, bags }))
    .sort((a, b) => a.bags[0]!.promised_at - b.bags[0]!.promised_at || (a.area_name < b.area_name ? -1 : 1));
  const road = list.filter((x) => (x.state === 'out' || x.state === 'delivered') && x.rider !== undefined);
  const lanesById = new Map<string, RiderLane>();
  const since = new Map(data.riders.map((r) => [r.staff_id, r.out_since]));
  for (const x of road) {
    const r = x.rider!;
    const lane = lanesById.get(r.staff_id) ?? { staff_id: r.staff_id, name: r.name, out_since: since.get(r.staff_id) ?? null, stops: [], to_collect_minor: 0 };
    lane.stops.push({ order_id: x.order_id, token_label: x.token_label, done: x.state === 'delivered', late: x.late, promised_at: x.promised_at });
    lane.to_collect_minor += x.cash_due_minor;
    lanesById.set(r.staff_id, lane);
  }
  const order = new Map(data.riders.map((r, i) => [r.staff_id, i]));
  const lanes = [...lanesById.values()].sort((a, b) => (order.get(a.staff_id) ?? Infinity) - (order.get(b.staff_id) ?? Infinity) || a.name.localeCompare(b.name));
  return {
    kitchen,
    later,
    cameBack,
    areas,
    lanes,
    readyCount: cameBack.length + areas.reduce((n, g) => n + g.bags.length, 0),
    roadCount: road.length,
    counts: { open: list.length, late: list.filter((x) => x.late).length },
    empty: list.length === 0,
  };
}
