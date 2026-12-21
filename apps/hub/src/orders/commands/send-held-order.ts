// ⚠️ 02b v1.0.38 §6.6a S6b (lead 2026-12-01, QA4 R4-4): `SendHeldOrder { order_id }` — Send on a held round (tablet or
// desk, anyone with the bill: permission `take-order`). The round's lines go to the kitchen now: `HeldOrderSent` (the
// engine plans them, 03a v1.2.14 §3.3; the `orders` projection clears `held`). Order: the order (404 ORDER_NOT_FOUND;
// cancelled → 404 too) → its bill paid (billed) → 409 BILL_NOT_OPEN `{ bill_id: null, state: 'closed' }` (05 S6's Paid
// fired it already) → not held (sent before) → `{ sent: false }`, no event (a retry is harmless). 1 statement.
// ⚠️ 02b v1.0.52 DN-B61 (QA17-39, lead ruling 9 Dec): `at_pay: true` = Send now in the desk's pay prompt (05 QA14-12
// ruling A): the round also fires now, whole, one FireDispatched `paid: true` per station (PAID on its ticket), in this
// transaction. Without it (the tablet, the desk outside the prompt) the engine plans it and a later Paid leaves it be.
import { DomainError } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { fireHeldAtPay, heldOrderSentDraft } from '../../billing/unsent.js';
import { HELD_FIRED_AT_PAY_SQL } from '../exports.js';

export const SendHeldOrderPayload = z.object({ order_id: z.string().min(1), at_pay: z.literal(true).optional() }).strict(); // ⚠️ DN-B61: + at_pay
type SendPayload = z.infer<typeof SendHeldOrderPayload>;

function sendHeldOrder(ctx: CommandCtx, p: SendPayload): { events: EventDraft[]; result: { order_id: string; sent: boolean } } {
  // ⚠️ 05 v1.0.77 QA17-F1: a paid fire clears `held` (orders projection); such a round on a paid bill keeps its 409
  // (`fired_at_pay`), on a bill still open (a split paid in part) it was sent: `{ sent: false }`
  const row = ctx.tx.db.prepare(`SELECT o.held, o.billed_at, o.cancelled_at, ${HELD_FIRED_AT_PAY_SQL} AS fired_at_pay FROM orders o WHERE o.order_id = ?`).get(p.order_id) as
    | { held: number; billed_at: number | null; cancelled_at: number | null; fired_at_pay: number }
    | undefined; // 1
  if (row === undefined || row.cancelled_at !== null) throw new DomainError('ORDER_NOT_FOUND', { order_id: p.order_id });
  if (row.held !== 1 && !(row.fired_at_pay === 1 && row.billed_at !== null)) return { events: [], result: { order_id: p.order_id, sent: false } };
  if (row.billed_at !== null) throw new DomainError('BILL_NOT_OPEN', { bill_id: null, state: 'closed' });
  const event = heldOrderSentDraft(ctx, p.order_id);
  const order = (ctx.state as EngineState).orders[p.order_id];
  const fires = p.at_pay === true && order !== undefined ? fireHeldAtPay(ctx, { order_type: order.order_type, order_id: p.order_id }) : [];
  return { events: [event, ...fires], result: { order_id: p.order_id, sent: true } };
}

export const sendHeldOrderCommand = defineCommand({
  commandType: 'SendHeldOrder',
  payloadSchema: SendHeldOrderPayload,
  sessionKind: 'device',
  permission: 'take-order',
  handle: (ctx, p: SendPayload) => sendHeldOrder(ctx, p),
});

export function registerSendHeldOrder(app: FastifyInstance): void {
  commandRegistry(app).register(sendHeldOrderCommand);
}
