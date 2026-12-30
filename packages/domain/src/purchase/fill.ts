// 15 v0.3 O-19, O-21, O-24, O-27: goods against the orders they were picked for. Pure; whole stock units and minor units.
import type { Unit } from '../units.js';

export interface FillOrder {
  order_id: string;
  order_no: number;
  due_date: string;
  lines: ReadonlyArray<{ order_line_id: string; stock_item_id: string; qty: number; arrived: number; closed_reason: string | null }>;
}
/** `order_line_id` null = an item that is in none of the picked orders */
export interface OrderFill {
  order_id: string;
  order_line_id: string | null;
  qty: number;
}

/** O-21: these closed lines take no goods any more; every other closed line opens again when goods come. */
const OVER: ReadonlySet<string | null> = new Set(['came', 'declined']);
export const takesGoods = (closed_reason: string | null): boolean => !OVER.has(closed_reason);

/**
 * O-21: per line of the delivery, the oldest due first, each up to its rest; what is over goes to the last of them. A line
 * that has arrived (O-24: at most 2 % is missing) takes nothing while another picked one waits (QA P8B-45).
 */
export function fillOrders(orders: readonly FillOrder[], goods: readonly { stock_item_id: string; qty: number }[]): OrderFill[][] {
  const byDay = [...orders].sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : a.order_no - b.order_no));
  const newest = orders.reduce((a, b) => (b.order_no > a.order_no ? b : a));
  const given = new Map<string, number>();
  const key = (o: FillOrder, l: FillOrder['lines'][number]): string => `${o.order_id} ${l.order_line_id}`;
  return goods.map(({ stock_item_id, qty }) => {
    const all = byDay.flatMap((o) => o.lines.filter((l) => l.stock_item_id === stock_item_id && takesGoods(l.closed_reason)).map((l) => ({ o, l })));
    if (all.length === 0) return [{ order_id: newest.order_id, order_line_id: null, qty }];
    const waiting = all.filter(({ l }) => !arrivedEnough(l.qty, l.arrived));
    const takers = waiting.length === 0 ? all : waiting;
    let left = qty;
    const out: OrderFill[] = [];
    takers.forEach(({ o, l }, i) => {
      const rest = Math.max(0, l.qty - l.arrived - (given.get(key(o, l)) ?? 0));
      const take = i === takers.length - 1 ? left : Math.min(rest, left);
      if (take === 0) return;
      given.set(key(o, l), (given.get(key(o, l)) ?? 0) + take);
      out.push({ order_id: o.order_id, order_line_id: l.order_line_id, qty: take });
      left -= take;
    });
    return out;
  });
}

/** O-24: a rest of at most 2 % of the line counts as arrived. */
export const arrivedEnough = (ordered: number, arrived: number): boolean => (ordered - arrived) * 50 <= ordered;

export interface OrderDifference {
  /** came − ordered, stock units */
  qty: number;
  /** paid − the order's, per kg, litre or piece; null = one of the two is not known */
  rate_minor: bigint | null;
  /** (paid rate − the order's) × what was charged */
  minor: bigint | null;
}
const nearest = (num: bigint, den: bigint): bigint => (num < 0n ? -nearest(-num, den) : (2n * num + den) / (2n * den));

/** O-19, O-27: `charged` = good + bad that they charged for; what the amount was asked for. */
export function orderDifference(q: { stock_unit: Unit; ordered: number; rate_minor: bigint | null; came: number; charged: number; amount_minor: bigint | null }): OrderDifference {
  const qty = q.came - q.ordered;
  if (q.rate_minor === null || q.amount_minor === null || q.charged <= 0) return { qty, rate_minor: null, minor: null };
  const per = q.stock_unit === 'piece' ? 1n : 1000n;
  const charged = BigInt(q.charged);
  return { qty, rate_minor: nearest(q.amount_minor * per, charged) - q.rate_minor, minor: nearest(q.amount_minor * per - q.rate_minor * charged, per) };
}
