import type { Unit } from '@pos/domain';
import type {
  EngineConfig,
  FireDispatchedPayload,
  StationPauseSetPayload,
  ItemAddedPayload,
  ItemDonePayload,
  ItemReturnedPayload,
  ItemServedPayload,
  ItemStartedPayload,
  ItemVoidedPayload,
  ItemsReleasedPayload,
  LinePrioritizedPayload,
  OrderGroupPayload,
  OrderLinePayload,
  OrderLinesAddedLinePayload,
  OrderLinesAddedPayload,
  OrderLinesMovedPayload,
  OrderPlacedPayload,
  PosEvent,
  ReservationsShiftedPayload,
  SlipWarnedPayload,
  StationCapacitySetPayload,
  StockTransferredOutPayload,
} from '@pos/events';
import { addInterval, occupancy, removeInterval, type Underflow } from './profile.js';
import { applyMoves, capacityFor, flipPlacement, heldPickup, isFifo, isHidden, placeBatchPriority, placementCap, sortUnfired, stationPolicy } from './replan.js';
import { deadlineFor } from './priority.js';
import { pickupGroupLand } from './pickup.js';
import { liveInterval } from './live.js';
import {
  applyPass1,
  boostOrder,
  checkProgram,
  deadlineOf,
  futurePickup,
  InvalidEvent,
  isEngineLine,
  lineShape,
  lineUnits,
  pass1P,
  planNewLines,
  planPending,
  placeExpedites,
  replanCapacity,
  replanEnded,
  replanFreed,
  requeueGroup,
  storeLoads,
  type SequenceOptions,
} from './plan.js';
import { effectiveCapacity } from './capacity.js';
import { optionOn, routeCtx, routeFromConfig, routeOptions } from './route.js';
import { BatchMaps, closeExitIds, exitedOrderIds, FoldScope, isOpen, isPlaceholder, orderInEngine, touchOrder } from './lifecycle.js';
import { ENGINE_REPLAY_EVENTS, type ReplayEventType } from './replay-events.js';
import type { DayDraws, Diagnostic, EngineLine, EngineOrder, EngineOrderGroup, EngineState, Load, StationRuntime, StockEntry } from './state.js';
import { initialEngineState } from './state.js';
import { orderPromise, priorityTerms, upkeepSlips } from './slip.js';
import { isHiddenUnfired, stockOf } from './stock.js';

// Payloads as validated by the @pos/events schemas (§4.2).
// StockSet / StockAdded v2 (01c V5): keyed by stock_item_id; parseEvent upcasts v1.
interface StockSet { stock_item_id: string; on_hand: number; unit: Unit }
interface StockAdded { stock_item_id: string; quantity: number; unit: Unit }
// StockReserved / StockReleased / StockConsumed v1 (03a §4.2): one draw of one line.
interface StockLine { stock_item_id: string; order_item_id: string; quantity: number }
// BusinessDayOpened v2 (01c §5.3 row 3): parseEvent upcasts v1.
interface BusinessDayOpened { business_date: string; stock_units: Record<string, Unit>; draws: Record<string, DayDraws> }

const EMPTY_PROFILE = (): StationRuntime['profile'] => ({ t: [], u: [] });

// One applyEvent's options: plan.ts reads strict and prune, the helpers below write through scope (lifecycle.ts).
type FoldOptions = SequenceOptions & { scope: FoldScope };

function setLine(state: EngineState, line: EngineLine, o: FoldOptions): EngineState {
  const lines = o.scope.writableLines(state);
  o.scope.setLine(lines, line.order_item_id, line);
  return { ...state, lines };
}

function setOrder(state: EngineState, order: EngineOrder, o: FoldOptions): EngineState {
  const orders = o.scope.writableOrders(state);
  o.scope.setOrder(orders, order.order_id, order);
  return { ...state, orders };
}

// §3.10, §3.11: an EngineConfigApplied that changes a station's capacity re-plans it as a capacity change (D15
// exception), also when its type changes in the same event (the old-type bookings are re-placed as in two events);
// every other change applies from the next re-plan.
function foldEngineConfig(state: EngineState, event: PosEvent, o: SequenceOptions): EngineState {
  const config = event.payload as unknown as EngineConfig;
  const after = reachHiddenRoutes(state, applyEngineConfig(state, config), event.recorded_at);
  const ids = config.stations
    .filter((s) => {
      const prev = state.stations[s.station_id];
      return prev !== undefined && prev.capacity !== s.capacity;
    })
    .map((s) => s.station_id);
  return replanCapacity(state, after, ids, event.recorded_at, event.event_id, o);
}

// §3.11 "policy, freeze, keep, pressure fields, alternates, carry | from the next re-plan / tick": a line hidden at this
// event takes its allowed stations, home and carry from the config (route.ts routeFromConfig); max_carry_ms stays its copy
// (§3.5.5, test 80), frozen and fired lines keep their copies (D10). As a re-route does, its deadline shifts so it lands at
// the point when it did (d' = d + cook_occ(cap) − cook_occ(cap') + carry − carry'); T and P do not move, and nothing is
// re-placed here: the next re-plan and the next tick read the new fields.
// proposed (implementer, overnight), all keeping the row and P-8 (only state.config is read):
//   - the fields are written at the config fold, not looked up at each re-plan, so routing and planOrder keep reading one
//     stored route (planOrder = fold holds as before) and a re-plan costs nothing extra; hidden is judged at this event;
//   - only a line that reads a station whose alternates or carry_times changed is touched;
//   - a line on a FIFO station keeps its copies (FIFO never re-plans, deadline = fire, AD-14), as does a line placed under
//     the old type (fixed input, §3.11);
//   - a hidden line already on an alternate the config removed stays there until a re-plan moves it (R3; "open lines
//     continue"), reading that station's carry.
function reachHiddenRoutes(before: EngineState, after: EngineState, t: number): EngineState {
  const rows = new Map(after.config!.stations.map((s) => [s.station_id, s]));
  const prev = new Map((before.config?.stations ?? []).map((s) => [s.station_id, s]));
  const changed = new Set<string>();
  for (const [id, s] of rows) {
    const p = prev.get(id);
    if (JSON.stringify([s.alternates, s.carry_times]) !== JSON.stringify([p?.alternates ?? [], p?.carry_times ?? []])) changed.add(id);
  }
  if (changed.size === 0) return after;
  const ctx = routeCtx(after);
  let lines: Record<string, EngineLine> | null = null;
  for (const id of Object.keys(after.lines)) {
    const line = after.lines[id]!;
    if (!changed.has(line.routed_station_id) && !changed.has(line.station_id) && !line.alternates.some((a) => changed.has(a.station_id))) continue;
    const order = after.orders[line.order_id];
    const station = after.stations[line.station_id];
    if (order === undefined || station === undefined || isFifo(after, line.station_id) || !isHiddenUnfired(after, line, t)) continue;
    const route = routeFromConfig(rows, line, order.order_type);
    if (route === null || sameRoute(line, route)) continue;
    const next = { ...line, ...route };
    const capOf = (l: EngineLine): number => optionOn(routeOptions(ctx, l, true), l.station_id)?.cap ?? effectiveCapacity(station);
    const cook = (cap: number): number => occupancy(line.units, Math.max(1, cap), line.cook_ms).cook_ms;
    lines ??= { ...after.lines };
    lines[id] = { ...next, deadline_ms: line.deadline_ms + cook(capOf(line)) - cook(capOf(next)) + line.carry_ms - next.carry_ms };
  }
  return lines === null ? after : { ...after, lines };
}

const sameRoute = (line: EngineLine, route: Pick<EngineLine, 'carry_ms' | 'alternates'>): boolean =>
  line.carry_ms === route.carry_ms &&
  line.alternates.length === route.alternates.length &&
  route.alternates.every((a) => line.alternates.some((b) => b.station_id === a.station_id && b.carry_ms === a.carry_ms && b.home === a.home));

// §3.10 (D37): StationCapacitySet sets capacity_override, and the station re-plans (§3.5.3; D15 exception). The fold
// takes the event as given: ≤ capacity for a station session, ≤ 100 for staff are the command's (§6.6). Absent station:
// a no-op (§3.3).
function foldStationCapacity(state: EngineState, event: PosEvent, o: SequenceOptions): EngineState {
  const p = event.payload as unknown as StationCapacitySetPayload;
  const station = state.stations[p.station_id];
  if (station === undefined) return state;
  const after = { ...state, stations: { ...state.stations, [p.station_id]: { ...station, capacity_override: p.capacity_override } } };
  return replanCapacity(state, after, [p.station_id], event.recorded_at, event.event_id, o);
}

// §3.10 (G4-1 #20, G4-2 #13): BusinessDayOpened clears capacity_override and paused; a station whose effective
// capacity changed re-plans as a capacity change, so a night override never leaves its units booked. Stations with
// nothing to clear keep their reference.
function clearNightSettings(state: EngineState, event: PosEvent, o: SequenceOptions): EngineState {
  let stations: EngineState['stations'] | null = null;
  const ids: string[] = [];
  for (const id of Object.keys(state.stations)) {
    const s = state.stations[id]!;
    if (s.capacity_override === null && !s.paused) continue;
    stations ??= { ...state.stations };
    stations[id] = { ...s, capacity_override: null, paused: false };
    if (effectiveCapacity(s) !== s.capacity) ids.push(id);
  }
  if (stations === null) return state;
  return replanCapacity(state, { ...state, stations }, ids, event.recorded_at, event.event_id, o);
}

// ⚠️ 03a v1.2.14 §3.3 S6b (02b v1.0.38): OrderHeld marks the order held (appended right after its OrderPlaced, so its
// ItemAdded never plan it: planNewLines skips a held order); HeldOrderSent clears it and plans its lines now, as the
// ItemAdded that brought awaiting to 0 would have. An absent order is a no-op (§3.3).
function foldOrderHeld(state: EngineState, event: PosEvent, o: FoldOptions, held: boolean): EngineState {
  const p = event.payload as { order_id: string; promise_ms?: number };
  checkStream(event, p.order_id, '');
  const order = state.orders[p.order_id];
  if (order === undefined || (order.held === true) === held) return state;
  // ⚠️ 03a v1.2.17 L-8: a held round is not promised (its groups' P = null).
  // ⚠️ 03a v1.2.18 LN-7 (QA2 D2-9; 02b v1.0.45 DN-B40, hostile review H-4): HeldOrderSent.promise_ms — the plan made at the send —
  // becomes every group's P and the order's promise_ms (the round's one promise, as orders.ready_at_ms); absent (an
  // event written before v1.2.18) → the groups keep P = null (never "Running late"), the v1.2.17 reading.
  const sent = !held && p.promise_ms !== undefined ? p.promise_ms : null;
  const groups =
    held || sent !== null ? Object.fromEntries(Object.entries(order.groups).map(([gid, g]) => [gid, { ...g, promise_ms: sent }])) : order.groups;
  let next = setOrder(state, { ...order, held, groups, ...(sent === null ? {} : { promise_ms: sent }) }, o);
  if (!held && order.awaiting === 0) next = planNewLines(next, p.order_id, event.recorded_at, event.event_id, o);
  return touchOrder(next, p.order_id, event.recorded_at, o.scope);
}

// §3.9 OrderBoosted (D4; boostOrder, plan.ts). An absent order is a no-op (§3.3); its clock refreshes (§3.3).
function foldOrderBoosted(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as { order_id: string };
  checkStream(event, p.order_id, '');
  const order = state.orders[p.order_id];
  if (order === undefined || !orderInEngine(state, order, event.recorded_at)) return state; // absent, or AD-20 kept
  return touchOrder(boostOrder(state, p.order_id, event.recorded_at, event.event_id, o), p.order_id, event.recorded_at, o.scope);
}

// 03a §3.11: store the config; a StationRuntime per station (a new one with an empty profile). An existing
// station keeps capacity_override, paused, profile, unfired and loads; type and capacity come from the payload.
// Copy-on-write (§3.3): an unchanged station keeps its reference.
function applyEngineConfig(state: EngineState, config: EngineConfig): EngineState {
  const stations = { ...state.stations };
  for (const s of config.stations) {
    const prev = stations[s.station_id];
    if (prev === undefined) {
      stations[s.station_id] = {
        station_id: s.station_id,
        type: s.station_type,
        capacity: s.capacity,
        capacity_override: null,
        paused: false,
        profile: EMPTY_PROFILE(),
        unfired: [],
        loads: {},
      };
    } else if (prev.type !== s.station_type || prev.capacity !== s.capacity) {
      stations[s.station_id] = { ...prev, type: s.station_type, capacity: s.capacity };
    }
  }
  return { ...state, config, stations };
}

// §3.3, §4.2: an order-stream event is on its order's stream (stream_id = order_id); anything else is a writer bug
// (AD-8: strict throws, non-strict one invalid_event diagnostic and no change).
function checkStream(event: PosEvent, order_id: string, order_item_id: string, station_id?: string): void {
  if (event.stream_id !== order_id) throw new InvalidEvent('stream_id_mismatch', order_item_id, station_id);
}

// §3.5.1, §4.2: the listed lines of an OrderPlaced / OrderLinesAdded. A line of `lines[]` enters `lines` here
// with its OrderPlaced engine fields (the only place they are kept until its ItemAdded) and neutral values
// for the ItemAdded fields, which its ItemAdded fold fills; nothing is placed until awaiting reaches 0.
// line_ids keep order_item_ids order and list only the ids of `lines[]` (a deal line has no entry, §3.2).
// §3.8a: a return line (OrderLinesAdded `return_of` set) is listed as immediate, mark 'return', from_stock false,
// with its `fix` cook_ms_override kept in cook_ms until its ItemAdded; it must be alone in a new group (its own
// group, never the old one re-opened) and a `fix` must carry cook_ms_override — else InvalidEvent (AD-8: the
// event changes nothing when non-strict).
// §3.3 deterministic ids: the event's groups are `order_id:(next_group_index + i)` in order (OrderPlaced 0…n−1, an
// addition from next_group_index), and every lines[] entry is one of order_item_ids — else InvalidEvent (AD-8).
// An OrderLinesAdded re-opens the order (last_served_at null, §3.3 fold order).
// AD-29 Q5 (developer; AD-8): the device mints order_item_id. An id that already names a line in state.lines (any order,
// any stage, an AD-20 kept order's too) or that one payload lists twice is a writer bug: InvalidEvent before any write.
// Proposed (implementer): "reused" covers every id of order_item_ids (a deal line with no lines[] entry too) and an id
// listed twice in lines[] or across groups. An id whose order has left the state is free again: only state.lines is read.
type ListedLine = OrderLinePayload & Partial<Pick<OrderLinesAddedLinePayload, 'return_of' | 'cook_ms_override'>>;
function checkIdsFresh(state: EngineState, p: { order_item_ids: string[]; groups: OrderGroupPayload[]; lines: ListedLine[] }): void {
  const once = (ids: Iterable<string>): void => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) throw new InvalidEvent('order_item_id_reused', id);
      seen.add(id);
    }
  };
  for (const id of p.order_item_ids) {
    const line = state.lines[id];
    if (line !== undefined) throw new InvalidEvent('order_item_id_reused', id, line.station_id);
  }
  once(p.order_item_ids);
  once(p.lines.map((l) => l.order_item_id));
  once(p.groups.flatMap((g) => g.order_item_ids));
}

function listLines(
  state: EngineState,
  order: EngineOrder,
  p: { order_id: string; order_item_ids: string[]; groups: OrderGroupPayload[]; lines: ListedLine[] },
  recorded_at: number,
  o: FoldOptions,
): EngineState {
  checkIdsFresh(state, p);
  const groups = { ...order.groups };
  const next = order.next_group_index + p.groups.length;
  const ids = new Set(p.order_item_ids);
  for (const l of p.lines) {
    if (!ids.has(l.order_item_id)) throw new InvalidEvent('line_not_in_order', l.order_item_id, l.station_id);
  }
  const byId = new Map(p.lines.map((l) => [l.order_item_id, l]));
  // A group lists only engine lines: an id with no lines[] entry (a deal, no station) is left out here, and a
  // listed id whose ItemAdded is not a line is removed by its ItemAdded fold.
  for (const g of p.groups) {
    // ⚠️ 03a v1.2.17 L-8: the group's promise P as told to the customer; a held order's new group has none
    groups[g.group_id] = { target_land_ms: g.target_land_ms, line_ids: g.order_item_ids.filter((id) => byId.has(id)), priority_land_ms: null, priority_delay_ms: null, promise_ms: order.held === true ? null : g.promise_ms };
  }
  const listed = p.order_item_ids.filter((id) => byId.has(id));
  const lines = o.scope.writableLines(state);
  for (const id of listed) {
    const l = byId.get(id)!;
    const group = p.groups.find((g) => g.order_item_ids.includes(id));
    if (group === undefined) throw new InvalidEvent('line_in_no_group', id, l.station_id);
    const return_of = l.return_of ?? null;
    if (return_of !== null) {
      if (group.order_item_ids.length !== 1 || order.groups[group.group_id] !== undefined) throw new InvalidEvent('return_group_invalid', id, l.station_id);
      if (return_of.mode === 'fix' && (l.cook_ms_override ?? null) === null) throw new InvalidEvent('cook_ms_override_null', id, l.station_id);
    }
    o.scope.setLine(lines, id, {
      order_item_id: id,
      order_id: p.order_id,
      group_id: group.group_id,
      serve_mode: return_of === null ? 'sync' : 'immediate',
      station_id: l.station_id,
      alternates: l.alternates.map((a) => ({ ...a })),
      point_id: l.point_id,
      carry_ms: l.carry_ms,
      units: 0,
      prep_ms: 0,
      cook_ms: return_of?.mode === 'fix' ? l.cook_ms_override! : 0,
      full_cook_ms: 0,
      from_stock: return_of === null ? l.from_stock : false,
      program_id: null,
      stock_cook_ms: null,
      stock_program_id: null,
      draws: [],
      reserved_seq: null,
      weight_pct: l.weight_pct,
      max_early_ms: l.max_early_ms,
      max_late_ms: l.max_late_ms,
      max_carry_ms: l.max_carry_ms,
      stage: 'added',
      fire_ms: null,
      deadline_ms: group.target_land_ms,
      fired_at: null,
      started_at: null,
      done_at: null,
      mark: return_of === null ? null : 'return',
      return_of: return_of === null ? null : { ...return_of },
      load_id: null,
      booked: null,
      capped: false,
      routed_station_id: l.station_id,
      expedited: false,
      rounds: null,
      done_undone: false, // 03a v1.2.2 B2-2: false at ItemAdded (fillLine keeps the placeholder's value)
      // 03a v1.2.10 §3.3 (v5): max_delay_ms is filled from ItemAdded (fillLine); no priority; arrival = this listing.
      max_delay_ms: null,
      priority_at: null,
      arrived_at: recorded_at,
      from_point_id: null, // ⚠️ 03a v1.2.11 §3.3 D7: not moved
      from_point_name: null,
    });
  }
  p.groups.forEach((g, i) => {
    if (g.group_id !== `${p.order_id}:${order.next_group_index + i}`) throw new InvalidEvent('group_id_invalid', g.order_item_ids[0] ?? '');
  });
  const updated: EngineOrder = {
    ...order,
    line_ids: [...order.line_ids, ...listed],
    awaiting: order.awaiting + p.order_item_ids.length,
    last_served_at: null,
    last_line_fold_at: recorded_at,
    next_group_index: next,
    groups,
  };
  return touchOrder(setOrder({ ...state, lines }, updated, o), p.order_id, recorded_at, o.scope);
}

// The order fields an EngineOrder is created with (OrderPlaced, or E-4's order_header), placed at `at`.
type OrderFields = Pick<EngineOrder, 'order_type' | 'table_key' | 'table_id' | 'follow_up' | 'pickup_at_ms' | 'placed_by'>;

// §3.3: a new EngineOrder before its lines are listed: placed_at = at, no line, nothing awaited, groups from order_id:0;
// its target / promise are its latest group's (`at` with no group). Shared by foldOrderPlaced and E-4's create path.
function newOrder(order_id: string, f: OrderFields, groups: readonly OrderGroupPayload[], at: number): EngineOrder {
  return {
    order_id,
    order_type: f.order_type,
    table_key: f.table_key,
    table_id: f.table_id,
    follow_up: f.follow_up,
    pickup_at_ms: futurePickup(f.pickup_at_ms, at),
    placed_at: at,
    placed_by: f.placed_by,
    target_land_ms: groups.length === 0 ? at : Math.max(...groups.map((g) => g.target_land_ms)),
    promise_ms: groups.length === 0 ? at : Math.max(...groups.map((g) => g.promise_ms)),
    boosted: false,
    line_ids: [],
    awaiting: 0,
    last_served_at: null,
    last_line_fold_at: at,
    next_group_index: 0,
    groups: {},
  };
}

// §3.3, §4.2: placed_by = actor_id, placed_at = recorded_at; T and P per group copied, never recomputed
// (§3.5.1 step 6, P-2). The order's own target / promise are its latest group's (F §4.7: the order lands
// with its last item); an order with no group (no plannable line) takes recorded_at.
function foldOrderPlaced(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as OrderPlacedPayload;
  checkStream(event, p.order_id, p.order_item_ids[0] ?? '');
  // 03a v1.2 Q-3: an order of zone lines and ready items only is never an EngineOrder.
  if (p.order_item_ids.length === 0) return state;
  const at = event.recorded_at;
  return listLines(state, newOrder(p.order_id, { ...p, placed_by: event.actor_id }, p.groups, at), { ...p, groups: tokenPromises(p, at) }, at, o);
}

// ⚠️ 03a v1.2.17 L-8 (review H-2 (a)): a takeaway token's ready-by is its pickup when the kitchen makes it (§4.2 RT-1:
// a root order, pickup ahead at accept, every group land at or before it). Then no group's promise P is later than
// that pickup (a land in (pickup − padding, pickup] gives promise_ms = land + padding > pickup), so "Running late" is
// measured from the time on the token. Only the stored P changes; OrderPlaced's own promise_ms is kept as written.
function tokenPromises(p: OrderPlacedPayload, at: number): OrderPlacedPayload['groups'] {
  const pickup = p.pickup_at_ms ?? null;
  if (p.order_type !== 'takeaway' || p.adds_to_order_id !== undefined || pickup === null || pickup <= at || p.groups.length === 0) return p.groups;
  if (Math.max(...p.groups.map((g) => g.target_land_ms)) > pickup) return p.groups;
  return p.groups.map((g) => (g.promise_ms > pickup ? { ...g, promise_ms: pickup } : g));
}

// §3.3, §4.2 (P-10): an addition to an order in the engine. The removal step has skipped this order (applyEvent),
// so a present order is re-opened even when recorded_at is past its window by the append gap, and its order_header is
// ignored (test 137; also an AD-20-kept order). 03a v1.2 E-4 ("drinks first, food later"), for an order the engine does
// not hold (absent from state.orders after the removal step):
//   (a′) order_item_ids = [] → state itself, header or not (no diagnostic, no EngineOrder);
//   (a)  with order_header → a new EngineOrder from the header (placed_at = recorded_at, next_group_index 0, so the
//        group ids restart at order_id:0), then listLines as for OrderPlaced; also an order whose earlier food left;
//   (b)  without it → InvalidEvent('order_not_in_engine', order_item_ids[0]): strict throws, non-strict the event is
//        skipped with one diagnostic (foldNamed), so boot does not stop on it.
function foldOrderLinesAdded(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as OrderLinesAddedPayload;
  checkStream(event, p.order_id, p.order_item_ids[0] ?? '');
  const held = state.orders[p.order_id];
  if (held !== undefined) return listLines(state, held, p, event.recorded_at, o);
  if (p.order_item_ids.length === 0) return state;
  const h = p.order_header;
  if (h === undefined) throw new InvalidEvent('order_not_in_engine', p.order_item_ids[0]!);
  const at = event.recorded_at;
  return listLines(state, newOrder(p.order_id, h, p.groups, at), p, at, o);
}

// Removes a listed placeholder from lines, line_ids and its group (a deal / no-station ItemAdded, or a
// listed writer-bug line dropped when non-strict).
function dropListed(state: EngineState, order: EngineOrder, line: EngineLine, o: FoldOptions): { state: EngineState; order: EngineOrder } {
  const lines = o.scope.deletableLines(state);
  delete lines[line.order_item_id];
  o.scope.lineIds.add(line.order_item_id);
  const groups = { ...order.groups };
  const g = groups[line.group_id];
  if (g !== undefined) groups[line.group_id] = { ...g, line_ids: g.line_ids.filter((x) => x !== line.order_item_id) };
  return {
    state: { ...state, lines },
    order: { ...order, line_ids: order.line_ids.filter((x) => x !== line.order_item_id), groups },
  };
}

// The listed placeholder filled from its ItemAdded (§3.2 units, cook time, copies; §3.2 deadline from the
// stored group T). Throws InvalidEvent for a writer bug.
// §3.8a: a return line takes from ItemAdded only units, prep and the program copies; it stays immediate, never
// from stock, with no draw (draws []), cook = lineShape's; its return_of must name a served line of the order.
function fillLine(state: EngineState, order: EngineOrder, listed: EngineLine, p: ItemAddedPayload): EngineLine {
  const id = p.order_item_id;
  const station = state.stations[listed.station_id];
  if (station === undefined) throw new InvalidEvent('station_missing', id, listed.station_id);
  const ret = listed.return_of;
  if (ret !== null) {
    const served = state.lines[ret.order_item_id];
    if (served === undefined || served.order_id !== listed.order_id || served.stage !== 'served') {
      throw new InvalidEvent('return_of_not_served', id, listed.station_id);
    }
  }
  try {
    const shape = lineShape(p, { return_of: ret, cook_ms_override: ret?.mode === 'fix' ? listed.cook_ms : null }, station.type, listed.from_stock);
    const filled: EngineLine = {
      ...listed,
      ...shape,
      units: lineUnits(p),
      prep_ms: p.prep_buffer_ms ?? 0,
      program_id: p.program_id,
      stock_program_id: p.stock_program_id,
      // §4.2 / D25: ItemAdded.station_id is the routed (home) station; the line's station_id stays the engine's.
      routed_station_id: p.station_id ?? listed.station_id,
      draws: ret !== null ? [] : p.stock_draws.map((d) => ({ stock_item_id: d.stock_item_id, quantity: d.quantity, reserved: 0 })),
      max_delay_ms: p.max_delay_ms ?? null, // 03a v1.2.10 §3.5.7 PR-1: the D25 copy; absent = null (no limit)
      // ⚠️ 03a v1.2.16 EQ1-8 (D1-9): a weighed line with no weight yet
      ...(p.sale_unit !== 'piece' && p.quantity === null ? { weight_pending: true as const } : {}),
    };
    checkProgram(filled, station);
    // The unqueued deadline (AD-4 occupancy); the placement at awaiting = 0 replaces it with the queued one (AD-12).
    return { ...filled, deadline_ms: deadlineOf(filled, order.groups[listed.group_id]!.target_land_ms, capacityFor(station, id)) };
  } catch (e) {
    if (e instanceof InvalidEvent) throw new InvalidEvent(e.reason, id, listed.station_id);
    throw e;
  }
}

// §3.2, §3.5.1: fills the listed line from its ItemAdded, or drops a deal / no-station entry; decrements
// awaiting; at 0 the batch's lines are placed (planNewLines). An absent order is a no-op (§3.3 absent ids).
// AD-6 (task 6 review ruling): an ItemAdded that is not listed (no placeholder: unknown id, a duplicate of a
// filled line, or awaiting already 0) throws line_not_listed. A listed line that is a writer bug throws when
// strict; non-strict it is dropped, still counts against awaiting and gets one invalid_event diagnostic, so
// the order's other lines are still planned.
function foldItemAdded(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const p = event.payload as unknown as ItemAddedPayload;
  const id = p.order_item_id;
  checkStream(event, p.order_id, id);
  // 03a v1.2 Q-3: a line served from a zone is never an engine line; no diagnostic.
  if (p.served_from_zone_id != null) return state;
  const order = state.orders[p.order_id];
  if (order === undefined || !orderInEngine(state, order, event.recorded_at)) return state; // absent, or AD-20 kept
  const found = state.lines[id];
  const listed = found !== undefined && found.order_id === p.order_id && isPlaceholder(found) ? found : undefined;
  let next: EngineState = state;
  let updated: EngineOrder = order;
  if (isEngineLine(p)) {
    if (listed === undefined || order.awaiting === 0) throw new InvalidEvent('line_not_listed', id);
    try {
      next = setLine(state, fillLine(state, order, listed, p), o);
    } catch (e) {
      if (strict || !(e instanceof InvalidEvent)) throw e;
      ({ state: next, order: updated } = dropListed(state, order, listed, o));
      next = addDiagnostic(next, invalidEventDiagnostic(event, e));
    }
  } else if (listed !== undefined) {
    // 01c §3.4.7: a deal line (or a line with no station) is never a line, even when lines[] listed it.
    ({ state: next, order: updated } = dropListed(state, order, listed, o));
  } else if (order.awaiting - unfilledCount(state, order) <= 0) {
    // AD-8 (8b): a non-engine id with no placeholder is consumed only while awaiting exceeds the order's unfilled
    // placeholders, so a duplicate (or unlisted) deal ItemAdded never takes an engine line's count.
    throw new InvalidEvent('line_not_listed', id);
  }
  updated = { ...updated, awaiting: order.awaiting - 1, last_line_fold_at: event.recorded_at };
  next = setOrder(next, updated, o);
  // §3.5.3: the one re-plan per station of the batch runs here (pass 1 → immediate → sync), at recorded_at.
  if (updated.awaiting === 0) {
    o.scope.whole = true;
    next = planNewLines(next, p.order_id, event.recorded_at, event.event_id, o);
  }
  return touchOrder(next, p.order_id, event.recorded_at, o.scope);
}

function unfilledCount(state: EngineState, order: EngineOrder): number {
  let n = 0;
  for (const id of order.line_ids) {
    const l = state.lines[id];
    if (l !== undefined && isPlaceholder(l)) n++;
  }
  return n;
}

// ---- §3.4 stage folds (stage only; their stock effects are task 12) -------------------------------------------

// The line a stage event names, or undefined when it is not in the state or is still a placeholder (§3.3 absent
// ids: a no-op; AD-8 reader rule: a placeholder is not yet a line).
function lineOf(state: EngineState, order_item_id: string): EngineLine | undefined {
  const line = state.lines[order_item_id];
  return line === undefined || isPlaceholder(line) ? undefined : line;
}

// AD-7: takes a line off its station's planned profile, removing exactly `booked` and clearing it, and drops it
// from `unfired`. AD-6: strict → removeInterval throws on an underflow; non-strict → it clamps and the fold
// appends a 'profile_underflow' diagnostic. A line with nothing booked and not in unfired returns state itself.
function unbook(state: EngineState, line: EngineLine, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const station = state.stations[line.station_id];
  if (station === undefined) return state;
  const id = line.order_item_id;
  const load = line.load_id === null ? undefined : station.loads[line.load_id];
  if (load !== undefined && load.order_item_ids.includes(id)) return leaveLoad(state, station, load, line, event, o);
  const inUnfired = station.unfired.includes(id);
  if (line.booked === null && !inUnfired) return state;
  let underflow: Underflow | null = null;
  let profile = station.profile;
  if (line.booked !== null) {
    profile = strict
      ? removeInterval(profile, line.booked, line.booked.units)
      : removeInterval(profile, line.booked, line.booked.units, (u) => {
          underflow = u;
        });
  }
  const next = setLine({ ...state, stations: { ...state.stations, [station.station_id]: { ...station, profile, unfired: inUnfired ? station.unfired.filter((x) => x !== id) : station.unfired } } }, { ...line, booked: null }, o);
  if (underflow === null) return next;
  const { at, deficit } = underflow as Underflow;
  return addDiagnostic(next, { kind: 'profile_underflow', event_id: event.event_id, station_id: station.station_id, detail: { order_item_id: id, at, deficit } });
}

// Task 13 (AD-7 for loads): an unfired member leaves its load and `unfired`. The load keeps its name and booking
// while it has members (§3.3: a name, not membership; its fire is kept, the next re-plan of a hidden load re-forms
// it); the last member's leaving removes exactly the load's booking (AD-6 as unbook) and the load.
function leaveLoad(state: EngineState, station: StationRuntime, load: Load, line: EngineLine, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const id = line.order_item_id;
  const rest = load.order_item_ids.filter((x) => x !== id);
  const loads = { ...station.loads };
  let profile = station.profile;
  let underflow: Underflow | null = null;
  if (rest.length > 0) {
    loads[load.load_id] = { ...load, order_item_ids: rest };
  } else {
    delete loads[load.load_id];
    profile = strict
      ? removeInterval(profile, load.booked, load.booked.units)
      : removeInterval(profile, load.booked, load.booked.units, (u) => {
          underflow = u;
        });
  }
  const next = setLine({ ...state, stations: { ...state.stations, [station.station_id]: { ...station, profile, loads, unfired: station.unfired.filter((x) => x !== id) } } }, { ...line, booked: null }, o);
  if (underflow === null) return next;
  const { at, deficit } = underflow as Underflow;
  return addDiagnostic(next, { kind: 'profile_underflow', event_id: event.event_id, station_id: station.station_id, detail: { load_id: load.load_id, order_item_id: id, at, deficit } });
}

function patchLine(state: EngineState, id: string, patch: Partial<EngineLine>, o: FoldOptions): EngineState {
  return setLine(state, { ...state.lines[id]!, ...patch }, o);
}

// A line leaves the planned profile and takes `stage` (and the other fields of `patch`).
function moveLine(state: EngineState, line: EngineLine, event: PosEvent, o: FoldOptions, patch: Partial<EngineLine>): EngineState {
  return patchLine(unbook(state, line, event, o), line.order_item_id, patch, o);
}

// §3.4 FireDispatched: each listed line that is unfired gets fired_at = recorded_at and the event's load_id
// (§3.3: the load name is fixed here) and fire_ms = min(fire_ms, recorded_at) (AD-9); its planned booking leaves the
// profile and it leaves unfired, so from now on it occupies its packed live interval (§3.3). A fired line is never
// fired twice: a listed line already fired, started or ended is left as it is (before any check: once lines can
// change station, §3.5.5, a re-listed line may sit on another station by now); a listed id not in the state is
// skipped. AD-8 (8b): a line about to fire that is on another station than payload.station_id, or of an order
// still awaiting lines, is a writer bug — strict throws; non-strict that line is left untouched with one
// invalid_event diagnostic and the other lines fire. §3.3: the fold refreshes last_line_fold_at of each order it
// fires a line of.
// Task 13 (§3.6.1 item 1, §4.2): a FireDispatched naming an unfired load of its station fires every member of the
// load as well as the listed lines (a pulled-in line leaves its own load); the load leaves `loads` with its last
// member, its booking removed exactly once, and every fired line carries the event's load_id.
// AD-4, AD-29 Q11 P4: the rounds a fired load's members store: its stored booking's length over the members' cook, not a
// recount of who is left. proposed (implementer): a member voided before the fire leaves the booking, so its rounds stay
// with it; a pulled-in line (§3.6.1) adds real units, so the units on the fire may raise them, never lower them; a load
// name with no stored load counts the fired units alone.
function loadRounds(state: EngineState, station_id: string, load: Load | undefined, ids: readonly string[]): number {
  const fired = ids.flatMap((id) => {
    const l = state.lines[id];
    return l === undefined ? [] : [l];
  });
  const station = state.stations[station_id];
  const cap = station === undefined ? 1 : Math.max(1, effectiveCapacity(station));
  const counted = occupancy(Math.max(fired.reduce((n, l) => n + l.units, 0), cap), cap, 0).rounds;
  if (load === undefined) return counted;
  const cook = Math.max(0, ...load.order_item_ids.map((m) => state.lines[m]?.cook_ms ?? 0));
  return cook === 0 ? counted : Math.max(counted, Math.ceil((load.booked.end - load.booked.start) / cook));
}

// AD-29 Q11 P4, task 18d review: a member leaving its stored load with no fire (a Start, or a Done that an Undo may take
// back to COOKING) stores the load's rounds as the fire would, so it never falls back to its own units.
function leavingRounds(state: EngineState, line: EngineLine): Partial<EngineLine> {
  const load = line.load_id === null ? undefined : state.stations[line.station_id]?.loads[line.load_id];
  return load === undefined || line.rounds !== null ? {} : { rounds: loadRounds(state, line.station_id, load, [line.order_item_id]) };
}

function foldFireDispatched(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const p = event.payload as unknown as FireDispatchedPayload;
  let next = state;
  const load = p.load_id === null ? undefined : state.stations[p.station_id]?.loads[p.load_id];
  const ids = load === undefined ? p.order_item_ids : [...new Set([...p.order_item_ids, ...load.order_item_ids])];
  // Only the lines the loop below really fires count (a re-listed fired line, an ended one, a writer bug do not).
  const firing = ids.filter((id) => {
    const l = activeLine(state, id, event.recorded_at);
    return l !== undefined && l.stage === 'added' && l.fired_at === null && l.station_id === p.station_id && (state.orders[l.order_id]?.awaiting ?? 0) === 0;
  });
  const rounds = p.load_id === null ? null : loadRounds(state, p.station_id, load, firing);
  for (const id of ids) {
    const line = activeLine(next, id, event.recorded_at);
    if (line === undefined || line.stage !== 'added' || line.fired_at !== null) continue;
    const bug =
      line.station_id !== p.station_id ? 'station_mismatch' : (next.orders[line.order_id]?.awaiting ?? 0) > 0 ? 'order_awaiting' : null;
    if (bug !== null) {
      const e = new InvalidEvent(bug, id, line.station_id);
      if (strict) throw e;
      next = addDiagnostic(next, invalidEventDiagnostic(event, e));
      continue;
    }
    // AD-9: a pulled / early_fill line packs from its actual dispatch and sorts by it (the planned fire stays in
    // the event's due_at); a scheduled or missed fire (recorded_at ≥ fire_ms) keeps fire_ms.
    const fire_ms = Math.min(line.fire_ms ?? event.recorded_at, event.recorded_at);
    // §3.3 D17: Give me more is a human-triggered jump, marked; a return keeps its RETURN marker (§3.8a).
    // ⚠️ 03a v1.2.16 EQ1-3 (D1-3): a fire by the bill's closing payment (05 S6, `paid: true`) is marked `paid`, and
    // it is the held round's send: the order's `held` clears (the KDS / Pass list it live, 03b KQ1-3).
    const paid = (p as { paid?: boolean }).paid === true;
    // ⚠️ 03a v1.2.22 EQ21-10 (03b KQ21-10, QA21-10): the pay prompt's Send now (`at_pay`) fires before the money is
    // taken — marked `pulled` (sent now), never `paid`; its `held` still clears
    const atPay = (p as { at_pay?: boolean }).at_pay === true;
    const mark = line.return_of !== null ? {} : paid && !atPay ? { mark: 'paid' as const } : p.reason === 'pulled' ? { mark: 'pulled' as const } : {};
    next = moveLine(next, line, event, o, { fired_at: event.recorded_at, load_id: p.load_id, fire_ms, rounds, ...mark });
    if (paid && next.orders[line.order_id]?.held === true) next = setOrder(next, { ...next.orders[line.order_id]!, held: false }, o);
    next = touchOrder(next, line.order_id, event.recorded_at, o.scope);
  }
  return next;
}

// §3.10 (D21): the flag only. Open lines continue: nothing is re-placed, the tick still fires them and hidden lines
// keep their station; only new orders (checkOrderable) and later routing (route.ts) read it. The BusinessDayOpened
// fold clears it. Absent station or no change: state itself.
function foldStationPause(state: EngineState, event: PosEvent): EngineState {
  const p = event.payload as unknown as StationPauseSetPayload;
  const station = state.stations[p.station_id];
  if (station === undefined || station.paused === p.paused) return state;
  return { ...state, stations: { ...state.stations, [p.station_id]: { ...station, paused: p.paused } } };
}

// F §4.7 D42 applyEvent(ReservationsShifted) (task 14b): each listed unfired reservation of the station moves by its
// by_ms — a slot line's `booked` and `fire_ms` (its latest start, so the fire moves with it); a batch load's `booked`
// and `fire_ms` with every member's `fire_ms` ("whole loads not yet started"). AD-7 / AD-6: exactly the old booking
// is removed (strict throws on an underflow, non-strict appends 'profile_underflow') and the moved one added;
// `unfired` is re-sorted. deadline_ms, the group T and the promise stay (D6, D23: lateness shows as a slip), `capped`
// stays, and nothing is re-planned (D13). Not a §3.3 clock fold: last_line_fold_at is not refreshed.
// Proposed (implementer, overnight), per listed entry:
//   - absent / placeholder line, absent station, by_ms 0: skipped (§3.3 absent ids; all skipped → state itself);
//   - a fired, COOKING or ended line: skipped. F's pseudocode lists fired lines too, but in 03a they hold no
//     reservation: they move by the packing at every read (F-20, §3.3), so there is nothing to move;
//   - an unfired line on another station: an AD-8 writer bug (InvalidEvent 'station_mismatch': strict throws,
//     non-strict that entry is skipped with one invalid_event diagnostic), as FireDispatched;
//   - a reservation listed more than once (the members of one load, as the cascade lists them, or a slot line listed
//     twice) moves once, by its first entry's by_ms; a later entry for the same reservation with another by_ms is
//     writer bug 'shift_conflict' (it would split a load or move one booking twice);
//   - a line whose order the removal step keeps only for its reservation (AD-20) is absent (activeLine).
function foldReservationsShifted(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const p = event.payload as unknown as ReservationsShiftedPayload;
  if (state.stations[p.station_id] === undefined) return state;
  let next = state;
  const moved = new Map<string, number>(); // reservation key (load_id or order_item_id) → by_ms
  for (const { order_item_id: id, by_ms } of p.shifts) {
    const line = activeLine(next, id, event.recorded_at);
    if (line === undefined || line.stage !== 'added' || line.fired_at !== null || by_ms === 0) continue;
    const station = next.stations[p.station_id]!;
    const load = line.load_id === null ? undefined : station.loads[line.load_id];
    const inLoad = load !== undefined && load.order_item_ids.includes(id);
    const bug = line.station_id !== p.station_id ? 'station_mismatch' : null;
    const key = inLoad ? load.load_id : id;
    const prev = moved.get(key);
    const split = bug === null && prev !== undefined && prev !== by_ms ? 'shift_conflict' : null;
    if (bug !== null || split !== null) {
      const e = new InvalidEvent((bug ?? split)!, id, line.station_id);
      if (strict) throw e;
      next = addDiagnostic(next, invalidEventDiagnostic(event, e));
      continue;
    }
    if (prev !== undefined) continue;
    if (inLoad) {
      moved.set(key, by_ms);
      next = shiftLoad(next, station, load, by_ms, event, o);
    } else if (line.booked !== null) {
      moved.set(key, by_ms);
      next = shiftSlot(next, station, line, line.booked, by_ms, event, o);
    }
  }
  if (moved.size === 0) return next;
  const station = next.stations[p.station_id]!;
  return { ...next, stations: { ...next.stations, [p.station_id]: { ...station, unfired: sortUnfired(station.unfired, next.lines) } } };
}

// AD-7 / AD-6: the profile with exactly `from` removed and `from` + by added.
function moveBooking(state: EngineState, station: StationRuntime, from: Load['booked'], by: number, event: PosEvent, strict: boolean, detail: Record<string, string>): { state: EngineState; profile: StationRuntime['profile'] } {
  let underflow: Underflow | null = null;
  const removed = strict
    ? removeInterval(station.profile, from, from.units)
    : removeInterval(station.profile, from, from.units, (u) => {
        underflow = u;
      });
  const profile = addInterval(removed, { start: from.start + by, end: from.end + by }, from.units);
  if (underflow === null) return { state, profile };
  const { at, deficit } = underflow as Underflow;
  return { state: addDiagnostic(state, { kind: 'profile_underflow', event_id: event.event_id, station_id: station.station_id, detail: { ...detail, at, deficit } }), profile };
}

function shiftSlot(state: EngineState, station: StationRuntime, line: EngineLine, booked: Load['booked'], by: number, event: PosEvent, o: FoldOptions): EngineState {
  const { state: next, profile } = moveBooking(state, station, booked, by, event, o.strict, { order_item_id: line.order_item_id });
  return setLine({ ...next, stations: { ...next.stations, [station.station_id]: { ...station, profile } } }, { ...line, booked: { ...booked, start: booked.start + by, end: booked.end + by }, fire_ms: line.fire_ms! + by }, o);
}

function shiftLoad(state: EngineState, station: StationRuntime, load: Load, by: number, event: PosEvent, o: FoldOptions): EngineState {
  const { state: next, profile } = moveBooking(state, station, load.booked, by, event, o.strict, { load_id: load.load_id });
  const lines = o.scope.writableLines(next);
  for (const m of load.order_item_ids) {
    const l = lines[m];
    if (l !== undefined && l.fire_ms !== null) {
      o.scope.setLine(lines, m, { ...l, fire_ms: l.fire_ms + by });
    }
  }
  const shifted: Load = { ...load, fire_ms: load.fire_ms + by, booked: { ...load.booked, start: load.booked.start + by, end: load.booked.end + by } };
  return { ...next, lines, stations: { ...next.stations, [station.station_id]: { ...station, profile, loads: { ...station.loads, [load.load_id]: shifted } } } };
}

// The line an order-stream stage event names (§3.3 absent ids: undefined → the fold is a no-op), checked to be on
// its order's stream (AD-8).
// AD-20 (task 14b review): the line an order-stream or station fold acts on — lineOf, and its order in the engine at
// t. After the removal step a present order out of the engine is one kept only for its reservation; to every fold but
// the stock folds (which must still find the line, drawOf) it is absent, so nothing re-opens it or refreshes its
// clock (§3.3: "Removal never changes a result").
function activeLine(state: EngineState, order_item_id: string, t: number): EngineLine | undefined {
  const line = lineOf(state, order_item_id);
  if (line === undefined) return undefined;
  const order = state.orders[line.order_id];
  return order !== undefined && orderInEngine(state, order, t) ? line : undefined;
}

function stageLine(state: EngineState, event: PosEvent, order_item_id: string): EngineLine | undefined {
  const line = activeLine(state, order_item_id, event.recorded_at);
  if (line !== undefined) checkStream(event, line.order_id, order_item_id, line.station_id);
  return line;
}

// §3.4 ItemStarted: ADDED → COOKING, started_at = min(started_at, recorded_at) (§3.3, §4.2). A Start on a line
// that was never fired also takes its planned booking off the profile. Any other stage: no change (AD-10).
function foldItemStarted(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as ItemStartedPayload;
  const line = stageLine(state, event, p.order_item_id);
  if (line === undefined || line.stage !== 'added') return state;
  const next = moveLine(state, line, event, o, { stage: 'cooking', started_at: Math.min(p.started_at, event.recorded_at), ...leavingRounds(state, line) });
  return touchOrder(next, line.order_id, event.recorded_at, o.scope);
}

// §3.4 ItemDone: COOKING (or a line never started) → DONE, done_at = min(done_at, recorded_at) (§4.2). A done
// line occupies nothing (F §4.7 test 4: Done early frees capacity).
// ⚠️ 03a v1.2.20 FB-2: the re-plan of a freed station; when it moves any line the fold is a re-plan (§7.1 scope.whole:
// the upkeep compares the whole maps).
function freed(state: EngineState, station_id: string, event: PosEvent, o: FoldOptions): EngineState {
  const next = replanFreed(state, station_id, event.recorded_at, event.event_id, o);
  if (next !== state) o.scope.whole = true;
  return next;
}
function foldItemDone(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as ItemDonePayload;
  const line = stageLine(state, event, p.order_item_id);
  if (line === undefined || (line.stage !== 'added' && line.stage !== 'cooking')) return state;
  const next = moveLine(state, line, event, o, { stage: 'done', done_at: Math.min(p.done_at, event.recorded_at), ...leavingRounds(state, line) });
  // ⚠️ 03a v1.2.20 FB-2: the freed station pulls its shifted bookings back
  return touchOrder(freed(next, line.station_id, event, o), line.order_id, event.recorded_at, o.scope);
}

// §3.4, D16 ItemDoneUndone: DONE → COOKING; done_at cleared, so liveInterval gives it its COOKING occupancy
// again (test 51). A line done without a Start keeps its done time as the latest possible Start.
// 03a v1.2.2 (owner 2026-11-11, B2-2): sets done_undone (never cleared), so the auto_done inference skips the line.
function foldItemDoneUndone(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as { order_item_id: string };
  const line = stageLine(state, event, p.order_item_id);
  if (line === undefined || line.stage !== 'done') return state;
  // ⚠️ 03a v1.2.16 EQ1-4 (D1-22): a line Done without a Start started when it reached the screen (its fire), not at Done
  const next = patchLine(state, line.order_item_id, { stage: 'cooking', done_at: null, started_at: line.started_at ?? line.fired_at ?? line.done_at, done_undone: true }, o);
  return touchOrder(next, line.order_id, event.recorded_at, o.scope);
}

// §3.8a, §4.2 ItemReturned (remake only, written by 02 with the return batch): the served line goes `returned`,
// which exits it for the engine as `voided` does (§3.3: a closed stage that occupies nothing). A served line holds
// no booking, so nothing leaves the profile (moveLine keeps AD-7 anyway) and no re-plan runs (not a §3.5.3
// trigger; the old group's T and slip are untouched). §3.3 absent ids: an order or line not in the state is a
// no-op. A writer bug — the line is not served, or replacement_order_item_id is not its remake line — throws
// InvalidEvent (AD-8: strict throws, non-strict one invalid_event diagnostic). Refreshes last_line_fold_at (§3.3).
function foldItemReturned(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as ItemReturnedPayload;
  const line = stageLine(state, event, p.order_item_id);
  if (line === undefined || state.orders[line.order_id] === undefined) return state;
  if (line.stage !== 'served') throw new InvalidEvent('item_returned_not_served', line.order_item_id, line.station_id);
  const r = lineOf(state, p.replacement_order_item_id);
  if (r === undefined || r.order_id !== line.order_id || r.return_of?.order_item_id !== line.order_item_id || r.return_of.mode !== 'remake') {
    throw new InvalidEvent('item_returned_replacement_invalid', line.order_item_id, line.station_id);
  }
  return touchOrder(moveLine(state, line, event, o, { stage: 'returned' }), line.order_id, event.recorded_at, o.scope);
}

// §3.4 ItemServed: every listed open line → SERVED; absent ids are skipped (§3.3). The serve that leaves no line
// open sets last_served_at (touchOrder).
// 03a v1.2 Q-6 (§4.2): source 'zone' (lines served from a zone, not in the engine) is a no-op returning state itself,
// with no absent-id log. The served time is min(served_at, recorded_at), as ItemStarted (absent → recorded_at): a
// queued serve keeps its real time. Proposed (implementer): the engine keeps no per-line served time, so the served
// time is the order's last_served_at when this serve leaves no line open; last_line_fold_at stays recorded_at (§3.3).
function foldItemServed(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as ItemServedPayload;
  if (p.source === 'zone') return state;
  const t = event.recorded_at;
  const servedAt = Math.min(p.served_at ?? t, t);
  let next = state;
  for (const id of p.order_item_ids) {
    const line = stageLine(next, event, id);
    if (line === undefined || !isOpen(line)) continue;
    const wasServed = next.orders[line.order_id]?.last_served_at ?? null;
    const fromStation = line.stage === 'added' || line.stage === 'cooking';
    next = touchOrder(moveLine(next, line, event, o, { stage: 'served' }), line.order_id, t, o.scope);
    // ⚠️ 03a v1.2.20 FB-2: a line served / handed over straight from its station frees it
    if (fromStation) next = freed(next, line.station_id, event, o);
    const order = next.orders[line.order_id];
    if (servedAt < t && wasServed === null && order !== undefined && order.last_served_at === t) {
      const orders = o.scope.writableOrders(next);
      o.scope.setOrder(orders, line.order_id, { ...order, last_served_at: servedAt });
      next = { ...next, orders };
    }
  }
  return next;
}

// §3.4 ItemRemoved / ItemVoided: any stage before served → removed / voided. BF-12: a partial ItemVoided
// (units < the line's units) is partialVoid below; a void of the whole line ends it. 03a v1.2 Q-4: an ItemRemoved
// with units < the line's units takes the same path; units absent or ≥ the line's units removes the whole line.
// §3.5.3 triggers (D13): the line's station is re-planned at recorded_at and its group's T may move earlier, never
// later (replanEnded, test 89). The end that leaves no line open sets last_served_at (§3.3).
// Proposed (implementer, overnight): a whole void keeps the line's units and draws[].quantity (BF-12 "voided only
// when no unit is left": the stage says no unit is left; units 0 would read as an AD-8 placeholder); its releases
// then take every draw's reserved to 0.
function foldItemEnded(state: EngineState, event: PosEvent, o: FoldOptions, stage: 'removed' | 'voided'): EngineState {
  const p = event.payload as unknown as { order_item_id: string } & Partial<Pick<ItemVoidedPayload, 'units'>>;
  const line = stageLine(state, event, p.order_item_id);
  if (line === undefined || !isOpen(line)) return state;
  if (p.units !== undefined && p.units < line.units) return touchOrder(partialVoid(state, line, p.units, event, o), line.order_id, event.recorded_at, o.scope);
  const ended = moveLine(state, line, event, o, { stage });
  return touchOrder(replanEnded(ended, ended.lines[line.order_item_id]!, event.recorded_at, event.event_id, o), line.order_id, event.recorded_at, o.scope);
}

// BF-12 (§3.7 partial-void share, v0.6.2 G4-3 #2): the cause's fold lowers the line's units by the voided units and
// every draws[].quantity by its share = quantity × voided ÷ units (an exact integer: a piece line's draw is units ×
// quantity_per_sale_unit, 01c §3.5.2; a share that is not whole is a writer bug, AD-8). draws[].reserved, from_stock,
// cook_ms, the program and reserved_seq are kept: the StockReleased of each share follows ("the cause, then its
// releases") and lowers only reserved. Between the two, a draw's reserved may exceed its quantity; the §3.7
// invariant holds at the batch boundary. A line with no draw lowers units only.
// §3.5.3 (D13; task 12 review: a partial void re-plans like a void, AD-11): replanEnded with the line kept in its
// group — its station's pass 1 re-books it when hidden with its remaining units (AD-7: exactly its old `booked`
// leaves the profile; a hidden batch load is re-formed), then the group loop over its hidden lines on all their
// stations: T' = min(T, loop), the promise never moves. A frozen line keeps its booking and a fired / COOKING line
// packs with its remaining units (§3.3); a frozen batch load is not re-formed.
function partialVoid(state: EngineState, line: EngineLine, voidedUnits: number, event: PosEvent, o: FoldOptions): EngineState {
  const id = line.order_item_id;
  const draws = line.draws.map((d) => {
    const share = (d.quantity * voidedUnits) / line.units;
    if (!Number.isInteger(share)) throw new InvalidEvent('void_share_not_integer', id, line.station_id);
    return { ...d, quantity: d.quantity - share };
  });
  const next = patchLine(state, id, { units: line.units - voidedUnits, draws }, o);
  return replanEnded(next, next.lines[id]!, event.recorded_at, event.event_id, o, true);
}

// ---- 03a §3.7 stock folds (AD-6: strict throws on a breach; non-strict clamps and appends 'stock_breach') ------

// AD-6 (developer ruling; replaces §3.7 / §6.1a `report`): a stock invariant breach — on_hand, reserved or a
// draw's reserved would go below 0, a StockSet excess not held by frozen or fired lines, a StockAdded in another
// unit, a StockReserved past its draw. Strict (tests) throws; non-strict (the hub) keeps the clamped result and
// appends one diagnostic per event with the entry's values before the fold. The result never depends on it.
function stockBreach(
  state: EngineState,
  event: PosEvent,
  strict: boolean,
  stock_item_id: string,
  before: StockEntry,
  what: string,
  detail: Record<string, number | string | null>,
): EngineState {
  if (strict) throw new Error(`stock invariant breach: ${what} (event ${event.event_id}, stock item ${stock_item_id})`);
  return addDiagnostic(state, {
    kind: 'stock_breach',
    event_id: event.event_id,
    stock_item_id,
    detail: { event_type: event.event_type, ...detail, on_hand: before.on_hand, reserved: before.reserved },
  });
}

function withEntry(state: EngineState, stock_item_id: string, entry: StockEntry): EngineState {
  return { ...state, stock: { ...state.stock, [stock_item_id]: entry } };
}

// The line a stock-line event names and the index of its draw on that stock item. §3.3 absent ids: a line not in the
// state (or a placeholder) → line undefined. A present line with no draw on the stock item is a writer bug (AD-8:
// InvalidEvent, strict throws, non-strict the event changes nothing but one invalid_event diagnostic).
function drawOf(state: EngineState, p: StockLine): { line: EngineLine | undefined; i: number } {
  const line = lineOf(state, p.order_item_id);
  if (line === undefined) return { line, i: -1 };
  const i = line.draws.findIndex((d) => d.stock_item_id === p.stock_item_id);
  if (i < 0) throw new InvalidEvent('draw_not_on_line', p.order_item_id, line.station_id);
  return { line, i };
}

// §3.7 StockReserved: reserved += quantity on the entry and on the line's draw; reserved_seq = the event's seq.
// A line not in the state — absent, or dropped by a non-strict ItemAdded fold (AD-8) — is a no-op returning state
// itself, stock untouched (§3.3 absent ids). Proposed (implementer, overnight): unlike a release or consume, nothing
// could ever release or consume a reservation of a line the state does not hold (stockEffects drafts from
// line.draws), so adding it would keep `reserved` held for good and lower `available` for every later order.
// A reservation past the draw's quantity is clamped to it (a breach). A submit's own reservation flips nothing
// (OrderPlaced already marked the line from_stock) and re-plans nothing (§3.5.3).
// Task 12b (§3.7 StockAdded "the fold", §3.5.3 triggers, test 87): a reservation that flips the line's from_stock
// from false to true (one written after a StockAdded) switches it to its stock cook time (cook_ms = stock_cook_ms;
// a batch line's program follows by currentProgram, BF-1) and re-plans: BF-7, only this line is re-placed, within
// its own slack (flipPlacement). Proposed (implementer, overnight): a flipped line that is not hidden at the fold
// (never a StockAdded candidate; only a writer bug gets here) takes the stock cook and keeps its fire and booking.
// Task 18e review (AD-8, AD-29 Q5; §3.7: COOKING lines are never candidates): a line past `added` is a writer bug, here a
// refused batch's reservation (StockReserved has no order_id) naming the other order's line: InvalidEvent, no write.
// At `added` the fold can't tell such a reservation from a legal one: To 02 closes that (02 refuses a reused id).
function foldStockReserved(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const p = event.payload as unknown as StockLine;
  const { line, i } = drawOf(state, p);
  if (line === undefined) return state;
  if (line.stage !== 'added') throw new InvalidEvent('stock_reserved_past_added', line.order_item_id, line.station_id);
  const draw = line.draws[i]!;
  const take = Math.min(p.quantity, Math.max(0, draw.quantity - draw.reserved));
  const prev = stockOf(state, p.stock_item_id);
  const draws = line.draws.map((d, j) => (j === i ? { ...d, reserved: d.reserved + take } : d));
  let next = withEntry(state, p.stock_item_id, { ...prev, reserved: prev.reserved + take });
  next = patchLine(next, line.order_item_id, { draws, reserved_seq: take > 0 ? event.seq : line.reserved_seq }, o);
  if (!line.from_stock && take > 0) {
    next = patchLine(next, line.order_item_id, { from_stock: true, cook_ms: line.stock_cook_ms ?? line.cook_ms }, o);
    o.scope.whole = true; // the flip's re-placement (a batch line's load re-forms)
    next = replaceFlipped(next, line, event, o);
  }
  if (take === p.quantity) return next;
  return stockBreach(next, event, strict, p.stock_item_id, prev, 'StockReserved past the draw', {
    order_item_id: p.order_item_id,
    quantity: p.quantity,
    draw_quantity: draw.quantity,
    draw_reserved: draw.reserved,
  });
}

// BF-7: the flipped line's re-placement (replan.ts flipPlacement), stored like any re-plan: a slot move by applyMoves
// (exactly the old `booked` removed, AD-7 / AD-6), a batch station's loads by storeLoads.
// Hidden is judged at recorded_at, the only time the fold has; stockEffects chose the line at the draft's occurred_at
// (proposed (implementer, overnight): a line frozen in that ms append gap keeps its fire and booking, see isCandidate).
function replaceFlipped(state: EngineState, before: EngineLine, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const id = before.order_item_id;
  if (state.stations[before.station_id] === undefined || !isHiddenUnfired(state, before, event.recorded_at)) return state;
  const fp = flipPlacement(state, id, before.cook_ms, event.recorded_at, strict);
  const patched = patchLine(state, id, { deadline_ms: fp.deadline_ms }, o);
  return fp.kind === 'slot' ? applyMoves(patched, new Map([[id, fp.move]]), event.event_id, strict) : storeLoads(patched, before.station_id, fp.loads, event.event_id, strict);
}

// The deadline of a line that goes back to its full cook (a whole release): its slot end is kept (AD-12), so
// d' = d + cook_occ(cook) − cook_occ(full_cook) at the station's effective capacity. Proposed (implementer,
// overnight): the release fold keeps deadline_ms consistent with cook_ms (as the flip does) so the trigger's re-plan
// (StockSet, BusinessDayClosed, §3.5.3) places the line at full cook by the same T; the fold itself moves nothing.
// Capacity as the flip's (placementCap), so a flip then a whole release returns the same deadline_ms.
function freshDeadline(state: EngineState, line: EngineLine): number {
  const station = state.stations[line.station_id];
  if (station === undefined || !(effectiveCapacity(station) >= 1) || line.cook_ms === line.full_cook_ms) return line.deadline_ms;
  const cap = placementCap(state, line);
  return line.deadline_ms + occupancy(line.units, cap, line.cook_ms).cook_ms - occupancy(line.units, cap, line.full_cook_ms).cook_ms;
}

// §3.7 StockReleased (bookkeeping only, never a re-plan): the entry's reserved −= quantity and the draw's reserved
// −= quantity, each clamped at 0 (a breach). When no draw of the line holds any unit any more, the line goes fresh:
// from_stock false, cook_ms = full_cook_ms, reserved_seq null; a batch line's program follows (currentProgram, BF-1:
// program_id is the ItemAdded copy). BF-12: units and draws[].quantity are the cause's (partialVoid), never changed
// here. A line not in the state still lowers the entry. AD-20 (task 14b): the abandon release (§3.6.1 4a) and the
// close release of an exited order find their line, because the removal step keeps an order while a line holds a
// reservation; the order leaves at the next listed fold after the last release.
function foldStockReleased(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const p = event.payload as unknown as StockLine;
  const { line, i } = drawOf(state, p);
  const prev = stockOf(state, p.stock_item_id);
  let short = prev.reserved < p.quantity;
  let next = withEntry(state, p.stock_item_id, { ...prev, reserved: Math.max(0, prev.reserved - p.quantity) });
  if (line !== undefined) {
    short = short || line.draws[i]!.reserved < p.quantity;
    const draws = line.draws.map((d, j) => (j === i ? { ...d, reserved: Math.max(0, d.reserved - p.quantity) } : d));
    const fresh = draws.every((d) => d.reserved === 0);
    next = patchLine(next, line.order_item_id, fresh ? { draws, from_stock: false, cook_ms: line.full_cook_ms, reserved_seq: null, deadline_ms: freshDeadline(state, line) } : { draws }, o);
  }
  if (!short) return next;
  const reason = (event.payload as { reason?: unknown }).reason;
  return stockBreach(next, event, strict, p.stock_item_id, prev, 'StockReleased below 0', {
    order_item_id: p.order_item_id,
    quantity: p.quantity,
    reason: typeof reason === 'string' ? reason : null,
  });
}

// §3.7 consume (P-5, A-18): on_hand = max(0, on_hand − quantity), reserved = max(0, reserved − quantity), the draw's
// reserved = 0, reserved_seq null when no draw holds any; from_stock stays true (the plate was taken from the pot).
// A clamp (or a draw holding less than quantity) is a breach: after a recount below reserved the pot was already
// known to be short, so the Start commits (non-strict). A line not in the state still moves the entry (as a release).
function foldStockConsumed(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  const p = event.payload as unknown as StockLine;
  const { line, i } = drawOf(state, p);
  const prev = stockOf(state, p.stock_item_id);
  let short = prev.on_hand < p.quantity || prev.reserved < p.quantity;
  let next = withEntry(state, p.stock_item_id, {
    ...prev,
    on_hand: Math.max(0, prev.on_hand - p.quantity),
    reserved: Math.max(0, prev.reserved - p.quantity),
  });
  if (line !== undefined) {
    short = short || line.draws[i]!.reserved < p.quantity;
    const draws = line.draws.map((d, j) => (j === i ? { ...d, reserved: 0 } : d));
    next = patchLine(next, line.order_item_id, draws.every((d) => d.reserved === 0) ? { draws, reserved_seq: null } : { draws }, o);
  }
  if (!short) return next;
  return stockBreach(next, event, strict, p.stock_item_id, prev, 'StockConsumed below 0', { order_item_id: p.order_item_id, quantity: p.quantity });
}

// §3.7 (v0.6.2, G4-3 #3): the units of `stock_item_id` reserved for frozen or fired lines at t — a line on the
// chef's Next list (unfired, fire_ms ≤ t + freeze_ms; a batch member by its load's fire) or fired and not started.
// O(lines); read only when a count falls below reserved.
function heldByFrozenOrFired(state: EngineState, stock_item_id: string, t: number): number {
  let held = 0;
  for (const id in state.lines) {
    const l = state.lines[id]!;
    if (l.reserved_seq === null || l.stage !== 'added') continue;
    const frozen = l.fired_at !== null || (l.fire_ms !== null && l.fire_ms <= t + stationPolicy(state, l.station_id).freeze_ms);
    if (!frozen) continue;
    for (const d of l.draws) if (d.stock_item_id === stock_item_id) held += d.reserved;
  }
  return held;
}

// 01a S14 StockSet: on_hand = count, unit = the event's, set_at = recorded_at, reserved unchanged. §3.7: a count
// below reserved is allowed only by the units reserved for frozen or fired lines (their releases never come; the
// hidden lines' releases precede the StockSet, stockEffects, task 12b). Any other excess folds as counted and is a
// breach. The re-plan of a recount runs after this fold (replanStock, §3.5.3).
function foldStockSet(state: EngineState, event: PosEvent, strict: boolean): EngineState {
  const p = event.payload as unknown as StockSet;
  const prev = stockOf(state, p.stock_item_id);
  const next = withEntry(state, p.stock_item_id, { on_hand: p.on_hand, reserved: prev.reserved, set_at: event.recorded_at, unit: p.unit });
  if (p.on_hand >= prev.reserved) return next;
  const held = heldByFrozenOrFired(state, p.stock_item_id, event.recorded_at);
  if (prev.reserved - held <= p.on_hand) return next;
  return stockBreach(next, event, strict, p.stock_item_id, prev, 'StockSet below reserved not held by frozen or fired lines', { count: p.on_hand, held });
}

// §3.5.3 triggers (task 12b): the re-plan of a recount or a close, at its own event, after its releases (§4.2): pass 1
// on the given stations at recorded_at with no new line (no pivot, nothing pruned), stored as any re-plan (applyPass1).
// The released lines go back to their full cook (and a batch line to its fresh program, BF-1) here; FIFO stations
// re-place nothing (AD-14).
function replanStations(state: EngineState, station_ids: readonly string[], event: PosEvent, o: SequenceOptions, held = new Set<string>()): EngineState {
  if (station_ids.length === 0) return state;
  const p1 = pass1P(state, station_ids, [], event.recorded_at, { prune: false, strict: o.strict, held });
  return applyPass1(state, p1, event.event_id, o.strict);
}

// §3.5.3: "a recount re-plans at its own StockSet (every station with an unfired line drawing on that stock item)".
// Proposed (implementer, overnight): every StockSet is a count, so every StockSet re-plans those stations (the fold
// cannot tell whether releases preceded it); with nothing released pass 1 only re-places hidden lines as any re-plan.
function replanStock(state: EngineState, event: PosEvent, o: SequenceOptions): EngineState {
  const sid = (event.payload as unknown as StockSet).stock_item_id;
  const ids = Object.keys(state.stations).filter((st) =>
    state.stations[st]!.unfired.some((id) => state.lines[id]?.draws.some((d) => d.stock_item_id === sid) === true),
  );
  return replanStations(state, ids, event, o);
}

// 01a S14 / S45 StockAdded: on_hand += quantity, set_at and unit unchanged. BF-13 / A-20: a unit other than the
// entry's leaves the entry unchanged and is a breach (was a throw). The waiting-line reserve is drafted by
// stockEffects (its StockReserved events follow; their folds flip and re-place, task 12b).
function foldStockAdded(state: EngineState, event: PosEvent, strict: boolean): EngineState {
  const p = event.payload as unknown as StockAdded;
  const prev = stockOf(state, p.stock_item_id);
  if (prev.unit !== p.unit) {
    return stockBreach(state, event, strict, p.stock_item_id, prev, 'StockAdded unit mismatch', { quantity: p.quantity, unit: p.unit, entry_unit: prev.unit });
  }
  return withEntry(state, p.stock_item_id, { ...prev, on_hand: prev.on_hand + p.quantity });
}

// 03a v1.2 Q-5 (§3.7) StockTransferredOut: a negative StockAdded — on_hand −= quantity, clamped at 0 with a breach
// (AD-6: strict throws, non-strict one 'stock_breach'); reserved, set_at and unit unchanged; no reservation and no
// re-plan (stockEffects drafts nothing). Review Focus 5, proposed (implementer): a stock item with no entry reads as
// { 0, 0, null, 'piece' } (stockOf), so its transfer is a breach that writes no entry (no phantom unit or set_at).
function foldStockTransferredOut(state: EngineState, event: PosEvent, strict: boolean): EngineState {
  const p = event.payload as unknown as StockTransferredOutPayload;
  const prev = stockOf(state, p.stock_item_id);
  const next = state.stock[p.stock_item_id] === undefined ? state : withEntry(state, p.stock_item_id, { ...prev, on_hand: Math.max(0, prev.on_hand - p.quantity) });
  if (prev.on_hand >= p.quantity) return next;
  return stockBreach(next, event, strict, p.stock_item_id, prev, 'StockTransferredOut below 0', { quantity: p.quantity, zone_id: p.zone_id });
}

// §3.8 applyEvent(ItemsReleased) (D11, D12; task 15b): "released lines leave their group; expedite lines become
// immediate (mark 'expedite', weight = follow_up weight, D12); unticked lines stay sync with each other at their old
// T; re-plan." §3.3 absent ids: an absent order (or one out of the engine, AD-20 kept) is a no-op returning state; an
// absent id is skipped; a listed line of another order is a writer bug (AD-8: line_not_in_order). The fold refreshes
// the order's clock (§3.3 last_line_fold_at).
// Proposed (implementer, overnight) readings, each keeping the stated rules:
//   P1 only open sync lines take part (added, cooking, done): a line already immediate (an earlier split, a starter, a
//      return line, which keeps its mark 'return', §3.8a) or ended is left as it is, so a repeated event changes no
//      line. A line in both lists is released (released is read first).
//   P2 a line that leaves its group becomes immediate in a group of its own (§3.2: "immediate lines are each their own
//      group"; a released line goes now with no hold) with the id order_id:next_group_index (§3.3), in payload order,
//      released first. A released line keeps its stage and placement (a done line holds nothing). A source group left
//      with no line is removed; the rest keeps its id and T, and the order's T and promise do not move.
//   P3 the re-plan (§3.5.3 trigger "ItemsReleased") is the expedite lines' placement as immediates, once per station
//      (plan.ts placeExpedites, review fix 1, ruling option (a)): pass 1 on the stations they may use with each hidden,
//      non-FIFO slot expedite line held at its old booking, then each takes its earliest fit only when that lands
//      earlier than its old booking (AD-7 exact), so an expedite never lands later (D12). Its group's T is its land
//      and its deadline its fire (immediate, AD-12). A frozen, fired, COOKING or done expedite line keeps its
//      placement (D15: a split is neither a boost nor a capacity change), as does a line on a FIFO station (AD-14: no
//      re-plan of placed lines) or a batch load member (the load is the unit of placement, task 13); its group takes
//      the source group's T. With no hidden expedite line nothing is re-placed (released lines hold nothing).
//   P4 AD-12: every source group whose membership changed gets its queued deadlines again at its old T (plan.ts
//      requeueGroup), before the re-plan reads them.
// ⚠️ 03a v1.2.17 L-8: a new group's promise field copied from its source group (absent when the source has none stored).
function promiseOf(src: EngineOrderGroup | undefined): { promise_ms?: number | null } {
  return src === undefined || src.promise_ms === undefined ? {} : { promise_ms: src.promise_ms };
}

function foldItemsReleased(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as ItemsReleasedPayload;
  const t = event.recorded_at;
  const oid = p.order_id;
  checkStream(event, oid, p.released[0] ?? p.expedite[0] ?? '');
  const order = state.orders[oid];
  if (order === undefined || !orderInEngine(state, order, t)) return state; // absent, or AD-20 kept
  const seen = new Set<string>();
  const pick = (ids: readonly string[]): EngineLine[] => {
    const out: EngineLine[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const line = lineOf(state, id);
      if (line === undefined) continue;
      if (line.order_id !== oid) throw new InvalidEvent('line_not_in_order', id, line.station_id);
      if (line.serve_mode === 'sync' && isOpen(line)) out.push(line);
    }
    return out;
  };
  const released = pick(p.released);
  const expedite = pick(p.expedite);
  if (released.length + expedite.length === 0) return touchOrder(state, oid, t, o.scope);

  const groups = { ...order.groups };
  const lines = { ...state.lines };
  const sources = new Set<string>();
  const movable: string[] = [];
  let index = order.next_group_index;
  const leave = (line: EngineLine, patch: Partial<EngineLine>, own: boolean): void => {
    const id = line.order_item_id;
    const gid = `${oid}:${index++}`;
    const src = groups[line.group_id];
    if (src !== undefined) {
      groups[line.group_id] = { ...src, line_ids: src.line_ids.filter((x) => x !== id) };
      sources.add(line.group_id);
    }
    lines[id] = { ...line, ...patch, serve_mode: 'immediate', group_id: gid };
    // ⚠️ 03a v1.2.10 §3.5.7 PR-4 "Sticky" (test 169): a released line keeps priority_at; its group copies the source's
    // priority_delay_ms (so its onset is unchanged) and gets priority_land_ms at its first placement.
    const delay = src?.priority_delay_ms ?? null;
    // ⚠️ 03a v1.2.17 L-8: the split-off group keeps its source's promise (absent stays absent: the R6 reading)
    if (own) groups[gid] = { target_land_ms: src?.target_land_ms ?? order.target_land_ms, line_ids: [id], priority_land_ms: null, priority_delay_ms: delay, ...promiseOf(src) };
    else {
      delays.set(id, delay);
      promises.set(id, promiseOf(src));
    }
  };
  const delays = new Map<string, number | null>();
  const promises = new Map<string, { promise_ms?: number | null }>();
  for (const line of released) leave(line, {}, true);
  for (const line of expedite) {
    const move = isHidden(state, line, t) && !isFifo(state, line.station_id);
    if (move) movable.push(line.order_item_id);
    leave(line, { mark: 'expedite', expedited: true }, !move);
  }
  for (const gid of sources) if (groups[gid]!.line_ids.length === 0) delete groups[gid];
  let next: EngineState = { ...state, lines, orders: { ...state.orders, [oid]: { ...order, groups, next_group_index: index } } };
  // P4 / AD-12.
  for (const gid of [...sources].sort()) next = requeueGroup(next, oid, gid, t, o);
  // P3: the one re-plan, the expedite lines held at their old bookings first.
  if (movable.length > 0) {
    next = placeExpedites(next, movable, t, event.event_id, o);
    const ord = next.orders[oid]!;
    const g = { ...ord.groups };
    for (const id of movable) {
      const l = next.lines[id]!;
      const land = l.booked!.end + l.carry_ms;
      // PR-4 (m-3): the expedite placement is the first placement of a priority line's new group (its earliest fit).
      g[l.group_id] = { target_land_ms: land, line_ids: [id], priority_land_ms: l.priority_at === null ? null : land, priority_delay_ms: delays.get(id) ?? null, ...(promises.get(id) ?? {}) };
    }
    next = { ...next, orders: { ...next.orders, [oid]: { ...ord, groups: g } } };
  }
  return touchOrder(next, oid, t, o.scope);
}

function foldItemMovedToStock(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as { order_item_id: string };
  const line = stageLine(state, event, p.order_item_id);
  if (line === undefined || !isOpen(line)) return state;
  return touchOrder(state, line.order_id, event.recorded_at, o.scope);
}

// §3.3 removal: the given orders and their lines leave the state; each line first leaves its station (exactly
// `booked`, and `unfired`; AD-7, AD-6 via unbook), so a removed order occupies nothing.
function removeOrders(state: EngineState, ids: readonly string[], event: PosEvent, o: FoldOptions): EngineState {
  if (ids.length === 0) return state;
  let next = state;
  for (const id of ids) {
    for (const lid of next.orders[id]!.line_ids) {
      const line = next.lines[lid];
      if (line !== undefined) next = unbook(next, line, event, o);
    }
  }
  const orders = o.scope.deletableOrders(next);
  const lines = o.scope.deletableLines(next);
  for (const id of ids) {
    for (const lid of orders[id]!.line_ids) {
      delete lines[lid];
      o.scope.lineIds.add(lid);
    }
    delete orders[id];
    o.scope.orderIds.add(id);
  }
  return { ...next, orders, lines };
}

function invalidEventDiagnostic(event: PosEvent, e: InvalidEvent): Diagnostic {
  const p = event.payload as { order_id?: unknown };
  return {
    kind: 'invalid_event',
    event_id: event.event_id,
    ...(e.station_id === undefined ? {} : { station_id: e.station_id }),
    detail: {
      event_type: event.event_type,
      order_id: typeof p.order_id === 'string' ? p.order_id : null,
      order_item_id: e.order_item_id,
      reason: e.reason,
    },
  };
}

// AD-6: strict (the default, used by tests) throws on a profile underflow or a stock invariant breach;
// non-strict (the hub, live and replay) clamps at 0 and appends a Diagnostic instead.
// prune (default true): the D25 prune of the §3.5.3 re-plan; false only for the unpruned comparison of test 23
// and the §10.6 simulator (`runDay(day, { prune })`).
export type ApplyOptions = { strict?: boolean; prune?: boolean };

// AD-6: copy-on-write append for non-strict folds (a removeInterval underflow callback becomes a
// 'profile_underflow' with station_id / event_id; task 12's stock folds add 'stock_breach').
export function addDiagnostic(state: EngineState, d: Diagnostic): EngineState {
  return { ...state, diagnostics: [...state.diagnostics, d] };
}

const HANDLED: ReadonlySet<string> = new Set([
  ...ENGINE_REPLAY_EVENTS.order,
  ...ENGINE_REPLAY_EVENTS.station,
  ...ENGINE_REPLAY_EVENTS.stock,
  ...ENGINE_REPLAY_EVENTS.hub,
]);

// §3.12, §3.3 (task 20 review): replay reads AlertClosed from the order stream only (a slip alert's subject is an order),
// so live folds it only there too: an AlertClosed on another stream returns `state` itself and runs no removal step, and
// live and replay remove at the same events.
function handles(event: PosEvent): boolean {
  if (!HANDLED.has(event.event_type)) return false;
  return event.event_type !== 'AlertClosed' || event.stream_type === 'order';
}

// Pure fold (03a §6.1a, AD-6 opts). Handles exactly the ENGINE_REPLAY_EVENTS types; any other type returns
// `state` itself (S15) and removes nothing. Copies only the touched entry. §3.3 removal step: before every handled
// fold, at its recorded_at, the orders out of the engine by the predicate leave the state (OrderLinesAdded skips its
// own order, which it re-opens); with nothing to remove the state is not copied, so an absent-id no-op still returns
// `state` itself. AD-6 / AD-8(c): a writer bug an order fold finds (InvalidEvent) throws when strict. Non-strict, a
// listed bad line is dropped and still decrements awaiting (foldItemAdded), and an unlisted one changes nothing
// but the removal step (caught here); either way one 'invalid_event' diagnostic is appended (03a v1.2 E-4: a headerless
// OrderLinesAdded on an order the engine does not hold too). Other throws (a plain Error) throw in both modes.
export function applyEvent(state: EngineState, event: PosEvent, opts?: ApplyOptions): EngineState {
  if (!handles(event)) return state;
  const { next, named } = foldNamed(state, event, opts);
  // §3.8 (task 15): the slip state and slip_due of the table keys this fold touched (the removal step included).
  return upkeepSlips(state, next, event.recorded_at, named);
}

// AD-28 (developer ruling): a batch of events on one private copy of `lines` and `orders`. Same result as
// events.reduce((s, e) => applyEvent(s, e, opts), state), thrown errors included (a throw drops the copy, and the input was
// never written); an empty list, or one that changes nothing, returns `state` itself. The copy is made at the first write
// and writes go in place from then on; BatchMaps dies with the call, so the map it returns is never written again. A fold
// still copies when it deletes a key (a removal step, FoldMap) and a re-plan still makes its own copies.
export function applyEvents(state: EngineState, events: readonly PosEvent[], opts?: ApplyOptions): EngineState {
  const own = new BatchMaps();
  let s = state;
  for (const event of events) {
    if (!handles(event)) continue;
    const { next, named } = foldNamed(s, event, opts, own);
    s = upkeepSlips(s, next, event.recorded_at, named, own.flight);
    own.adopt(state, s);
  }
  return s;
}

// The removal step and the fold of a handled event, with what they name for the upkeep (§7.1). `batch`: fold into
// applyEvents' private maps. Not in the package index.
export function foldNamed(state: EngineState, event: PosEvent, opts?: ApplyOptions, batch?: BatchMaps): { next: EngineState; named: FoldScope } {
  const strict = opts?.strict ?? true;
  const skip = event.event_type === 'OrderLinesAdded' ? (event.payload as { order_id?: string }).order_id : undefined;
  const named = new FoldScope(batch);
  const o: FoldOptions = { strict, prune: opts?.prune ?? true, scope: named };
  const base = removeOrders(state, exitedOrderIds(state, event.recorded_at, skip), event, o);
  named.seal();
  let next: EngineState;
  try {
    next = fold(base, event, o);
  } catch (e) {
    if (strict || !(e instanceof InvalidEvent)) throw e;
    // AD-6: non-strict never stops on a writer bug: the event changes nothing but the diagnostics.
    named.rollback();
    next = addDiagnostic(base, invalidEventDiagnostic(event, e));
  }
  return { next, named };
}

// §3.8 Slip state: SlipWarned sets slips[key] (the tick writes it from raiseMany's alert_id); never a §3.3 clock fold.
// Resolution, resolved_at and slip_due follow in upkeepSlips.
function foldSlipWarned(state: EngineState, event: PosEvent): EngineState {
  const p = event.payload as unknown as SlipWarnedPayload;
  const rec = { order_ids: [...p.order_ids], last_estimate: p.estimated_land_ms, alert_id: p.alert_id, resolved_at: null };
  return { ...state, slips: { ...state.slips, [p.table_key]: rec } };
}

// §3.8: an AlertClosed whose alert_id is some slips[key].alert_id sets it to null — and drops the record when the key
// was already resolved (the close `done` of fires_alerts); any other AlertClosed returns state itself.
function foldAlertClosed(state: EngineState, event: PosEvent): EngineState {
  const alert_id = (event.payload as { alert_id?: unknown }).alert_id;
  for (const key in state.slips) {
    const slip = state.slips[key]!;
    if (slip.alert_id !== alert_id) continue;
    const slips = { ...state.slips };
    if (slip.resolved_at !== null) delete slips[key];
    else slips[key] = { ...slip, alert_id: null };
    return { ...state, slips };
  }
  return state;
}

// ⚠️ 03a v1.2.10 §3.5.7 PR-4 (STAB-7; review B-2, B-3, m-4; re-review R-4, m-3): sets priority_at = recorded_at on each
// listed line of the group still at `added` (a line already priority keeps its instant: sticky, never raised twice;
// others are skipped; an absent order, group or id is the AD-8 no-op), sets priority_delay_ms = delay(g, recorded_at) =
// E_w(g, recorded_at) − T(g) from the state before the placement (kept when already set; the payload's delay_ms and at_ms
// are never read), drops priority_due[g] (the upkeep finds condition 1 failing), then re-plans the stations of g's hidden
// priority lines: pass 1 with its priority step (plan.ts priorityPlan) places the priority groups first and stores g's
// priority_land_ms. Frozen, fired and COOKING lines are fixed input (B-3). A group with no hidden priority line moves
// nothing and keeps priority_land_ms null (m-3). Proposed (implementer) reading: with no waiting line left the delay is
// measured on the group's live F (its estimate), never below 0.
// The scope: LinePrioritized is in REPLANS (whole), so the upkeep compares the whole maps.
// ⚠️ 03a v1.2.11 §3.3 "D7 Pass archive fold" (run 3 reconcile (a); 03b v1.0.16 §6.22): each recorded move sets the
// named line's point_id, carry_ms and alternates to the recorded destination facts and keeps the source point; stage,
// fire and bookings are not touched and nothing is re-planned. The facts come from the event only (never from config),
// so live, snapshot-tail replay and full rebuild agree. A move naming a line the engine does not hold for this order is
// skipped.
// The PassPointLinesMoved v1 payload as @pos/events validates it (03b §6.22).
interface PassPointLinesMovedPayload {
  order_id: string;
  moves: Array<{ order_item_id: string; from_point_id: string; from_point_name: string; to_point_id: string; carry_ms: number; alternates: Array<{ station_id: string; carry_ms: number; home: boolean }> }>;
}

function foldPassPointLinesMoved(state: EngineState, event: PosEvent): EngineState {
  const p = event.payload as unknown as PassPointLinesMovedPayload;
  checkStream(event, p.order_id, p.moves[0]?.order_item_id ?? '');
  let lines: EngineState['lines'] | null = null;
  for (const m of p.moves) {
    const line = (lines ?? state.lines)[m.order_item_id];
    if (line === undefined || line.order_id !== p.order_id) continue;
    lines ??= { ...state.lines };
    lines[m.order_item_id] = {
      ...line,
      point_id: m.to_point_id,
      carry_ms: m.carry_ms,
      alternates: m.alternates.map((a) => ({ ...a })),
      from_point_id: m.from_point_id,
      from_point_name: m.from_point_name,
    };
  }
  return lines === null ? state : { ...state, lines };
}

// 21 §4 "Engine": lines go from one order to a NEW order and keep their id. Carried as they are: stage, place in the
// profile, load, reservation, times, marks, and of the order boosted, follow_up and the promise; the order's placed_at is
// first_placed_at_ms, so a dish 20 minutes old does not fall behind newer ones. Only the order, the group id, the Pass
// point and, with `station`, the way to it change. Nothing is planned again but the lines of `replan` (R-12: not
// started; the target has its own time, or cooks them elsewhere): they leave the profile, lose their fire (a line on the
// screen and not started goes back behind it) and are placed as new lines, a sync group's never before its T.
// A source the engine does not hold, or no listed line in it (zone lines, deals, a divided line): a no-op. Writer bugs
// (AD-8, InvalidEvent): the new order exists; the source still awaits lines; a line of another order, in no group or in
// two; a group whose lines come from another one than from_group_id; a divided engine line; a started line in `replan`;
// another station without `replan`; a return without its served line, or the other way round; a hold that begins here.
// The source keeps its T, its promise and its other lines' deadlines; a group left with no line goes, with its
// priority_due. The source's slip resolves by R4; the new key slips afresh.
function moveLines(state: EngineState, p: OrderLinesMovedPayload, event: PosEvent, o: FoldOptions): EngineState {
  const t = event.recorded_at;
  const from = state.orders[p.from_order_id];
  if (from === undefined || !orderInEngine(state, from, t)) return state;
  const first = p.lines[0]!.order_item_id;
  if (state.orders[p.order_id] !== undefined) throw new InvalidEvent('order_exists', first);
  if (from.awaiting > 0) throw new InvalidEvent('order_awaiting', first);
  const moving = new Map<string, EngineLine>();
  for (const m of p.lines) {
    const line = lineOf(state, m.order_item_id);
    if (line === undefined) continue;
    if (line.order_id !== p.from_order_id) throw new InvalidEvent('line_not_in_order', m.order_item_id, line.station_id);
    if (m.new_order_item_id !== undefined) throw new InvalidEvent('engine_line_divided', m.order_item_id, line.station_id);
    moving.set(m.order_item_id, line);
  }
  if (moving.size === 0) return state;
  if (p.order.held && from.held !== true) throw new InvalidEvent('hold_begins_at_move', first);
  for (const id of from.line_ids) {
    const ret = state.lines[id]?.return_of ?? null;
    if (ret !== null && moving.has(id) !== moving.has(ret.order_item_id)) throw new InvalidEvent('return_chain_split', id);
  }

  // A round on hold that the move sends (R-18) is planned for the first time: its lines count as R-12's.
  const replan = new Set(p.replan.filter((id) => moving.has(id)));
  if (from.held === true && !p.order.held) for (const [id, l] of moving) if (l.stage === 'added' && l.fire_ms === null) replan.add(id);
  const groupOf = new Map<string, string>();
  const groups: EngineOrder['groups'] = {};
  p.groups.forEach((g, i) => {
    if (g.group_id !== `${p.order_id}:${i}`) throw new InvalidEvent('group_id_invalid', g.order_item_ids[0]!);
    const ids = g.order_item_ids.filter((id) => moving.has(id));
    if (ids.length === 0) return;
    for (const id of ids) {
      if (groupOf.has(id)) throw new InvalidEvent('line_in_two_groups', id);
      if (moving.get(id)!.group_id !== g.from_group_id) throw new InvalidEvent('group_source_invalid', id);
      groupOf.set(id, g.group_id);
    }
    // §3.5.7 PR-4 "Sticky" goes with the lines; a group planned whole starts without one.
    const src = from.groups[g.from_group_id];
    const fresh = ids.every((id) => replan.has(id));
    groups[g.group_id] = {
      target_land_ms: g.target_land_ms,
      line_ids: ids,
      priority_land_ms: fresh ? null : (src?.priority_land_ms ?? null),
      priority_delay_ms: fresh ? null : (src?.priority_delay_ms ?? null),
      promise_ms: g.promise_ms,
    };
  });

  let next = state;
  for (const m of p.lines) {
    const before = moving.get(m.order_item_id);
    if (before === undefined) continue;
    const id = m.order_item_id;
    const group_id = groupOf.get(id);
    if (group_id === undefined) throw new InvalidEvent('line_in_no_group', id, before.station_id);
    const again = replan.has(id);
    if (again && before.stage !== 'added') throw new InvalidEvent('replan_line_started', id, before.station_id);
    if (!again && m.station !== undefined && m.station.station_id !== before.station_id) throw new InvalidEvent('station_without_replan', id, before.station_id);
    if (again) next = unbook(next, before, event, o);
    const place: Partial<EngineLine> =
      m.station === undefined
        ? {}
        : {
            carry_ms: m.station.carry_ms,
            alternates: m.station.alternates.map((a) => ({ ...a })),
            ...(m.station.station_id === before.station_id ? {} : { station_id: m.station.station_id, routed_station_id: m.station.station_id }),
          };
    const unplaced: Partial<EngineLine> = again
      ? {
          fire_ms: null,
          booked: null,
          load_id: null,
          fired_at: null,
          rounds: null,
          capped: false,
          priority_at: null,
          deadline_ms: groups[group_id]!.target_land_ms,
          mark: before.mark === 'pulled' || before.mark === 'paid' ? null : before.mark, // they said why it fired
        }
      : {};
    next = patchLine(next, id, { order_id: p.order_id, group_id, point_id: m.point_id, ...place, ...unplaced }, o);
  }

  const left = { ...from.groups };
  let priority_due = next.priority_due;
  for (const gid of new Set([...moving.values()].map((l) => l.group_id))) {
    const g = left[gid];
    if (g === undefined) continue;
    const rest = g.line_ids.filter((id) => !moving.has(id));
    if (rest.length > 0) {
      left[gid] = { ...g, line_ids: rest };
      continue;
    }
    delete left[gid];
    if (priority_due[gid] !== undefined) {
      priority_due = { ...priority_due };
      delete priority_due[gid];
    }
  }
  // One promise per round (slip.ts orderPromise: the latest group's may cap it), so neither side loses it with a group.
  const promised = orderPromise(from);
  next = setOrder({ ...next, priority_due }, { ...from, line_ids: from.line_ids.filter((id) => !moving.has(id)), groups: keepPromise(left, promised) }, o);

  const own = Object.values(groups);
  const carried = own.some((g) => g.line_ids.some((id) => !replan.has(id)));
  const planned = own.filter((g) => g.line_ids.some((id) => replan.has(id)));
  const promises = [...planned.flatMap((g) => (g.promise_ms == null ? [] : [g.promise_ms])), ...(carried ? [from.promise_ms] : [])];
  const pickup = p.order.pickup_at_ms;
  const own_time = planned.length > 0 && pickup !== null && pickup !== from.pickup_at_ms && pickup > t;
  next = setOrder(
    next,
    {
      order_id: p.order_id,
      order_type: p.order.order_type,
      table_key: p.order.table_key,
      table_id: p.order.table_id ?? null,
      follow_up: from.follow_up,
      pickup_at_ms: pickup === from.pickup_at_ms ? pickup : futurePickup(pickup, t),
      placed_at: p.order.first_placed_at_ms,
      placed_by: p.order.first_placed_by,
      target_land_ms: planned.length === 0 ? from.target_land_ms : Math.max(...own.map((g) => g.target_land_ms)),
      promise_ms: promises.length === 0 ? from.promise_ms : Math.max(...promises),
      boosted: from.boosted && !own_time, // R-12: planned for the target's time, so "cook it now" is over
      line_ids: from.line_ids.filter((id) => moving.has(id)),
      awaiting: 0,
      last_served_at: from.last_served_at,
      last_line_fold_at: t,
      next_group_index: p.groups.length,
      groups: carried ? keepPromise(groups, promised) : groups,
      ...(from.held === undefined && !p.order.held ? {} : { held: p.order.held }),
    },
    o,
  );
  return next;
}

// The groups with their latest promise at `promised` at least (a null one, a round on hold, stays null).
function keepPromise(groups: EngineOrder['groups'], promised: number): EngineOrder['groups'] {
  const given = Object.entries(groups).filter(([, g]) => g.promise_ms != null);
  if (given.length === 0 || given.some(([, g]) => g.promise_ms! >= promised)) return groups;
  return { ...groups, ...Object.fromEntries(given.map(([gid, g]) => [gid, { ...g, promise_ms: promised }])) };
}

function foldOrderLinesMoved(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as OrderLinesMovedPayload;
  checkStream(event, p.order_id, p.lines[0]?.order_item_id ?? '');
  const t = event.recorded_at;
  let next = moveLines(state, p, event, o);
  if (next === state) return state;
  const order = next.orders[p.order_id]!;
  // Not held and with lines that have no place: R-12's, or a held round that is sent by the move (R-18).
  if (order.held !== true && order.line_ids.some((id) => next.lines[id]!.stage === 'added' && next.lines[id]!.fire_ms === null)) {
    o.scope.whole = true;
    next = planNewLines(next, p.order_id, t, event.event_id, o, floorsOf(order));
  }
  return touchOrder(touchOrder(next, p.order_id, t, o.scope), p.from_order_id, t, o.scope);
}

const floorsOf = (order: EngineOrder): Map<string, number> => new Map(Object.entries(order.groups).map(([gid, g]) => [gid, g.target_land_ms]));

// 21 §4, R-12: the groups of a move with the times the fold will give its lines without a place, for the writer's event.
// In the draft a group's target_land_ms is the earliest land allowed (its old T when only the station changes; `now` when
// the target has a time of its own, which the order's pickup_at_ms says). A group that keeps its T keeps its promise; a
// later one is T + padding, for a takeaway never after its pickup when the kitchen makes that (as tokenPromises). Pure:
// nothing is folded. Groups with no such line come back as they are.
export function planMove(state: EngineState, draft: OrderLinesMovedPayload, now: number): OrderLinesMovedPayload['groups'] {
  const event = { stream_id: draft.order_id, event_id: '', recorded_at: now, payload: draft } as unknown as PosEvent;
  const moved = moveLines(state, draft, event, { strict: false, prune: true, scope: new FoldScope() });
  const order = moved.orders[draft.order_id];
  if (moved === state || order === undefined || order.held === true) return draft.groups;
  const plan = planPending(moved, draft.order_id, now, floorsOf(order));
  if (plan === null) return draft.groups;
  const pickup = order.order_type === 'takeaway' ? order.pickup_at_ms : null;
  return draft.groups.map((g) => {
    const mine = plan.filter((x) => x.group_id === g.group_id);
    if (mine.length === 0) return g;
    const T = Math.max(g.target_land_ms, ...mine.map((x) => x.target_land_ms));
    if (T === g.target_land_ms && g.promise_ms !== null) return g;
    const P = Math.max(g.promise_ms ?? Number.NEGATIVE_INFINITY, ...mine.map((x) => x.promise_ms));
    return { ...g, target_land_ms: T, promise_ms: pickup !== null && T <= pickup ? Math.min(P, pickup) : P };
  });
}

function foldLinePrioritized(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as LinePrioritizedPayload;
  const t = event.recorded_at;
  checkStream(event, p.order_id, p.order_item_ids[0] ?? '');
  const order = state.orders[p.order_id];
  const group = order?.groups[p.group_id];
  if (order === undefined || group === undefined || !orderInEngine(state, order, t)) return state;
  const mark = p.order_item_ids.filter((id) => {
    const l = state.lines[id];
    return l !== undefined && l.order_id === p.order_id && l.group_id === p.group_id && l.stage === 'added' && !isPlaceholder(l) && l.priority_at === null;
  });
  if (mark.length === 0 && group.priority_delay_ms !== null) return state;
  const terms = priorityTerms(state, p.order_id, p.group_id, t);
  const est = terms === null ? Number.NEGATIVE_INFINITY : terms.waiting !== Number.NEGATIVE_INFINITY ? terms.waiting : terms.fixed;
  const delay = est === Number.NEGATIVE_INFINITY ? 0 : Math.max(0, est - group.target_land_ms);
  const lines = { ...state.lines };
  for (const id of mark) lines[id] = { ...lines[id]!, priority_at: t };
  const groups = { ...order.groups, [p.group_id]: { ...group, priority_delay_ms: group.priority_delay_ms ?? delay } };
  // priority_due[g] goes in the upkeep after the fold (condition 1 fails: every waiting line is priority now), which also
  // keeps next_alert_due_at its minimum.
  let next: EngineState = { ...state, lines, orders: { ...state.orders, [p.order_id]: { ...order, groups } } };
  const slot = new Set<string>();
  const batch: string[] = [];
  for (const id of group.line_ids) {
    const l = next.lines[id];
    if (l === undefined || l.priority_at === null || !isHiddenUnfired(next, l, t)) continue;
    if (next.stations[l.station_id]?.type === 'batch' && !isFifo(next, l.station_id)) batch.push(id);
    else slot.add(l.station_id);
  }
  // §3.3: a tick-written event; it does not refresh the order's clock (last_line_fold_at), as SlipWarned does not.
  if (batch.length === 0) return slot.size === 0 ? next : replanStations(next, [...slot].sort(), event, o);
  // PR-4 batch (one loop for the group): the provisional priority_land_ms is the latest of the floor (live F, the lands
  // of the group's lines that do not move, the pickup) and each batch line's earliest option land from t; the slot step
  // may raise it; each batch line then takes its option by d_p, the queue is re-placed (BQ-2), and a later batch land
  // raises it and re-places the slot lines (the AD-11 re-loop).
  const P = next.orders[p.order_id]!.groups[p.group_id]!.priority_land_ms ?? provisionalLand(next, p.order_id, p.group_id, batch, t, o.strict);
  next = setLand(next, p.order_id, p.group_id, P);
  if (slot.size > 0) next = replanStations(next, [...slot].sort(), event, o);
  const stations = new Set<string>();
  for (const id of batch) {
    const L = next.lines[id]!;
    const st = next.stations[L.station_id]!;
    const fb = Math.max(t, deadlineFor(next, L, capacityFor(st, id)) - L.max_early_ms);
    const r = placeBatchPriority(next, id, fb, t, o.strict);
    if (r === null) continue;
    next = storeLoads(next, L.station_id, r.loads, event.event_id, o.strict);
    stations.add(L.station_id);
  }
  next = replanStations(next, [...stations].sort(), event, o);
  let land = next.orders[p.order_id]!.groups[p.group_id]!.priority_land_ms!;
  for (const id of batch) {
    const L = next.lines[id]!;
    const b = L.load_id === null ? undefined : next.stations[L.station_id]!.loads[L.load_id];
    if (b !== undefined) land = Math.max(land, b.booked.end + L.carry_ms);
  }
  if (land === next.orders[p.order_id]!.groups[p.group_id]!.priority_land_ms) return next;
  next = setLand(next, p.order_id, p.group_id, land);
  return slot.size === 0 ? next : replanStations(next, [...slot].sort(), event, o);
}

function setLand(state: EngineState, order_id: string, group_id: string, land: number): EngineState {
  const order = state.orders[order_id]!;
  const g = order.groups[group_id]!;
  if (g.priority_land_ms === land) return state;
  return { ...state, orders: { ...state.orders, [order_id]: { ...order, groups: { ...order.groups, [group_id]: { ...g, priority_land_ms: land } } } } };
}

// PR-4 T_p's start for a group with batch priority lines: the live F(g, t), the lands of its open unfired lines that are
// not hidden priority lines (frozen siblings, R-4), the pickup, and each hidden batch priority line's earliest option.
function provisionalLand(state: EngineState, order_id: string, group_id: string, batch: readonly string[], t: number, strict: boolean): number {
  const order = state.orders[order_id]!;
  const g = order.groups[group_id]!;
  // PK-2 (⚠️ 03a v1.2.12, owner 2026-11-28): the pickup floor is p − the group's padding
  const stationsOfGroup = g.line_ids.flatMap((id) => (state.lines[id] === undefined ? [] : [state.lines[id]!.station_id]));
  let P = Math.max(priorityTerms(state, order_id, group_id, t)?.fixed ?? Number.NEGATIVE_INFINITY, pickupGroupLand(state, order.boosted ? null : order.pickup_at_ms, stationsOfGroup, order.order_type) ?? Number.NEGATIVE_INFINITY);
  const own = new Set(batch);
  for (const id of g.line_ids) {
    const l = state.lines[id];
    if (l === undefined || own.has(id) || l.stage !== 'added' || l.fired_at !== null) continue;
    if (l.priority_at !== null && isHiddenUnfired(state, l, t)) continue; // a slot priority line: the slot step's loop places it
    const iv = liveInterval(state, id, t);
    if (iv !== null) P = Math.max(P, iv.end + l.carry_ms);
  }
  for (const id of batch) {
    const r = placeBatchPriority(state, id, t, t, strict);
    if (r !== null) P = Math.max(P, r.land);
  }
  return P;
}

// §7.1: the event types whose fold always re-plans or may rewrite any line (FoldScope.whole); ItemAdded at awaiting 0 and
// a StockReserved flip set it where they re-plan.
const REPLANS: ReadonlySet<ReplayEventType> = new Set<ReplayEventType>([
  'StockSet',
  'BusinessDayOpened',
  'BusinessDayClosed',
  'EngineConfigApplied',
  'ItemRemoved',
  'ItemVoided',
  'OrderBoosted',
  'HeldOrderSent', // ⚠️ 03a v1.2.14 S6b: the held lines are planned
  'ItemsReleased',
  'StationCapacitySet',
  'LinePrioritized', // §3.5.7 PR-4: it moves other orders' hidden lines (test 106)
]);

function fold(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const strict = o.strict;
  // Test 94: exhaustive both ways; a listed type with no case fails `satisfies never`, a case off the lists does not
  // compile. applyEvent's HANDLED gate has already returned state for every other type.
  const replayType = event.event_type as ReplayEventType;
  if (REPLANS.has(replayType)) o.scope.whole = true;
  switch (replayType) {
    case 'StockSet':
      return replanStock(foldStockSet(state, event, strict), event, o);
    case 'StockAdded':
      return foldStockAdded(state, event, strict);
    case 'StockTransferredOut':
      return foldStockTransferredOut(state, event, strict);
    case 'StockReserved':
      return foldStockReserved(state, event, o);
    case 'StockReleased':
      return foldStockReleased(state, event, o);
    case 'StockConsumed':
      return foldStockConsumed(state, event, o);
    // 01a S33: recorded_at is the day's start and end.
    case 'BusinessDayOpened': {
      const p = event.payload as unknown as BusinessDayOpened;
      const cleared = clearNightSettings(state, event, o);
      return {
        ...cleared,
        business_day: {
          business_date: p.business_date,
          opened_at: event.recorded_at,
          closed_at: null,
          stock_units: p.stock_units,
          draws: p.draws,
        },
      };
    }
    case 'BusinessDayClosed': {
      const day = state.business_day;
      if (day === null || day.closed_at !== null) return state;
      // §3.3 (v0.5.1, Q13): every order whose lines are all served / voided / removed / returned exits at the close;
      // an order with any unserved line stays and exits later by the predicate. The close also clears slips (§3.3,
      // §3.8): an order carried over the close that is still late slips afresh by the crossing rule.
      const exited = removeOrders(state, closeExitIds(state), event, o);
      // §3.5.3 (task 12b): the close re-plans every station with an unfired line, once, after its releases.
      const held = new Set(Object.values(exited.lines).filter(l => heldPickup(exited, l) !== null).map(l => l.order_item_id));
      const replanned = replanStations(exited, Object.keys(exited.stations).filter((sid) => exited.stations[sid]!.unfired.length > 0), event, o, held);
      const slips = Object.keys(replanned.slips).length === 0 ? replanned.slips : {};
      return { ...replanned, business_day: { ...day, closed_at: event.recorded_at }, slips };
    }
    case 'EngineConfigApplied':
      return foldEngineConfig(state, event, o);
    case 'OrderPlaced':
      return foldOrderPlaced(state, event, o);
    case 'OrderLinesAdded':
      return foldOrderLinesAdded(state, event, o);
    case 'ItemAdded':
      return foldItemAdded(state, event, o);
    case 'FireDispatched':
      return foldFireDispatched(state, event, o);
    case 'ItemStarted':
      return foldItemStarted(state, event, o);
    case 'ItemDone':
      return foldItemDone(state, event, o);
    case 'ItemDoneUndone':
      return foldItemDoneUndone(state, event, o);
    case 'ItemServed':
      return foldItemServed(state, event, o);
    case 'ItemRemoved':
      return foldItemEnded(state, event, o, 'removed');
    case 'ItemVoided':
      return foldItemEnded(state, event, o, 'voided');
    case 'ItemReturned':
      return foldItemReturned(state, event, o);
    case 'ReservationsShifted':
      return foldReservationsShifted(state, event, o);
    case 'ItemMovedToStock':
      return foldItemMovedToStock(state, event, o);
    case 'OrderBoosted':
      return foldOrderBoosted(state, event, o);
    case 'OrderHeld':
      return foldOrderHeld(state, event, o, true);
    case 'HeldOrderSent':
      return foldOrderHeld(state, event, o, false);
    case 'ItemsReleased':
      return foldItemsReleased(state, event, o);
    // §3.8 slip state (neither refreshes the §3.3 clock).
    case 'SlipWarned':
      return foldSlipWarned(state, event);
    case 'AlertClosed':
      return foldAlertClosed(state, event);
    case 'StationCapacitySet':
      return foldStationCapacity(state, event, o);
    case 'StationPauseSet':
      return foldStationPause(state, event);
    case 'LinePrioritized':
      return foldLinePrioritized(state, event, o);
    case 'PassPointLinesMoved':
      return foldPassPointLinesMoved(state, event);
    case 'OrderLinesMoved':
      return foldOrderLinesMoved(state, event, o);
    case 'LineWeightSet':
      return foldLineWeightSet(state, event, o);
    default:
      replayType satisfies never;
      return state;
  }
}

// ⚠️ 03a v1.2.16 EQ1-8 (D1-9): 02b LineWeightSet clears the line's weight_pending; any other effect is 02b's (a no-op here).
function foldLineWeightSet(state: EngineState, event: PosEvent, o: FoldOptions): EngineState {
  const p = event.payload as unknown as { order_item_id: string };
  const line = state.lines[p.order_item_id];
  if (line === undefined || line.weight_pending !== true) return state;
  const rest: EngineLine = { ...line };
  delete rest.weight_pending;
  return touchOrder(setLine(state, rest, o), line.order_id, event.recorded_at, o.scope);
}

// AD-28: replay folds in chunks of this many events.
export const REPLAY_CHUNK = 500;

export function buildEngineState(events: Iterable<PosEvent>, opts?: ApplyOptions): EngineState {
  let state = initialEngineState();
  let chunk: PosEvent[] = [];
  for (const event of events) {
    chunk.push(event);
    if (chunk.length === REPLAY_CHUNK) {
      state = applyEvents(state, chunk, opts);
      chunk = [];
    }
  }
  return applyEvents(state, chunk, opts);
}
