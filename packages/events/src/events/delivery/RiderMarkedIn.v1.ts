import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId } from './parts.js';

// ⚠️ 12 v1.5 DR-15 #15: a rider marked in for the business day. Stream 'delivery', stream_id `rider:<staff_id>`.
export const RiderMarkedInPayload = z
  .object({
    rider_staff_id: DeliveryId,
    business_date: BusinessDate,
  })
  .strict();
export type RiderMarkedInPayload = z.infer<typeof RiderMarkedInPayload>;

export const RiderMarkedIn = defineEvent({ eventType: 'RiderMarkedIn', version: 1, payload: RiderMarkedInPayload });
