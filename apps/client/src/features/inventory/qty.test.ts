import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { entryParts, firstUnit, qtyText, sheetQty, unitLabel } from './qty';

// 08 v1.4.4 §8.3 S1a-5, S1a-6, test #37: quantities and units as people read them (display only).

afterEach(() => setLanguage('en'));

describe('[08e #37] quantities (S1a-6)', () => {
  it('[08e #37] from 1 000 g / ml in kg / L, exact, no trailing zeros, grouped; below and pieces as they are', () => {
    expect([999, 1_000, 18_500, 1_250_000, 0].map((n) => qtyText(n, 'g'))).toEqual(['999 g', '1 kg', '18.5 kg', '1,250 kg', '0 g']);
    expect([1_234, 1_050, 999].map((n) => qtyText(n, 'ml'))).toEqual(['1.234 L', '1.05 L', '999 ml']);
    expect(qtyText(14_000, 'piece')).toBe('14,000 pieces');
  });

  it('[08e #37] a closed sheet: kg / L from 100 up, zero is "0", below zero keeps its sign', () => {
    expect([99, 100, 600, 0, -1_500, -40].map((n) => sheetQty(n, 'g'))).toEqual(['99 g', '0.1 kg', '0.6 kg', '0', '−1.5 kg', '−40 g']);
    expect(sheetQty(2, 'piece')).toBe('2 pieces');
  });

  it('[08e #37] entry summaries: only a number after a known name that closes its part; the recorder apart', () => {
    const names = ['Paye', 'Beef', 'Oil tin 5000 g', 'Paye: large'];
    expect(entryParts('Paye 18500 g, Beef 500 g', names)).toEqual({ who: null, text: 'Paye 18.5 kg, Beef 500 g' });
    expect(entryParts('Bilal: Beef 2000 g', names)).toEqual({ who: 'Bilal', text: 'Beef 2 kg' });
    expect(entryParts('Oil tin 5000 g 3 piece', names)).toEqual({ who: null, text: 'Oil tin 5000 g 3 pieces' });
    expect(entryParts('Paye: large 1000 g', names)).toEqual({ who: null, text: 'Paye: large 1 kg' });
    expect(entryParts('Gone item 9000 g', names)).toEqual({ who: null, text: 'Gone item 9000 g' });
    expect(entryParts('Beef –', names)).toEqual({ who: null, text: 'Beef –' });
  });

  it('[08e #38; S1a-5] the first unit: kg / l where the item has it, else its own; "l" reads "L", "piece" "pcs"', () => {
    expect(firstUnit('g', ['g', 'kg', 'pao'])).toBe('kg');
    expect(firstUnit('ml', ['ml', 'l'])).toBe('l');
    expect(firstUnit('g', ['g'])).toBe('g');
    expect(firstUnit('piece', ['piece', 'darjan'])).toBe('piece');
    expect([unitLabel('l'), unitLabel('piece'), unitLabel('darjan')]).toEqual(['L', 'pcs', 'darjan']);
  });
});
