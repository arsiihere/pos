import { afterEach, expect, it } from 'vitest';
import { mount, type Mounted } from '../../test/dom';
import { AllergyNote, allergyChips } from './AllergyNote';

// 03b v1.0.55 KR4-9
let m: Mounted;
afterEach(() => m?.unmount());
it('draws the sign, the word and the whole note, the note isolated for either direction', () => {
  m = mount();
  m.render(<AllergyNote note="Nut allergy, no cashew paste" />);
  const el = m.container.querySelector('.allergy')!;
  expect(el.querySelector('svg')).not.toBeNull();
  expect(el.querySelector('b')?.textContent).toBe('ALLERGY');
  expect(el.querySelector('bdi')?.textContent).toBe('Nut allergy, no cashew paste');
});
it("the branch's allergy chips, both languages; none without the snapshot part", () => {
  const chip = (allergy: boolean, en: string, ur: string) => ({ chip_id: en, en, ur, allergy });
  expect(allergyChips({ table_qr: { note_chips: [chip(true, 'No nuts', 'میوہ نہیں'), chip(false, 'Less oil', 'کم تیل')] } })).toEqual(['No nuts', 'میوہ نہیں']);
  expect(allergyChips({})).toEqual([]);
  expect(allergyChips(null)).toEqual([]);
});
it('a note that begins with the word itself says it once; the rest stays as written', () => {
  for (const [note, shown] of [['ALLERGY: peanuts', 'peanuts'], ['الرجی: مونگ پھلی', 'مونگ پھلی'], ['Allergy to nuts', 'Allergy to nuts'], ['ALLERGY:', 'ALLERGY:']] as const) {
    m = mount();
    m.render(<AllergyNote note={note} />);
    expect(m.container.querySelector('bdi')?.textContent).toBe(shown);
    m.unmount();
  }
});
