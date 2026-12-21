import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #3: delivered at the door (the desk in the pilot). Stream 'delivery', stream_id = the root order_id.
export const DeliveryDeliveredPayload = z
  .object({
    order_id: DeliveryId,
    trip_id: DeliveryId,
    delivered_at: z.number().int(),
  })
  .strict();
export type DeliveryDeliveredPayload = z.infer<typeof DeliveryDeliveredPayload>;

export const DeliveryDelivered = defineEvent({ eventType: 'DeliveryDelivered', version: 1, payload: DeliveryDeliveredPayload });
