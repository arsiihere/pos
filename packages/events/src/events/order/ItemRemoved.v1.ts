import { VOID_REASON_CODES } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 03a §4.2: stage 1 removal (02). 03a v1.2 Q-4: optional `units` (absent = the whole line).
export const ItemRemovedPayload = z.object({
  order_item_id: z.string(),
  units: z.number().int().min(1).optional(),
  // ⚠️ 02b v1.0.64 DN-B90 (05 v1.0.93 D7F-4): additive, no version bump (R29) — why, when the removal took the order's
  // last live line (the order is cancelled); 04's reason codes, the note as ItemVoided's
  reason_code: z.enum(VOID_REASON_CODES).optional(),
  note: z.string().max(200).nullable().optional(),
  // 21 §4: the delivery charge of an order that changed its type; no staff reason (the list of void reasons stays as it is)
  cause: z.literal('order_change').optional(),
});
export type ItemRemovedPayload = z.infer<typeof ItemRemovedPayload>;

export const ItemRemoved = defineEvent({ eventType: 'ItemRemoved', version: 1, payload: ItemRemovedPayload });
