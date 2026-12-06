import { VERIFY_OUTCOMES } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { NoteId } from './parts.js';

// ⚠️ 05 v1.0.41 DB-4 (owner 2026-11-29 DESK-BUILD, R2): a manager's To verify answer on a live `static_qr` payment
// (stream bill). A later answer replaces an earlier one (fold `payment_verifications`). No note text (H3-5): `note_id`
// points at `bill_texts`, null when there is none.
export const PaymentVerifiedPayload = z
  .object({
    payment_id: z.string(),
    bill_id: z.string(),
    outcome: z.enum(VERIFY_OUTCOMES),
    by_staff_id: z.string(),
    note_id: NoteId,
  })
  .strict();
export type PaymentVerifiedPayload = z.infer<typeof PaymentVerifiedPayload>;

export const PaymentVerified = defineEvent({ eventType: 'PaymentVerified', version: 1, payload: PaymentVerifiedPayload });
