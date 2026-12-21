import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId, Minor } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #2, R-1 – R-8: a rider leaves with 1..max roots. shift_id = the float's shift, absent with no float (H4-m9). Stream 'delivery', stream_id = trip_id.
export const TripDispatchedPayload = z
  .object({
    trip_id: DeliveryId,
    rider_staff_id: DeliveryId,
    order_ids: z.array(DeliveryId).min(1).max(30),
    float_minor: Minor,
    shift_id: DeliveryId.optional(),
  })
  .strict();
export type TripDispatchedPayload = z.infer<typeof TripDispatchedPayload>;

export const TripDispatched = defineEvent({ eventType: 'TripDispatched', version: 1, payload: TripDispatchedPayload });
