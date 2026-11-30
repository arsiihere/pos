import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 05 v1.0.48 QB-13 (R2-34; lead correction 2026-11-30): a dine-in / parking bill paid while some of its food was not
// yet sent to the kitchen, with the cashier's choice "pack": the money is taken, the lines keep their planned firing and
// their kitchen ticket prints "PAID - PACK". Stream bill; ids only. Audit action `unsent_packed`.
export const UnsentLinesPackedPayload = z
  .object({
    bill_id: z.string(),
    order_item_ids: z.array(z.string()).min(1).max(200),
    by_staff_id: z.string(),
  })
  .strict();
export type UnsentLinesPackedPayload = z.infer<typeof UnsentLinesPackedPayload>;

export const UnsentLinesPacked = defineEvent({ eventType: 'UnsentLinesPacked', version: 1, payload: UnsentLinesPackedPayload });
