import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 21 R-2, §4: "Pack" is a mark on a dish, set or taken away (stream order, id = the dishes' order).
export const LinesPackSetPayload = z
  .strictObject({ order_id: z.string(), order_item_ids: z.array(z.string()).min(1), pack: z.boolean() })
  .refine((p) => new Set(p.order_item_ids).size === p.order_item_ids.length, { path: ['order_item_ids'], message: 'a dish is named once' });
export type LinesPackSetPayload = z.infer<typeof LinesPackSetPayload>;

export const LinesPackSet = defineEvent({ eventType: 'LinesPackSet', version: 1, payload: LinesPackSetPayload });
