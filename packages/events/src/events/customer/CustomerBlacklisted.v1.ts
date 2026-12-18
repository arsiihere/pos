import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BlacklistReason, CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerBlacklistedPayload = z.object({ customer_id: CustomerId, entry_id: z.string().min(1), reason: BlacklistReason, has_note: z.boolean(), order_id: z.string().min(1).nullable() }).strict();
export type CustomerBlacklistedPayload = z.infer<typeof CustomerBlacklistedPayload>;

export const CustomerBlacklisted = defineEvent({ eventType: 'CustomerBlacklisted', version: 1, payload: CustomerBlacklistedPayload });
