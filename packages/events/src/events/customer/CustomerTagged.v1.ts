import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (L): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerTaggedPayload = z.object({ customer_id: CustomerId, tag_id: z.string().min(1) }).strict();
export type CustomerTaggedPayload = z.infer<typeof CustomerTaggedPayload>;

export const CustomerTagged = defineEvent({ eventType: 'CustomerTagged', version: 1, payload: CustomerTaggedPayload });
