// 05 v1.0.43 DU-9 (CHANGES §2): money on the desk — always LTR, comma-grouped, "Rs", whole rupees; tax and rounding
// lines show paisa. Amounts arrive in minor units (PKR exponent 2, kept by the hub); the note helpers work in rupees.

const EXP = 2;
const group = (n: number) => n.toLocaleString('en-US');

/** "Rs 6,624" / "−Rs 286" (minor in, whole rupees out). ⚠️ 05 v1.0.47 QA-21 (F2, R-Q1): the hub's figures are whole
 *  rupees; a figure that is not (an older hub) shows its paisa — the desk never shows a rounded figure while it sends
 *  another */
export function money(minor: number, exponent = EXP): string {
  if (minor % 10 ** exponent !== 0) return moneyDec(minor, exponent);
  const major = Math.round(Math.abs(minor) / 10 ** exponent);
  return `${minor < 0 && major !== 0 ? '−' : ''}Rs ${group(major)}`;
}

/** "Rs 913.60" — the tax and rounding lines */
export function moneyDec(minor: number, exponent = EXP): string {
  const v = Math.abs(minor) / 10 ** exponent;
  return `${minor < 0 ? '−' : ''}Rs ${v.toLocaleString('en-US', { minimumFractionDigits: exponent, maximumFractionDigits: exponent })}`;
}

/** money inside a sentence (same text; the caller sets it LTR) */
export const rs = money;

/** rupees → minor */
export const minorOf = (major: number, exponent = EXP) => Math.round(major * 10 ** exponent);
/** minor → whole rupees */
export const majorOf = (minor: number, exponent = EXP) => Math.round(minor / 10 ** exponent);

/** Exact + up to 3 smart notes (the 02b-TK pay panel rule, frames DeskPayCash): the next 100 / 500 / 1,000 / 5,000 /
 *  10,000 above the due, a size skipped when ten of it are still under the due. Rupees. */
export function quickNotes(dueMajor: number): number[] {
  const out: number[] = [];
  for (const size of [100, 500, 1000, 5000, 10000]) {
    if (size * 10 < dueMajor) continue;
    const v = Math.ceil(dueMajor / size) * size;
    if (v > dueMajor && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 3);
}

/** Pakistani notes and coins, largest first */
export const PK_NOTES = [5000, 1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;
/** the change-count denominations of a shift close (05 v1.0.41 DB-10), rupees; coins are typed as an amount */
export const COUNT_NOTES = [5000, 1000, 500, 100, 50, 20, 10] as const;
/** change above this asks "Is that right?" (05 v1.0.40 DG-8, LARGEST_NOTE_MAJOR) */
export const LARGEST_NOTE_MAJOR = 5000;

/** change in notes: [[value, count], …] (rupees) */
export function breakdown(major: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let n = Math.max(0, Math.floor(major));
  for (const v of PK_NOTES) {
    const c = Math.floor(n / v);
    n -= c * v;
    if (c > 0) out.push([v, c]);
  }
  return out;
}

/** "Round the change" (R2-6, never a tip): the odd rupees that make the change whole hundreds, or null */
export function roundChange(dueMajor: number, gaveMajor: number): { ask: number; back: number; gave: number } | null {
  const ask = dueMajor % 100;
  if (ask === 0 || gaveMajor < dueMajor) return null;
  return { ask, back: gaveMajor - dueMajor + ask, gave: gaveMajor + ask };
}

/** 2:04 PM in the branch zone (the shell's offset) */
export function clockText(ms: number, utcOffsetMs: number): string {
  const d = new Date(ms + utcOffsetMs);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** 0:42 */
export function mmss(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
