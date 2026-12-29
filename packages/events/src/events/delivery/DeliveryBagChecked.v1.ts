import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId } from './parts.js';

// 12r v0.9 RC-8, §6.1 #18: is the bag of a Came back that the rider marked at the counter? The manager's note for "not
// here" is in delivery_texts (order_id, bag_note). Stream 'delivery', stream_id = the root order_id.
export const DeliveryBagCheckedPayload = z
  .object({
    order_id: DeliveryId,
    trip_id: DeliveryId,
    here: z.boolean(),
    has_note: z.boolean(),
  })
  .strict();
export type DeliveryBagCheckedPayload = z.infer<typeof DeliveryBagCheckedPayload>;

export const DeliveryBagChecked = defineEvent({ eventType: 'DeliveryBagChecked', version: 1, payload: DeliveryBagCheckedPayload });
