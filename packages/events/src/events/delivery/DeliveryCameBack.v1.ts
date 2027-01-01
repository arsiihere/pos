import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CameBackReason, DeliveryId } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #4, D-3, D-4: the rider brought it back; the note in delivery_texts (came_back_id). Stream 'delivery', stream_id = the root order_id.
export const DeliveryCameBackPayload = z
  .object({
    order_id: DeliveryId,
    trip_id: DeliveryId,
    came_back_id: DeliveryId,
    reason: CameBackReason,
    has_note: z.boolean(),
    came_back_at: z.number().int(),
    by: z.enum(['rider', 'desk']).optional(), // ⚠️ 12r v0.9 RC-6 (additive): absent = the desk
  })
  .strict();
export type DeliveryCameBackPayload = z.infer<typeof DeliveryCameBackPayload>;

export const DeliveryCameBack = defineEvent({ eventType: 'DeliveryCameBack', version: 1, payload: DeliveryCameBackPayload });
