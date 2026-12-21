import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, Minor } from './parts.js';

// ⚠️ 12 v1.3 §3.8 S-8: an approved short booked as the rider's debt (rider_receivables). shift_id = the settling shift. Stream 'delivery', stream_id = receivable_id (hub-minted).
export const RiderShortBookedPayload = z
  .object({
    receivable_id: DeliveryId,
    settlement_id: DeliveryId,
    rider_staff_id: DeliveryId,
    shift_id: DeliveryId,
    amount_minor: Minor.min(1),
    alert_id: DeliveryId,
    business_date: BusinessDate,
  })
  .strict();
export type RiderShortBookedPayload = z.infer<typeof RiderShortBookedPayload>;

export const RiderShortBooked = defineEvent({ eventType: 'RiderShortBooked', version: 1, payload: RiderShortBookedPayload });
