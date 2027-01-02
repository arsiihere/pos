import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 12 v1.3 CH-2 (02b row Q-1 (f), v1.0.69): re-price a delivery charge line — on a charge line only (stream order, id
// the line's order_id). reason 'delivery_area' (an address change, #5) or 'manager' (#6, the reason text in
// delivery_texts under note_id), 'order_change' (21 §4: dishes left or joined the delivery). Folded by 02b's projection with task 7b.
export const LinePriceSetPayload = z
  .object({
    order_item_id: z.string().min(1),
    price_minor: z.number().int().min(0),
    reason: z.enum(['delivery_area', 'manager', 'order_change']),
    note_id: z.string().min(1).nullable(),
  })
  .strict();
export type LinePriceSetPayload = z.infer<typeof LinePriceSetPayload>;

export const LinePriceSet = defineEvent({ eventType: 'LinePriceSet', version: 1, payload: LinePriceSetPayload });
