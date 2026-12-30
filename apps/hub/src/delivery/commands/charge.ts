// ⚠️ 12 v1.4 §3.4 CR-4, CH-2, §6.1 #6 `SetDeliveryCharge` (§11 task 8c): a manager sets the delivery charge of a key by
// hand. Permission `remove-service-charge`, `allowed` only (not approvable: a `requires_approval` grant → 403 in the
// pipeline). CH-2 lock order (D3-m23): OUT / DELIVERED → 409 DELIVERY_BILL_FROZEN; billed or a live payment
// (`deliveryChargeLocked`) → 409 DELIVERY_CHARGE_LOCKED; a comped charge line → 409 DELIVERY_CHARGE_LOCKED (D3-m22).
// A SETTLED or CANCELLED key has no charge to change either → DELIVERY_CHARGE_LOCKED. Event 02b `LinePriceSet
// { reason: 'manager', note_id }`; the reason text in `delivery_texts (note_id, charge_reason)`. The same amount →
// `{ changed: false }`, nothing written. Statements: key 1, lock 0–1, text 0–1. Audit `delivery_charge_set`.
import { DomainError, ULID_RE } from '@pos/domain';
import { draftOf, LinePriceSet, LinePriceSetPayload, type EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { deliveryChargeLocked, refuseWhileBagWaits } from '../../billing/delivery-locks.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';

export const SetDeliveryChargePayload = z
  .object({
    order_id: z.string().min(1).max(64),
    note_id: z.string().regex(ULID_RE),
    amount_minor: z.number().int().min(0),
    reason: z.string().trim().min(1).max(100),
  })
  .strict();

// 1: the key, its charge line's price and comp
const KEY = `SELECT k.state, k.bag, k.bill_key, k.charge_line_id,
  (SELECT l.line_total_minor FROM order_lines l WHERE l.order_item_id = k.charge_line_id) AS charge_minor,
  (SELECT l.comped_units FROM order_lines l WHERE l.order_item_id = k.charge_line_id) AS charge_comped
  FROM delivery_keys k WHERE k.root_order_id = ?`;

interface KeyRow {
  state: string;
  bag: string | null;
  bill_key: string;
  charge_line_id: string;
  charge_minor: number | null;
  charge_comped: number | null;
}

export const SetDeliveryCharge = defineCommand({
  commandType: 'SetDeliveryCharge',
  payloadSchema: SetDeliveryChargePayload,
  sessionKind: 'device',
  permission: 'remove-service-charge',
  hashOmit: ['reason'],
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    const db = ctx.tx.db;
    const k = db.prepare(KEY).get(p.order_id) as KeyRow | undefined; // 1
    if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id: p.order_id });
    refuseWhileBagWaits(p.order_id, k);
    if (k.state === 'out' || k.state === 'delivered') throw new DomainError('DELIVERY_BILL_FROZEN', { order_id: p.order_id, state: k.state });
    // §9 (review F-m4): `{ order_id }` only
    if (k.state === 'settled' || k.state === 'cancelled') throw new DomainError('DELIVERY_CHARGE_LOCKED', { order_id: p.order_id });
    if (deliveryChargeLocked(db, k.bill_key)) throw new DomainError('DELIVERY_CHARGE_LOCKED', { order_id: p.order_id }); // 1
    if ((k.charge_comped ?? 0) > 0) throw new DomainError('DELIVERY_CHARGE_LOCKED', { order_id: p.order_id });
    if ((k.charge_minor ?? 0) === p.amount_minor) return { events: [], result: { changed: false } };
    // ⚠️ 12 v1.5 §6.1 common (review F-2): a note_id already used — same order → changed false; another → ALREADY_EXISTS
    if (db.prepare("INSERT OR IGNORE INTO delivery_texts (subject_id, field, text) VALUES (?, 'charge_reason', ?)").run(p.note_id, p.reason).changes === 0) { // 1
      if (noteOrder(db, p.note_id) === p.order_id) return { events: [], result: { changed: false } }; // the reuse path only: + 1
      throw new DomainError('DELIVERY_ID_ALREADY_EXISTS', { field: 'note_id', id: p.note_id });
    }
    const payload = LinePriceSetPayload.parse({ order_item_id: k.charge_line_id, price_minor: p.amount_minor, reason: 'manager', note_id: p.note_id });
    const event = draftOf(LinePriceSet, { stream_type: 'order', stream_id: p.order_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });
    return { events: [event], result: { changed: true } };
  },
});

/** The order a used note_id re-priced (its LinePriceSet `manager`); read only when the id is reused. */
function noteOrder(db: Database.Database, note_id: string): string | null {
  return (
    (db
      .prepare("SELECT stream_id FROM events WHERE stream_type = 'order' AND event_type = 'LinePriceSet' AND json_extract(payload, '$.note_id') = ? LIMIT 1")
      .pluck()
      .get(note_id) as string | undefined) ?? null
  );
}

export function registerChargeCommand(app: FastifyInstance): void {
  commandRegistry(app).register(SetDeliveryCharge);
}
