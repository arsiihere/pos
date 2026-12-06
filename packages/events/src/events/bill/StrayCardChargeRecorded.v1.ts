import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PositiveMinor } from './parts.js';

// ⚠️ 05 v1.0.48 R2-Q1 (QB-1, R2-1; lead 2026-11-30 DESK QA2): "Yes, it was charged" on a bill already paid or closed
// never fails silently — `RecordStrayCardCharge` records the card money that came in on the machine (stream bill, the
// bill it was charged for). Counted in the shift's card line (`shifts` fold: an `in` of `mode_id` on `shift_id` by
// `by_staff_id`) and in the machine's settlement POS total. `has_reference` only — the reference text is in the
// hub-only `payment_references` under `charge_id` (H1-20 privacy, as PaymentAdded). Not a bill payment.
export const StrayCardChargeRecordedPayload = z
  .object({
    charge_id: z.string(),
    bill_id: z.string(),
    mode_id: z.string(),
    amount_minor: PositiveMinor,
    card_machine_id: z.string().min(1),
    has_reference: z.boolean(),
    shift_id: z.string(),
    by_staff_id: z.string(),
    device_id: z.string(),
    /** the urgent `stray_card_charge` alert raised with it */
    alert_id: z.string(),
  })
  .strict();
export type StrayCardChargeRecordedPayload = z.infer<typeof StrayCardChargeRecordedPayload>;

export const StrayCardChargeRecorded = defineEvent({ eventType: 'StrayCardChargeRecorded', version: 1, payload: StrayCardChargeRecordedPayload });
