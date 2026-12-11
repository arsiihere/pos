import { describe, expect, it } from 'vitest';
import { aBranchConfig } from '@pos/events/testing';
import { counterLine, groupHeads, groupWords, togetherKey } from './Cart';
import type { CartGroup } from './cart';
import type { LineView } from './CartLine';

// ⚠️ 02b v1.0.49 DN-B57 (QA15 NIT): a drink served with the food is never listed under "Food together" — a dine-in kitchen
// group holding a counter-station line reads "All together"; a takeaway keeps "From the kitchen".
describe('[02b v1.0.49 DN-B57] the cart group of drinks served with the food', () => {
  const base = aBranchConfig();
  const s = base.stations[0]!;
  const config = {
    ...base,
    stations: [s, { ...s, station_id: 'ST_COUNTER', name: 'Counter', is_counter: true }],
    items: [
      { ...base.items[0]!, item_id: 'KARAHI', station_id: s.station_id },
      { ...base.items[0]!, item_id: 'CHAI', station_id: 'ST_COUNTER' },
    ],
  } as typeof base;
  const view = (item_id: string) => ({ line: { key: item_id, item_id, quantity: 1, options: [] } }) as unknown as LineView;
  it('QA15 NIT: Chai (counter) in the kitchen group → "All together"; food alone → "Food together"', () => {
    expect(counterLine(config, view('CHAI'))).toBe(true);
    expect(counterLine(config, view('KARAHI'))).toBe(false);
    expect(togetherKey(false, true)).toBe('cart.all_together');
    expect(togetherKey(false, false)).toBe('cart.food_together');
    expect(togetherKey(true, true)).toBe('c.kitchen');
  });

  // ⚠️ 02b v1.0.51 DN-B60 (QA16 NIT 6): with the cart's "Drinks first?" question on screen, the head drops "All together"
  it('[02b v1.0.51 DN-B60] QA16 NIT 6: "All together" once — the head has no words while the question shows it; else as before', () => {
    expect(groupWords(false, true, true)).toBeNull();
    expect(groupWords(false, true, false)).toBe('All together');
    expect(groupWords(false, false, true)).toBe('Food together');
    expect(groupWords(true, true, true)).toBe(groupWords(true, true, false));
  });

  // ⚠️ 02b v1.0.52 DN-B64 (QA17-21, the tester's case): the kit's counter items are served as ready, each its own group —
  // the cart read "All together" once per line. A dine-in group of counter lines only heads "From the counter", once.
  it('[02b v1.0.52 DN-B64] QA17-21: Kheer + 2 Lassi served as ready beside the food → one "From the counter" head, the food\'s "Food together"; never "All together" per line', () => {
    const g = (promise_ms: number, ids: string[]) => ({ group: { kind: 'promise', promise_ms, lines: [] } as CartGroup, lines: ids.map(view) });
    const groups = [g(1, ['CHAI']), g(1, ['CHAI']), g(2, ['KARAHI'])];
    expect(groupHeads(config, groups, false, false)).toEqual(['From the counter', 'skip', 'Food together']);
    expect(groupHeads(config, [g(1, ['CHAI', 'KARAHI'])], false, false)).toEqual(['All together']);
  });

  // ⚠️ 02b v1.0.54 DN-B65 (QA18-18): the counter's takeaway cart headed Chai (Counter station) "From the kitchen"; the
  // tablet said "From the counter". A takeaway group of counter lines only heads "From the counter" too (once for a run).
  it('[02b v1.0.54 DN-B65] QA18-18: a takeaway\'s Chai group heads "From the counter", never "From the kitchen"; the food keeps "From the kitchen"', () => {
    const g = (promise_ms: number, ids: string[]) => ({ group: { kind: 'promise', promise_ms, lines: [] } as CartGroup, lines: ids.map(view) });
    expect(groupHeads(config, [g(1, ['CHAI']), g(1, ['CHAI']), g(2, ['KARAHI'])], true, false)).toEqual(['From the counter', 'skip', 'From the kitchen']);
  });
});
