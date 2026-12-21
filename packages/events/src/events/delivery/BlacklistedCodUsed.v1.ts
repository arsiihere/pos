import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId } from './parts.js';

// ⚠️ 12 v1.3 §6.1 permit events: a BlacklistedCodApproved permit spent on one order (once). Stream 'delivery', stream_id = the permit's alert_id.
export const BlacklistedCodUsedPayload = z
  .object({
    alert_id: DeliveryId,
    order_id: DeliveryId,
  })
  .strict();
export type BlacklistedCodUsedPayload = z.infer<typeof BlacklistedCodUsedPayload>;

export const BlacklistedCodUsed = defineEvent({ eventType: 'BlacklistedCodUsed', version: 1, payload: BlacklistedCodUsedPayload });
