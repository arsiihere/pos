import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerAddressRemovedPayload = z.object({ customer_id: CustomerId, address_id: z.string().min(1), reason: z.enum(['removed', 'evicted']) }).strict();
export type CustomerAddressRemovedPayload = z.infer<typeof CustomerAddressRemovedPayload>;

export const CustomerAddressRemoved = defineEvent({ eventType: 'CustomerAddressRemoved', version: 1, payload: CustomerAddressRemovedPayload });
