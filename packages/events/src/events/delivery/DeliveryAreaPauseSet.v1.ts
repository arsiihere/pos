import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId } from './parts.js';

// ⚠️ 12 v1.5 DR-5 #12: an area paused until `until_ms` (null lifts). Stream 'delivery', stream_id `area:<area_id>`.
export const DeliveryAreaPauseSetPayload = z
  .object({
    area_id: DeliveryId,
    until_ms: z.number().int().nullable(),
  })
  .strict();
export type DeliveryAreaPauseSetPayload = z.infer<typeof DeliveryAreaPauseSetPayload>;

export const DeliveryAreaPauseSet = defineEvent({ eventType: 'DeliveryAreaPauseSet', version: 1, payload: DeliveryAreaPauseSetPayload });
