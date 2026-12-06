import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SplitNo } from './parts.js';

// ⚠️ 05 v1.0.47 QA-10 (F13): the card marker taken off the bill (`CancelCardPayment`: "the card was not charged").
// `split_no` = the split the marker was on. A payment added to that split clears the marker in the fold, with no
// CardPaymentCleared.
export const CardPaymentClearedPayload = z
  .object({
    bill_id: z.string(),
    split_no: SplitNo,
    by_staff_id: z.string(),
  })
  .strict();
export type CardPaymentClearedPayload = z.infer<typeof CardPaymentClearedPayload>;

export const CardPaymentCleared = defineEvent({ eventType: 'CardPaymentCleared', version: 1, payload: CardPaymentClearedPayload });
