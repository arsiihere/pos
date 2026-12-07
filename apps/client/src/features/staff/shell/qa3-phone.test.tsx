import { describe, expect, it } from 'vitest';
import { showsShiftBanner } from './ShellBanners';

// 05 v1.0.50 QD-13 (DESK QA round 3, docs/reviews/05-desk-qa3.md): the manager phone's shell.

describe('[05 v1.0.50 QD-13, R3-31] no cashier shift banner on the manager phone', () => {
  it('Imran (take-payment branch) on his phone: no "No shift open — cash can’t be taken / Open my shift"; on a counter it stays', () => {
    const cashier = { grant: 'allowed', scope: 'branch' } as const;
    expect(showsShiftBanner(cashier, true)).toBe(false);
    expect(showsShiftBanner(cashier, false)).toBe(true);
    expect(showsShiftBanner({ grant: 'allowed', scope: 'own_tables' }, false)).toBe(false);
  });
});
