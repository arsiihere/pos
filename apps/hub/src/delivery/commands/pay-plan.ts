// ⚠️ 12 v1.5 DR-7, §6.1 #14 `SetDeliveryPayPlan` (§11 task 11a, test 67; owner 12-Q40 (12)): an unpaid prepaid
// delivery switches to cash at the door. `take-order`. Only a root whose key is WAITING or CAME_BACK (else 409
// DELIVERY_PAY_PLAN_INVALID `state`), on prepaid (else `not_prepaid`), not billed and with no live payment (else
// `paid`). A blacklisted customer needs the `blacklisted_cod` permit exactly as #1 (`DELIVERY_PERMIT_INVALID`;
// `BlacklistedCodUsed`), none → 409 DELIVERY_PREPAID_ONLY. `pays_with_minor` (DR-3) ≥ the key's cash due, else 400
// `below_due`. Event `DeliveryPayPlanSet { pay_plan, pays_with_minor? }` on the root's delivery stream (audit
// `delivery_pay_plan_changed`); the kitchen mark (DR-8) follows on the next read. COD → prepaid is not offered.
// Statements: the key 1, lock 1, blacklist 0–1 + permit 0–1, cash due 0–2 (a tender only).
import { DomainError } from '@pos/domain';
import { BlacklistedCodUsed, BlacklistedCodUsedPayload, DeliveryPayPlanSet, DeliveryPayPlanSetPayload, draftOf, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { keyCashDue } from '../../billing/delivery-reads.js';
import { deliveryChargeLocked } from '../../billing/delivery-locks.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { blacklistState } from '../../customers/exports.js';
import { requireCodPermit } from '../../orders/delivery-submit.js';

export const SetDeliveryPayPlanPayload = z
  .object({
    order_id: z.string().min(1).max(64),
    pay_plan: z.literal('cod'),
    pays_with_minor: z.number().int().min(0).optional(),
    permit_alert_id: z.string().min(1).optional(),
  })
  .strict();

const KEY = 'SELECT bill_key, state, pay_plan, customer_id FROM delivery_keys WHERE root_order_id = ?';

export const SetDeliveryPayPlan = defineCommand({
  commandType: 'SetDeliveryPayPlan',
  payloadSchema: SetDeliveryPayPlanPayload,
  sessionKind: 'device',
  permission: 'take-order',
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    const db = ctx.tx.db;
    const k = db.prepare(KEY).get(p.order_id) as { bill_key: string; state: string; pay_plan: string; customer_id: string } | undefined; // 1
    if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id: p.order_id });
    const refuse = (reason: 'not_prepaid' | 'paid' | 'state'): never => {
      throw new DomainError('DELIVERY_PAY_PLAN_INVALID', { order_id: p.order_id, reason });
    };
    if (k.state !== 'waiting' && k.state !== 'came_back') refuse('state');
    if (k.pay_plan !== 'prepaid') refuse('not_prepaid');
    if (deliveryChargeLocked(db, k.bill_key)) refuse('paid'); // 1: billed or a live payment
    let permit: string | null = null;
    const bl = blacklistState(ctx, k.customer_id); // 0–1
    if (bl.blacklisted) {
      if (p.permit_alert_id === undefined) throw new DomainError('DELIVERY_PREPAID_ONLY', { open_entries: bl.open_entries, last_at: bl.last_at });
      requireCodPermit(ctx, p.permit_alert_id, k.customer_id); // 1
      permit = p.permit_alert_id;
    }
    if (p.pays_with_minor !== undefined) {
      const due = keyCashDue(db, [k.bill_key]).get(k.bill_key)?.cash_due_minor ?? 0; // 0–2
      if (p.pays_with_minor < due) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'pays_with_minor', message: 'below_due' }] });
    }
    const envelope = { stream_type: 'delivery' as const, stream_id: p.order_id, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
    const payload = DeliveryPayPlanSetPayload.parse({ order_id: p.order_id, pay_plan: 'cod', ...(p.pays_with_minor === undefined ? {} : { pays_with_minor: p.pays_with_minor }) });
    const events: EventDraft[] = [draftOf(DeliveryPayPlanSet, { ...envelope, payload })];
    if (permit !== null) events.push(draftOf(BlacklistedCodUsed, { ...envelope, payload: BlacklistedCodUsedPayload.parse({ alert_id: permit, order_id: p.order_id }) }));
    return { events, result: { changed: true } };
  },
});

export function registerPayPlanCommand(app: FastifyInstance): void {
  commandRegistry(app).register(SetDeliveryPayPlan);
}
