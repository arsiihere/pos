import { expect, it } from 'vitest';
import { isAllergyNote } from './allergy.js';

// 03b v1.0.55 KR4-9
it.each(['Nut allergy', 'ALLERGIC to prawns', 'two allergies: egg, milk', 'انڈے سے الرجی ہے', 'مونگ پھلی الرجک', 'No onion. Nut allergy!'])('"%s" is an allergy', (note) => {
  expect(isAllergyNote(note)).toBe(true);
});
it.each(['Less spicy', 'No nuts', '', 'کم مرچ'])('"%s" is a plain note', (note) => {
  expect(isAllergyNote(note)).toBe(false);
});
it("the branch's own allergy chips count, in either language, also inside a longer note", () => {
  expect(isAllergyNote('Less oil, no peanuts at all', ['No peanuts', 'مونگ پھلی نہیں'])).toBe(true);
  expect(isAllergyNote('Less oil', ['No peanuts', '', '  '])).toBe(false);
});
it('no note', () => {
  expect(isAllergyNote(null)).toBe(false);
});
