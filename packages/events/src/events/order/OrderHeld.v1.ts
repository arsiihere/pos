import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 02b v1.0.38 S6b / 03a v1.2.14 §3.3 (lead 2026-12-01, R4-4): a round held from the tablet / desk on an EXISTING open
// dine-in or parking bill goes to the hub as an order whose lines are HELD — on the bill (total, desk, check bill,
// customer display), never planned or fired by the engine until `HeldOrderSent` (Send) or the bill's Paid (05 S6 fires
// them, "PAID"). Appended by SubmitOrder { hold: true } right after its OrderPlaced, before its ItemAdded.
export const OrderHeldPayload = z.object({
  order_id: z.string(),
  // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7): the chained "naan after karahi" round; absent = a plain held round
  after: z.literal('karahi').optional(),
});
export type OrderHeldPayload = z.infer<typeof OrderHeldPayload>;

export const OrderHeld = defineEvent({ eventType: 'OrderHeld', version: 1, payload: OrderHeldPayload });
