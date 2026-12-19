import { PAYMENT_CLASSES } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PositiveMinor, RateBp, SplitNo } from './parts.js';

// 05 §6.9, §6.29 (stream bill), H1-2, H1-20, B11: `has_reference` only — the reference text is in the hub-only
// `payment_references`, never here. `tendered_minor` only on a cash `in` (H2-28); `change_minor` = tendered − amount
// (cash only); both null otherwise. §5 CHECKs: amount > 0, tendered ≥ amount.
export const PaymentAddedPayload = z
  .object({
    payment_id: z.string(),
    bill_id: z.string(),
    split_no: SplitNo,
    mode_id: z.string(),
    payment_class: z.enum(PAYMENT_CLASSES),
    direction: z.enum(['in', 'out']),
    amount_minor: PositiveMinor,
    tendered_minor: PositiveMinor.nullable(),
    change_minor: z.number().int().nonnegative().nullable(),
    has_reference: z.boolean(),
    taken_by_staff_id: z.string(),
    shift_id: z.string(),
    // ⚠️ 05 v1.0.41 DB-4 (owner 2026-11-29 DESK-BUILD, R2; R29 additive): an `in` on a `static_qr` mode lands in To verify;
    // absent = not to verify.
    verify_state: z.literal('unverified').optional(),
    // ⚠️ 05 v1.0.41 DB-5 (R3; R29 additive): the counter card machine of a `card`-kind payment; absent on other kinds.
    card_machine_id: z.string().min(1).optional(),
    /** ⚠️ 05 v1.0.41 DB-27: the mode's `tax_rate_bp` when the payment was taken (R29 additive; absent on older
     *  payments = the mode's current rate). */
    tax_rate_bp: RateBp.optional(),
    /** ⚠️ 05 v1.0.41 DB-12 (R29 additive): an `out` that gives back a return's money (`RecordReturnRefund`); absent = not a refund */
    return_id: z.string().optional(),
    /** ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-2, R29 additive): the rider who collected it (every 12 #8 payment);
     *  absent on a desk payment */
    collected_by_staff_id: z.string().min(1).optional(),
  })
  .strict()
  .refine(
    (p) =>
      p.tendered_minor === null
        ? p.change_minor === null
        : p.payment_class === 'cash' && p.direction === 'in' && p.change_minor === p.tendered_minor - p.amount_minor,
    { message: 'tendered / change only on a cash in; change = tendered − amount', path: ['change_minor'] },
  )
  .refine((p) => p.return_id === undefined || p.direction === 'out', { message: 'return_id only on an out (DB-12)', path: ['return_id'] });
export type PaymentAddedPayload = z.infer<typeof PaymentAddedPayload>;

export const PaymentAdded = defineEvent({ eventType: 'PaymentAdded', version: 1, payload: PaymentAddedPayload });
