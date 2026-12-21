import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (L): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerNoteSetPayload = z.object({ customer_id: CustomerId, has_note: z.boolean() }).strict();
export type CustomerNoteSetPayload = z.infer<typeof CustomerNoteSetPayload>;

export const CustomerNoteSet = defineEvent({ eventType: 'CustomerNoteSet', version: 1, payload: CustomerNoteSetPayload });
