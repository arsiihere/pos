import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, Minor, NonNegativeMinor, NoteId } from '../bill/parts.js';

// ⚠️ 05 v1.0.41 DB-5 (owner 2026-11-29 DESK-BUILD, R3): a card machine's settlement total for the business day, typed by
// a manager (stream hub, id branch_id). `pos_total_minor` = Σ net card-kind payments of the day on that machine;
// difference = machine − POS. Re-recording before the close replaces it (fold `card_settlements`).
export const CardSettlementRecordedPayload = z
  .object({
    business_date: BusinessDate,
    machine_id: z.string().min(1),
    pos_total_minor: Minor,
    machine_total_minor: NonNegativeMinor,
    difference_minor: Minor,
    by_staff_id: z.string(),
    note_id: NoteId,
  })
  .strict()
  .refine((p) => p.difference_minor === p.machine_total_minor - p.pos_total_minor, {
    message: 'difference = machine − POS',
    path: ['difference_minor'],
  });
export type CardSettlementRecordedPayload = z.infer<typeof CardSettlementRecordedPayload>;

export const CardSettlementRecorded = defineEvent({
  eventType: 'CardSettlementRecorded',
  version: 1,
  payload: CardSettlementRecordedPayload,
});
