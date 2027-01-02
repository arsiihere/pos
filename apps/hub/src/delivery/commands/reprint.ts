// ⚠️ 12 v1.5 DR-6, §6.1 #13 `ReprintRiderSlip` (§11 task 11a, test 66; owner 12-Q40 (11)): the rider slip again, any
// time but CANCELLED (409 DELIVERY_NOT_EDITABLE). ⚠️ 12 v1.6 (QA, owner 12-Q49, 2026-12-20; 00 v1.25 H-B2, replaces
// 12-Q46's `any-staff`): whoever has the Delivery screen — `take-order` or `dispatch-delivery` allowed (Q1 / S-1),
// checked here before any read (HANDLER_CHECKED_COMMANDS), else 403 PERMISSION_DENIED. On a key
// not on the road (WAITING, CAME_BACK) it prints REPRINT + NOT SENT YET and no rider line; on the road or after
// (OUT, DELIVERED, SETTLED) it prints the trip's rider and the bag's place in it. The device's bill printer; no printer
// → `printed: false`. Event `RiderSlipReprinted { order_id, reprint_id }` on the root's delivery stream (audit
// `rider_slip_reprinted`). The same `reprint_id` again → `{ changed: false }`, no second job. Statements: the key 1,
// the reprint id 1, the trip 0–1, orders' lines 1, + the slip's (delivery/slips.ts).
import { DomainError, ULID_RE } from '@pos/domain';
import { draftOf, RiderSlipReprinted, RiderSlipReprintedPayload, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { orderMoved } from '../../orders/change/moved.js';
import { orderLines } from '../../orders/exports.js';
import { printRiderSlips } from '../slips.js';

export const ReprintRiderSlipPayload = z.object({ order_id: z.string().min(1).max(64), reprint_id: z.string().regex(ULID_RE) }).strict();

// 1: the key, its root's contact and token, its orders
const KEY = `SELECT k.bill_key, k.state, k.area_name, k.promised_at, k.pays_with_minor, k.trip_id, k.rider_staff_id,
  o.phone, o.customer_name, o.token, o.business_date, o.placed_at,
  (SELECT json_group_array(json_object('order_id', d.order_id, 'cancelled', d.cancelled, 'billed', d.billed)) FROM delivery_orders d WHERE d.bill_key = k.bill_key) AS orders_json
  FROM delivery_keys k JOIN orders o ON o.order_id = k.root_order_id WHERE k.root_order_id = ?`;
// 1: this reprint id already used on this delivery
const USED = "SELECT 1 FROM events WHERE stream_type = 'delivery' AND stream_id = ? AND event_type = 'RiderSlipReprinted' AND json_extract(payload, '$.reprint_id') = ?";
// 0–1: the trip's roots in dispatch order
const TRIP = "SELECT json_extract(payload, '$.order_ids') AS order_ids FROM events WHERE stream_type = 'delivery' AND stream_id = ? AND event_type = 'TripDispatched'";

interface KeyRow {
  bill_key: string;
  state: string;
  area_name: string;
  promised_at: number;
  pays_with_minor: number | null;
  trip_id: string | null;
  rider_staff_id: string | null;
  phone: string | null;
  customer_name: string | null;
  token: number | null;
  business_date: string;
  placed_at: number;
  orders_json: string;
}

const ON_TRIP = new Set(['out', 'delivered', 'settled']);

/** ⚠️ 12-Q49 (00 v1.25 H-B2): the Delivery screen's permissions, as Q1 `delivery-board` (MAY_SEE). 0 statements. */
function requireDeliveryScreen(ctx: CommandCtx): void {
  const staff = ctx.actor.staffId;
  if (staff !== null && (['take-order', 'dispatch-delivery'] as const).some((x) => ctx.directory.resolve(staff, x).grant === 'allowed')) return;
  const r = staff === null ? null : ctx.directory.resolve(staff, 'dispatch-delivery');
  throw new DomainError('PERMISSION_DENIED', { permission: 'dispatch-delivery', grant: r?.grant ?? 'not_granted' });
}

export const ReprintRiderSlip = defineCommand({
  commandType: 'ReprintRiderSlip',
  payloadSchema: ReprintRiderSlipPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler', // ⚠️ 00 v1.25 H-B2 (owner 12-Q49): take-order or dispatch-delivery; still audited (DR-6)
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean; printed: boolean } } {
    requireDeliveryScreen(ctx);
    const db = ctx.tx.db;
    const k = db.prepare(KEY).get(p.order_id) as KeyRow | undefined; // 1
    if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id: p.order_id });
    if (k.state === 'cancelled') throw orderMoved(db, p.order_id) ?? new DomainError('DELIVERY_NOT_EDITABLE', { order_id: p.order_id, state: k.state });
    if (db.prepare(USED).get(p.order_id, p.reprint_id) !== undefined) return { events: [], result: { changed: false, printed: false } }; // 1
    const orders = (JSON.parse(k.orders_json) as Array<{ order_id: string; cancelled: number; billed: number }>).filter((o) => o.cancelled === 0);
    const sent = ON_TRIP.has(k.state) && k.trip_id !== null && k.rider_staff_id !== null;
    let trip: { rider_first_name: string; position: number; of: number } | null = null;
    if (sent) {
      const row = db.prepare(TRIP).get(k.trip_id) as { order_ids: string } | undefined; // 0–1
      const roots = row === undefined ? [p.order_id] : (JSON.parse(row.order_ids) as string[]);
      const name = (ctx.directory.get(k.rider_staff_id!)?.display_name ?? k.rider_staff_id!).split(' ')[0]!;
      trip = { rider_first_name: name, position: Math.max(1, roots.indexOf(p.order_id) + 1), of: roots.length };
    }
    const lines = orderLines(db, orders.map((o) => o.order_id)); // 1
    const printed = printRiderSlips(
      ctx,
      [
        {
          order_id: p.order_id,
          bill_key: k.bill_key,
          area_name: k.area_name,
          phone: k.phone,
          token: k.token,
          business_date: k.business_date,
          placed_at: k.placed_at,
          customer_name: k.customer_name,
          promised_at: k.promised_at,
          pays_with_minor: k.pays_with_minor,
          paid: orders.length > 0 && orders.every((o) => o.billed === 1),
          trip,
        },
      ],
      lines,
      new Map([[p.order_id, orders]]),
      { reprint: true, not_sent: !sent },
    );
    const payload = RiderSlipReprintedPayload.parse({ order_id: p.order_id, reprint_id: p.reprint_id });
    const event = draftOf(RiderSlipReprinted, { stream_type: 'delivery', stream_id: p.order_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });
    return { events: [event], result: { changed: true, printed } };
  },
});

export function registerReprintCommand(app: FastifyInstance): void {
  commandRegistry(app).register(ReprintRiderSlip);
}
