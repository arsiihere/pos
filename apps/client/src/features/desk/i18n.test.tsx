import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { setLanguage } from '../../i18n';
import { en as enAll } from '../../i18n/en';
import { ur as urAll } from '../../i18n/ur';
import { dt, DtText } from './i18n';
import { DESK_STRINGS } from './strings.gen';
import { breakdown, money, moneyDec, quickNotes, rs } from './format';

afterEach(() => setLanguage('en'));

describe('[05 v1.0.43 DU-29] desk strings', () => {
  it('every key has en and ur', () => {
    for (const [k, [en, ur]] of Object.entries(DESK_STRINGS)) {
      expect(en.trim(), k).not.toBe('');
      expect(ur.trim(), k).not.toBe('');
    }
    expect(Object.keys(DESK_STRINGS).length).toBe(526); // ⚠️ 05 v1.0.113 TI-1: + bill.service_pct_taxed, bill.tax_inside // + shell.offline.banner_only (Urdu round, QA P9-50) // ⚠️ 01d v1.3.41 QA26-3: + appr.none // ⚠️ 05 v1.0.84 QA22-14: + trail.day_today, trail.day_closed // ⚠️ 05 v1.0.83 QA21-F2a: + today.closed // ⚠️ 05 v1.0.81 QA21-2: + ver.from // ⚠️ 05 v1.0.77 QA17-F4: + split.left_by // ⚠️ 05 v1.0.74 QA16-22: + desk.g.tk_not_ready // ⚠️ 05 v1.0.64 D2: + desk.badge.new_items // ⚠️ 05 v1.0.52 QA4-12: − 8 card-machine keys // ⚠️ 05 v1.0.50 S3 / S4: − rm.undo, rm.undo_note, pay.round_change, pay.round_use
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

describe('[05 v1.0.43 DU-9] money on the desk', () => {
  it('whole rupees, comma-grouped, Rs, minus sign', () => {
    expect(money(662_400)).toBe('Rs 6,624');
    expect(money(-28_600)).toBe('−Rs 286');
    expect(money(0)).toBe('Rs 0');
    expect(rs(1_000_000)).toBe('Rs 10,000');
  });
  // ⚠️ 05 v1.0.54 R5-17 (QA5): screens show whole rupees — the tax and rounding lines too (only a printed slip shows paise)
  it('tax and rounding lines are whole rupees on the screen', () => {
    expect(moneyDec(91_360)).toBe('Rs 914');
    expect(moneyDec(-40)).toBe('Rs 0');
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

describe('[05 v1.0.47 QA-29, F45] no banned words on staff screens', () => {
  // the owner's hub admin page (`admin_stock.*`) and owner settings (`billing.variance*`, `billing.field.variance`)
  // are not staff screens; a {variance} / {float} placeholder name is not a word on screen
  const staff = (k: string) => !k.startsWith('admin_stock.');
  const words = (v: string) => v.replace(/\{\w+\}/g, '');
  it('no "float" / "variance" in en, no "فلوٹ" in ur, none in the desk hand-off strings', () => {
    for (const [k, v] of Object.entries(enAll)) if (staff(k)) expect(words(v), k).not.toMatch(/\b(float|variance)\b/i);
    for (const [k, v] of Object.entries(urAll)) if (staff(k) && v !== undefined) expect(words(v), k).not.toMatch(/فلوٹ/);
    for (const [k, [e, u]] of Object.entries(DESK_STRINGS)) {
      expect(words(e), k).not.toMatch(/\b(float|variance)\b/i);
      expect(words(u), k).not.toMatch(/فلوٹ/);
    }
  });

  // ⚠️ 05 v1.0.52 QA4-12 (R4-12, S1): card machines are not a product concept — "machine" / "مشین" is banned too
  it('[05 v1.0.52 QA4-12 R4-12] no "machine" in en, no "مشین" in ur, none in the desk hand-off strings', () => {
    for (const [k, v] of Object.entries(enAll)) if (staff(k)) expect(words(v), k).not.toMatch(/\bmachines?\b/i);
    for (const [k, v] of Object.entries(urAll)) if (staff(k) && v !== undefined) expect(words(v), k).not.toMatch(/مشین/);
    for (const [k, [e, u]] of Object.entries(DESK_STRINGS)) {
      expect(words(e), k).not.toMatch(/\bmachines?\b/i);
      expect(words(u), k).not.toMatch(/مشین/);
    }
  });

  it('"Shift variance · Sana" reads "Cash difference · Sana"; the person menu says "starting cash"', () => {
    expect(enAll['alert.shift_variance.card']).toBe('Cash difference · {requester} · {amount}');
    expect(enAll['shell.me.shift_open']).toBe('Opened {time} · starting cash {money}');
    expect(urAll['shell.me.shift_open']).toBe('{time} پر کھلی · شروع کی رقم {money}');
  });
});
