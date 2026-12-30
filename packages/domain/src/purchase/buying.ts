// 15 v0.4 O-40, O-42: what each supplier's goods really cost, and whether they came in full and on time. Pure; exact
// fractions inside, each figure rounded once at the end.
import type { Fraction } from '../inventory/conversions.js';
import { arrivedEnough } from './fill.js';
import type { Unit } from '../units.js';

const half = (f: Fraction): bigint => (2n * f.num + f.den) / (2n * f.den);
const plus = (a: Fraction, b: Fraction): Fraction => {
  const num = a.num * b.den + b.num * a.den;
  let den = a.den * b.den;
  let [x, y] = [num, den];
  while (y !== 0n) [x, y] = [y, x % y];
  if (x < 0n) x = -x;
  if (x === 0n) return { num: 0n, den: 1n };
  den /= x;
  return { num: num / x, den };
};
const ZERO: Fraction = { num: 0n, den: 1n };

/** One delivery as it stands: its goods lines (one per item), and what was taken off its bill since. */
export interface BoughtDelivery {
  lines: ReadonlyArray<{ stock_item_id: string; /** null = no amount yet */ amount_minor: number | null; good: number; /** good + bad they charged for */ came: number }>;
  sent_back_minor: number;
  let_off_minor: number;
}
export interface BoughtSums {
  deliveries: number;
  unpriced: number;
  amount_minor: number;
  came_qty: number;
  good_qty: number;
  /** only shown: what is left of the bad goods they charged for, by the money given back */
  bad_charged_qty: number;
  back_minor: number;
  let_off_minor: number;
}

/** O-40: one supplier's deliveries, per item. */
export function boughtSums(deliveries: readonly BoughtDelivery[]): Map<string, BoughtSums> {
  const out = new Map<string, { sums: BoughtSums; bad: Fraction; back: Fraction }>();
  for (const d of deliveries) {
    const worth = (l: BoughtDelivery['lines'][number]): Fraction => (l.amount_minor === null || l.came <= l.good ? ZERO : { num: BigInt(l.amount_minor) * BigInt(l.came - l.good), den: BigInt(l.came) });
    const all = d.lines.map(worth).reduce(plus, ZERO);
    // the money given back pays the bad goods they charged for first, all items of the delivery alike: `part` of each
    const sent = BigInt(d.sent_back_minor);
    const part: Fraction = all.num === 0n ? ZERO : sent * all.den >= all.num ? { num: 1n, den: 1n } : { num: sent * all.den, den: all.num };
    for (const l of d.lines) {
      let at = out.get(l.stock_item_id);
      if (at === undefined) out.set(l.stock_item_id, (at = { sums: { deliveries: 0, unpriced: 0, amount_minor: 0, came_qty: 0, good_qty: 0, bad_charged_qty: 0, back_minor: 0, let_off_minor: 0 }, bad: ZERO, back: ZERO }));
      if (l.amount_minor === null) {
        at.sums.unpriced += 1;
        continue;
      }
      const w = worth(l);
      const back: Fraction = { num: w.num * part.num, den: w.den * part.den };
      at.sums.deliveries += 1;
      at.sums.amount_minor += l.amount_minor;
      at.sums.came_qty += l.came;
      at.sums.good_qty += l.good;
      at.back = plus(at.back, back);
      at.bad = plus(at.bad, { num: BigInt(l.came - l.good) * (part.den - part.num), den: part.den });
      // let off on a bill of several items belongs to none of them
      if (d.lines.length === 1) at.sums.let_off_minor += Math.min(d.let_off_minor, l.amount_minor - Number((back.num + back.den - 1n) / back.den));
    }
  }
  return new Map([...out].map(([id, { sums, bad, back }]) => [id, { ...sums, bad_charged_qty: Number(half(bad)), back_minor: Number(half(back)) }]));
}

/** O-40: per kg, litre or piece, half up; null = nothing to divide by. */
export function realRate(q: Pick<BoughtSums, 'amount_minor' | 'came_qty' | 'good_qty' | 'back_minor' | 'let_off_minor'>, unit: Unit): { rate_minor: number | null; real_rate_minor: number | null } {
  const per = unit === 'piece' ? 1n : 1000n;
  const rate = (minor: number, qty: number): number | null => (qty <= 0 ? null : Number(half({ num: BigInt(minor) * per, den: BigInt(qty) })));
  return { rate_minor: rate(q.amount_minor, q.came_qty), real_rate_minor: rate(Math.max(0, q.amount_minor - q.back_minor - q.let_off_minor), q.good_qty) };
}

export interface OrderedLine {
  /** `due_date` of the version the supplier was told last, and that version's business date */
  told_for: string;
  /** later changes of the day, oldest first */
  moves: ReadonlyArray<{ on: string; to: string }>;
  qty: number;
  /** the goods that stand for it */
  came: ReadonlyArray<{ on: string; qty: number }>;
  closed: { reason: string; on: string } | null;
}

/** O-42: null = not counted, and nothing is to be said about it. */
export function orderedLineResult(l: OrderedLine, window: { from: string; to: string }): 'full' | 'short' | 'late' | 'no_answer' | null {
  let day = l.told_for;
  let movedAfter = false;
  for (const m of l.moves) {
    if (m.on < day && m.to > day) day = m.to; // agreed in time
    else if (m.on >= day) movedAfter = true;
  }
  if (day < window.from || day > window.to) return null;
  const arrived = l.came.reduce((n, c) => n + c.qty, 0);
  const enough = arrivedEnough(l.qty, arrived);
  if (l.closed !== null) {
    const { reason, on } = l.closed;
    if (reason === 'came' || reason === 'declined') return null;
    if ((reason === 'elsewhere' || reason === 'not_needed') && (on < day || (on === day && !l.came.some((c) => c.on <= on)))) return null;
  } else if (!enough) {
    if (day >= window.to) return null; // its day is not over
    if (arrived === 0 && !movedAfter) return 'no_answer';
  }
  if (l.closed !== null && !enough) return 'short';
  return arrivedEnough(l.qty, l.came.reduce((n, c) => (c.on <= day ? n + c.qty : n), 0)) ? 'full' : 'late';
}

/** O-46: fewer sale days say nothing about the use. */
export const STOCK_MONEY_DAYS_MIN = 7;

export interface StockMoneyQuery {
  stock_unit: Unit;
  there: number;
  /** what the dishes used on all its sale days; null = no published recipe uses it */
  used: number | null;
  /** a dish without a complete recipe uses it too: beside `used` 0 the use is not known */
  more_used?: boolean;
  sale_days: number;
  limit: { max: number } | { days: number } | null;
  /** the last amount asked for it, and the quantity it was asked for */
  last: { amount_minor: number; qty: number } | null;
}
export interface StockMoney {
  /** `few_days` = fewer sale days than say something */
  use: 'known' | 'few_days' | 'not_known';
  /** whole days of goods; null = the use is not known, or 0 */
  days: number | null;
  /** used a day, for the eye; null = not known */
  per_day: number | null;
  /** null = no limit that works for it */
  enough: number | null;
  too_much: number;
  too_much_minor: number | null;
  all_minor: number | null;
}

/** O-45, O-46. */
export function stockMoney(q: StockMoneyQuery): StockMoney {
  const use = q.used === null || (q.used === 0 && q.more_used === true) ? 'not_known' : q.sale_days < STOCK_MONEY_DAYS_MIN ? 'few_days' : 'known';
  const used = use === 'known' ? BigInt(q.used!) : null;
  const over = BigInt(q.sale_days);
  const enough = q.limit === null ? null : 'max' in q.limit ? q.limit.max : used === null ? null : Number((BigInt(q.limit.days) * used + over - 1n) / over);
  const too_much = enough === null ? 0 : Math.max(0, q.there - enough);
  const minor = (qty: number): number | null => (q.last === null || q.last.qty <= 0 ? null : Number(half({ num: BigInt(qty) * BigInt(q.last.amount_minor), den: BigInt(q.last.qty) })));
  return {
    use,
    days: used === null || used === 0n ? null : Number((BigInt(q.there) * over) / used),
    per_day: used === null ? null : Number(half({ num: used, den: over })),
    enough,
    too_much,
    too_much_minor: minor(too_much),
    all_minor: minor(q.there),
  };
}
