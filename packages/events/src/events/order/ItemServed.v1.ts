import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 03a §4.2, §3 #12. 03a v1.2 Q-6: source 'zone' (served from a zone, no engine line) and optional served_at.
export const ItemServedPayload = z.object({
  order_item_ids: z.array(z.string()).min(1),
  source: z.enum(['tap', 'estimated', 'zone']),
  served_at: z.number().int().optional(),
  // ⚠️ 03b v1.0.29 KQ14-1 (02a v1.1.20 DN-58, QA14-14; additive, no version bump, R29): a line of a bill returned in
  // full while not yet served is closed by the return's approval (`source: 'estimated'`, no money) — the kitchen
  // screens, the Pass and the station's paper say "Refunded · don't cook". Absent = a real or estimated serve.
  reason: z.literal('refunded').optional(),
  // ⚠️ 03b v1.0.29 KQ14-1: stamped inside the return's approval (01d §3.5: every draft of an apply carries it); folds ignore it.
  alert_id: z.string().optional(),
});
export type ItemServedPayload = z.infer<typeof ItemServedPayload>;

export const ItemServed = defineEvent({ eventType: 'ItemServed', version: 1, payload: ItemServedPayload });
