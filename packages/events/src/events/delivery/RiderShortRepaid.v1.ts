import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, Minor } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #9, S-8: cash in against a receivable (any shift, any day, partial). mode_id for 05's cash-by-mode lines. Stream 'delivery', stream_id = receivable_id.
export const RiderShortRepaidPayload = z
  .object({
    receivable_id: DeliveryId,
    repayment_id: DeliveryId,
    rider_staff_id: DeliveryId,
    amount_minor: Minor.min(1),
    mode_id: DeliveryId,
    shift_id: DeliveryId,
    business_date: BusinessDate,
  })
  .strict();
export type RiderShortRepaidPayload = z.infer<typeof RiderShortRepaidPayload>;

export const RiderShortRepaid = defineEvent({ eventType: 'RiderShortRepaid', version: 1, payload: RiderShortRepaidPayload });
