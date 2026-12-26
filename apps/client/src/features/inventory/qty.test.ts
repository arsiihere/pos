import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { entryParts, fillLine, firstUnit, qtyText, summaryBits, sheetQty, unitLabel } from './qty';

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
    // QA P1-27: one is one piece, below zero too, in an entry too
    expect([qtyText(1, 'piece'), sheetQty(1, 'piece'), sheetQty(-1, 'piece'), qtyText(0, 'piece'), qtyText(1, 'g')]).toEqual(['1 piece', '1 piece', '−1 piece', '0 pieces', '1 g']);
    expect(entryParts('Eggs 1 piece, Eggs 21 piece', ['Eggs']).text).toBe('Eggs 1 piece, Eggs 21 pieces');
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

  it('[08e #37; S1a-14; QA P1-09] an entry in bits, each name and each amount its own; the text stays the same', () => {
    const names = ['Paye', 'پیاز', 'Oil tin 5000 g'];
    const bits = (s: string) => summaryBits(s, names);
    expect(bits('Paye 18.5 kg, پیاز 1,250 kg')).toEqual(['', 'Paye', ' ', '18.5 kg', ', ', 'پیاز', ' ', '1,250 kg', '']);
    expect(bits('Oil tin 5000 g 3 pieces')).toEqual(['', 'Oil tin 5000 g', ' ', '3 pieces', '']);
    expect(bits('پیاز –, Gone item 9000 g')).toEqual(['', 'پیاز', ' ', '–', ', Gone item 9000 g']);
    for (const s of ['Paye 18.5 kg, پیاز 1,250 kg', 'Gone item 9000 g', '']) expect(bits(s).join('')).toBe(s);
  });

  it('[08e #37; S1a-14; QA P1-09] an Urdu name inside an English line is isolated; a Latin one is not, and an Urdu line is `fill`’s', () => {
    expect(fillLine('saved by {name} {time}', { name: 'بلال', time: '3:40 AM' })).toBe('saved by \u2068بلال\u2069 3:40 AM');
    expect(fillLine('{name}: enter a number', { name: 'Beef' })).toBe('Beef: enter a number');
    expect(fillLine('{name}: عدد', { name: 'پیاز' })).toBe('پیاز: عدد');
  });

  it('[08e #38; S1a-5] the first unit: kg / l where the item has it, else its own; "l" reads "L", "piece" "pcs"', () => {
    expect(firstUnit('g', ['g', 'kg', 'pao'])).toBe('kg');
    expect(firstUnit('ml', ['ml', 'l'])).toBe('l');
    expect(firstUnit('g', ['g'])).toBe('g');
    expect(firstUnit('piece', ['piece', 'darjan'])).toBe('piece');
    expect([unitLabel('l'), unitLabel('piece'), unitLabel('darjan')]).toEqual(['L', 'pcs', 'darjan']);
  });
});
