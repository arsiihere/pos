import type { PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { currentDirectory } from '../auth/guards.js';
import { registerEventAudience } from '../ws/audience.js';
import type { SocketCtx } from '../ws/catch-up.js';
import { seesContact } from './catch-up.js';

// 02b v1.0.3 §6.19 Audiences (no catch-all on `order`, 01d To 02). Never to KDS station sockets: they get 03a / 03b
// station frames only. The fixed audiences register once per process at this module's load (like tables/audiences.ts);
// LineComped needs the hub's staff directory, so it registers per server (registerLineCompedAudience, removed on close).

/** Every other `order` event 02b's screens show → staff sockets and cashier kiosks (one body per event, run 3 #14). */
export const ORDER_EVENT_TYPES = [
  'OrderPlaced', // carries no contact (has_phone only, O17)
  'ItemAdded',
  'OrderLinesAdded',
  'ItemRemoved',
  'ItemVoided',
  'ItemServed',
  'ItemReturned',
  'ItemsReleased',
  'OrderBoosted',
  'OrderCancelled',
  'OrderFoodServed',
  'OrderFoodCleared',
  'OrdersBilled',
  'OrdersUnbilled', // ⚠️ Changed by 05 (row Q-2), 02b v1.0.16 §6.19: the audience of OrdersBilled
  'OpenOrderBillChanged', // ⚠️ 02b v1.0.25 §6.19 (run 3 R3-M-8): delivered like OrdersBilled; ids only, no amount or contact
  'LineWeightSet',
  'LinePriceSet', // ⚠️ 12 v1.4 (02b row Q-1 (f)): as LineWeightSet
  'UnpaidHandoverApproved', // ⚠️ 02b v1.0.25 §6.19 (R2-M-4, R3-M-8): staff sockets and cashier kiosks; never KDS
  'OrderHeld', // ⚠️ 02b v1.0.38 S6b: a held round is on the bill (desk, tablet) — never KDS
  'HeldOrderSent', // ⚠️ 02b v1.0.38 S6b
  'OrderLinesMoved', // 21 §4 (no name, phone or address in it)
  'OrderEmptied',
  'LinesPackSet',
] as const;

/** Stream table / 'zone:' + zone_id; counts are not secret (run 4 M-3). 02a's readers select by event type (AD-6). */
export const ZONE_EVENT_TYPES = ['ZoneStockAdded', 'ZoneStockSet'] as const;

/**
 * 02b v1.0.11 §6.19 (Q-6): kitchen progress → staff sockets and cashier kiosks, so open views refetch on stage changes.
 * OR-ed with 03b's station / point sets (ws/kds-audiences.ts, G-10); KDS station sockets still get them only from 03b.
 */
export const KITCHEN_PROGRESS_EVENT_TYPES = ['ItemStarted', 'ItemDone', 'ItemDoneUndone', 'FireDispatched'] as const;

/** 02b v1.0.11 §6.19 (Q-10): 03a's SlipWarned → staff sockets and cashier kiosks (late cards grouped by table, §8). */
export const SLIP_EVENT_TYPES = ['SlipWarned'] as const;

for (const eventType of [...ORDER_EVENT_TYPES, ...ZONE_EVENT_TYPES, ...KITCHEN_PROGRESS_EVENT_TYPES, ...SLIP_EVENT_TYPES]) {
  registerEventAudience(eventType, (_event, socket) => socket.kind === 'staff' || socket.deviceType === 'cashier_kiosk');
}

// O17: cashier kiosks and the placer's sockets only. OrderContactSet is appended in the submit batch (§3.2 step 10),
// so its envelope actor_id is the OrderPlaced actor_id (placed_by). ⚠️ Changed by 12 v1.4 §3.11 (02b v1.0.69 row Q-1
// (h), D3-M15): the order's type decides — a delivery's contact goes to the placer's sockets only. Registered per
// server (it reads `orders.order_type` on the read connection: 1 statement per frame, memoised per event).
export function registerContactAudience(readDb: Database.Database): () => void {
  const typeOf = readDb.prepare('SELECT order_type FROM orders WHERE order_id = ?').pluck();
  const types = new WeakMap<PosEvent, string | null>();
  return registerEventAudience('OrderContactSet', (event, socket) => {
    if (event.actor_id === null) return false;
    let type = types.get(event);
    if (type === undefined) {
      type = (typeOf.get(event.stream_id) as string | undefined) ?? null;
      types.set(event, type);
    }
    return seesContact(socket, event.actor_id, type ?? undefined);
  });
}

/**
 * LineComped → cashier kiosks and sockets whose staff hold `apply-comp` (granted, with or without approval), resolved
 * through the hub's StaffDirectory in memory. ⚠️ Changed by 05 (row Q-4; 05-gaps G-26): 05's LineCompRemoved, the
 * comp's undo, goes to the same audience, so every view that saw a comp sees it go. Returns the unregister function.
 */
export const COMP_EVENT_TYPES = ['LineComped', 'LineCompRemoved'] as const;

export function registerLineCompedAudience(app: FastifyInstance): () => void {
  const audience = (_event: unknown, socket: SocketCtx): boolean => {
    if (socket.deviceType === 'cashier_kiosk') return true;
    if (socket.kind !== 'staff' || socket.staffId === null) return false;
    const grant = currentDirectory(app).resolve(socket.staffId, 'apply-comp').grant;
    return grant === 'allowed' || grant === 'requires_approval';
  };
  const offs = COMP_EVENT_TYPES.map((eventType) => registerEventAudience(eventType, audience));
  return () => {
    for (const off of offs) off();
  };
}
