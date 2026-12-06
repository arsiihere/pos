import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 02b v1.0.38 S6b / 03a v1.2.14 §3.3: Send on a held round — its lines go to the kitchen now (the engine plans them,
// as at an ItemAdded that brought awaiting to 0). `SendHeldOrder` (02b §6) writes it.
export const HeldOrderSentPayload = z.object({
  order_id: z.string(),
});
export type HeldOrderSentPayload = z.infer<typeof HeldOrderSentPayload>;

export const HeldOrderSent = defineEvent({ eventType: 'HeldOrderSent', version: 1, payload: HeldOrderSentPayload });
