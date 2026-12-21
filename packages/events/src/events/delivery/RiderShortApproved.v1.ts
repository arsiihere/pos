import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, Minor } from './parts.js';

// ⚠️ 12 v1.3 §3.8 S-7, row D-1: a manager approved a rider's short at settle (the rider_short request's approve), with
// the decision `book_as_owed` from AnswerRequest.decision_values. Stream 'delivery', stream_id = the request's alert_id
// (row F-1); shift_id = the raising (settling) shift (D6-n8). The re-send of SettleRider must match it (S-7).
export const RiderShortApprovedPayload = z
  .object({
    alert_id: DeliveryId,
    rider_staff_id: DeliveryId,
    requester_id: DeliveryId,
    shift_id: DeliveryId,
    order_ids: z.array(DeliveryId).max(30),
    trip_ids: z.array(DeliveryId).max(30),
    given_minor: Minor,
    should_minor: Minor,
    short_minor: Minor,
    book_as_owed: z.boolean(),
    business_date: BusinessDate,
  })
  .strict();
export type RiderShortApprovedPayload = z.infer<typeof RiderShortApprovedPayload>;

export const RiderShortApproved = defineEvent({ eventType: 'RiderShortApproved', version: 1, payload: RiderShortApprovedPayload });
