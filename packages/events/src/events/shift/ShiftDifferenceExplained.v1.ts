import { DIFF_REASONS } from '@pos/domain';
import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 05 v1.0.46 DB-44 (lead ruling 2026-11-29, closes G-13; stream shift): the cashier's explanation of a counted
// difference that raised the `shift_variance` request `alert_id`. Written only by `ExplainDifference`; a later one
// replaces the earlier (the read takes the latest). Privacy (H3-5, H16-7): the note's text lives only in `bill_texts`
// (subject `note_id`, field 'note'); the event carries the id and the flag.
export const ShiftDifferenceExplainedPayload = z
  .object({
    shift_id: z.string(),
    alert_id: z.string(),
    reason_code: z.enum(DIFF_REASONS),
    note_id: z.string().nullable(),
    has_note: z.boolean(),
  })
  .strict();
export type ShiftDifferenceExplainedPayload = z.infer<typeof ShiftDifferenceExplainedPayload>;

export const ShiftDifferenceExplained = defineEvent({ eventType: 'ShiftDifferenceExplained', version: 1, payload: ShiftDifferenceExplainedPayload });
