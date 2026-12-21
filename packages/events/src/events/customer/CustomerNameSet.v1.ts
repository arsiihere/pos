import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId, CustomerName, CustomerSource } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerNameSetPayload = z.object({ customer_id: CustomerId, name: CustomerName, source: CustomerSource }).strict();
export type CustomerNameSetPayload = z.infer<typeof CustomerNameSetPayload>;

export const CustomerNameSet = defineEvent({ eventType: 'CustomerNameSet', version: 1, payload: CustomerNameSetPayload });
