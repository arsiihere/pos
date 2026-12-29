// ⚠️ 12 v1.4 §3.11 (D3-M16), Q1; test 34: after every commit that changes a delivery key — a `delivery` stream event
// (TripDispatched, DeliveryDelivered, DeliveryCameBack, DeliveryBagChecked, DeliveryAddressSet, …; their `order_id` / `order_ids` are roots)
// or an order-stream event of a delivery order (placed, cooked, Ready, served, cancelled, billed, re-priced) — the staff
// sockets of devices whose 05a profile shows `delivery` get a contentless `delivery_board_changed { bill_keys }` frame
// and refetch Q1. Memory only (engine state, device profiles, the socket list), 0 statements.
import type { EngineState } from '@pos/engine';
import type { PosEvent } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { deviceProfile } from '../auth/device-profile.js';
import type { HubDeps } from '../server.js';
import { wsHubFor } from '../ws/server.js';

const KEY = 'delivery:';

/** The delivery bill keys an appended batch touches. Memory. */
export function boardKeysOf(appended: readonly PosEvent[], state: EngineState): string[] {
  const keys = new Set<string>();
  for (const e of appended) {
    if (e.stream_type === 'delivery') {
      const p = e.payload as { order_id?: unknown; order_ids?: unknown };
      const roots = Array.isArray(p.order_ids) ? p.order_ids : typeof p.order_id === 'string' ? [p.order_id] : [];
      for (const r of roots) if (typeof r === 'string') keys.add(KEY + r);
      continue;
    }
    // ⚠️ 12 v1.6 (QA) R3-05: a blacklist set or lifted changes which came-back COD bags the board may pick (R-2
    // `cod_blacklisted`); the customer's keys are not in memory, so every delivery key in the engine state (0 statements)
    if (e.stream_type === 'customer' && (e.event_type === 'CustomerBlacklisted' || e.event_type === 'CustomerBlacklistLifted')) {
      for (const o of Object.values(state.orders)) if (o?.table_key?.startsWith(KEY) === true) keys.add(o.table_key);
      continue;
    }
    if (e.stream_type !== 'order') continue;
    const placed = e.event_type === 'OrderPlaced' ? (e.payload as { table_key?: unknown }).table_key : undefined;
    const table_key = typeof placed === 'string' ? placed : state.orders[e.stream_id]?.table_key;
    if (typeof table_key === 'string' && table_key.startsWith(KEY)) keys.add(table_key);
  }
  return [...keys].sort();
}

/** ⚠️ 12 v1.6 (QA R3-12 (1)): the frame's keys for a batch, or null when no frame goes. An area paused or opened
 *  again (`DeliveryAreaPauseSet`) touches no key but changes Q1 `paused_areas` — the frame goes with no keys. Memory. */
export function boardFrameKeys(appended: readonly PosEvent[], state: EngineState): string[] | null {
  const keys = boardKeysOf(appended, state);
  if (keys.length > 0) return keys;
  return appended.some((e) => e.stream_type === 'delivery' && e.event_type === 'DeliveryAreaPauseSet') ? [] : null;
}

/** Once per server: the after-commit frame. */
export function registerDeliveryBoardFrames(app: FastifyInstance, deps: Pick<HubDeps, 'writer' | 'state'>): void {
  deps.writer.addAfterCommit((appended) => {
    const bill_keys = boardFrameKeys(appended, deps.state.get() as EngineState);
    if (bill_keys === null) return;
    const ws = wsHubFor(app);
    const sessions = ws
      .connectedSessions()
      .filter((c) => c.kind === 'staff' && deviceProfile(c.deviceId)?.screens.includes('delivery') === true)
      .map((c) => c.sessionId);
    if (sessions.length > 0) ws.sendToSessions(sessions, { type: 'delivery_board_changed', bill_keys });
  });
}
