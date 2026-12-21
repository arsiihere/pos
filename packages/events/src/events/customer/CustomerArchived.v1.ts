import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (L): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerArchivedPayload = z.object({ customer_id: CustomerId, reason: z.enum(['privacy_request', 'duplicate', 'other']) }).strict();
export type CustomerArchivedPayload = z.infer<typeof CustomerArchivedPayload>;

export const CustomerArchived = defineEvent({ eventType: 'CustomerArchived', version: 1, payload: CustomerArchivedPayload });
