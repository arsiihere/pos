import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, ExtraPart, Minor } from './parts.js';

// 12r v0.10 §6.3, DP-12b: the manager's answer moved away from Rider: what is open closes, `repaid_minor` is owed back to him
// (#17), the extra cash the charge had used is free again. Stream 'delivery', stream_id = the root order_id.
export const DoorPaymentChargeLiftedPayload = z
  .object({
    receivable_id: DeliveryId,
    door_payment_id: DeliveryId,
    payment_id: DeliveryId,
    order_id: DeliveryId,
    rider_staff_id: DeliveryId,
    repaid_minor: Minor,
    extra_released: z.array(ExtraPart),
    business_date: BusinessDate,
  })
  .strict();
export type DoorPaymentChargeLiftedPayload = z.infer<typeof DoorPaymentChargeLiftedPayload>;

export const DoorPaymentChargeLifted = defineEvent({ eventType: 'DoorPaymentChargeLifted', version: 1, payload: DoorPaymentChargeLiftedPayload });
