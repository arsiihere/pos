// ⚠️ 02b v1.0.38 §6.6a S6b (lead 2026-12-01, QA4 R4-4): `SendHeldOrder { order_id }` — Send on a held round (tablet or
// desk, anyone with the bill: permission `take-order`). The round's lines go to the kitchen now: `HeldOrderSent` (the
// engine plans them, 03a v1.2.14 §3.3; the `orders` projection clears `held`). Order: the order (404 ORDER_NOT_FOUND;
// cancelled → 404 too) → its bill paid (billed) → 409 BILL_NOT_OPEN `{ bill_id: null, state: 'closed' }` (05 S6's Paid
// fired it already) → not held (sent before) → `{ sent: false }`, no event (a retry is harmless). 1 statement.
// ⚠️ 02b v1.0.52 DN-B61 (QA17-39, lead ruling 9 Dec): `at_pay: true` = Send now in the desk's pay prompt (05 QA14-12
// ruling A): the round also fires now, whole, one FireDispatched `paid: true` per station (PAID on its ticket), in this
// transaction. Without it (the tablet, the desk outside the prompt) the engine plans it and a later Paid leaves it be.
import { DomainError } from '@pos/domain';
import { planHeldSend, type EngineState } from '@pos/engine';
import type { EventDraft, HeldOrderSentPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { fireHeldAtPay } from '../../billing/unsent.js';
import { readyAtAccept } from '../ready-at-accept.js';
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
  // ⚠️ 02b v1.0.45 DN-B40 / 03a v1.2.18 LN-7 (QA2 D2-9; lane lead H-13): the round's promise is planned at the send by
  // the accept plan's own calculation (engine planHeldSend = planOrder's groups for the round's lines at now) and the
  // accept rule over its groups (readyAtAccept: the latest group promise). The engine folds it as every group's P, the
  // orders projection as ready_at_ms, so the alert, the tile and the sheet read one promise. No plannable line (a
  // zone-only round, or the order not in the engine) → absent (no P).
  const now = ctx.clock.branchNow();
  const state = ctx.state as EngineState;
  const groups = planHeldSend(state, p.order_id, now);
  const order = state.orders[p.order_id];
  const promise = groups === null || order === undefined ? null : readyAtAccept({ order_type: order.order_type, groups, pickup_at_ms: order.pickup_at_ms }, now);
  const payload: HeldOrderSentPayload = promise === null ? { order_id: p.order_id } : { order_id: p.order_id, promise_ms: promise };
  const event: EventDraft = {
    stream_type: 'order',
    stream_id: p.order_id,
    event_type: 'HeldOrderSent',
    schema_version: 1,
    payload,
    occurred_at: now,
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
  };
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
