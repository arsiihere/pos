import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PaymentVerifiedPayload } from './PaymentVerified.v1.js';
import { VERIFY_OUTCOMES_V2 } from './PaymentVerified.v2.js';
import { NOT_RECEIVED_REASONS } from './PaymentRemoved.v2.js';

// ⚠️ Changed by 12r v0.10 (§6.3 – §6.4, 05 v1.0.107 row B-1 (d)): the answer on a payment taken at the door carries who bears a
// "Not received" (`charge`), the "too much" owed to the customer after it (`door_owed_minor`, set on every answer on a door
// payment and on no other), the amount found when it came under another number (`door_seen_minor`) and this order's other
// door payment that was the real one (`found_door_payment_id`). `shift_closed_at` = when the shift that took it closed (null =
// still open), so the fold can tell the cashier's shift from "after close" (DP-12b) without reading another projection. Never a number. The upcaster v2 -> v3 is the identity.
export const VERIFY_CHARGES = ['cashier', 'rider', 'restaurant'] as const;

export const PaymentVerifiedPayloadV3 = PaymentVerifiedPayload.extend({
  outcome: z.enum(VERIFY_OUTCOMES_V2),
  reason_code: z.enum(NOT_RECEIVED_REASONS).optional(),
  amount_minor: z.number().int().min(0).optional(),
  // ⚠️ 12r v0.12 DP-12, 12-Q70 (additive): the "too much" the customer already got back in cash: gone as well, so the whole loss of
  // this answer is `amount_minor` + this. Absent = nothing was given back (and in every event of before).
  given_back_minor: z.number().int().min(1).optional(),
  charge: z.enum(VERIFY_CHARGES).optional(),
  door_owed_minor: z.number().int().min(0).optional(),
  door_seen_minor: z.number().int().min(0).optional(),
  found_door_payment_id: z.string().optional(),
  shift_closed_at: z.number().int().nullable().optional(),
})
  .strict()
  .refine((p) => (p.outcome === 'not_received') === (p.reason_code !== undefined && p.amount_minor !== undefined), {
    message: 'reason_code and amount_minor are set exactly on a not_received answer',
    path: ['reason_code'],
  })
  .refine((p) => (p.charge !== undefined) === (p.outcome === 'not_received' && p.door_owed_minor !== undefined), {
    message: 'charge is set exactly on a not_received answer on a door payment',
    path: ['charge'],
  })
  .refine((p) => p.given_back_minor === undefined || p.charge !== undefined, {
    message: 'given_back_minor only on a not_received answer on a door payment',
    path: ['given_back_minor'],
  })
  .refine((p) => (p.door_owed_minor === undefined) === (p.shift_closed_at === undefined), {
    message: 'shift_closed_at is set exactly on a door payment',
    path: ['shift_closed_at'],
  })
  .refine((p) => (p.door_seen_minor === undefined && p.found_door_payment_id === undefined) || (p.outcome === 'verified' && p.door_owed_minor !== undefined), {
    message: 'found only with a received door payment',
    path: ['door_seen_minor'],
  });
export type PaymentVerifiedPayloadV3 = z.infer<typeof PaymentVerifiedPayloadV3>;

export const PaymentVerifiedV3 = defineEvent({
  eventType: 'PaymentVerified',
  version: 3,
  payload: PaymentVerifiedPayloadV3,
  upcastFromPrevious: (prev) => prev as PaymentVerifiedPayloadV3,
});
