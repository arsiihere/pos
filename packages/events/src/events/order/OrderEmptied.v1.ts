import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 21 §4: the last live dish of an order went to another one (stream order, id = the emptied order). Its folds set the
// columns a cancellation sets, plus where it went.
export const OrderEmptiedPayload = z
  .strictObject({ order_id: z.string(), moved_to_order_id: z.string(), change_id: z.string() })
  .refine((p) => p.order_id !== p.moved_to_order_id, { path: ['moved_to_order_id'], message: 'an order does not move to itself' });
export type OrderEmptiedPayload = z.infer<typeof OrderEmptiedPayload>;

export const OrderEmptied = defineEvent({ eventType: 'OrderEmptied', version: 1, payload: OrderEmptiedPayload });
