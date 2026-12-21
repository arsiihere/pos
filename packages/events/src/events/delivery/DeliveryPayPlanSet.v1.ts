import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId, Minor } from './parts.js';

// ⚠️ 12 v1.5 DR-7 #14: an unpaid prepaid delivery switched to COD. Stream 'delivery', stream_id = the root order_id.
export const DeliveryPayPlanSetPayload = z
  .object({
    order_id: DeliveryId,
    pay_plan: z.literal('cod'),
    pays_with_minor: Minor.optional(),
  })
  .strict();
export type DeliveryPayPlanSetPayload = z.infer<typeof DeliveryPayPlanSetPayload>;

export const DeliveryPayPlanSet = defineEvent({ eventType: 'DeliveryPayPlanSet', version: 1, payload: DeliveryPayPlanSetPayload });
