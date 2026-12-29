import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, ExtraPart, Minor } from './parts.js';

// 12r v0.10 §6.3, DP-12: the manager answered "Not received → Rider". `amount_minor` = the cash price + "too much" already
// given back; `extra_used` = cash the rider had already brought for this order (DP-16). Stream 'delivery', stream_id = the root order_id.
export const DoorPaymentChargedToRiderPayload = z
  .object({
    door_payment_id: DeliveryId,
    payment_id: DeliveryId,
    order_id: DeliveryId,
    receivable_id: DeliveryId,
    rider_staff_id: DeliveryId,
    settlement_id: DeliveryId,
    amount_minor: Minor.min(1),
    extra_used: z.array(ExtraPart),
    business_date: BusinessDate,
  })
  .strict()
  .refine((p) => p.extra_used.reduce((a, x) => a + x.amount_minor, 0) <= p.amount_minor, { path: ['extra_used'], message: 'at most the charge' });
export type DoorPaymentChargedToRiderPayload = z.infer<typeof DoorPaymentChargedToRiderPayload>;

export const DoorPaymentChargedToRider = defineEvent({ eventType: 'DoorPaymentChargedToRider', version: 1, payload: DoorPaymentChargedToRiderPayload });
