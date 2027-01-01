// ⚠️ 12 v1.4 §6.1 #5 `SetDeliveryAddress` (`take-order`; §11 task 8b, test 17): a delivery that is WAITING or CAME BACK
// gets a new area and address (a saved one of its customer xor a typed one, as #1). The order's own texts are replaced
// (a cleared landmark is deleted); the promise moves with the new travel time (from now for a came-back key); CR-4: the
// charge is re-run (`LinePriceSet { reason: 'delivery_area' }`) only while the key is not paid, not OUT and its charge
// not comped — a paid key keeps its charge. Statements: key 1, saved address 0–1, charge lock 0–1, root lines 0–1;
// texts ≤ 3. Audit `delivery_address_changed` (DeliveryAddressSet's map).
import { deliveryCharge, DomainError } from '@pos/domain';
import { DeliveryAddressSet, DeliveryAddressSetPayload, draftOf, LinePriceSet, LinePriceSetPayload, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { deliveryChargeLocked, refuseWhileBagWaits } from '../../billing/delivery-locks.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { savedAddress } from '../../customers/exports.js';
import { requirePrintable } from '../../orders/delivery-submit.js';
import { requireAreaNotPaused } from '../pauses.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { riderAppOn } from '../rider-app.js';

export const SetDeliveryAddressPayload = z
  .object({
    order_id: z.string().min(1).max(64),
    area_id: z.string().min(1),
    address_id: z.string().min(1).optional(),
    address_text: z.string().trim().min(1).max(200).optional(),
    landmark: z.string().trim().max(100).nullable().optional(),
  })
  .strict()
  .refine((p) => (p.address_id === undefined) !== (p.address_text === undefined), { path: ['address_id'], message: 'exactly one of address_id, address_text' });

// 1: the key, its charge line's price and comp, and the root's other live lines' amount (CR-3)
const KEY = `SELECT k.state, k.bag, k.bill_key, k.customer_id, k.area_id, k.address_id, k.promised_at, k.charge_line_id,
  (SELECT l.line_total_minor FROM order_lines l WHERE l.order_item_id = k.charge_line_id) AS charge_minor,
  (SELECT l.comped_units FROM order_lines l WHERE l.order_item_id = k.charge_line_id) AS charge_comped,
  (SELECT COALESCE(SUM(CASE WHEN l.units = 0 THEN 0 ELSE (l.line_total_minor * (l.units - l.removed_units - l.voided_units - l.comped_units)) / l.units END), 0)
     FROM order_lines l WHERE l.order_id = k.root_order_id AND l.order_item_id <> k.charge_line_id AND l.line_kind <> 'deal_part') AS amount_minor
  FROM delivery_keys k WHERE k.root_order_id = ?`;

interface KeyRow {
  state: string;
  bag: string | null;
  bill_key: string;
  customer_id: string | null;
  area_id: string;
  address_id: string | null;
  promised_at: number;
  charge_line_id: string;
  charge_minor: number | null;
  charge_comped: number | null;
  amount_minor: number;
}

export const SetDeliveryAddress = defineCommand({
  commandType: 'SetDeliveryAddress',
  payloadSchema: SetDeliveryAddressPayload,
  sessionKind: 'device',
  permission: 'take-order',
  hashOmit: ['address_text', 'landmark'],
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean; charge_minor: number } } {
    const db = ctx.tx.db;
    const delivery = branchConfig()?.delivery;
    if (delivery === undefined) throw new DomainError('DELIVERY_DISABLED', {});
    const k = db.prepare(KEY).get(p.order_id) as KeyRow | undefined; // 1
    if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id: p.order_id });
    if (k.state !== 'waiting' && k.state !== 'came_back') throw new DomainError('DELIVERY_NOT_EDITABLE', { order_id: p.order_id, state: k.state });
    const area = delivery.areas.find((a) => a.area_id === p.area_id && a.is_active);
    if (area === undefined) throw new DomainError('DELIVERY_AREA_INVALID', { area_id: p.area_id });
    // ⚠️ 12 v1.5 DR-10: printable texts; DR-5: a paused area refuses (1)
    requirePrintable([['address_text', p.address_text], ['landmark', p.landmark]]);
    requireAreaNotPaused(db, area.area_id, ctx.clock.branchNow());
    let saved: { address_text: string; landmark: string | null } | null = null;
    if (p.address_id !== undefined) {
      const a = k.customer_id === null ? null : savedAddress(ctx, k.customer_id, p.address_id); // 0–1
      if (a === null) throw new DomainError('CUSTOMER_ADDRESS_NOT_FOUND', { address_id: p.address_id });
      saved = { address_text: a.address_text, landmark: a.landmark };
    }
    const address = saved?.address_text ?? p.address_text!;
    const landmark = p.landmark === undefined ? (saved?.landmark ?? null) : p.landmark === '' ? null : p.landmark;
    const now = ctx.clock.branchNow();
    const oldTravel = delivery.areas.find((a) => a.area_id === k.area_id)?.travel_ms ?? 0;
    // the food's own ready time stays; a came-back key leaves again from now
    const ready = k.state === 'came_back' ? now : Math.max(now, k.promised_at - oldTravel);
    const promised_at = ready + area.travel_ms;

    // CR-4 / CH-2: re-run the charge while unpaid, not OUT, not comped (0–1: billed or a live payment)
    const old_charge = k.charge_minor ?? 0;
    let charge_minor = old_charge;
    // ⚠️ 12 v1.11 CH-5, second round (QA R-55): the same area never re-prices, a charge a manager set stays
    // (12r v0.12 SW-5: with the rider app off CR-4 of 12 v1.7 runs it again for the same area too)
    const repricable = (area.area_id !== k.area_id || !riderAppOn()) && (k.charge_comped ?? 0) === 0 && !deliveryChargeLocked(db, k.bill_key);
    if (repricable) {
      const rules = delivery.charge_rules.map((r) => ({ area_id: r.area_id, min_amount_minor: r.min_amount_minor, max_amount_minor: r.max_amount_minor, charge_minor: r.charge_minor }));
      charge_minor = deliveryCharge(rules, delivery.default_charge_minor, area.area_id, k.amount_minor);
    }

    if (charge_minor !== old_charge) refuseWhileBagWaits(p.order_id, k);

    const envelope = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
    const events: EventDraft[] = [
      draftOf(DeliveryAddressSet, {
        stream_type: 'delivery',
        stream_id: p.order_id,
        payload: DeliveryAddressSetPayload.parse({ order_id: p.order_id, area_id: area.area_id, area_name: area.name, address_id: p.address_id ?? null, promised_at }),
        ...envelope,
      }),
    ];
    if (charge_minor !== old_charge) {
      const priced = LinePriceSetPayload.parse({ order_item_id: k.charge_line_id, price_minor: charge_minor, reason: 'delivery_area', note_id: null });
      events.push(draftOf(LinePriceSet, { stream_type: 'order', stream_id: p.order_id, payload: priced, ...envelope }));
    }
    // texts: the order's own copy replaced; a cleared landmark deleted (2: ⚠️ step-8 review F-m15, §6.1 #5 "≤ 2 texts")
    db.prepare("DELETE FROM delivery_texts WHERE subject_id = ? AND field IN ('address_text', 'landmark')").run(p.order_id);
    const lm = landmark !== null && landmark !== '' ? landmark : null;
    db.prepare(
      "INSERT INTO delivery_texts (subject_id, field, text) SELECT @id, 'address_text', @address UNION ALL SELECT @id, 'landmark', @landmark WHERE @landmark IS NOT NULL",
    ).run({ id: p.order_id, address, landmark: lm });
    return { events, result: { changed: true, charge_minor } };
  },
});

export function registerAddressCommand(app: FastifyInstance): void {
  commandRegistry(app).register(SetDeliveryAddress);
}
