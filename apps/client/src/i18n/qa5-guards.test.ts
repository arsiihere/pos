import { describe, expect, it } from 'vitest';
import { en } from './en';
import { DESK_STRINGS } from '../features/desk/strings.gen';

// ⚠️ 05 v1.0.54 QA5 lead triage, process (3) — GLOBAL GUARD: fails CI on any new leak of a banned word (R5-49) into
// a user-visible string: every en message (staff screens AND the owner's admin pages — QA found "variance sign-offs are
// still pending" there), every desk hand-off string. Banned: X, Z (as report names), tender, variance, float, machine.
// A {placeholder} name is not a word on screen. The slip templates and the day report output have their own guard in
// packages/domain/src/billing/qa5-guards.test.ts.

export const BANNED = /\b(tender(ed)?|variances?|floats?|machines?)\b|(^|[\s(·])[XZ]($|[\s)·,.:-])|\b[XZ][- ]?reports?\b/i;
const words = (v: string) => v.replace(/\{\w+\}/g, '');

describe('[05 v1.0.54 R5-49 GLOBAL GUARD] no banned word in any user-visible string', () => {
  it('every en message', () => {
    const hits = Object.entries(en as Record<string, string>).filter(([, v]) => typeof v === 'string' && BANNED.test(words(v)));
    expect(hits.map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  });
  it('every desk hand-off string (en)', () => {
    const hits = Object.entries(DESK_STRINGS).filter(([, [e]]) => BANNED.test(words(e)));
    expect(hits.map(([k, [e]]) => `${k}: ${e}`)).toEqual([]);
  });
  it('the guard itself catches QA5\'s words', () => {
    for (const bad of ['Float', 'Variance', 'VARIANCE SIGN-OFFS', 'difference = machine − POS', 'Z reports', 'Today (X)', 'Tendered']) expect(BANNED.test(bad), bad).toBe(true);
    for (const fine of ['Opening cash', 'Difference', 'DIFFERENCE SIGN-OFFS', '2× Naan', 'Day report DR-0001', 'Today so far']) expect(BANNED.test(fine), fine).toBe(false);
  });
});

describe('[05 v1.0.54 R5-49 GLOBAL GUARD] no "Z" / "X" report name in Urdu either', () => {
  it('every ur message', async () => {
    const { ur } = await import('./ur');
    const hits = Object.entries(ur as Record<string, string | undefined>).filter(([, v]) => typeof v === 'string' && /(^|\s)[XZ](\s|$)|فلوٹ|مشین/.test(v.replace(/\{\w+\}/g, '')));
    expect(hits.map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  });
});

describe('[05 v1.0.54 R5-17 GLOBAL GUARD] screens show whole rupees — the money formatters never print decimals', () => {
  it('desk money / moneyDec / rs: QA\'s Rs 276.50, 929.04, +0.46, 181.50, 1,818.50 → whole', async () => {
    const { money, moneyDec, rs } = await import('../features/desk/format');
    for (const m of [27_650, 92_904, 46, 18_150, 181_850, -296_900, 54_810, 0]) {
      for (const f of [money, moneyDec, rs]) expect(f(m), `${f.name}(${m})`).not.toMatch(/\d[.,]\d{2}$|\.\d/);
    }
    expect(money(27_650)).toBe('Rs 277');
    expect(money(181_850)).toBe('Rs 1,819');
    expect(moneyDec(46)).toBe('Rs 0');
    expect(money(-296_900)).toBe('−Rs 2,969');
  });
  it('the day report screens (billing money helpers): whole rupees', async () => {
    const { wholeMoney, wholeAmount } = await import('../features/billing/money');
    expect(wholeMoney(1_273_850, 'PKR')).toBe('Rs 12,739');
    expect(wholeAmount(148, 'PKR')).toBe('1');
    expect(wholeMoney(-296_900, 'PKR')).toBe('−Rs 2,969');
  });
});
