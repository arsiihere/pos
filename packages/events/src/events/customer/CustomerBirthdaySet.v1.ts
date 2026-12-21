import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (L): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerBirthdaySetPayload = z.object({
    customer_id: CustomerId,
    day: z.number().int().min(1).max(31).nullable(),
    month: z.number().int().min(1).max(12).nullable(),
    year: z.number().int().min(1900).max(2100).nullable(),
  }).strict();
export type CustomerBirthdaySetPayload = z.infer<typeof CustomerBirthdaySetPayload>;

export const CustomerBirthdaySet = defineEvent({ eventType: 'CustomerBirthdaySet', version: 1, payload: CustomerBirthdaySetPayload });
