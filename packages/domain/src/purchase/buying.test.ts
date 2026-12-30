import { describe, expect, it } from 'vitest';
import { boughtSums, orderedLineResult, realRate, stockMoney, type BoughtDelivery, type OrderedLine } from './buying.js';

const d = (lines: Array<[string, number | null, number, number]>, sent_back_minor = 0, let_off_minor = 0): BoughtDelivery => ({ lines: lines.map(([stock_item_id, amount_minor, came, good]) => ({ stock_item_id, amount_minor, came, good })), sent_back_minor, let_off_minor });
const one = (ds: BoughtDelivery[], unit: 'g' | 'piece' = 'g', id = 'A') => {
  const s = boughtSums(ds).get(id)!;
  return { ...s, ...realRate(s, unit) };
};
const rs = (n: number) => n * 100;

describe('15 v0.4 T-21: the two rates of O-40', () => {
  it('the table, to the rupee', () => {
    expect(one([d([['A', rs(10_500), 6000, 6000]]), d([['A', rs(7_500), 4000, 4000]])])).toMatchObject({ deliveries: 2, amount_minor: rs(18_000), came_qty: 10_000, rate_minor: rs(1_800), real_rate_minor: rs(1_800) });
    expect(one([d([['A', rs(12_000), 6000, 6000]])])).toMatchObject({ rate_minor: rs(2_000), real_rate_minor: rs(2_000) });
    expect(one([d([['A', rs(6_800), 4000, 3000]])])).toMatchObject({ rate_minor: rs(1_700), bad_charged_qty: 1000, real_rate_minor: 226_667 });
    expect(one([d([['A', rs(6_800), 4000, 3000]], rs(1_700))])).toMatchObject({ rate_minor: rs(1_700), bad_charged_qty: 0, back_minor: rs(1_700), real_rate_minor: rs(1_700) });
    expect(one([d([['A', rs(6_800), 4000, 3000]], rs(850))])).toMatchObject({ bad_charged_qty: 500, real_rate_minor: 198_333 });
    expect(one([d([['A', rs(6_800), 4, 3]], rs(850))], 'piece')).toMatchObject({ rate_minor: rs(1_700), bad_charged_qty: 1, real_rate_minor: 198_333 });
  });

  it('goods sent back that were good, and more than the bad was worth, change nothing', () => {
    expect(one([d([['A', rs(22_000), 10_000, 10_000]], rs(2_200))])).toMatchObject({ back_minor: 0, real_rate_minor: rs(2_200) });
    expect(one([d([['A', rs(6_800), 4000, 3000]], rs(3_000))])).toMatchObject({ back_minor: rs(1_700), real_rate_minor: rs(1_700) });
  });

  it('two items with charged bad on one bill share what came back by their worth', () => {
    const bill = d([['A', rs(4_000), 4000, 3000], ['B', rs(6_000), 2000, 1000]], rs(2_000)); // worth 1,000 and 3,000
    expect(one([bill])).toMatchObject({ back_minor: rs(500), bad_charged_qty: 500 });
    expect(one([bill], 'g', 'B')).toMatchObject({ back_minor: rs(1_500), bad_charged_qty: 500 });
  });

  it('let off: on a bill of one item it lowers the real rate, on several it does not', () => {
    expect(one([d([['A', rs(10_000), 5000, 5000]], 0, rs(500))])).toMatchObject({ let_off_minor: rs(500), rate_minor: rs(2_000), real_rate_minor: rs(1_900) });
    expect(one([d([['A', rs(10_000), 5000, 5000], ['B', null, 1, 1]], 0, rs(500))])).toMatchObject({ let_off_minor: 0, real_rate_minor: rs(2_000) });
  });

  it('a line without an amount is counted and left out; thirds are added exactly', () => {
    expect(one([d([['A', null, 5000, 5000]]), d([['A', rs(100), 1000, 1000]])])).toMatchObject({ deliveries: 1, unpriced: 1, came_qty: 1000 });
    expect(realRate({ amount_minor: 0, came_qty: 0, good_qty: 0, back_minor: 0, let_off_minor: 0 }, 'g')).toEqual({ rate_minor: null, real_rate_minor: null });
    expect(one(Array.from({ length: 3 }, () => d([['A', 100, 3, 2]], 11))).back_minor).toBe(33);
  });
});

describe('15 v0.4 T-23: short and late of O-42', () => {
  const w = { from: '2026-11-30', to: '2026-12-29' };
  const line = (o: Partial<OrderedLine>): OrderedLine => ({ told_for: '2026-12-24', moves: [], qty: 12_000, came: [], closed: null, ...o });
  const came = (...c: Array<[number, number]>) => c.map(([day, qty]) => ({ on: `2026-12-${day}`, qty }));
  const closed = (reason: string, day: number) => ({ reason, on: `2026-12-${day}` });
  const move = (on: number, to: number) => ({ on: `2026-12-${on}`, to: `2026-12-${to}` });
  const r = (o: Partial<OrderedLine>) => orderedLineResult(line(o), w);

  it.each<[string, Partial<OrderedLine>, ReturnType<typeof r>]>([
    ['in full', { came: came([24, 12_000]) }, 'full'],
    ['7, then 5 the day after', { came: came([24, 7000], [25, 5000]) }, 'late'],
    ['8 of 10, he had none', { qty: 10_000, came: came([24, 8000]), closed: closed('had_none', 24) }, 'short'],
    ['due today, nothing yet', { told_for: '2026-12-29' }, null],
    ['past its day, nothing said', {}, 'no_answer'],
    ['past its day, part of it came', { came: came([24, 7000]) }, 'late'],
    ['we did not need the rest, before its day', { came: came([23, 7000]), closed: closed('not_needed', 23) }, null],
    ['nothing came, we bought elsewhere that day', { closed: closed('elsewhere', 24) }, null],
    ['10 of 12 that day, the rest elsewhere', { came: came([24, 10_000]), closed: closed('elsewhere', 24) }, 'short'],
    ['elsewhere the day after', { closed: closed('elsewhere', 25) }, 'short'],
    ['came some other way', { closed: closed('came', 25) }, null],
    ['declined', { closed: closed('declined', 23) }, null],
    ['moved on its day', { moves: [move(24, 26)], came: came([26, 12_000]) }, 'late'],
    ['moved two days before', { moves: [move(22, 26)], came: came([26, 12_000]) }, 'full'],
    ['moved before, nothing said after the new day', { moves: [move(22, 26)] }, 'no_answer'],
    ['moved after its day, still nothing', { moves: [move(25, 27)] }, 'late'],
    ['the rest put later before the day', { told_for: '2026-12-25', moves: [move(21, 29)], came: came([21, 7000], [28, 5000]) }, 'full'],
    ['moved to an earlier day changes nothing', { moves: [move(20, 22)], came: came([24, 12_000]) }, 'full'],
    ['11.8 of 12 is all of it', { came: came([24, 11_800]) }, 'full'],
    ['11.7 is not', { came: came([24, 11_700]) }, 'late'],
    ['11.8 in time and the last bit later', { came: came([24, 11_800], [25, 200]) }, 'full'],
    ['before the window', { told_for: '2026-11-29', came: came([24, 12_000]) }, null],
    ['its first day', { told_for: '2026-11-30', came: [{ on: '2026-11-30', qty: 12_000 }] }, 'full'],
    ['due tomorrow, here already', { told_for: '2026-12-30', came: came([29, 12_000]) }, null],
  ])('%s', (_, o, want) => expect(r(o)).toBe(want));
});

describe('15 v0.4 T-25: stockMoney', () => {
  const mutton = { stock_unit: 'g' as const, there: 60_000, used: 84_000, sale_days: 14, limit: { days: 3 }, last: { amount_minor: rs(8_000), qty: 4000 } };
  it('10 days of goods, 42 kg too much, Rs 84,000', () => {
    expect(stockMoney(mutton)).toEqual({ use: 'known', days: 10, per_day: 6000, enough: 18_000, too_much: 42_000, too_much_minor: rs(84_000), all_minor: rs(120_000) });
  });
  it('at most, with and without a use', () => {
    expect(stockMoney({ stock_unit: 'ml', there: 26_000, used: null, sale_days: 0, limit: { max: 20_000 }, last: { amount_minor: rs(500), qty: 1000 } })).toEqual({ use: 'not_known', days: null, per_day: null, enough: 20_000, too_much: 6000, too_much_minor: rs(3_000), all_minor: rs(13_000) });
  });
  it('no limit: nothing is too much', () => {
    expect(stockMoney({ ...mutton, there: 100_000, used: 70_000, limit: null, last: { amount_minor: rs(300), qty: 1000 } })).toMatchObject({ days: 20, enough: null, too_much: 0, all_minor: rs(30_000) });
  });
  it('a limit in days needs a known use', () => {
    expect(stockMoney({ ...mutton, used: null })).toMatchObject({ enough: null, too_much: 0, days: null });
    expect(stockMoney({ ...mutton, sale_days: 6 })).toMatchObject({ enough: null, days: null, per_day: null });
    expect(stockMoney({ ...mutton, sale_days: 7 }).enough).toBe(36_000);
  });
  it('[P9-01] used 0 beside a dish without a complete recipe is not known: no days, no limit in days; "At most" goes on; above 0 nothing changes', () => {
    const none = { ...mutton, used: 0, more_used: true };
    expect(stockMoney(none)).toEqual({ ...stockMoney({ ...mutton, used: null }), use: 'not_known' });
    expect(stockMoney(none)).toMatchObject({ use: 'not_known', days: null, per_day: null, enough: null, too_much: 0 });
    expect(stockMoney({ ...none, sale_days: 6 }).use).toBe('not_known');
    expect(stockMoney({ ...none, limit: { max: 50_000 } })).toMatchObject({ use: 'not_known', enough: 50_000, too_much: 10_000 });
    expect(stockMoney({ ...mutton, more_used: true })).toEqual(stockMoney(mutton));
    expect([stockMoney({ ...mutton, used: 0 }).use, stockMoney({ ...mutton, sale_days: 6 }).use]).toEqual(['known', 'few_days']);
  });
  it('used 0: all of it is too much; no rate: no rupees; enough is rounded up once', () => {
    expect(stockMoney({ ...mutton, used: 0 })).toMatchObject({ days: null, per_day: 0, enough: 0, too_much: 60_000 });
    expect(stockMoney({ ...mutton, last: null })).toMatchObject({ too_much: 42_000, too_much_minor: null, all_minor: null });
    expect(stockMoney({ ...mutton, used: 100, sale_days: 14, limit: { days: 1 } }).enough).toBe(8);
  });
});
