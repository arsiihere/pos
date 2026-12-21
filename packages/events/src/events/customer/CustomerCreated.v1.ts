import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId, CustomerName, CustomerSource, PhoneDigits } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerCreatedPayload = z.object({ customer_id: CustomerId, name: CustomerName.nullable(), phone: PhoneDigits, source: CustomerSource, order_id: z.string().min(1).nullable() }).strict();
export type CustomerCreatedPayload = z.infer<typeof CustomerCreatedPayload>;

export const CustomerCreated = defineEvent({ eventType: 'CustomerCreated', version: 1, payload: CustomerCreatedPayload });
