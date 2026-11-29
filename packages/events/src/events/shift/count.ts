import { z } from 'zod';
import { Minor, NonNegativeMinor } from '../bill/parts.js';

const Count = z.number().int().nonnegative();

/**
 * ⚠️ 05 v1.0.41 DB-10 (owner R8): the blind count by notes — how many of each note (`CASH_DENOMINATIONS_MAJOR`) and
 * the coins as an amount. Counts, not text. `CountShift` / `HandoverCount` take it and the count events carry it
 * (R29 additive, optional).
 */
export const CashNotes = z
  .object({ n5000: Count, n1000: Count, n500: Count, n100: Count, n50: Count, n20: Count, n10: Count, coins_minor: NonNegativeMinor })
  .strict();
export type CashNotes = z.infer<typeof CashNotes>;

// 05 §6.17 / §6.19: a blind count's facts (B23: written only at the count, so expected is revealed only then).
export const countShape = {
  shift_id: z.string(),
  counted_minor: NonNegativeMinor,
  expected_minor: Minor,
  variance_minor: Minor,
  by_staff_id: z.string(),
  // ⚠️ 05 v1.0.41 DB-10: R29 additive; absent on a count typed as one amount (and on every count before v1.0.41)
  notes: CashNotes.optional(),
};
