// 12r v0.9 §3.6 RC-8, §6.1 #18 `ConfirmBag`: the bag of a Came back that the rider marked is looked for at the counter, once.
// `checked-in-handler`: Here needs `dispatch-delivery`, Not here needs `close-shift-for-others` (both allowed) and a note.
// Only on a key CAME_BACK on this trip, else 409 DELIVERY_STATE_CHANGED { state }; the same answer → `{ changed: false }`;
// missing may later become here, here never becomes missing. Statements: the key 1, the note 0–1.
import { DomainError } from '@pos/domain';
import { DeliveryBagChecked, DeliveryBagCheckedPayload, draftOf, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';

const KEY = 'SELECT state, trip_id, bag FROM delivery_keys WHERE root_order_id = ?';

export const ConfirmBagPayload = z
  .object({
    order_id: z.string().min(1).max(64),
    trip_id: z.string().min(1).max(64),
    here: z.boolean(),
    note: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((p) => p.here || p.note !== undefined, { path: ['note'], message: 'a note is needed for a bag that is not here' });

export const ConfirmBag = defineCommand({
  commandType: 'ConfirmBag',
  payloadSchema: ConfirmBagPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  hashOmit: ['note'],
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    const permission = p.here ? 'dispatch-delivery' : 'close-shift-for-others';
    const staff = ctx.actor.staffId;
    const r = staff === null ? null : ctx.directory.resolve(staff, permission);
    if (r === null || r.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission, grant: r?.grant ?? 'not_granted' });

    const db = ctx.tx.db;
    const k = db.prepare(KEY).get(p.order_id) as { state: string; trip_id: string | null; bag: 'waiting' | 'here' | 'missing' | null } | undefined; // 1
    if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id: p.order_id });
    if (k.state !== 'came_back' || k.trip_id !== p.trip_id) throw new DomainError('DELIVERY_STATE_CHANGED', { state: k.state });
    if (k.bag === (p.here ? 'here' : 'missing')) return { events: [], result: { changed: false } };
    if (k.bag === 'here') throw new DomainError('DELIVERY_STATE_CHANGED', { state: k.state });

    // the newest note of the order: a later trip's answer replaces it
    if (p.note !== undefined) db.prepare("INSERT OR REPLACE INTO delivery_texts (subject_id, field, text) VALUES (?, 'bag_note', ?)").run(p.order_id, p.note); // 0–1
    const payload = DeliveryBagCheckedPayload.parse({ order_id: p.order_id, trip_id: p.trip_id, here: p.here, has_note: p.note !== undefined });
    const event = draftOf(DeliveryBagChecked, { stream_type: 'delivery', stream_id: p.order_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff, device_id: ctx.actor.deviceId });
    return { events: [event], result: { changed: true } };
  },
});

export function registerConfirmBag(app: FastifyInstance): void {
  commandRegistry(app).register(ConfirmBag);
}
