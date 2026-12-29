import type { StockMoneyData, StockMoneyRow } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchOwnerRoute } from '../../../app/router';
import { setLanguage } from '../../../i18n';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, flush, mount, ok, type Mounted } from '../test-api';
import { StockMoney } from './StockMoney';

// 15 v0.4 O-45 to O-47, S-14 (T-25, T-26: the owner app's half; pictures 74, 75), over a fake cloud.
let m: Mounted;
/** 28 Dec 2026, 16:20 in the branch */
const NOW = Date.UTC(2026, 11, 28, 11, 20);
beforeEach(() => {
  sessionStorage.setItem('owner_access_token', 'A1');
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  m = mount();
});
afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const row = (name: string, more: Partial<StockMoneyRow> = {}): StockMoneyRow => ({
  stock_item_id: name, name, stock_unit: 'g', there: 60_000, counted: '2026-12-26', use: 'known', days: 10, per_day: 6_000, more_used: false, limit: null, too_much: 0, too_much_minor: null, all_minor: null, rate: null, ...more,
});
const rate = (rate_minor: number, business_date: string) => ({ rate_minor, business_date });
const MUTTON = row('Mutton', { limit: { days: 3 }, too_much: 42_000, too_much_minor: 8_400_000, rate: rate(200_000, '2026-12-26') });
const OIL = row('Oil', { stock_unit: 'ml', there: 26_000, days: 13, per_day: 2_000, limit: { max: 20_000 }, too_much: 6_000, too_much_minor: 300_000, rate: rate(50_000, '2026-12-20') });
const RICE = row('Rice', { there: 100_000, days: 20, per_day: 5_000, all_minor: 3_000_000 });
const TISSUE = row('Tissue', { stock_unit: 'piece', there: 60, use: 'not_known', days: null, per_day: null, all_minor: 120_000 });
const base: StockMoneyData = { branch_id: 'B1', at: NOW - 20 * 60_000, utc_offset_ms: 18_000_000, not_live_since: null, dishes_left_out: 0, sum_minor: null, sum_unpriced: 0, sum_maybe_less_minor: 0, limited: 0, above: [], no_limit: [], not_known: [] };
const PAGE: StockMoneyData = {
  ...base, sum_minor: 8_700_000, limited: 2, above: [MUTTON, OIL], no_limit: [RICE, TISSUE, ...Array.from({ length: 10 }, (_, n) => row(`Item ${n}`))],
  not_known: [{ stock_item_id: 'A', name: 'Masala', why: 'never' }, { stock_item_id: 'B', name: 'Sugar', why: 'old' }, { stock_item_id: 'C', name: 'Flour', why: 'below' }, { stock_item_id: 'D', name: 'Salt', why: 'unit' }],
};

const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[\u2060\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const part = (name: string) => m.container.querySelector(`[data-part="${name}"]`);
const line = (id: string) => words(m.container.querySelector(`[data-item="${id}"]`));
async function show(first: StockMoneyData | Response, branches = ['B1']) {
  const state = { answer: first };
  const { api, calls } = fakeApi(() => (state.answer instanceof Response ? state.answer : ok(state.answer)));
  await m.render(
    <BranchNames.Provider value={new Map([['B1', 'North'], ['B2', 'South']])}>
      <GuardProvider>
        <StockMoney api={api} branchId="B1" branchIds={branches} onBranch={() => {}} />
      </GuardProvider>
    </BranchNames.Provider>,
  );
  return { calls, state };
}

describe('[15 v0.4 O-47] S-14 money in stock', () => {
  it('is a menu page of one branch and reads only that branch', async () => {
    expect(matchOwnerRoute('/stock-money')).toEqual({ name: 'stock_money' });
    const { calls } = await show(base, ['B1', 'B2']);
    expect(calls.map((c) => [c.method, c.url])).toEqual([['GET', '/v1/admin/stock-money?branch_id=B1']]);
    expect(m.container.querySelector('select[name="branch"]')).not.toBeNull();
  });

  it('[T-25] picture 74: the sum, the items above, those without a limit, the rest with a tap', async () => {
    await show(PAGE);
    expect(words(part('above'))).toBe(
      'Rs 87,000is in goods above your limits.Worked out at 4:00 PM' +
        'MuttonRs 84,00042 kg too much. Your limit: 3 days.10 days of goods: 60 kg. About 6 kg is used a day.Rs 2,000 per kg, 26 Dec' +
        'OilRs 3,0006 litres too much. Your limit: at most 20 litres.13 days of goods: 26 litres. About 2 litres is used a day.Rs 500 per litre, 20 Dec',
    );
    expect(words(part('no_limit'))).toBe('No limit set (12)RiceRs 30,00020 days of goods: 100 kgAbout 5 kg is used a day.Set a limitTissueRs 1,20060 pieces by the count of 26 Dec and what came since.How much was used is not known.Set a limit10 more');
    await click(part('no_limit')!.querySelector('button')!);
    expect(part('no_limit')!.querySelectorAll('[data-item]')).toHaveLength(12);
    expect(words(part('no_limit'))).not.toContain('10 more');
  });

  it('"Set a limit" opens the item at the days when a recipe uses it, else at "At most"', async () => {
    await show(PAGE);
    expect([...part('no_limit')!.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#/stock-items/Rice?limit=days', '#/stock-items/Tissue?limit=max']);
    expect(matchOwnerRoute('/stock-items/Rice?limit=days')).toEqual({ name: 'stock_item_edit', id: 'Rice?limit=days' });
  });

  it('picture 75: nothing above, for how many items; "Not known" is closed and tells why; dishes without a recipe', async () => {
    await show({ ...PAGE, above: [], sum_minor: null, limited: 23, dishes_left_out: 2 });
    expect(words(part('above'))).toBe('✓ Nothing above your limits (23 items).Worked out at 4:00 PM');
    expect(words(part('not_known'))).toBe('Not known (4)Look2 dishes have no complete recipe. What they use is not in this.');
    await click(button(m.container, 'Look'));
    expect(words(part('not_known'))).toContain('MasalaNever counted.SugarCounted more than 14 days ago.FlourLess than nothing left: please count.SaltCounted in another unit.');
  });

  it('one of a thing; no limit works for any item: nothing is said to be fine', async () => {
    await show({ ...base, limited: 1, dishes_left_out: 1 });
    expect(words(m.container)).toContain('Nothing above your limits (1 item).');
    expect(words(m.container)).toContain('1 dish has no complete recipe. What it uses is not in this.');
    m.unmount(); m = mount();
    await show({ ...base, no_limit: [RICE] });
    expect(words(m.container)).not.toContain('Nothing above');
  });

  it('[O-46] without a rate: no rupees, never 0; what the sum leaves out and how much of it may be less', async () => {
    await show({ ...base, sum_minor: 8_400_000, sum_unpriced: 2, sum_maybe_less_minor: 120_000, above: [MUTTON, { ...OIL, too_much_minor: null, rate: null }] });
    expect(words(part('above'))).toContain('is in goods above your limits.2 items without a rate are not in this.Rs 1,200 of it may be less: how much was used since the count is not known.');
    expect(line('Oil')).toMatch(/^OilNo rate yet6 litres too much/);
    m.unmount(); m = mount();
    await show({ ...base, sum_unpriced: 1, above: [{ ...OIL, too_much_minor: null, rate: null }] });
    expect(words(part('above'))).toMatch(/^—is in goods above your limits\.1 item without a rate is not in this\./);
    expect(words(m.container)).not.toMatch(/Rs 0/);
  });

  it('[O-44 to O-46] not used; few days of sales; less than a day; one day; more is used', async () => {
    await show({
      ...base,
      sum_minor: 1,
      above: [row('A', { days: null, per_day: 0, limit: { days: 1 }, too_much: 60_000 }), row('B', { days: 0, there: 500, per_day: 2_000, limit: { max: 50 }, too_much: 450, more_used: true }), row('C', { use: 'not_known', days: null, per_day: null, limit: { max: 50_000 }, too_much: 10_000 })],
      no_limit: [row('D', { use: 'few_days', days: null, per_day: null }), row('E', { days: 1 })],
    });
    expect(line('A')).toBe('ANo rate yet60 kg too much. Your limit: 1 day.60 kg. Not used in the last 14 days.');
    expect(line('B')).toBe('BNo rate yet0.45 kg too much. Your limit: at most 50 g.Less than a day of goods: 0.5 kg. About 2 kg is used a day.More is used: a dish with it has no complete recipe.');
    expect(line('C')).toBe('CNo rate yet10 kg too much. Your limit: at most 50 kg.60 kg by the count of 26 Dec and what came since. How much was used is not known.');
    expect(line('D')).toBe('DNo rate yet60 kg.Fewer than 7 days of sales. The use is not known yet.Set a limit');
    expect(line('E')).toContain('1 day of goods: 60 kg');
  });

  it('[T-26] not sent yet; not live since when, on the branch\'s clock; figures of another day say which', async () => {
    await show({ ...base, at: null });
    expect(words(m.container)).toContain('The branch has not sent this yet.');
    expect(part('above')).toBeNull();
    m.unmount(); m = mount();
    await show({ ...PAGE, at: NOW - 24 * 3_600_000, not_live_since: NOW - 3_600_000 });
    expect(words(m.container)).toContain('Not live · since 3:20 PM');
    expect(words(m.container)).toContain('Worked out at 27 Dec, 4:20 PM');
  });

  it('[16 K-5c] reads again every minute while it is seen; a failed read keeps the figures, a refusal takes them away', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { calls, state } = await show(PAGE);
    const minute = async () => {
      act(() => void vi.advanceTimersByTime(60_000));
      await flush();
    };
    state.answer = { ...PAGE, sum_minor: 100_000 };
    await minute();
    expect([calls.length, words(part('above')).startsWith('Rs 1,000')]).toEqual([2, true]);
    state.answer = fail(500, 'INTERNAL');
    await minute();
    expect(part('above')).not.toBeNull();
    state.answer = fail(403, 'PERMISSION_DENIED');
    await minute();
    expect(part('above')).toBeNull();
  });

  it('Urdu', async () => {
    setLanguage('ur');
    await show(PAGE);
    expect(words(part('above'))).toBe(
      'Rs 87,000آپ کی حد سے زیادہ مال میں رکے ہیں۔4:00 بجے کا حساب' +
        'MuttonRs 84,00042 کلو زیادہ ہے۔ آپ کی حد: 3 دن۔10 دن کا مال: 60 کلو۔ روز تقریباً 6 کلو لگتا ہے۔Rs 2,000 فی کلو کے حساب سے، 26 دسمبر' +
        'OilRs 3,0006 لیٹر زیادہ ہے۔ آپ کی حد: زیادہ سے زیادہ 20 لیٹر۔13 دن کا مال: 26 لیٹر۔ روز تقریباً 2 لیٹر لگتا ہے۔Rs 500 فی لیٹر کے حساب سے، 20 دسمبر',
    );
    expect(words(part('no_limit'))).toContain('Tissue');
    expect(words(part('no_limit'))).toMatch(/اور 10$/);
  });
});
