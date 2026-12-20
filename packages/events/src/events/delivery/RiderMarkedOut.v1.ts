import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId } from './parts.js';

// ⚠️ 12 v1.5 DR-15 #15: a rider marked out for the business day. Stream 'delivery', stream_id `rider:<staff_id>`.
export const RiderMarkedOutPayload = z
  .object({
    rider_staff_id: DeliveryId,
    business_date: BusinessDate,
  })
  .strict();
export type RiderMarkedOutPayload = z.infer<typeof RiderMarkedOutPayload>;

export const RiderMarkedOut = defineEvent({ eventType: 'RiderMarkedOut', version: 1, payload: RiderMarkedOutPayload });
