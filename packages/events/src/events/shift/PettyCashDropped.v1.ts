import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PositiveMinor } from '../bill/parts.js';

// ⚠️ 05 v1.0.41 DB-9 (owner 2026-11-29 R7, R2-12): a cash drop to the safe — petty kind `drop` on the cashier's own
// shift, always approved by a manager (`alert_id` / `approver_staff_id` set). Not an expense: no category, no
// recipient, no paid-to. `bag_no` (≤ 20, the safe bag's number) or null. The note, if any, is in `bill_texts` under
// `entry_id` (H3-5, as every petty entry), so the event has `has_note` only. Moves the shift's expected cash by −amount.
export const PettyCashDroppedPayload = z
  .object({
    entry_id: z.string(),
    shift_id: z.string(),
    amount_minor: PositiveMinor,
    bag_no: z.string().max(20).nullable(),
    has_note: z.boolean(),
    requester_staff_id: z.string(),
    approver_staff_id: z.string().nullable(),
    alert_id: z.string().nullable(),
  })
  .strict();
export type PettyCashDroppedPayload = z.infer<typeof PettyCashDroppedPayload>;

export const PettyCashDropped = defineEvent({ eventType: 'PettyCashDropped', version: 1, payload: PettyCashDroppedPayload });
