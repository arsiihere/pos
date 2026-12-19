import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #5: a new address / area before dispatch; promised_at re-stored when the area changes. Stream 'delivery', stream_id = the root order_id.
export const DeliveryAddressSetPayload = z
  .object({
    order_id: DeliveryId,
    area_id: DeliveryId,
    area_name: z.string().min(1).max(60),
    address_id: DeliveryId.nullable(),
    promised_at: z.number().int(),
  })
  .strict();
export type DeliveryAddressSetPayload = z.infer<typeof DeliveryAddressSetPayload>;

export const DeliveryAddressSet = defineEvent({ eventType: 'DeliveryAddressSet', version: 1, payload: DeliveryAddressSetPayload });
