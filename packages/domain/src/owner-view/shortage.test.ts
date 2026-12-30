// 16 v0.2 K-1 to K-4a, K-7; tests K-T1 to K-T3 and the warnings of K-T7 (the pure half).
import { describe, expect, it } from 'vitest';
import { shortageOf, type ShortageSheet, type ShortageSheetItem } from './shortage.js';

const row = (stock_item_id: string, value: number, over: Partial<ShortageSheetItem> = {}): ShortageSheetItem => ({
  stock_item_id,
  stock_unit: 'g',
  variance_qty: 1_000,
  variance_value_minor: String(value),
  flag: 'over',
  unreliable_reasons: [],
  ...over,
});
const doubted = (id: string, over: Partial<ShortageSheetItem>) => row(id, 9_999_900, { flag: 'unreliable', ...over });
const of = (items: ShortageSheetItem[], more: Partial<ShortageSheet> = {}) => shortageOf({ settings: { pct_bp: 300, value_minor: '50000' }, items, ...more }, 77);

describe('[16 K-T1] the list', () => {
  it('seven over: the first five, the biggest first; the sum and the number hold all seven', () => {
    const s = of([100, 700, 300, 600, 200, 500, 400].map((v) => row(`I${v}`, v)));
    expect(s.top.map((i) => [i.stock_item_id, i.value_minor])).toEqual([['I700', 700], ['I600', 600], ['I500', 500], ['I400', 400], ['I300', 300]]);
    expect([s.count, s.value_minor, s.items, s.closed_at]).toEqual([7, 2_800, 7, 77]);
    expect(s).not.toHaveProperty('at_least');
    expect(s.top[0]).toEqual({ stock_item_id: 'I700', qty: 1_000, stock_unit: 'g', value_minor: 700 });
  });

  it('equal rupees by id; by the number, not by the text', () => {
    expect(of([row('C', 90), row('B', 100), row('A', 100)]).top.map((i) => i.stock_item_id)).toEqual(['A', 'B', 'C']);
  });

  it('fewer than five; none, with the limits of that sheet; a sheet without items', () => {
    expect(of([row('A', 10), row('B', 20)])).toMatchObject({ count: 2, value_minor: 30, top: [{ stock_item_id: 'B' }, { stock_item_id: 'A' }] });
    const none = { closed_at: 77, limits: { pct_bp: 300, value_minor: 50_000 }, value_minor: 0, count: 0, top: [], unreliable: [], under: 0 };
    expect(of([row('A', 290_000, { flag: 'ok' })])).toEqual({ ...none, items: 1 });
    expect(of([])).toEqual({ ...none, items: 0 });
  });

  it('a value that is not an exact number is refused, never rounded', () => {
    expect(() => of([row('A', 0, { variance_value_minor: '9007199254740993' })])).toThrow();
    expect(() => of([row('A', 0, { variance_value_minor: null })])).toThrow();
    expect(() => of([row('A', Number.MAX_SAFE_INTEGER), row('B', 1)])).toThrow();
  });
});

describe('[16 K-T2] unreliable items', () => {
  it('a big value is not in the list and not in the sum, and leaves no figure', () => {
    const s = of([row('A', 100), doubted('B', { unreliable_reasons: ['no_cost', 'sales_after_count'] })]);
    expect(s).toMatchObject({ items: 2, count: 1, value_minor: 100, unreliable: [{ stock_item_id: 'B', reason: 'no_cost' }] });
    expect(JSON.stringify(s)).not.toContain('99999');
  });

  it.each([
    [{ unreliable_reasons: ['baseline'] }, 'baseline'],
    [{ unreliable_reasons: ['baseline'], baseline_cause: 'link_changed' }, 'link_changed'],
    [{ unreliable_reasons: ['estimated'] }, 'estimated'],
    [{ unreliable_reasons: ['estimated'], late_count: true }, 'late_count'],
    [{ unreliable_reasons: ['coverage'], opening_doubt: ['estimated'] }, 'coverage'],
    [{ opening_doubt: ['estimated', 'incomplete_closing'] }, 'opening_estimated'],
    [{ opening_doubt: ['used_after_count'] }, 'opening_used_after'],
    [{ opening_doubt: ['incomplete_closing'] }, 'opening_incomplete'],
  ] as [Partial<ShortageSheetItem>, string][])('%o → %s: the first of its own, else the first doubt of the opening', (over, reason) => {
    expect(of([doubted('B', over)]).unreliable).toEqual([{ stock_item_id: 'B', reason }]);
  });

  it('all unreliable; one of forty reliable', () => {
    const many = Array.from({ length: 39 }, (_, n) => doubted(`I${n}`, { unreliable_reasons: ['baseline'] }));
    expect(of(many)).toMatchObject({ items: 39, count: 0, value_minor: 0, top: [] });
    const s = of([...many, row('OK', 1, { flag: 'ok' })]);
    expect([s.items, s.unreliable.length, s.count]).toEqual([40, 39, 0]);
  });
});

describe('[16 K-T3] a range', () => {
  const high = { variance_qty: 3_000, variance_value_minor: '900' };
  it("the row's own end, nearer to zero, with at_least on the row and on the sum", () => {
    const s = of([row('A', 300, { variance_qty: 1_500, high }), row('B', 200)]);
    expect(s).toMatchObject({ value_minor: 500, at_least: true });
    expect(s.top).toEqual([{ stock_item_id: 'A', qty: 1_500, stock_unit: 'g', value_minor: 300, at_least: true }, { stock_item_id: 'B', qty: 1_000, stock_unit: 'g', value_minor: 200 }]);
  });

  it('at_least on the sum also when that row is the sixth; not for a row that is not over', () => {
    const five = [6, 5, 4, 3, 2].map((v) => row(`I${v}`, v));
    const s = of([...five, row('Z', 1, { high })]);
    expect(s.at_least).toBe(true);
    expect(s.top.some((i) => 'at_least' in i)).toBe(false);
    expect(of([...five, row('Z', 1, { flag: 'ok', high })])).not.toHaveProperty('at_least');
  });

  it('less used: counted, no rupees', () => {
    expect(of([row('A', -80_000, { flag: 'under' }), row('B', 5)])).toMatchObject({ under: 1, count: 1, value_minor: 5 });
  });
});

describe("[16 K-T7] the sheet's own warnings travel along", () => {
  it('no bill amount on the row; something not in the calculation on every over row', () => {
    const items = [row('A', 2, { unpriced_qty: 40 }), row('B', 1)];
    expect(of(items).top).toEqual([expect.objectContaining({ unpriced: true }), expect.not.objectContaining({ unpriced: true })]);
    expect(of(items, { uncalculated: [] }).top.some((i) => 'maybe_left_out' in i)).toBe(false);
    expect(of(items, { uncalculated: [{}] }).top.every((i) => i.maybe_left_out === true)).toBe(true);
  });
});
