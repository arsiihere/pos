// 05 v1.0.41 DB-10 (owner 2026-11-29 R8): the shift-close blind count by notes. The counter types how many of each
// note (and the coins as an amount); the hub computes `counted_minor` from them.

/** DB-10: the note values counted, in major units, largest first. */
export const CASH_DENOMINATIONS_MAJOR = [5000, 1000, 500, 100, 50, 20, 10] as const;

/** DB-10: `CountShift` / `HandoverCount` `notes` (counts per note, coins as an amount in minor units). */
export interface CashNotes {
  n5000: number;
  n1000: number;
  n500: number;
  n100: number;
  n50: number;
  n20: number;
  n10: number;
  coins_minor: number;
}

/** DB-10: Σ count × value × 10^exponent + `coins_minor`. */
export function countedMinorOfNotes(notes: CashNotes, currency_exponent: number): number {
  const unit = 10 ** currency_exponent;
  let total = notes.coins_minor;
  for (const value of CASH_DENOMINATIONS_MAJOR) total += notes[`n${value}`] * value * unit;
  return total;
}
