import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId } from './parts.js';

// ⚠️ 12 v1.5 DR-6 #13: a rider slip reprinted. Stream 'delivery', stream_id = the root order_id.
export const RiderSlipReprintedPayload = z
  .object({
    order_id: DeliveryId,
    reprint_id: DeliveryId,
  })
  .strict();
export type RiderSlipReprintedPayload = z.infer<typeof RiderSlipReprintedPayload>;

export const RiderSlipReprinted = defineEvent({ eventType: 'RiderSlipReprinted', version: 1, payload: RiderSlipReprintedPayload });
