import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #3: delivered at the door (the desk in the pilot). Stream 'delivery', stream_id = the root order_id.
export const DeliveryDeliveredPayload = z
  .object({
    order_id: DeliveryId,
    trip_id: DeliveryId,
    delivered_at: z.number().int(),
    // ⚠️ 12r v0.9 §6.1 (additive, optional): who marked it (absent on old events and on SettleRider's own = the desk),
    // what the rider said about the money (RC-7), a wrong Came back corrected on the same trip (RC-9)
    by: z.enum(['rider', 'desk']).optional(),
    rider_said: z.enum(['cash', 'already_paid']).optional(),
    after_came_back: z.literal(true).optional(),
  })
  .strict();
export type DeliveryDeliveredPayload = z.infer<typeof DeliveryDeliveredPayload>;

export const DeliveryDelivered = defineEvent({ eventType: 'DeliveryDelivered', version: 1, payload: DeliveryDeliveredPayload });
