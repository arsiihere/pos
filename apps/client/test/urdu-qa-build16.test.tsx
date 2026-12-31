import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../src/i18n';
import { billLabel } from '../src/i18n/token-label';
import { seedName } from '../src/i18n/seed-names';
import { heldText } from '../src/features/desk/manager/DayClose';
import { outcomeOf } from '../src/features/audit/labels';

// Urdu round, QA on build 15 (P9-50, P9-60)
describe('[QA P9-50] Urdu, what was left after build 15', () => {
  beforeEach(() => setLanguage('ur'));
  afterEach(() => setLanguage('en'));
  it('a short dish never breaks over two lines, so its count cannot stand at the next dish; English is as it was', () => {
    const list = () => heldText([{ identifier: '#3', lines: [{ name: 'Chicken tikka', units: 2 }, { name: 'Malai boti', units: 1 }] }]);
    expect(list()).toContain('\u20682\u00a0×\u00a0Chicken\u00a0tikka\u2069');
    expect(list()).toContain('\u20681\u00a0×\u00a0Malai\u00a0boti\u2069');
    setLanguage('en');
    expect(list()).toContain('2 × Chicken tikka');
  });
  it('names the hub writes read in Urdu', () => {
    expect(billLabel('DELIVERY D2')).toBe('ڈیلیوری D2');
    expect([seedName('Regular customer'), seedName('Remake / quality'), seedName('Eid offer')]).toEqual(['پرانا گاہک', 'دوبارہ بنانا / کوالٹی', 'Eid offer']);
    expect(outcomeOf('verified')?.text).toBe('چیک ہو گئی');
    setLanguage('en');
    expect(billLabel('DELIVERY D2')).toBe('DELIVERY D2');
  });
});
