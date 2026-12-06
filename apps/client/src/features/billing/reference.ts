// 05 §3.7 (B10, H1-20; QA BUG-27, 2026-11-28): the payment reference field — 1–60 characters. Leading spaces are dropped
// as typed (they would eat the limit), the counter shows the trimmed length against 60, and the text is sent trimmed.
export const REFERENCE_MAX = 60;

/** The field's value after a keystroke: leading white space never stays. */
export const typedReference = (raw: string): string => raw.replace(/^\s+/, '');

/** The counter's figure: what will be sent (trimmed). */
export const referenceLength = (value: string): number => value.trim().length;

/**
 * ⚠️ 05 v1.0.60 QA7-25 (R7-25): a card payment asks for the approval code from the slip — on the takeaway screen the
 * same as on the desk (05 DB-3): the mode's `reference_pattern`, a card's default `^[A-Z0-9]{6}$`, 6 characters,
 * upper-cased as typed. A character that is not a letter or digit is refused ("Only letters and digits"), never
 * dropped silently (05 QA5-41).
 */
export const CARD_CODE_MAX = 6;
export const CARD_CODE_PATTERN = '^[A-Z0-9]{6}$';

/** the box after a keystroke: the code upper-cased, or null when a refused character was typed */
export const typedCardCode = (raw: string): string | null => {
  const v = raw.toUpperCase().replace(/\s+/g, '');
  return /^[A-Z0-9]*$/.test(v) ? v.slice(0, CARD_CODE_MAX) : null;
};

/** the code passes the mode's rule (an owner pattern that does not compile never blocks here, as on the desk) */
export function cardCodeOk(mode: { reference_pattern?: string | null }, code: string): boolean {
  try {
    return new RegExp(mode.reference_pattern ?? CARD_CODE_PATTERN).test(code);
  } catch {
    return code !== '';
  }
}
