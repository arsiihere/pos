import { describe, expect, it } from 'vitest';
import { aBranchConfig } from '@pos/events/testing';
import { counterLine, groupWords, togetherKey } from './Cart';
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
});
