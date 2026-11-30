import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SplitNo } from './parts.js';

// ⚠️ 05 v1.0.49 QC-3 (owner 2026-11-30, R2-Q1 follow-up): a stuck card machine released by someone other than the
// holding device — `CancelCardPayment` from another device by a holder of `close-shift-for-others`. Appended after the
// `CardPaymentCleared` that takes the marker off (that event still clears it; this one is the money-trail fact,
// audit action `card_machine_released`). The releaser is `by_staff_id` and the envelope's device; the lock it ended:
// the machine, the split, the holding device and staff and since when (the marker's CardPaymentStarted). Ids only.
// The holder's own cancel appends none.
export const CardMachineReleasedPayload = z
  .object({
    bill_id: z.string(),
    split_no: SplitNo,
    card_machine_id: z.string().min(1),
    holder_device_id: z.string(),
    holder_staff_id: z.string(),
    /** when the card went on the machine (the marker's CardPaymentStarted occurred_at) */
    since: z.number().int(),
    by_staff_id: z.string(),
  })
  .strict();
export type CardMachineReleasedPayload = z.infer<typeof CardMachineReleasedPayload>;

export const CardMachineReleased = defineEvent({ eventType: 'CardMachineReleased', version: 1, payload: CardMachineReleasedPayload });
