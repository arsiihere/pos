import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, Minor, ShortReasonCode } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #8, §3.8: a rider's cash settled at the desk (after the inner AddPayment / CloseSplit). Stream 'delivery', stream_id = settlement_id.
export const RiderSettledPayload = z
  .object({
    settlement_id: DeliveryId,
    rider_staff_id: DeliveryId,
    shift_id: DeliveryId,
    order_ids: z.array(DeliveryId).max(30),
    trip_ids: z.array(DeliveryId).max(30),
    should_minor: Minor,
    given_minor: Minor,
    float_minor: Minor,
    drawer_delta_minor: z.number().int(),
    short_minor: Minor,
    extra_minor: Minor,
    short_reason_code: ShortReasonCode.nullable(),
    has_note: z.boolean(),
    approval_alert_id: DeliveryId.nullable(),
    business_date: BusinessDate,
  })
  .strict();
export type RiderSettledPayload = z.infer<typeof RiderSettledPayload>;

export const RiderSettled = defineEvent({ eventType: 'RiderSettled', version: 1, payload: RiderSettledPayload });
