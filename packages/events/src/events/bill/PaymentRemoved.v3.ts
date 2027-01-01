import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PaymentRemovedPayload } from './PaymentRemoved.v1.js';
import { NOT_RECEIVED_REASONS, PAYMENT_REMOVE_REASONS_V2 } from './PaymentRemoved.v2.js';

// ⚠️ 05 v1.0.56 L4 (lead 2026-12-02, S3 restored; F D46 enum rule): `reason_code` gains `own_payment` — the holder
// removed their OWN part payment on an open bill with one tap and was asked no reason. The trail reads "Removed by
// <name> (own payment)", never an invented reason. v1 / v2 keep their stored shapes; the upcaster v2 -> v3 is the
// identity (every v2 code is a v3 code).
export const PAYMENT_REMOVE_REASONS_V3 = [...PAYMENT_REMOVE_REASONS_V2, 'own_payment'] as const;

export const PaymentRemovedPayloadV3 = PaymentRemovedPayload.extend({
  reason_code: z.enum(PAYMENT_REMOVE_REASONS_V3),
  not_received_reason: z.enum(NOT_RECEIVED_REASONS).optional(),
  // ⚠️ Changed by 12r v0.10 (§5, R29 additive): the open business day, set when the payment carries an open Rider charge
  // (DP-12b): the fold lifts it, and its move is a line of that day
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})
  .strict()
  .refine((p) => (p.reason_code === 'payment_not_received') === (p.not_received_reason !== undefined), {
    message: 'not_received_reason is set exactly on a payment_not_received removal',
    path: ['not_received_reason'],
  })
  .refine((p) => p.reason_code !== 'own_payment' || (p.direction === 'in' && p.taken_by_staff_id !== '' && (p.approver_staff_id ?? null) === null), {
    message: 'own_payment is the taker removing their own payment in, never an approved removal',
    path: ['reason_code'],
  });
export type PaymentRemovedPayloadV3 = z.infer<typeof PaymentRemovedPayloadV3>;

export const PaymentRemovedV3 = defineEvent({
  eventType: 'PaymentRemoved',
  version: 3,
  payload: PaymentRemovedPayloadV3,
  upcastFromPrevious: (prev) => prev as PaymentRemovedPayloadV3,
});
