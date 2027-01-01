// 03b v1.0.55 KR4-9: THE test of an allergy note — the kitchen screen, the Pass and the waiter's sheet draw it large and
// in its own colour. The word itself, in English or Urdu, or the text of one of the branch's allergy chips (02q §3.9).
const WORD = /allerg|الرج[یيک]/i;

export function isAllergyNote(note: string | null | undefined, chips: readonly string[] = []): boolean {
  if (note == null || note === '') return false;
  const low = note.toLowerCase();
  return WORD.test(note) || chips.some((c) => c.trim() !== '' && low.includes(c.trim().toLowerCase()));
}
