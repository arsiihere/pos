import { describe, expect, it } from 'vitest';
import { CASH_DENOMINATIONS_MAJOR, countedMinorOfNotes, DIFF_REASONS, PETTY_KINDS } from '../index.js';

// 05 v1.0.41 DB-10 (owner R8): the blind count by notes; DB-9 (R7): the petty kind `drop`.
describe('[05 v1.0.41 DB-10, #65v] cash count by notes', () => {
  it('CASH_DENOMINATIONS_MAJOR is exactly 5000, 1000, 500, 100, 50, 20, 10', () => {
    expect(CASH_DENOMINATIONS_MAJOR).toEqual([5000, 1000, 500, 100, 50, 20, 10]);
  });

  it('counted = Σ count × value × 10^exponent + coins_minor (PKR, exponent 2)', () => {
    const notes = { n5000: 2, n1000: 3, n500: 1, n100: 4, n50: 1, n20: 2, n10: 3, coins_minor: 1_250 };
    // 10 000 + 3 000 + 500 + 400 + 50 + 40 + 30 = 14 020 rupees = 1 402 000 paisa, + 1 250 coins
    expect(countedMinorOfNotes(notes, 2)).toBe(1_403_250);
  });

  it('all zero is 0; exponent 0 counts in major units', () => {
    const zero = { n5000: 0, n1000: 0, n500: 0, n100: 0, n50: 0, n20: 0, n10: 0, coins_minor: 0 };
    expect(countedMinorOfNotes(zero, 2)).toBe(0);
    expect(countedMinorOfNotes({ ...zero, n1000: 1, coins_minor: 7 }, 0)).toBe(1_007);
  });
});

describe('[05 v1.0.41 DB-9] PETTY_KINDS', () => {
  it('is advance, out, in, drop', () => {
    expect(PETTY_KINDS).toEqual(['advance', 'out', 'in', 'drop']);
  });
});

// ⚠️ 05 v1.0.46 DB-44: the counted difference's reasons (the desk's chips, ExplainDifference.reason_code)
describe('[05 v1.0.46 DB-44] DIFF_REASONS', () => {
  it('is exactly change, petty, card_as_cash, unknown, count_again', () => {
    expect(DIFF_REASONS).toEqual(['change', 'petty', 'card_as_cash', 'unknown', 'count_again']);
  });
});
