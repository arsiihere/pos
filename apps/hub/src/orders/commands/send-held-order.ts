// ⚠️ 02b v1.0.38 §6.6a S6b (lead 2026-12-01, QA4 R4-4): `SendHeldOrder { order_id }` — Send on a held round (tablet or
// desk, anyone with the bill: permission `take-order`). The round's lines go to the kitchen now: `HeldOrderSent` (the
// engine plans them, 03a v1.2.14 §3.3; the `orders` projection clears `held`). Order: the order (404 ORDER_NOT_FOUND;
// cancelled → 404 too) → its bill paid (billed) → 409 BILL_NOT_OPEN `{ bill_id: null, state: 'closed' }` (05 S6's Paid
// fired it already) → not held (sent before) → `{ sent: false }`, no event (a retry is harmless). 1 statement.
import { DomainError } from '@pos/domain';
import type { EventDraft, HeldOrderSentPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';

export const SendHeldOrderPayload = z.object({ order_id: z.string().min(1) }).strict();
type SendPayload = z.infer<typeof SendHeldOrderPayload>;

function sendHeldOrder(ctx: CommandCtx, p: SendPayload): { events: EventDraft[]; result: { order_id: string; sent: boolean } } {
  const row = ctx.tx.db.prepare('SELECT held, billed_at, cancelled_at FROM orders WHERE order_id = ?').get(p.order_id) as
    | { held: number; billed_at: number | null; cancelled_at: number | null }
    | undefined; // 1
  if (row === undefined || row.cancelled_at !== null) throw new DomainError('ORDER_NOT_FOUND', { order_id: p.order_id });
  if (row.held !== 1) return { events: [], result: { order_id: p.order_id, sent: false } };
  if (row.billed_at !== null) throw new DomainError('BILL_NOT_OPEN', { bill_id: null, state: 'closed' });
  const payload: HeldOrderSentPayload = { order_id: p.order_id };
  const event: EventDraft = {
    stream_type: 'order',
    stream_id: p.order_id,
    event_type: 'HeldOrderSent',
    schema_version: 1,
    payload,
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
  };
  return { events: [event], result: { order_id: p.order_id, sent: true } };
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
