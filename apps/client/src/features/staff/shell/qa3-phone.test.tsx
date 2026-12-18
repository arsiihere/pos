import { describe, expect, it } from 'vitest';
import { drawerless, showsShiftBanner } from './ShellBanners';

// 05 v1.0.50 QD-13 (DESK QA round 3, docs/reviews/05-desk-qa3.md): the manager phone's shell.

describe('[05 v1.0.50 QD-13, R3-31] no cashier shift banner on the manager phone', () => {
  it('Imran (take-payment branch) on his phone: no "No shift open — cash can’t be taken / Open my shift"; on a counter it stays', () => {
    const cashier = { grant: 'allowed', scope: 'branch' } as const;
    expect(showsShiftBanner(cashier, true)).toBe(false);
    expect(showsShiftBanner(cashier, false)).toBe(true);
    expect(showsShiftBanner({ grant: 'allowed', scope: 'own_tables' }, false)).toBe(false);
  });
});

// ⚠️ 05 v1.0.76 QA17-17 (MINOR, lead ruling): a device without a drawer never shows shift / drawer prompts — Zain on Tablet 1
// read "No shift open — cash can’t be taken · Open my shift"
describe('[05 v1.0.76 QA17-17] no shift prompt on a device without a drawer', () => {
  it('a tablet and a phone have no drawer (any layout); a cashier kiosk has one', () => {
    expect(drawerless('tablet', false)).toBe(true);
    expect(drawerless('phone', false)).toBe(true);
    expect(drawerless('cashier_kiosk', true)).toBe(true);
    expect(drawerless('cashier_kiosk', false)).toBe(false);
    const cashier = { grant: 'allowed', scope: 'branch' } as const;
    expect(showsShiftBanner(cashier, drawerless('tablet', false))).toBe(false);
  });
});
