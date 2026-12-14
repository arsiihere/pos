import { afterEach, describe, expect, it } from 'vitest';
import { coverageNumber as foodCostCoverage } from '../admin/food-cost/format';
import { setLanguage } from '../../i18n';
import { amount, coverageNumber, clock, dateLabel, delta, money, moneyShort, pct, times, usualDates, weekdayName } from './format';

// 07 v0.9.3 §8 UX rules: money in standard grouping (Rs 182,400), short forms in k / million (no lakh); every
// figure in whole units of the branch currency (D-3: minor_per_unit, never a hard-coded 100).

afterEach(() => setLanguage('en'));

describe('[07 §8] owner-view money', () => {
  it('groups whole units, rounds half away from zero, writes a minus as "−Rs"', () => {
    expect(money(18_240_000)).toBe('Rs 182,400');
    expect(money(150_550)).toBe('Rs 1,506');
    expect(money(-240_000)).toBe('−Rs 2,400');
    expect(money(0)).toBe('Rs 0');
    expect(money(12_345, 1000)).toBe('Rs 12');
  });

  it('amount() is the same figure without "Rs" (KPI tiles)', () => {
    expect(amount(2_300_000)).toBe('23,000');
    expect(amount(-240_000)).toBe('−2,400');
  });

  it('short form: million with up to two decimals, k from 10,000, never lakh', () => {
    expect(moneyShort(145_384_000)).toBe('Rs 1.45 million');
    expect(moneyShort(525_000_000)).toBe('Rs 5.25 million');
    expect(moneyShort(100_000_000)).toBe('Rs 1 million');
    expect(moneyShort(6_630_000)).toBe('Rs 66k');
    expect(moneyShort(615_000)).toBe('Rs 6,150');
    expect(moneyShort(18_240_000)).not.toMatch(/lakh|lac/i);
  });

  it('[Q07-94, v0.9.9 §23] Urdu: the same units in Urdu words (ملین, ہزار), the figure in its own LTR isolate', () => {
    setLanguage('ur');
    expect(moneyShort(145_384_000)).toBe('\u2068Rs 1.45\u2069\u00a0ملین');
    expect(moneyShort(6_630_000)).toBe('\u2068Rs 66\u2069\u00a0ہزار');
    expect(moneyShort(615_000)).toBe('Rs 6,150');
    expect(moneyShort(145_384_000)).not.toMatch(/million|k\b|lakh/i);
  });
});

describe('[07 §3.6, §8] comparisons', () => {
  it('pct is a whole percent; 0 when the whole is 0', () => {
    expect(pct(9_821, 20_764)).toBe(47);
    expect(pct(1, 0)).toBe(0);
  });

  it('delta names up / down / same against the usual; null usual → none', () => {
    expect(delta(20_764_000, 18_887_700)).toEqual({ dir: 'up', p: 10 });
    expect(delta(9_000, 10_000)).toEqual({ dir: 'down', p: 10 });
    expect(delta(10_040, 10_000)).toEqual({ dir: 'same', p: 0 });
    expect(delta(5, null)).toBeNull();
    expect(delta(5, 0)).toBeNull();
    // Q07-3: the one rounding — half away from zero, so up and down round alike
    expect(delta(11_050, 10_000)).toEqual({ dir: 'up', p: 11 });
    expect(delta(8_950, 10_000)).toEqual({ dir: 'down', p: 11 });
  });

  it('times() is one decimal ("1.6×")', () => {
    expect(times(2_300_000, 1_470_000)).toBe('1.6');
    expect(times(1, 0)).toBeNull();
  });
});

describe('[07 §3.6 A3, A7] clock and dates', () => {
  const PKT = 5 * 3_600_000;
  it('clock time in the hub zone', () => {
    expect(clock(Date.UTC(2026, 11, 11, 9, 31), PKT)).toBe('2:31 PM');
    expect(clock(Date.UTC(2026, 11, 10, 19, 0), PKT)).toBe('12:00 AM');
  });

  it('a business date reads "Fri 11 Dec"', () => {
    expect(dateLabel('2026-12-11')).toBe('Fri 11 Dec');
  });

  it('the dates usual used: "13, 20, 27 Nov, 4 Dec"', () => {
    expect(usualDates(['2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04'])).toBe('13, 20, 27 Nov, 4 Dec');
    expect(usualDates(['2026-11-27'])).toBe('27 Nov');
    expect(usualDates([])).toBe('');
  });

  it('weekday names in both languages', () => {
    expect(weekdayName(5)).toBe('Friday');
    setLanguage('ur');
    expect(weekdayName(5)).toBe('جمعہ');
  });
});

describe('[Q07-1] coverageNumber is Food cost\'s rule (the owner bundle can\'t import the admin one)', () => {
  it('matches Food cost for every 0.1 % step', () => {
    for (let bp = 0; bp <= 10_000; bp += 7) expect(coverageNumber(bp), String(bp)).toBe(foodCostCoverage(bp));
  });
});

describe('[Q07 MINOR "1 time"] a count of one reads singular', () => {
  it('"{n} times" with n = 1 → "1 time"; 2 → "2 times"', async () => {
    const { fill } = await import('../../i18n/en');
    expect(fill('{n} times', { n: '1' })).toBe('1 time');
    expect(fill('{n} times', { n: '2' })).toBe('2 times');
  });
});

describe('[Q07-24] Urdu: a count of one takes the singular noun', () => {
  it('"{n} ادائیگیاں" with 1 → "1 ادائیگی"; 2 keeps the plural; برانچیں too (words whose neighbours do not change)', async () => {
    const { fill } = await import('../../i18n/en');
    expect(fill('{n} ادائیگیاں تصدیق باقی', { n: '1' })).toBe('1 ادائیگی تصدیق باقی');
    expect(fill('{n} ادائیگیاں تصدیق باقی', { n: '2' })).toBe('2 ادائیگیاں تصدیق باقی');
    expect(fill('{n} برانچیں', { n: '1' })).toBe('1 برانچ');
    expect(fill('{n} چیزیں کاؤنٹر پر ہٹا دی گئیں', { n: '1' })).toBe('1 چیزیں کاؤنٹر پر ہٹا دی گئیں'); // verb agrees: left as it is
  });
});
