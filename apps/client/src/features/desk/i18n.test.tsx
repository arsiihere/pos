import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { setLanguage } from '../../i18n';
import { dt, DtText } from './i18n';
import { DESK_STRINGS } from './strings.gen';
import { breakdown, money, moneyDec, quickNotes, rs } from './format';

afterEach(() => setLanguage('en'));

describe('[05 v1.0.42 DU-29] desk strings', () => {
  it('every key has en and ur', () => {
    for (const [k, [en, ur]] of Object.entries(DESK_STRINGS)) {
      expect(en.trim(), k).not.toBe('');
      expect(ur.trim(), k).not.toBe('');
    }
    expect(Object.keys(DESK_STRINGS).length).toBe(527);
  });

  it('reads the current language and fills slots', () => {
    expect(dt('desk.asked', { n: '9' })).toBe('asked 9 min');
    setLanguage('ur');
    expect(dt('desk.asked', { n: '9' })).toBe('9 منٹ پہلے مانگا');
  });

  it('no staff string says X, Z, tender, variance or float (DU-28)', () => {
    for (const [k, [en]] of Object.entries(DESK_STRINGS)) {
      expect(en, k).not.toMatch(/\b(tender|variance|float|X report|Z report)\b/i);
    }
  });

  it('DtText puts nodes in the slots', () => {
    const html = renderToStaticMarkup(<DtText k="desk.asked" v={{ n: <span className="num">9</span> }} />);
    expect(html).toBe('asked <span class="num">9</span> min');
  });
});

describe('[05 v1.0.42 DU-9] money on the desk', () => {
  it('whole rupees, comma-grouped, Rs, minus sign', () => {
    expect(money(662_400)).toBe('Rs 6,624');
    expect(money(-28_600)).toBe('−Rs 286');
    expect(money(0)).toBe('Rs 0');
    expect(rs(1_000_000)).toBe('Rs 10,000');
  });
  it('tax and rounding lines show paisa', () => {
    expect(moneyDec(91_360)).toBe('Rs 913.60');
    expect(moneyDec(-40)).toBe('−Rs 0.40');
  });
  it('Exact + up to 3 smart notes (frames DeskPayCash)', () => {
    expect(quickNotes(6624)).toEqual([7000, 10000]);
    expect(quickNotes(740)).toEqual([800, 1000, 5000]);
    expect(quickNotes(1000)).toEqual([5000, 10000]);
  });
  it('change in notes', () => {
    expect(breakdown(3376)).toEqual([[1000, 3], [100, 3], [50, 1], [20, 1], [5, 1], [1, 1]]);
  });
});
