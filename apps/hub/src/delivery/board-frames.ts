// ⚠️ 12 v1.4 §3.11 (D3-M16), Q1; test 34: after every commit that changes a delivery key — a `delivery` stream event
// (TripDispatched, DeliveryDelivered, DeliveryCameBack, DeliveryBagChecked, DeliveryAddressSet, …; their `order_id` / `order_ids` are roots)
// or an order-stream event of a delivery order (placed, cooked, Ready, served, cancelled, billed, re-priced) — the staff
// sockets of devices whose 05a profile shows `delivery` get a contentless `delivery_board_changed { bill_keys }` frame
// and refetch Q1. Memory only (engine state, device profiles, the socket list), 0 statements; ⚠️ 12r QA R-07: 1 for a batch
// with an event of an order that has left the engine (served 30 min ago, came back, then cancelled): its key is read;
// ⚠️ 12r QA R-76: 1 for a door payment's answer and for a payment taken off its bill.
import type Database from 'better-sqlite3';
import type { EngineState } from '@pos/engine';
import type { OrderLinesMovedPayload, PosEvent } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { deviceProfile } from '../auth/device-profile.js';
import type { HubDeps } from '../server.js';
import { wsHubFor } from '../ws/server.js';

const KEY = 'delivery:';

/** what can still change the board's row of an order that has left the engine; a request about it (01d) changes nothing there */
const CHANGES_GONE: ReadonlySet<string> = new Set([
  'OrderCancelled', 'ItemVoided', 'ItemRemoved', 'ItemReturned', 'LineComped', 'LineCompRemoved', 'LinePriceSet', 'LineWeightSet',
  'OrderLinesAdded', 'OrderEmptied', 'OpenOrderBillChanged', 'OrderContactSet', 'OrdersBilled', 'OrdersUnbilled',
]);
/** ⚠️ 12r QA R-76: what a manager's answer (or a payment taken off its bill) changes on Rider cash → Door payments; its key by the bill */
const OF_BILL = 'SELECT bill_key FROM delivery_bills WHERE bill_id = ?';
const GONE = 'SELECT DISTINCT bill_key FROM delivery_orders WHERE order_id IN (SELECT value FROM json_each(?))';

/** The delivery bill keys an appended batch touches. Memory; `db` is read only for an order no longer in the engine. */
export function boardKeysOf(appended: readonly PosEvent[], state: EngineState, db?: Database.Database): string[] {
  const keys = new Set<string>();
  const gone = new Set<string>();
  for (const e of appended) {
    if (e.stream_type === 'delivery') {
      const p = e.payload as { order_id?: unknown; order_ids?: unknown };
      const roots = Array.isArray(p.order_ids) ? p.order_ids : typeof p.order_id === 'string' ? [p.order_id] : [];
      for (const r of roots) if (typeof r === 'string') keys.add(KEY + r);
      continue;
    }
    if (e.stream_type === 'bill') {
      const ofDoor = e.event_type === 'PaymentRemoved' || (e.event_type === 'PaymentVerified' && (e.payload as { door_owed_minor?: unknown }).door_owed_minor !== undefined);
      const key = ofDoor && db !== undefined ? (db.prepare(OF_BILL).pluck().get(e.stream_id) as string | undefined) : undefined;
      if (key !== undefined) keys.add(key);
      continue;
    }
    // ⚠️ 12 v1.6 (QA) R3-05: a blacklist set or lifted changes which came-back COD bags the board may pick (R-2
    // `cod_blacklisted`); the customer's keys are not in memory, so every delivery key in the engine state (0 statements)
    if (e.stream_type === 'customer' && (e.event_type === 'CustomerBlacklisted' || e.event_type === 'CustomerBlacklistLifted')) {
      for (const o of Object.values(state.orders)) if (o?.table_key?.startsWith(KEY) === true) keys.add(o.table_key);
      continue;
    }
    if (e.stream_type !== 'order') continue;
    if (e.event_type === 'OrderLinesMoved') {
      // 21 §4 (12 v1.13 CO-3): both rows change; a round no kitchen makes is never in the engine, so its key is the event's
      const p = e.payload as OrderLinesMovedPayload;
      const left = state.orders[p.from_order_id]?.table_key;
      if (left === undefined) gone.add(p.from_order_id);
      for (const k of [p.order.table_key, left]) if (k?.startsWith(KEY) === true) keys.add(k);
      continue;
    }
    const placed = e.event_type === 'OrderPlaced' ? (e.payload as { table_key?: unknown }).table_key : undefined;
    if (placed === undefined && state.orders[e.stream_id] === undefined && CHANGES_GONE.has(e.event_type)) gone.add(e.stream_id);
    const table_key = typeof placed === 'string' ? placed : state.orders[e.stream_id]?.table_key;
    if (typeof table_key === 'string' && table_key.startsWith(KEY)) keys.add(table_key);
  }
  if (gone.size > 0 && db !== undefined) for (const r of db.prepare(GONE).all(JSON.stringify([...gone])) as Array<{ bill_key: string }>) keys.add(r.bill_key);
  return [...keys].sort();
}

/** ⚠️ 12 v1.6 (QA R3-12 (1)): the frame's keys for a batch, or null when no frame goes. An area paused or opened
 *  again (`DeliveryAreaPauseSet`) touches no key but changes Q1 `paused_areas` — the frame goes with no keys. */
export function boardFrameKeys(appended: readonly PosEvent[], state: EngineState, db?: Database.Database): string[] | null {
  const keys = boardKeysOf(appended, state, db);
  if (keys.length > 0) return keys;
  return appended.some((e) => e.stream_type === 'delivery' && e.event_type === 'DeliveryAreaPauseSet') ? [] : null;
}

/** Once per server: the after-commit frame. */
export function registerDeliveryBoardFrames(app: FastifyInstance, deps: Pick<HubDeps, 'writer' | 'state' | 'db'>): void {
  deps.writer.addAfterCommit((appended) => {
    const bill_keys = boardFrameKeys(appended, deps.state.get() as EngineState, deps.db);
    if (bill_keys === null) return;
    const ws = wsHubFor(app);
    const sessions = ws
      .connectedSessions()
      .filter((c) => c.kind === 'staff' && deviceProfile(c.deviceId)?.screens.includes('delivery') === true)
      .map((c) => c.sessionId);
    if (sessions.length > 0) ws.sendToSessions(sessions, { type: 'delivery_board_changed', bill_keys });
  });
}
