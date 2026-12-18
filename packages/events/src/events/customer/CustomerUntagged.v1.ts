import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (L): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerUntaggedPayload = z.object({ customer_id: CustomerId, tag_id: z.string().min(1) }).strict();
export type CustomerUntaggedPayload = z.infer<typeof CustomerUntaggedPayload>;

export const CustomerUntagged = defineEvent({ eventType: 'CustomerUntagged', version: 1, payload: CustomerUntaggedPayload });
