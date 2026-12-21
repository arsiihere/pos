import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P (12 dispatch, A-4)): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerAddressUsedPayload = z.object({ customer_id: CustomerId, address_id: z.string().min(1), order_id: z.string().min(1) }).strict();
export type CustomerAddressUsedPayload = z.infer<typeof CustomerAddressUsedPayload>;

export const CustomerAddressUsed = defineEvent({ eventType: 'CustomerAddressUsed', version: 1, payload: CustomerAddressUsedPayload });
