import { describe, expect, it } from 'vitest';
import { lineMinor, orderNeed, orderTotal, toPacks, usageNeed } from './need.js';

const kg = (n: number): bigint => BigInt(n * 1000);
const f = (num: bigint, den = 1n) => ({ num, den });

describe('orderNeed [15 O-5, T-1]', () => {
  it('by recipe: 40 kg + 10 % − 20 = 24 kg', () => {
    expect(orderNeed({ there: kg(20), on_the_way: 0n, on_the_way_in_time: 0n, need: f(kg(40)), safety_bp: 1000, limits: null })).toEqual({ by: 'recipe', need: kg(40), safety: kg(4), on_the_way: 0n, qty: kg(24) });
  });
  it('by limits: 4 kg there, 5 / 20 → 16 kg; with 6 kg on the way → 0', () => {
    const q = { there: kg(4), on_the_way: 0n, on_the_way_in_time: 0n, need: null, safety_bp: 1000, limits: { min: kg(5), max: kg(20) } };
    expect(orderNeed(q)).toMatchObject({ by: 'limits', qty: kg(16) });
    expect(orderNeed({ ...q, on_the_way: kg(6) })).toMatchObject({ by: 'limits', on_the_way: kg(6), qty: 0n });
    expect(orderNeed({ ...q, there: kg(5) }).qty).toBe(kg(15)); // at the minimum it is ordered
  });
  it('[P9-02] "At least" 0: ordered only when nothing is there or on the way', () => {
    const q = { there: 0n, on_the_way: 0n, on_the_way_in_time: 0n, need: f(kg(90)), safety_bp: 1000, limits: { min: 0n, max: kg(5) } };
    expect(orderNeed(q)).toMatchObject({ by: 'limits', qty: kg(5) });
    expect([orderNeed({ ...q, there: 1n }).qty, orderNeed({ ...q, on_the_way: 1n }).qty]).toEqual([0n, 0n]);
  });
  it('limits win over a recipe, and count every order on the way', () => {
    expect(orderNeed({ there: kg(4), on_the_way: kg(1), on_the_way_in_time: 0n, need: f(kg(90)), safety_bp: 1000, limits: { min: kg(5), max: kg(20) } })).toMatchObject({ by: 'limits', qty: kg(15) });
  });
  it('by recipe only what comes in time is taken off [O-7]', () => {
    expect(orderNeed({ there: kg(20), on_the_way: kg(9), on_the_way_in_time: kg(4), need: f(kg(40)), safety_bp: 1000, limits: null })).toMatchObject({ on_the_way: kg(4), qty: kg(20) });
  });
  it('not known is never 0: no amount until a person has looked [O-6]', () => {
    expect(orderNeed({ there: null, on_the_way: 0n, on_the_way_in_time: 0n, need: f(kg(40)), safety_bp: 1000, limits: null }).qty).toBeNull();
    expect(orderNeed({ there: null, on_the_way: 0n, on_the_way_in_time: 0n, need: null, safety_bp: 1000, limits: { min: 1n, max: 2n } }).qty).toBeNull();
  });
  it('neither limits nor recipe: by hand', () => {
    expect(orderNeed({ there: kg(1), on_the_way: 0n, on_the_way_in_time: 0n, need: null, safety_bp: 1000, limits: null })).toMatchObject({ by: 'hand', qty: null });
  });
  it('rounds up once, at the end; need and safety add up to what is asked', () => {
    // 3 × 1/3 g is 1 g, not 3 × 1 g
    expect(orderNeed({ there: 0n, on_the_way: 0n, on_the_way_in_time: 0n, need: f(1n, 3n), safety_bp: 0, limits: null }).qty).toBe(1n);
    const r = orderNeed({ there: 0n, on_the_way: 0n, on_the_way_in_time: 0n, need: f(1001n, 10n), safety_bp: 1000, limits: null });
    expect(r.qty).toBe(111n); // 110.11 → 111
    expect(r.need! + r.safety!).toBe(111n);
  });
  it('random amounts: never below 0, never less than what is missing, never a pack too few', () => {
    let s = 7;
    const rnd = (n: number): bigint => BigInt((s = (s * 48271) % 2147483647) % n);
    for (let i = 0; i < 2000; i++) {
      const need = f(rnd(900_000), 1n + rnd(9));
      const there = rnd(60_000);
      const way = rnd(20_000);
      const bp = Number(rnd(5001));
      const q = orderNeed({ there, on_the_way: way, on_the_way_in_time: way, need, safety_bp: bp, limits: null }).qty!;
      expect(q >= 0n).toBe(true);
      expect((there + way + q) * need.den * 10_000n >= need.num * BigInt(10_000 + bp)).toBe(true);
      const pack = 1n + rnd(7000);
      const p = toPacks(q, pack);
      expect(p % pack === 0n && p >= q && p - q < pack).toBe(true);
    }
  });
});

describe('usageNeed [15 O-4, O-5]', () => {
  it('plates × usage per plate, exact until the end', () => {
    const need = usageNeed([
      { plates: 100, usage: new Map([['chicken', f(400n)], ['oil', f(1n, 3n)]]) },
      { plates: 2, usage: new Map([['oil', f(1n, 3n)]]) },
      { plates: 0, usage: new Map([['salt', f(1n)]]) },
    ]);
    expect(need.get('chicken')).toEqual(f(40_000n));
    expect(need.get('oil')).toEqual(f(34n));
    expect(need.has('salt')).toBe(false);
  });
});

describe('packs and money [15 O-8, T-5]', () => {
  it('up to whole packs; no pack → as it is', () => {
    expect(toPacks(kg(12), kg(5))).toBe(kg(15));
    expect(toPacks(kg(15), kg(5))).toBe(kg(15));
    expect(toPacks(kg(12), null)).toBe(kg(12));
  });
  it('12 kg × 1,700 + 8 kg × 1,800 = Rs 34,800', () => {
    const lines = [{ stock_unit: 'g' as const, qty: kg(12), rate_minor: 170_000n }, { stock_unit: 'g' as const, qty: kg(8), rate_minor: 180_000n }];
    expect(lineMinor(lines[0]!)).toBe(2_040_000n);
    expect(orderTotal(lines)).toEqual({ minor: 3_480_000n, without_rate: 0 });
  });
  it('a line without a rate has no amount and is counted; none with a rate → no total, never 0', () => {
    const none = { stock_unit: 'piece' as const, qty: 20n, rate_minor: null };
    expect(lineMinor(none)).toBeNull();
    expect(orderTotal([none, { stock_unit: 'piece', qty: 3n, rate_minor: 1_000n }])).toEqual({ minor: 3_000n, without_rate: 1 });
    expect(orderTotal([none])).toEqual({ minor: null, without_rate: 1 });
  });
});
