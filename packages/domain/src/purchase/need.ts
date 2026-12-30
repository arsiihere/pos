// 15 v0.2 O-5, O-7, O-8: how much to order. Pure, exact fractions inside, rounded up once at the end. The screen runs it
// on each change; the hub does not check it again. An amount that is not known is null, never 0.
import type { Fraction } from '../inventory/conversions.js';
import type { Unit } from '../units.js';

const ceil = (num: bigint, den: bigint): bigint => (num <= 0n ? 0n : (num + den - 1n) / den);

export interface NeedQuery {
  /** what the store holds now (O-6); null = not known */
  there: bigint | null;
  /** ordered and due today or later, all of it; and the part that comes by the last day bought for (O-7) */
  on_the_way: bigint;
  on_the_way_in_time: bigint;
  /** what the dishes will use; null = no recipe uses it */
  need: Fraction | null;
  safety_bp: number;
  limits: { min: bigint; max: bigint } | null;
}

export interface NeedAnswer {
  by: 'limits' | 'recipe' | 'hand';
  /** rounded so that need + safety is exactly what is asked for; null when limits or a person decide */
  need: bigint | null;
  safety: bigint | null;
  /** what was taken off as on the way */
  on_the_way: bigint;
  /** null = a person has to say it: look first, or no rule for this item */
  qty: bigint | null;
}

/** O-5: limits win over a recipe; an item with neither is ordered by hand. */
export function orderNeed(q: NeedQuery): NeedAnswer {
  if (q.limits !== null) {
    const have = q.there === null ? null : q.there + q.on_the_way;
    return { by: 'limits', need: null, safety: null, on_the_way: q.on_the_way, qty: have === null ? null : have <= q.limits.min ? q.limits.max - have : 0n };
  }
  if (q.need === null) return { by: 'hand', need: null, safety: null, on_the_way: q.on_the_way, qty: null };
  const asked = ceil(q.need.num * BigInt(10_000 + q.safety_bp), q.need.den * 10_000n);
  const need = ceil(q.need.num, q.need.den);
  const left = q.there === null ? null : asked - q.there - q.on_the_way_in_time;
  return { by: 'recipe', need, safety: asked - need, on_the_way: q.on_the_way_in_time, qty: left === null ? null : left > 0n ? left : 0n };
}

/** O-5: Σ plates × what one plate uses, per stock item. */
export function usageNeed(dishes: readonly { plates: number; usage: ReadonlyMap<string, Fraction> }[]): Map<string, Fraction> {
  const out = new Map<string, Fraction>();
  for (const d of dishes) {
    if (d.plates <= 0) continue;
    for (const [id, u] of d.usage) {
      const a = out.get(id) ?? { num: 0n, den: 1n };
      out.set(id, reduce(a.num * u.den + u.num * BigInt(d.plates) * a.den, a.den * u.den));
    }
  }
  return out;
}

function reduce(num: bigint, den: bigint): Fraction {
  let x = num < 0n ? -num : num;
  let y = den;
  while (y !== 0n) [x, y] = [y, x % y];
  return x === 0n ? { num: 0n, den: 1n } : { num: num / x, den: den / x };
}

/** O-8: up to whole packs; null = this supplier sells it loose. */
export const toPacks = (qty: bigint, pack: bigint | null): bigint => (pack === null || pack <= 0n ? qty : ceil(qty, pack) * pack);

export interface PricedLine {
  stock_unit: Unit;
  qty: bigint;
  /** per kg, litre or piece; null = no rate yet */
  rate_minor: bigint | null;
}

/** O-8: a line's money, half up; null without a rate. */
export function lineMinor(l: PricedLine): bigint | null {
  if (l.rate_minor === null) return null;
  const per = l.stock_unit === 'piece' ? 1n : 1000n;
  return (2n * l.qty * l.rate_minor + per) / (2n * per);
}

/** O-8: the order's total and how many lines have no rate; null when none has one. */
export function orderTotal(lines: readonly PricedLine[]): { minor: bigint | null; without_rate: number } {
  const known = lines.map(lineMinor).filter((m): m is bigint => m !== null);
  return { minor: known.length === 0 ? null : known.reduce((a, b) => a + b, 0n), without_rate: lines.length - known.length };
}
