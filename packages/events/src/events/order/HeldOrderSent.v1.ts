import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 02b v1.0.38 S6b / 03a v1.2.14 §3.3: Send on a held round — its lines go to the kitchen now (the engine plans them,
// as at an ItemAdded that brought awaiting to 0). `SendHeldOrder` (02b §6) writes it.
// ⚠️ 02b v1.0.45 DN-B40 / 03a v1.2.18 LN-7 (QA2 D2-9): `promise_ms` — the round's promise planned at the send (the same rule as the
// accept promise); additive and optional (R29): absent on events written before v1.0.45 (no P, the v1.2.17 reading).
export const HeldOrderSentPayload = z.object({
  order_id: z.string(),
  promise_ms: z.number().int().optional(),
});
export type HeldOrderSentPayload = z.infer<typeof HeldOrderSentPayload>;

export const HeldOrderSent = defineEvent({ eventType: 'HeldOrderSent', version: 1, payload: HeldOrderSentPayload });
