import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const OrderCustomerLinkedPayload = z.object({ customer_id: CustomerId, order_id: z.string().min(1) }).strict();
export type OrderCustomerLinkedPayload = z.infer<typeof OrderCustomerLinkedPayload>;

export const OrderCustomerLinked = defineEvent({ eventType: 'OrderCustomerLinked', version: 1, payload: OrderCustomerLinkedPayload });
