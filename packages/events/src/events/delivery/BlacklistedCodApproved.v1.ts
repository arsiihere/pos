import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId } from './parts.js';

// ⚠️ 12 v1.3 §6.1 permit events, §3.5 (G1-11), row D-1: a manager allowed cash on delivery for a blacklisted customer
// (the blacklisted_cod request's approve). Stream 'delivery', stream_id = the request's alert_id (row F-1). Usable only
// on its business_date, once (BlacklistedCodUsed, task 8).
export const BlacklistedCodApprovedPayload = z
  .object({ alert_id: DeliveryId, customer_id: DeliveryId, requester_id: DeliveryId, business_date: BusinessDate })
  .strict();
export type BlacklistedCodApprovedPayload = z.infer<typeof BlacklistedCodApprovedPayload>;

export const BlacklistedCodApproved = defineEvent({ eventType: 'BlacklistedCodApproved', version: 1, payload: BlacklistedCodApprovedPayload });
