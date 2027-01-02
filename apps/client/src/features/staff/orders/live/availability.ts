import { inAvailabilityWindows, isDealOrderable, isItemOrderable, isOrderableByTime, localTimeOfDayMs, type AvailabilityWindow, type IsAvailable } from '@pos/domain';
import type { BranchConfig, ConfigItem } from '@pos/events';
import type { HubClock } from '../../../../app/hub-clock';
import type { ShellConfig } from '../../shell/config';
import type { LiveBus, LiveMessage } from '../../shell/live';
import type { OrderType, StockMirror } from '../contracts';

import type { HubResult } from '../../../../api/hub-admin';
// 02b §8 Ordering screen, §10 #36 (handoff 02b-C01 / 02-B06, CHANGES §2 Q1, Q9): what a menu tile, a linked option
// and a deal tile show, from the branch config, the device stock mirror (26a, Q-22), the manual Off list (catch-up
// `availability` + ItemMadeUnavailable / ItemMadeAvailable frames), the windows on the hub clock (S47) and the
// stations' wait (catch-up `stations_live`, 03a §6.5). One chip per tile, in this order:
//   off          manual Off (01a S30: Off wins over every window)                 → "Not available"
//   not_now      outside its own or its category's windows (S47)                   → "Not now · {window}"
//   unavailable  a required group no option can satisfy (01c §3.4.6, V11 d)        → "Not available"
//   paused       its home station is paused (stations-live `paused`, 03a §6.5; the engine refuses it) → "{station} paused"
//   not_counted  a sold_out item whose stock has no valid count today (S41, Q1)    → "Not counted today"
//   sold_out     a sold_out item with 0 sale units left (O15)                      → "Sold out"
//   left         a sold_out item at `low` (Q1: "N left" only at low)              → "{n} left"
//   now          a ready item, or a stock item with stock_time_ms 0 and stock     → "Now"
//   about        station wait + prep + cook (+ takeaway padding), an estimate     → "about {n} min" (amber when long)
// ⚠️ 02b-tk C3-3 (03a v1.2.10 §4.3 To 02 #9, §6.5; rulings "Audit corrections"): every orderable tile shows the
// estimate, not only past slow_item_threshold_ms (was the `slow` chip, Q9); past the threshold, or at 20 min (frame
// TileStates), it is amber (`long`). The station is the order type's home (an alternate listing the order type in
// home_for_order_types, as the engine routes, 03a §3.5.5 D9); a stock-served item uses its reheat time
// (stock_time_ms); zone stock never serves takeaway, so a zone count is never read here (build-submit `zoneOf`).
// The cart's eta-preview stays the promise.
// `cap` is the stepper's maximum (O15 "Only 2 left"): the sale units left for a sold_out stock-tracked item, else
// null (a cook_fresh item cooks fresh when the stock runs out, 01a S32). Sold out flips on the stock frame itself
// (the mirror notifies, E2-SOLD AC3); the windows are re-checked once a minute on the hub clock.

export type TileState =
  | { kind: 'ok' }
  | { kind: 'off' }
  | { kind: 'not_now'; windows: AvailabilityWindow[] }
  | { kind: 'unavailable' }
  /** 02b-TK A2 item 3 (frame TileStates "Station paused"): the item's home station is paused (03a §6.5, §6.7) */
  | { kind: 'paused'; station_id: string }
  | { kind: 'not_counted' }
  | { kind: 'sold_out' }
  | { kind: 'left'; n: number }
  | { kind: 'now' }
  | { kind: 'about'; minutes: number; long: boolean };

export interface ItemAvailability {
  state: TileState;
  /** false for off, not_now, unavailable, paused, not_counted, sold_out */
  orderable: boolean;
  /** the stepper's maximum; null = no stock cap */
  cap: number | null;
}

export type OptionAvailability = { on: true } | { on: false; reason: 'off' | 'not_now' | 'unavailable' | 'not_counted' | 'sold_out' };

export interface AvailabilityInputs {
  config: BranchConfig;
  stock: StockMirror;
  /** items switched Off by hand */
  off: ReadonlySet<string>;
  nowMs: number;
  utcOffsetMs: number;
  /** engine_settings.slow_item_threshold_ms; null = no slow chip */
  slowThresholdMs: number | null;
  /** the station's wait_ms from stations_live; null when not known */
  stationWaitMs: (station_id: string) => number | null;
  /** 02b-TK A2 item 3: the station is paused (stations-live `paused`); absent = none paused */
  stationPaused?: (station_id: string) => boolean;
  /** 02b-TK A2 item 5a: the station's pressure band (stations-live `band`); absent / null = not known */
  stationBand?: (station_id: string) => StationBand | null;
  /** the order being built (02b-tk C3-3: home station and padding); absent = dine_in */
  orderType?: OrderType;
}

/** 03a §6.5 `band` (engine PressureBand). */
export type StationBand = 'green' | 'amber' | 'red';

const MINUTE_MS = 60_000;
/** frame TileStates: "Long wait ≥ 20 min = amber" */
const LONG_WAIT_MS = 20 * MINUTE_MS;

/** 03a §3.5.5 (D9): the alternate home for the order type, else the item's own station (`routeFromConfig`). */
export function homeStationId(config: BranchConfig, station_id: string, order_type: OrderType): string {
  const routed = config.stations.find((s) => s.station_id === station_id);
  const home = routed?.alternates.find((a) => a.order_types.includes(order_type) && a.home_for_order_types.includes(order_type));
  return home?.station_id ?? station_id;
}

/** 03a §3.5.1 step 5 (`paddingOf`): takeaway only (C3-3); 0 off a waada_guard station; the station's own wins. */
function takeawayPadding(config: BranchConfig, station_id: string): number {
  const station = config.stations.find((s) => s.station_id === station_id);
  if (station !== undefined && station.policy !== 'waada_guard') return 0;
  return station?.promise_padding_ms ?? config.engine_settings.promise_padding_takeaway_ms;
}

/** 02b-tk C3-3: "Now", "about N min", or null (no station wait known yet). `left` = the stock mirror's units. */
function waitEstimate(item: ConfigItem, left: number | null, inp: AvailabilityInputs): TileState | null {
  if (item.is_ready_item) return { kind: 'now' };
  const fromStock = item.stock_time_ms !== null && left !== null && left >= 1;
  if (fromStock && item.stock_time_ms === 0) return { kind: 'now' };
  const order_type = inp.orderType ?? 'dine_in';
  const station_id = homeStationId(inp.config, item.station_id, order_type);
  const wait = inp.stationWaitMs(station_id);
  if (wait === null) return null;
  const cook = fromStock ? item.stock_time_ms! : item.cook_time_ms;
  const padding = order_type === 'takeaway' ? takeawayPadding(inp.config, station_id) : 0;
  const total = wait + item.prep_buffer_ms + cook + padding;
  const long = total >= LONG_WAIT_MS || (inp.slowThresholdMs !== null && total > inp.slowThresholdMs);
  return { kind: 'about', minutes: Math.max(1, Math.ceil(total / MINUTE_MS)), long };
}

function itemOf(inp: AvailabilityInputs, item_id: string): ConfigItem | undefined {
  return inp.config.items.find((i) => i.item_id === item_id);
}

function categoryWindows(inp: AvailabilityInputs, category_id: string): AvailabilityWindow[] | null {
  return inp.config.categories.find((c) => c.category_id === category_id)?.availability_windows ?? null;
}

/** S47: the windows that keep the entity out now (its own first, else its category's); null = orderable by time. */
function blockingWindows(inp: AvailabilityInputs, entity: { availability_windows: AvailabilityWindow[]; category_id: string }): AvailabilityWindow[] | null {
  const cat = categoryWindows(inp, entity.category_id);
  if (isOrderableByTime(entity, cat === null ? null : { availability_windows: cat }, inp.nowMs, inp.utcOffsetMs)) return null;
  const t = localTimeOfDayMs(inp.nowMs, inp.utcOffsetMs);
  return inAvailabilityWindows(entity.availability_windows, t) ? (cat ?? []) : entity.availability_windows;
}

/** 01c §3.4.6: on, inside its windows and (a sold_out item) not short of `quantity` sale units. */
function isAvailableFn(inp: AvailabilityInputs): IsAvailable {
  return (item_id, quantity) => {
    const item = itemOf(inp, item_id);
    if (item === undefined || inp.off.has(item_id) || blockingWindows(inp, item) !== null) return false;
    if (item.out_of_stock_behaviour !== 'sold_out') return true;
    const left = inp.stock.available(item_id);
    return left === null || left >= quantity;
  };
}

function groupsById(config: BranchConfig) {
  return Object.fromEntries(config.modifier_groups.map((g) => [g.modifier_group_id, g]));
}
function itemsById(config: BranchConfig) {
  return Object.fromEntries(config.items.map((i) => [i.item_id, i]));
}

const closed = (state: TileState): ItemAvailability => ({ state, orderable: false, cap: state.kind === 'sold_out' || state.kind === 'not_counted' ? 0 : null });

export function itemAvailability(item_id: string, inp: AvailabilityInputs): ItemAvailability {
  const item = itemOf(inp, item_id);
  if (item === undefined || inp.off.has(item_id)) return closed({ kind: 'off' });
  const windows = blockingWindows(inp, item);
  if (windows !== null) return closed({ kind: 'not_now', windows });
  // its groups: the item itself is checked above (Off, windows) and below (stock); its linked children with their stock
  const others = isAvailableFn(inp);
  const groupsOk: IsAvailable = (id, quantity) => id === item_id || others(id, quantity);
  if (!isItemOrderable(item, groupsById(inp.config), itemsById(inp.config), 'line', 1, groupsOk)) return closed({ kind: 'unavailable' });
  // 02b-TK A2 item 3 (03a §6.7): a paused station takes no new work (eta-preview refuses STATION_PAUSED)
  const home = homeStationId(inp.config, item.station_id, inp.orderType ?? 'dine_in');
  if (inp.stationPaused?.(home) === true) return closed({ kind: 'paused', station_id: home });

  const left = inp.stock.available(item_id);
  const level = inp.stock.level(item_id);
  let cap: number | null = null;
  if (item.out_of_stock_behaviour === 'sold_out' && left !== null) {
    if (level === 'not_counted') return closed({ kind: 'not_counted' });
    if (left === 0) return closed({ kind: 'sold_out' });
    cap = left;
    if (level === 'low') return { state: { kind: 'left', n: left }, orderable: true, cap };
  }

  // C3-3 (Q9 widened): the stock cook time when the stock can serve one now (01c V12).
  return { state: waitEstimate(item, left, inp) ?? { kind: 'ok' }, orderable: true, cap };
}

/** handoff 02-D04: a linked option is off, with its reason, when its item is not orderable now; a plain option is on. */
export function optionAvailability(option: { linked_item_id: string | null }, inp: AvailabilityInputs): OptionAvailability {
  if (option.linked_item_id === null) return { on: true };
  const { state, orderable } = itemAvailability(option.linked_item_id, inp);
  if (orderable) return { on: true };
  const reason = state.kind === 'off' || state.kind === 'not_now' || state.kind === 'not_counted' || state.kind === 'sold_out' ? state.kind : 'unavailable';
  return { on: false, reason };
}

/** A deal tile: outside its (or its category's) windows → not_now; a part with no orderable choice → unavailable. */
export function dealAvailability(deal_id: string, inp: AvailabilityInputs): ItemAvailability {
  const deal = inp.config.deals.find((d) => d.deal_id === deal_id);
  if (deal === undefined) return closed({ kind: 'off' });
  const windows = blockingWindows(inp, deal);
  if (windows !== null) return closed({ kind: 'not_now', windows });
  if (!isDealOrderable(deal, 1, groupsById(inp.config), itemsById(inp.config), isAvailableFn(inp), true)) return closed({ kind: 'unavailable' });
  return { state: { kind: 'ok' }, orderable: true, cap: null };
}

// ------------------------------------------------------------------------------------------- live inputs

export interface Availability {
  /** null until the branch config and the hub clock are known */
  inputs(): AvailabilityInputs | null;
  item(item_id: string): ItemAvailability | null;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface AvailabilityOptions {
  live: LiveBus;
  config: Pick<ShellConfig, 'snapshot' | 'config' | 'subscribe'>;
  stock: StockMirror;
  clock: () => HubClock | null;
  /** injectable for tests; default the global timers */
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
  /**
   * ⚠️ 02b v1.0.19 §8, 03a v1.2.7 §4.3 To 02 #9 (STAB-4): `GET /queries/stations-live`; absent → the catch-up's
   * `stations_live` only (the v1.0.18 behaviour, kept for callers that have no API)
   */
  fetchStationsLive?: () => Promise<HubResult<{ stations: unknown }>>;
  /** 02b-tk C3-3: the order being built; absent = dine_in */
  orderType?: OrderType;
}

/** 03a v1.2.7 §4.3 To 02 #9: the events that change a station's load (staff sockets get them, 02b §6.19, 03a §6.4). */
export const STATION_LOAD_EVENTS: ReadonlySet<string> = new Set([
  'OrderPlaced',
  'ItemAdded',
  'OrderLinesAdded',
  'ItemRemoved',
  'ItemVoided',
  'ItemServed',
  'ItemReturned',
  'ItemsReleased',
  'OrderBoosted',
  'OrderCancelled',
  'OrderLinesMoved', // 21 §4
  'OrderEmptied',
  'FireDispatched',
  'ItemStarted',
  'ItemDone',
  'ItemDoneUndone',
  'StationCapacitySet',
  'StationPauseSet',
  'EngineConfigApplied',
]);
const REFETCH_DEBOUNCE_MS = 100;
const REFETCH_EVERY_MS = 30_000;

function offIds(part: unknown): string[] | null {
  const ids = (part as { unavailable_item_ids?: unknown } | undefined)?.unavailable_item_ids;
  return Array.isArray(ids) && ids.every((id) => typeof id === 'string') ? (ids as string[]) : null;
}

function waits(part: unknown): Map<string, number> | null {
  const stations = (part as { stations?: unknown } | undefined)?.stations;
  if (!Array.isArray(stations)) return null;
  const out = new Map<string, number>();
  for (const s of stations as Array<{ station_id?: unknown; wait_ms?: unknown }>) {
    if (typeof s.station_id === 'string' && typeof s.wait_ms === 'number') out.set(s.station_id, s.wait_ms);
  }
  return out;
}

/** 02b-TK A2 item 5a (03a §6.5): each station's band, or null when the body has no stations. */
function bands(part: unknown): Map<string, StationBand> | null {
  const stations = (part as { stations?: unknown } | undefined)?.stations;
  if (!Array.isArray(stations)) return null;
  const out = new Map<string, StationBand>();
  for (const s of stations as Array<{ station_id?: unknown; band?: unknown }>)
    if (typeof s.station_id === 'string' && (s.band === 'green' || s.band === 'amber' || s.band === 'red')) out.set(s.station_id, s.band);
  return out;
}

/** 02b-TK A2 item 3 (03a §6.5): the paused stations of a stations-live body, or null when it has none. */
function pausedIds(part: unknown): Set<string> | null {
  const stations = (part as { stations?: unknown } | undefined)?.stations;
  if (!Array.isArray(stations)) return null;
  return new Set((stations as Array<{ station_id?: unknown; paused?: unknown }>).flatMap((s) => (typeof s.station_id === 'string' && s.paused === true ? [s.station_id] : [])));
}

export function createAvailability(o: AvailabilityOptions): Availability {
  let off = new Set(offIds(o.live.part('availability')) ?? []);
  let stationWaits = waits(o.live.part('stations_live')) ?? new Map<string, number>();
  let paused = pausedIds(o.live.part('stations_live')) ?? new Set<string>();
  let stationBands = bands(o.live.part('stations_live')) ?? new Map<string, StationBand>();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };

  // STAB-4: one stations-live read 100 ms after the last trigger; a reply older than a later request is dropped and a
  // failed read keeps the last times.
  let asked = 0;
  let pending: ReturnType<typeof globalThis.setTimeout> | null = null;
  let disposed = false;
  const refetch = async () => {
    pending = null;
    if (o.fetchStationsLive === undefined || disposed) return;
    const mine = (asked += 1);
    const answer = await o.fetchStationsLive();
    if (disposed || mine !== asked || !answer.ok) return;
    const w = waits(answer.data);
    if (w === null) return;
    stationWaits = w;
    paused = pausedIds(answer.data) ?? paused;
    stationBands = bands(answer.data) ?? stationBands;
    notify();
  };
  const schedule = () => {
    if (o.fetchStationsLive === undefined || disposed) return;
    if (pending !== null) globalThis.clearTimeout(pending);
    pending = globalThis.setTimeout(() => void refetch(), REFETCH_DEBOUNCE_MS);
  };

  const onMessage = (m: LiveMessage) => {
    if (m.kind === 'reconnect' || m.kind === 'visible' || (m.kind === 'event' && STATION_LOAD_EVENTS.has(m.event.event_type))) schedule();
    if (m.kind === 'catch_up') {
      schedule();
      const ids = offIds(m.state['availability']);
      if (ids !== null) off = new Set(ids);
      const w = waits(m.state['stations_live']);
      if (w !== null) stationWaits = w;
      paused = pausedIds(m.state['stations_live']) ?? paused;
      stationBands = bands(m.state['stations_live']) ?? stationBands;
      notify();
    } else if (m.kind === 'event' && (m.event.event_type === 'ItemMadeUnavailable' || m.event.event_type === 'ItemMadeAvailable')) {
      const id = m.event.payload['item_id'];
      if (typeof id !== 'string') return;
      off = new Set(off);
      if (m.event.event_type === 'ItemMadeUnavailable') off.add(id);
      else off.delete(id);
      notify();
    }
  };
  const stops = [o.live.subscribe(onMessage), o.stock.subscribe(notify), o.config.subscribe(notify)];
  // S47: the windows are read on the hub clock; a tile turns "Not now" (or back) within the minute.
  const every = o.setInterval ?? ((fn: () => void, ms: number) => globalThis.setInterval(fn, ms));
  const stop = o.clearInterval ?? ((h: unknown) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>));
  const tick = every(notify, MINUTE_MS);
  const poll = o.fetchStationsLive === undefined ? null : every(schedule, REFETCH_EVERY_MS);

  const inputs = (): AvailabilityInputs | null => {
    const config = o.config.snapshot();
    const clock = o.clock();
    if (config === null || clock === null) return null;
    return {
      config,
      stock: o.stock,
      off,
      nowMs: clock.nowMs(),
      utcOffsetMs: clock.utcOffsetMs,
      slowThresholdMs: o.config.config()?.slow_item_threshold_ms ?? null,
      stationWaitMs: (id) => stationWaits.get(id) ?? null,
      stationPaused: (id) => paused.has(id),
      stationBand: (id) => stationBands.get(id) ?? null,
      orderType: o.orderType ?? 'dine_in',
    };
  };
  return {
    inputs,
    item(item_id) {
      const inp = inputs();
      return inp === null ? null : itemAvailability(item_id, inp);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      if (pending !== null) globalThis.clearTimeout(pending);
      for (const s of stops) s();
      stop(tick);
      if (poll !== null) stop(poll);
    },
  };
}
