import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BlacklistReason, CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
// ⚠️ Changed by 12 v1.5 (13 v1.2 row DR-16; R29 additive, no version bump): `alert_id` — the request whose answer
// applied this entry (01d apply rule); absent on #9 and on #4 `blacklist: true`.
export const CustomerBlacklistedPayload = z
  .object({ customer_id: CustomerId, entry_id: z.string().min(1), reason: BlacklistReason, has_note: z.boolean(), order_id: z.string().min(1).nullable(), alert_id: z.string().min(1).optional() })
  .strict();
export type CustomerBlacklistedPayload = z.infer<typeof CustomerBlacklistedPayload>;

export const CustomerBlacklisted = defineEvent({ eventType: 'CustomerBlacklisted', version: 1, payload: CustomerBlacklistedPayload });
