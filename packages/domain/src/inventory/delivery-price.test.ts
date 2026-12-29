// 08 v1.4.9 §10.2 tests 83, 86, 90 (the pure halves).
import { describe, expect, it } from 'vitest';
import type { Rate } from './bill.js';
import { DELIVERY_LINES_MAX, lineBefore, priceQuestion, rateChange, supplierKey, supplierShown } from './delivery-price.js';

const r = (amount: number | bigint, qty: number | bigint): Rate => ({ amount: BigInt(amount), qty: BigInt(qty) });
const set = (num: number, den: number) => ({ num: BigInt(num), den: BigInt(den) });

describe('[08 E6-2, test 83] the supplier name', () => {
  it('compares trimmed, single-spaced and lower-cased; no name is no supplier', () => {
    expect(supplierKey('  Karim   Meat ')).toBe(supplierKey('karim meat'));
    expect([supplierKey(null), supplierKey('   ')]).toEqual([null, null]);
  });

  it.each([
    ['Ali 0300-1234567', 'Ali'],
    ['Ali (0300) 1234567', 'Ali'],
    ['+92 300 1234567 Ali Traders', 'Ali Traders'],
    ['0300/123/4567', null],
    ['علی ۰۳۰۰۱۲۳۴۵۶۷', 'علی'],
    ['Ali 0300-1234567 Bashir 0321.765.4321', 'Ali Bashir'],
    ['Shop 14, Block 5', 'Shop 14, Block 5'],
    ['Ali & Co.', 'Ali & Co.'],
    ['—', null],
    [null, null],
  ])('%s → %s', (typed, shown) => expect(supplierShown(typed)).toBe(shown));

  it('is cut at 60 characters, never inside one', () => {
    expect(supplierShown('a'.repeat(61))).toBe('a'.repeat(60));
    expect([...supplierShown('😀a'.repeat(40))!]).toHaveLength(60);
  });
});

describe('[08 E6-2, test 83] the line before', () => {
  const line = (id: number, supplier: string | null) => ({ id, supplier });
  const pick = (newest: string | null, earlier: (string | null)[]) => {
    const b = lineBefore({ supplier: newest }, earlier.map((s, i) => line(i, s)));
    return b === null ? null : [b.line.id, b.same_supplier];
  };

  it('is the latest of the same supplier, else the latest other, else none', () => {
    expect(pick('Ali', ['Bashir', ' ALI ', 'Ali'])).toEqual([1, true]);
    expect(pick('Ali', ['Bashir', 'Karim'])).toEqual([0, false]);
    expect(pick('Ali', [])).toBeNull();
  });

  it('a line without a name is never the same as another', () => {
    expect(pick(null, [null, null])).toEqual([0, false]);
    expect(pick('Ali', [null])).toEqual([0, false]);
    expect(pick(null, ['Ali'])).toEqual([0, false]);
  });

  it('[14 P-5] picked from the list, the id decides; one only typed is compared by its name', () => {
    const from = (supplier_id: string | null, supplier: string | null) => ({ supplier_id, supplier });
    const same = (a: ReturnType<typeof from>, b: ReturnType<typeof from>) => lineBefore(a, [b])!.same_supplier;
    expect(same(from('A', 'Ali'), from('A', 'Ali Traders'))).toBe(true);
    expect(same(from('A', 'Ali'), from('B', 'Ali'))).toBe(false);
    expect(same(from('A', 'Ali'), from(null, ' ali'))).toBe(true);
    expect(same(from('A', 'Ali'), from(null, null))).toBe(false);
  });

  it('stops at the first of the same supplier and after 200 lines', () => {
    let read = 0;
    const lines = function* (at: number) {
      for (;;) yield line(read, ++read === at ? 'Ali' : 'Bashir');
    };
    expect(lineBefore({ supplier: 'Ali' }, lines(3))).toMatchObject({ same_supplier: true });
    expect(read).toBe(3);
    read = 0;
    expect(lineBefore({ supplier: 'Ali' }, lines(DELIVERY_LINES_MAX + 1))).toEqual({ line: line(0, 'Bashir'), same_supplier: false });
    expect(read).toBe(DELIVERY_LINES_MAX);
  });
});

describe('[08 E6-5, test 86] the question', () => {
  const ask = (newest: Rate, p: ReturnType<typeof set> | null, unit: 'g' | 'ml' | 'piece' = 'g', bp = 500) => priceQuestion(newest, p, unit, bp);

  it('asks above 5 %, up and down, and not at exactly 5 %', () => {
    // set price Rs 700/kg = 70 minor a gram
    expect(ask(r(735_000, 10_000), set(70, 1))).toEqual({ ask: null, gap_bp: 500 });
    expect(ask(r(735_010, 10_000), set(70, 1))).toEqual({ ask: 'price_differs', gap_bp: 500 });
    expect(ask(r(665_000, 10_000), set(70, 1))).toEqual({ ask: null, gap_bp: -500 });
    expect(ask(r(664_990, 10_000), set(70, 1)).ask).toBe('price_differs');
    expect(ask(r(80_000, 1_000), set(70, 1))).toEqual({ ask: 'price_differs', gap_bp: 1429 });
    expect(ask(r(20_000, 1_000), set(10, 1), 'ml').gap_bp).toBe(10_000);
  });

  it('a crate of 30: the rate is per piece', () => {
    expect(ask(r(90_000, 30), set(2_500, 1), 'piece')).toEqual({ ask: 'price_differs', gap_bp: 2000 });
  });

  it('no price is a question of its own, never read as 0; 0 % asks nothing', () => {
    expect(ask(r(1, 1), null)).toEqual({ ask: 'no_price', gap_bp: null });
    expect(ask(r(1, 1), null, 'g', 0).ask).toBeNull();
    expect(ask(r(900, 1), set(1, 1), 'g', 0).ask).toBeNull();
  });

  it('ends when the set price shows the same as the delivery; a rate below one paisa does not', () => {
    expect(ask(r(750, 100), set(8, 1), 'piece').ask).toBeNull(); // tissues at 7.5 paisa, set as 8
    expect(ask(r(30, 100), set(1, 1), 'piece').ask).toBe('price_differs');
  });

  it('holds for amounts of 10^10', () => {
    expect(ask(r(10n ** 10n, 1_000_000), set(9_000, 1)).gap_bp).toBe(1111);
  });
});

describe('[08 E6-12, test 90] dearer and cheaper', () => {
  it('percent and what it costs on this delivery', () => {
    expect(rateChange(r(260_000, 20_000), r(100_000, 10_000))).toEqual({ change_bp: 3000, effect_minor: 60_000n });
    expect(rateChange(r(90_000, 10_000), r(100_000, 10_000))).toEqual({ change_bp: -1000, effect_minor: -10_000n });
  });

  it('rounds half away from zero, up and down', () => {
    expect(rateChange(r(3, 1), r(5, 2))!.effect_minor).toBe(1n);
    expect(rateChange(r(2, 1), r(5, 2))!.effect_minor).toBe(-1n);
  });

  it('equal rates are no change; from free of charge there is no percent', () => {
    expect(rateChange(r(200, 2), r(100, 1))).toBeNull();
    expect(rateChange(r(3_333, 1), r(10_000, 3))).toBeNull(); // Rs 33.33 against a third of Rs 100: not "dearer", not "cheaper"
    expect(rateChange(r(200, 2), r(0, 1))).toEqual({ change_bp: null, effect_minor: 200n });
  });
});
