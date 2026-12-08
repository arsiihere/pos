import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 05 v1.0.72 QA14-12 (lead ruling, Option 1): the cashier holding a bill's pay hold answered "Remove from bill" for
// its held (never sent) round. The lines themselves are taken off by 02b `RemoveItems` (`ItemRemoved`, the existing
// unsent-line removal, no new money path); this is the money-trail fact (audit action `held_removed`): the bill, the
// order, which lines (parts) and units, the amount taken off the bill, and who. Ids and integers only.
export const HeldLinesRemovedPayload = z
  .object({
    bill_id: z.string(),
    order_id: z.string(),
    lines: z.array(z.object({ order_item_id: z.string(), units: z.number().int().positive() }).strict()).min(1),
    amount_minor: z.number().int().nonnegative(),
    by_staff_id: z.string(),
  })
  .strict();
export type HeldLinesRemovedPayload = z.infer<typeof HeldLinesRemovedPayload>;

export const HeldLinesRemoved = defineEvent({ eventType: 'HeldLinesRemoved', version: 1, payload: HeldLinesRemovedPayload });
