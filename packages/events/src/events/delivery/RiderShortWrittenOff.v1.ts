import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, Minor } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #10, S-8: a manager writes off what is left (the note in delivery_texts). Stream 'delivery', stream_id = receivable_id.
export const RiderShortWrittenOffPayload = z
  .object({
    receivable_id: DeliveryId,
    write_off_id: DeliveryId,
    rider_staff_id: DeliveryId,
    amount_minor: Minor.min(1),
    reason_code: z.enum(['unrecoverable', 'left_job', 'other']),
    has_note: z.boolean(),
    business_date: BusinessDate,
  })
  .strict();
export type RiderShortWrittenOffPayload = z.infer<typeof RiderShortWrittenOffPayload>;

export const RiderShortWrittenOff = defineEvent({ eventType: 'RiderShortWrittenOff', version: 1, payload: RiderShortWrittenOffPayload });
