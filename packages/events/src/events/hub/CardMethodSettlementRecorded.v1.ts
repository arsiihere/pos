import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, Minor, NonNegativeMinor, NoteId } from '../bill/parts.js';

// ⚠️ 05 v1.0.50 S1 (owner 2026-11-30 DESK simplify): the day-close card check — one typed total per card METHOD (a
// `card`-kind payment mode, e.g. "Card · HBL") for the business day, typed by a manager (stream hub, id branch_id).
// `pos_total_minor` = Σ net payments of the day on that mode; difference = typed − POS. Re-recording before the close
// replaces it (fold `card_method_settlements`). Replaces the machine-keyed CardSettlementRecorded (kept readable, R29;
// no projection folds it any more).
export const CardMethodSettlementRecordedPayload = z
  .object({
    business_date: BusinessDate,
    mode_id: z.string().min(1),
    pos_total_minor: Minor,
    typed_total_minor: NonNegativeMinor,
    // ⚠️ 12 v1.6 R3-28 note (owner ruling 2026-12-21 21:20; R29 additive): the slip's "Card refunds" line (≥ 0). With it,
    // `typed_total_minor` is the slip's "Card sales" line and the slip's net is sales − refunds; absent = refunds 0.
    typed_refunds_minor: NonNegativeMinor.optional(),
    difference_minor: Minor,
    by_staff_id: z.string(),
    note_id: NoteId,
  })
  .strict()
  .refine((p) => p.difference_minor === p.typed_total_minor - (p.typed_refunds_minor ?? 0) - p.pos_total_minor, {
    message: 'difference = typed − refunds − POS',
    path: ['difference_minor'],
  });
export type CardMethodSettlementRecordedPayload = z.infer<typeof CardMethodSettlementRecordedPayload>;

export const CardMethodSettlementRecorded = defineEvent({
  eventType: 'CardMethodSettlementRecorded',
  version: 1,
  payload: CardMethodSettlementRecordedPayload,
});
