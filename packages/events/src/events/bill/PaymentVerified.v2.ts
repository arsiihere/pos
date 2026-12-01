import { VERIFY_OUTCOMES } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PaymentVerifiedPayload } from './PaymentVerified.v1.js';
import { NOT_RECEIVED_REASONS } from './PaymentRemoved.v2.js';

// ⚠️ 05 v1.0.50 S5 (owner 2026-11-30 DESK simplify): "Not received" never reopens a bill — the manager's answer marks
// the wallet payment `not_received` (the payment stays, the bill stays closed) and books a shortage on the shift that
// took it. `outcome` gains `not_received`; with it `reason_code` (the verifier's reason) and `amount_minor` (the
// payment's amount, for the one trail row) — set exactly on a `not_received` answer. v1 keeps its stored shape; the
// upcaster v1 -> v2 is the identity (every v1 outcome is a v2 outcome; no v1 has the new keys).
export const VERIFY_OUTCOMES_V2 = [...VERIFY_OUTCOMES, 'not_received'] as const;

export const PaymentVerifiedPayloadV2 = PaymentVerifiedPayload.extend({
  outcome: z.enum(VERIFY_OUTCOMES_V2),
  reason_code: z.enum(NOT_RECEIVED_REASONS).optional(),
  amount_minor: z.number().int().min(0).optional(),
})
  .strict()
  .refine((p) => (p.outcome === 'not_received') === (p.reason_code !== undefined && p.amount_minor !== undefined), {
    message: 'reason_code and amount_minor are set exactly on a not_received answer',
    path: ['reason_code'],
  });
export type PaymentVerifiedPayloadV2 = z.infer<typeof PaymentVerifiedPayloadV2>;

export const PaymentVerifiedV2 = defineEvent({
  eventType: 'PaymentVerified',
  version: 2,
  payload: PaymentVerifiedPayloadV2,
  upcastFromPrevious: (prev) => prev as PaymentVerifiedPayloadV2,
});
