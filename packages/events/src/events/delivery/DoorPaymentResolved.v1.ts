import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId } from './parts.js';

// 12r v0.10 §6.3 #19: a manager closed a door payment with a note and no cash; the note is in `door_payment_proofs`.
// Stream 'delivery', stream_id = the root order_id.
export const DoorPaymentResolvedPayload = z.object({ door_payment_id: DeliveryId, order_id: DeliveryId, has_note: z.boolean(), business_date: BusinessDate }).strict();
export type DoorPaymentResolvedPayload = z.infer<typeof DoorPaymentResolvedPayload>;

export const DoorPaymentResolved = defineEvent({ eventType: 'DoorPaymentResolved', version: 1, payload: DoorPaymentResolvedPayload });
