import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SplitNo } from './parts.js';

// ⚠️ 05 v1.0.47 QA-10 (F13; lead + owner 2026-11-29 DESK QA1): "card on the machine" lives on the hub — the cashier
// put a split's card payment on a card machine (`StartCardPayment`); the marker survives a reload and another desk
// sees it. Cleared by `CardPaymentCleared` (CancelCardPayment) or by a payment added to that split (the billing fold).
// Ids only (no names): the bill view joins the device's name and the directory's.
export const CardPaymentStartedPayload = z
  .object({
    bill_id: z.string(),
    split_no: SplitNo,
    card_machine_id: z.string(),
    by_staff_id: z.string(),
    device_id: z.string(),
  })
  .strict();
export type CardPaymentStartedPayload = z.infer<typeof CardPaymentStartedPayload>;

export const CardPaymentStarted = defineEvent({ eventType: 'CardPaymentStarted', version: 1, payload: CardPaymentStartedPayload });
