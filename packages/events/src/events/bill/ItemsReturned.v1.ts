import { RETURN_REASONS } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { NonNegativeMinor, NoteId, PositiveMinor } from './parts.js';

// 05 v1.0.41 DB-12 (R10, R2-3, REFUND RULE; §6.13b, §6.29 stream bill): the approved return of units from a closed
// bill's live sale invoice — after its partial `InvoiceCredited` (`credit_invoice_id`, `return_id`) in the same
// transaction of the `return_items` approve. `credit_minor` = T(before) − T(after) of that invoice; `refunds` = the
// credit apportioned by the invoice's payment modes (the money goes out later with `RecordReturnRefund`). Ids and codes
// only: the note is in the hub-only `bill_texts` under `note_id` (H3-5). The bill stays CLOSED; no line or stock change.
export const ItemsReturnedPayload = z
  .object({
    return_id: z.string(),
    bill_id: z.string(),
    invoice_id: z.string(),
    credit_invoice_id: z.string(),
    lines: z.array(z.object({ order_item_id: z.string(), units: z.number().int().positive() }).strict()).min(1),
    credit_minor: NonNegativeMinor,
    refunds: z.array(z.object({ mode_id: z.string(), amount_minor: PositiveMinor }).strict()),
    reason_code: z.enum(RETURN_REASONS),
    note_id: NoteId,
    requester_staff_id: z.string(),
    approver_staff_id: z.string(),
    alert_id: z.string(),
  })
  .strict();
export type ItemsReturnedPayload = z.infer<typeof ItemsReturnedPayload>;

export const ItemsReturned = defineEvent({ eventType: 'ItemsReturned', version: 1, payload: ItemsReturnedPayload });
