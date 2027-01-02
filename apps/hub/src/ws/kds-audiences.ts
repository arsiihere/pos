import type { EngineState } from '@pos/engine';
import type { ItemsTakenBackPayload, PosEvent } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { deviceProfile } from '../auth/device-profile.js';
import { devicePoint, pointOfLine } from '../kds/contracts.js';
import { takeoverStations } from '../kds/presence.js';
import type { HubDeps } from '../server.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { registerEventAudience } from './audience.js';
import type { SocketCtx } from './catch-up.js';

// 03b §6.17 (task b22): event audiences, all memory (0 statements).
// - Line events → the station sockets of the line's station; the staff sockets whose devicePoint is the line's point
//   (pointOfLine, §3.1); the staff sockets of the station's point while that station is under takeover (§3.6).
// - Pass events (ReadyToServe, ReadyToServeUndone, Handover, ReadyRetargeted) → the staff sockets of the payload's point;
//   ⚠️ 03b v1.0.16 (R8): + for a takeaway / parking order, the staff sockets of its counter devices (not ReadyRetargeted).
// G-10: audiences are OR-ed (ws/audience.ts), so 03b only adds sockets; 02b / 03a already send ItemRemoved, ItemVoided,
// ItemServed, OrderBoosted, ItemsReleased and StationCapacitySet wider — accepted. The sets above are 03b's minimum,
// not exact: 02b v1.0.11 H1 also sends ItemStarted, ItemDone, ItemDoneUndone, FireDispatched to every staff socket and
// kiosk (03b v1.0.8 §6.17, Q-49).
// Config frames (Q-44, 03b v1.0.8 §6.17): LanesSet → every staff and station socket; StationScreenSet → the station
// sockets of its station; BusinessDayOpened / BusinessDayClosed → also the station sockets, additive to 01a's staff
// audience (owner ruling Q-62 = a; 01a §4.5 / test 73 contradicted on purpose). DeviceRoleSet has no audience (§3.8).
// The line → (station, point) facts come from a memory map refreshed after every commit from the engine state (before
// that commit's publish), so a line the same commit removed from the state (an order that left the engine) still finds
// its station; an entry missing from the state is dropped one commit later (its events have been published by then).

export const KDS_LINE_EVENT_TYPES = [
  'ItemStarted',
  'ItemDone',
  'ItemDoneUndone',
  'ItemRemoved',
  'ItemVoided',
  'ItemServed',
  'ItemsTakenBack', // 24 v0.3 §3
  'OrderBoosted',
  'ItemsReleased',
  'FireDispatched',
  'StationCapacitySet',
  // ⚠️ 03b v1.0.13 §6.17 (STAB-7; 03a v1.2.10 §4.2): the stations of its listed lines and their points' Pass sockets, as
  // OrderBoosted; the KDS / Pass set the "Priority" chip (§3.3, §3.4)
  'LinePrioritized',
] as const;

export const KDS_PASS_EVENT_TYPES = ['ReadyToServe', 'ReadyToServeUndone', 'Handover', 'ReadyRetargeted'] as const;

/**
 * ⚠️ 03b v1.0.16 §6.17 (02b-tk R8; hostile run 1 M-2, m-1, m-11): the Pass events that also reach the counter devices
 * of a takeaway / parking order. ReadyRetargeted is dine-in only, so it never does.
 */
export const KDS_COUNTER_EVENT_TYPES = ['ReadyToServe', 'ReadyToServeUndone', 'Handover'] as const;

/** §6.17: the 05a screen a counter device shows for the order type (takeaway / parking / ⚠️ 12 v1.4 K-1 delivery); null for dine-in. */
const COUNTER_SCREEN: Readonly<Record<string, 'takeaway' | 'parking' | 'delivery'>> = { takeaway: 'takeaway', parking: 'parking', delivery: 'delivery' };

interface LineFacts {
  station_id: string;
  point_id: string | null;
  order_id: string;
}

const isEngineState = (s: unknown): s is EngineState =>
  typeof s === 'object' && s !== null && typeof (s as Partial<EngineState>).stations === 'object' && typeof (s as Partial<EngineState>).lines === 'object';

const stationPointOf = (station_id: string): string | null => branchConfig()?.stations.find((s) => s.station_id === station_id)?.point_id ?? null;

/** Called once per server from lane B6's register(); the audiences are removed on close. */
export function registerKdsAudiences(app: FastifyInstance, deps: Pick<HubDeps, 'db' | 'state' | 'writer'>): void {
  const lines = new Map<string, LineFacts>();
  const gone = new Set<string>();
  // ⚠️ 03b v1.0.16 §6.17 (R8): order_id → order_type, kept like `lines` (an order the engine drops in a commit stays
  // typed for that commit's publish and is dropped one commit later)
  const orderTypes = new Map<string, string>();
  const goneOrders = new Set<string>();
  const refresh = (): void => {
    const state = deps.state.get();
    if (!isEngineState(state)) return;
    for (const id of gone) if (state.lines[id] === undefined) lines.delete(id);
    gone.clear();
    for (const id of lines.keys()) if (state.lines[id] === undefined) gone.add(id);
    for (const id in state.lines) {
      const l = state.lines[id]!;
      lines.set(id, { station_id: l.station_id, point_id: pointOfLine(state, id), order_id: l.order_id });
    }
    for (const id of goneOrders) if (state.orders[id] === undefined) orderTypes.delete(id);
    goneOrders.clear();
    for (const id of orderTypes.keys()) if (state.orders[id] === undefined) goneOrders.add(id);
    for (const id in state.orders) orderTypes.set(id, state.orders[id]!.order_type);
  };
  refresh();
  deps.writer.addAfterCommit(refresh);

  /** The (station, point) pairs an event's lines name; memory. */
  const targetsOf = (event: PosEvent): Array<{ station_id: string; point_id: string | null }> => {
    const p = event.payload as Record<string, unknown>;
    const ids: string[] = [];
    if (typeof p.order_item_id === 'string') ids.push(p.order_item_id);
    for (const key of ['order_item_ids', 'released', 'expedite']) {
      const list = p[key];
      if (Array.isArray(list)) for (const id of list) if (typeof id === 'string') ids.push(id);
    }
    if (event.event_type === 'ItemsTakenBack') ids.push(...(event.payload as ItemsTakenBackPayload).lines.map((l) => l.order_item_id));
    if (event.event_type === 'OrderBoosted' && typeof p.order_id === 'string') {
      for (const [id, f] of lines) if (f.order_id === p.order_id) ids.push(id);
    }
    const out = ids.flatMap((id) => {
      const f = lines.get(id);
      return f === undefined ? [] : [{ station_id: f.station_id, point_id: f.point_id }];
    });
    // FireDispatched / StationCapacitySet name their station on the payload (StationCapacitySet has no line).
    if (typeof p.station_id === 'string' && !out.some((t) => t.station_id === p.station_id)) {
      out.push({ station_id: p.station_id, point_id: event.event_type === 'StationCapacitySet' ? stationPointOf(p.station_id) : null });
    }
    return out;
  };

  const cache = new WeakMap<PosEvent, Array<{ station_id: string; point_id: string | null }>>();
  const lineAudience = (event: PosEvent, socket: SocketCtx): boolean => {
    let targets = cache.get(event);
    if (targets === undefined) cache.set(event, (targets = targetsOf(event)));
    if (targets.length === 0) return false;
    if (socket.kind === 'station') return socket.stationId !== null && targets.some((t) => t.station_id === socket.stationId);
    const point = devicePoint(socket.deviceId);
    if (point === null) return false;
    if (targets.some((t) => t.point_id === point)) return true;
    const takeover = takeoverStations(deps.db);
    return targets.some((t) => takeover.has(t.station_id) && takeover.get(t.station_id) === point);
  };

  const passAudience = (event: PosEvent, socket: SocketCtx): boolean => {
    const point_id = (event.payload as { point_id?: unknown }).point_id;
    return socket.kind === 'staff' && typeof point_id === 'string' && devicePoint(socket.deviceId) === point_id;
  };

  // ⚠️ 03b v1.0.16 §6.17 (R8): a second, additive registration (G-10): a staff socket on a device whose current 05a
  // profile shows the order's counter screen, whatever its hardware or point. Memory, 0 statements; staff sockets only
  // (an alert-mode socket gets none; a station or display socket never qualifies).
  const counterAudience = (event: PosEvent, socket: SocketCtx): boolean => {
    if (socket.kind !== 'staff') return false;
    const order_id = (event.payload as { order_id?: unknown }).order_id;
    if (typeof order_id !== 'string') return false;
    const type = orderTypes.get(order_id);
    const screen = type === undefined ? undefined : COUNTER_SCREEN[type];
    return screen !== undefined && deviceProfile(socket.deviceId)?.screens.includes(screen) === true;
  };

  // ⚠️ 03b v1.0.16 §6.22 (run 3 R3-B-3): PassBagReadyChanged → the Pass sockets of the points the order's lines route
  // to, and (R8 counter invalidation) the order's counter devices. Memory, 0 statements.
  const orderPassAudience = (event: PosEvent, socket: SocketCtx): boolean => {
    if (socket.kind !== 'staff') return false;
    const order_id = (event.payload as { order_id?: unknown }).order_id;
    const point = devicePoint(socket.deviceId);
    if (typeof order_id !== 'string' || point === null) return false;
    for (const f of lines.values()) if (f.order_id === order_id && f.point_id === point) return true;
    return false;
  };

  // ⚠️ 03b v1.0.16 §6.17, §6.22 (run 3 R3-M-1): PassPointLinesMoved → the Pass sockets of every recorded from and to
  // point (both views refresh), by the recorded ids; plus the counter audience below (R8 invalidation). Memory.
  const movedAudience = (event: PosEvent, socket: SocketCtx): boolean => {
    if (socket.kind !== 'staff') return false;
    const point = devicePoint(socket.deviceId);
    if (point === null) return false;
    const moves = (event.payload as { moves?: Array<{ from_point_id?: unknown; to_point_id?: unknown }> }).moves ?? [];
    return moves.some((m) => m.from_point_id === point || m.to_point_id === point);
  };

  const stops = [
    registerEventAudience('PassPointLinesMoved', movedAudience),
    registerEventAudience('PassPointLinesMoved', counterAudience),
    registerEventAudience('PassBagReadyChanged', orderPassAudience),
    registerEventAudience('PassBagReadyChanged', counterAudience),
    ...KDS_LINE_EVENT_TYPES.map((t) => registerEventAudience(t, lineAudience)),
    ...KDS_PASS_EVENT_TYPES.map((t) => registerEventAudience(t, passAudience)),
    ...KDS_COUNTER_EVENT_TYPES.map((t) => registerEventAudience(t, counterAudience)),
    registerEventAudience('LanesSet', (_e, s) => s.kind === 'staff' || s.kind === 'station'),
    registerEventAudience('StationScreenSet', (e, s) => s.kind === 'station' && s.stationId === (e.payload as { station_id?: unknown }).station_id),
    registerEventAudience('BusinessDayOpened', (_e, s) => s.kind === 'station'),
    registerEventAudience('BusinessDayClosed', (_e, s) => s.kind === 'station'),
  ];
  app.addHook('onClose', async () => {
    for (const stop of stops) stop();
  });
}
