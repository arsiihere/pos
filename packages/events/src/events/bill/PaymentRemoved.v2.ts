import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PaymentRemovedPayload } from './PaymentRemoved.v1.js';

// ⚠️ 05 v1.0.47 R-Q4 (QA-6; lead + owner 2026-11-29 DESK QA1; F D46 enum rule): `reason_code` gains
// `payment_not_received` — VerifyPayment { outcome: 'not_received' } removes the wallet payment that never arrived.
// With it, `not_received_reason` (the verifier's reason: `not_in_account` · `wrong_amount` · `other`; the note, if any,
// in `bill_texts` under the payment_id as every removal's, H3-5) — set exactly when the reason is payment_not_received.
// v1 keeps its stored shape; the upcaster v1 -> v2 is the identity (every v1 code is a v2 code; no v1 has the key).
export const PAYMENT_REMOVE_REASONS_V2 = ['wrong_mode', 'wrong_amount', 'customer_changed', 'other', 'payment_not_received'] as const;
export const NOT_RECEIVED_REASONS = ['not_in_account', 'wrong_amount', 'other'] as const;

export const PaymentRemovedPayloadV2 = PaymentRemovedPayload.extend({
  reason_code: z.enum(PAYMENT_REMOVE_REASONS_V2),
  not_received_reason: z.enum(NOT_RECEIVED_REASONS).optional(),
})
  .strict()
  .refine((p) => (p.reason_code === 'payment_not_received') === (p.not_received_reason !== undefined), {
    message: 'not_received_reason is set exactly on a payment_not_received removal',
    path: ['not_received_reason'],
  });
export type PaymentRemovedPayloadV2 = z.infer<typeof PaymentRemovedPayloadV2>;

export const PaymentRemovedV2 = defineEvent({
  eventType: 'PaymentRemoved',
  version: 2,
  payload: PaymentRemovedPayloadV2,
  upcastFromPrevious: (prev) => prev as PaymentRemovedPayloadV2,
});
