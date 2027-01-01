import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DeliveryId, DoorOwedTo, DoorPaymentReason, DoorPaymentSource, Minor } from './parts.js';

// 12r v0.10 §6.3: a payment to the wallet or the card at the door, as the rider tapped it (#16), or as the counter found it
// (#17 row 10, `alert_id` = the approval). The number is hub state (`door_payment_proofs`), never here. The state it lands in
// is decided by the command (§3.7a rows 4, 5, 7, 8) and carried. Stream 'delivery', stream_id = the root order_id.
export const DoorPaymentRecordedPayload = z
  .object({
    door_payment_id: DeliveryId,
    order_id: DeliveryId,
    trip_id: DeliveryId,
    rider_staff_id: DeliveryId,
    mode_id: DeliveryId,
    shown_minor: Minor.min(1),
    state: z.enum(['live', 'unmatched']),
    reason: DoorPaymentReason.optional(),
    owed_to: DoorOwedTo.optional(),
    source: DoorPaymentSource,
    has_reference: z.boolean(),
    /** ⚠️ v0.12 second round (PH-2, QA R-58): the phone has a picture for it; absent = none, or an app that does not say */
    with_photo: z.boolean().optional(),
    recorded_at: z.number().int(),
    alert_id: DeliveryId.optional(),
  })
  .strict()
  .refine((p) => (p.state === 'live') === (p.reason === undefined), { path: ['reason'], message: 'a reason is set exactly on an unmatched payment' });
export type DoorPaymentRecordedPayload = z.infer<typeof DoorPaymentRecordedPayload>;

export const DoorPaymentRecorded = defineEvent({ eventType: 'DoorPaymentRecorded', version: 1, payload: DoorPaymentRecordedPayload });
