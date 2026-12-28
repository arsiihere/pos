import { describe, expect, it } from 'vitest';
import { billCheck, farFromRate, latestAmounts } from './bill';
import { foldItemCost, initialFoldState, stepItemCost, type CostHistory, type ItemStep } from './mwa';

// 08 v1.4.8 E5-3, E5-4, E5-9: the pure rules of a delivery's bill (tests #72, #73, #77).
const state = (bill_total: bigint | null, amounts: (bigint | null)[], rounded = false) => billCheck({ bill_total, rounded, amounts }).state;

describe('[08e #72] billCheck (E5-3)', () => {
  it('without a bill total there is nothing to check; a rounding without one is refused', () => {
    expect(billCheck({ bill_total: null, rounded: false, amounts: [100n, null] })).toEqual({ state: 'none', items_total: 100n, unpriced: 1 });
    expect(state(null, [100n], true)).toBe('not_rounded');
  });

  it('every line priced: Rs 1 per line is still a match, one paisa more is not, either way', () => {
    expect(state(700_000n, [500_000n, 200_000n])).toBe('match');
    for (const n of [1, 3, 20]) {
      const amounts = Array.from({ length: n }, () => 10_000n);
      const sum = 10_000n * BigInt(n);
      const slack = 100n * BigInt(n);
      expect(state(sum + slack, amounts), `${n} up`).toBe('match');
      expect(state(sum - slack, amounts), `${n} down`).toBe('match');
      expect(state(sum + slack + 1n, amounts), `${n} up +1`).toBe('different');
      expect(state(sum - slack - 1n, amounts), `${n} down -1`).toBe('different');
    }
  });

  it('rounded by the seller: Rs 100 at most, and 2 % of the bill at most', () => {
    expect(state(1_670_000n, [1_680_000n], true)).toBe('match'); // Rs 100 on Rs 16,700
    expect(state(1_669_999n, [1_680_000n], true)).toBe('not_rounded'); // Rs 100.01
    expect(state(1_690_000n, [1_680_000n], true)).toBe('match'); // the bill is more
    expect(state(200_000n, [204_000n], true)).toBe('match'); // 2 % of Rs 2,000 = Rs 40
    expect(state(200_000n, [204_001n], true)).toBe('not_rounded');
    expect(state(200_000n, [200_000n], true)).toBe('match');
  });

  it('a line without an amount: open below the bill, different at or above it, never rounded', () => {
    expect(billCheck({ bill_total: 700_000n, rounded: false, amounts: [500_000n, null] })).toEqual({ state: 'open', items_total: 500_000n, unpriced: 1 });
    expect(state(700_000n, [null, null])).toBe('open');
    expect(state(700_000n, [700_000n, null])).toBe('different');
    expect(state(700_000n, [700_001n, null])).toBe('different');
    expect(state(700_000n, [695_000n, null], true)).toBe('not_rounded');
  });

  it('the greatest values stay exact', () => {
    const max = 10_000_000_000n;
    expect(state(max, Array.from({ length: 20 }, () => max))).toBe('different');
    expect(state(max, [max])).toBe('match');
  });
});

describe('[08e #73] farFromRate (E5-4)', () => {
  it('more than 50 % away, up or down; exactly 50 % is not', () => {
    const at = { amount: 70_000n, qty: 1_000n }; // Rs 700 per kg
    expect(farFromRate({ amount: 700_000n, qty: 1_000n }, at)).toBe(true); // 7,000 typed for 700
    expect(farFromRate({ amount: 105_000n, qty: 1_000n }, at)).toBe(false);
    expect(farFromRate({ amount: 105_001n, qty: 1_000n }, at)).toBe(true);
    expect(farFromRate({ amount: 35_000n, qty: 1_000n }, at)).toBe(false);
    expect(farFromRate({ amount: 34_999n, qty: 1_000n }, at)).toBe(true);
    // the rate, not the amount: ten times the goods for ten times the money
    expect(farFromRate({ amount: 700_000n, qty: 10_000n }, at)).toBe(false);
  });
});

describe('[08e] latestAmounts (E5-1): a price event over what stands', () => {
  it('a line named wins, null takes away, the rest stays; the rounding is as of the last event', () => {
    const from = { amounts: new Map([[1, 100n], [2, null], [3, 300n]]), bill_total: 700n, rounded: true };
    expect(latestAmounts(from, { lines: [{ line_no: 2, price_total_minor: '200' }, { line_no: 3, price_total_minor: null }] })).toEqual({
      amounts: new Map([[1, 100n], [2, 200n], [3, null]]),
      bill_total: 700n,
      rounded: false,
    });
    expect(latestAmounts(from, { lines: [], bill_total_minor: null })).toMatchObject({ bill_total: null });
    expect(latestAmounts(from, { lines: [], bill_total_minor: '800', rounded: true })).toMatchObject({ bill_total: 800n, rounded: true });
  });
});

const recv = (seq: number, qty: number, price?: string, day_seq = 1): ItemStep => ({ kind: 'move', order_seq: seq, seq, line_no: 1, day_seq, stock_unit: 'g', qty_signed: qty, price_total_minor: price ?? null });
const count = (seq: number, qty: number, day_seq = 1): ItemStep => ({ kind: 'raw_count', order_seq: seq, seq, line_no: 0, day_seq, stock_unit: 'g', qty });
const live = (steps: ItemStep[]) => steps.reduce(stepItemCost, initialFoldState());

describe('[08e #77] unpriced_qty in the fold (E5-9)', () => {
  it('adds up what came without an amount; a later priced delivery does not clear it', () => {
    const steps = [recv(1, 1_000, '70000'), recv(2, 90_000), recv(3, 5_000, '350000')];
    expect(live(steps).unpriced_qty).toBe(90_000);
    expect(foldItemCost(steps)).toEqual(live(steps));
  });

  it('gone with the amount; waste and counts do not touch it', () => {
    expect(live([recv(1, 90_000, '6300000')]).unpriced_qty).toBe(0);
    expect(live([recv(1, 90_000), count(2, 80_000), { ...recv(3, 1), qty_signed: -500 } as ItemStep]).unpriced_qty).toBe(90_000);
  });

  it('back to 0 when one line alone sets the average on an empty stock; not while stock is left', () => {
    expect(live([recv(1, 90_000), count(2, 0), recv(3, 5_000, '350000')]).unpriced_qty).toBe(0);
    expect(live([recv(1, 90_000), count(2, 10), recv(3, 5_000, '350000')]).unpriced_qty).toBe(90_000);
  });

  it('back to 0 at a unit change and at a restart (E3-14)', () => {
    expect(live([recv(1, 90_000), { ...recv(2, 12), stock_unit: 'piece' }]).unpriced_qty).toBe(12);
    const h: CostHistory = { opened: [1, 10], sets: [{ frozen_seq: 5, day_seq: 1, holds: false }] };
    expect(foldItemCost([recv(1, 90_000), recv(11, 5_000, undefined, 10)], h).unpriced_qty).toBe(5_000);
  });
});
