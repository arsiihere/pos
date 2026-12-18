import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerBlacklistLiftedPayload = z.object({ customer_id: CustomerId, lift_id: z.string().min(1), entry_ids: z.array(z.string().min(1)).min(1), has_note: z.literal(true) }).strict();
export type CustomerBlacklistLiftedPayload = z.infer<typeof CustomerBlacklistLiftedPayload>;

export const CustomerBlacklistLifted = defineEvent({ eventType: 'CustomerBlacklistLifted', version: 1, payload: CustomerBlacklistLiftedPayload });
