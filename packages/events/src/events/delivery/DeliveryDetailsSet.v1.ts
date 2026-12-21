import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, Minor } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #1: the delivery facts of a root order at submit. Stream 'delivery', stream_id = the root order_id. No free text, no phone (H4-m16).
export const DeliveryDetailsSetPayload = z
  .object({
    order_id: DeliveryId,
    customer_id: DeliveryId,
    address_id: DeliveryId.nullable(),
    area_id: DeliveryId,
    area_name: z.string().min(1).max(60),
    pay_plan: z.enum(['cod', 'prepaid']),
    charge_line_id: DeliveryId,
    charge_minor: Minor,
    promised_at: z.number().int(),
    has_landmark: z.boolean(),
    has_note: z.boolean(),
    cod_override_alert_id: DeliveryId.nullable(),
    business_date: BusinessDate,
    pays_with_minor: Minor.optional(), // ⚠️ 12 v1.5 DR-3: COD tender at intake (additive)
  })
  .strict();
export type DeliveryDetailsSetPayload = z.infer<typeof DeliveryDetailsSetPayload>;

export const DeliveryDetailsSet = defineEvent({ eventType: 'DeliveryDetailsSet', version: 1, payload: DeliveryDetailsSetPayload });
