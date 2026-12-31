import { describe, expect, it } from 'vitest';
import { fill, singularFor } from './en';

// ⚠️ 05 v1.0.58 QA6 NIT ("1 people left · Rs 2,144", "1 orders"): an English count of exactly 1 takes the singular.
describe('[05 v1.0.58 QA6 NIT] one person, one order', () => {
  it('fill: {n} = 1 → the singular noun; any other number keeps the plural', () => {
    expect(fill('{n} people left · {m}', { n: '1', m: 'Rs 2,144' })).toBe('1 person left · Rs 2,144');
    expect(fill('{n} people left · {m}', { n: '2', m: 'Rs 2,144' })).toBe('2 people left · Rs 2,144');
    expect(fill('{n} orders', { n: '1' })).toBe('1 order');
    expect(fill('Carry {n} orders to tomorrow', { n: '1' })).toBe('Carry 1 order to tomorrow');
    expect(fill('{count} shifts are still open — close them first', { count: '1' })).toBe('1 shift is still open — close them first');
    expect(fill('{n} items not placed yet', { n: '1' })).toBe('1 item not placed yet');
    expect(fill('{n} items need a weight: {items}', { n: '1', items: 'Fish' })).toBe('1 item needs a weight: Fish');
    expect(fill('{n} people have it.', { n: '1' })).toBe('1 person has it.');
  });
  it('Urdu: one person is one (QA P9-51); a noun that is the same for one and many is left as it is', () => {
    expect(singularFor('{n} افراد باقی · {m}', ['n'])).toBe('{n} فرد باقی · {m}');
    expect(singularFor('{n} آرڈر · {m}', ['n'])).toBe('{n} آرڈر · {m}');
  });
  it('a 1 that is not the count before the noun changes nothing', () => {
    expect(fill('{m} people', { m: '1', n: '3' })).toBe('1 person');
    expect(fill('Token {n} · 3 orders', { n: '1' })).toBe('Token 1 · 3 orders');
  });
});
