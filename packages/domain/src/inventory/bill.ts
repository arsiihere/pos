// 08 v1.4.8 Part D §3.6 (E5-1, E5-3, E5-4): the bill of a delivery. Pure and browser-safe, so the hub and the Receive
// screen ask the same question. Integers only: minor units and stock units as bigint.

/** E5-3: the seller may have rounded this much off (or on), and no more than this share of the bill (1 / 50 = 2 %). */
export const ROUNDED_MAX_MINOR = 10_000n;
const ROUNDED_SHARE = 50n;
/** E5-3: each amount on a bill may be off by its own rounding to a rupee. */
const LINE_SLACK_MINOR = 100n;

/**
 * `none` no bill total; `match`; `open` = some line has no amount and the bill leaves room for it; `different`;
 * `not_rounded` = `rounded` was said of a bill it cannot be true of (the hub answers 400).
 */
export type BillState = 'none' | 'match' | 'open' | 'different' | 'not_rounded';

export interface BillCheck {
  state: BillState;
  items_total: bigint;
  /** lines without an amount */
  unpriced: number;
}

const abs = (n: bigint): bigint => (n < 0n ? -n : n);

export function billCheck(b: { bill_total: bigint | null; rounded: boolean; amounts: readonly (bigint | null)[] }): BillCheck {
  const items_total = b.amounts.reduce<bigint>((sum, a) => sum + (a ?? 0n), 0n);
  const unpriced = b.amounts.filter((a) => a === null).length;
  const is = (state: BillState): BillCheck => ({ state, items_total, unpriced });
  if (b.bill_total === null) return is(b.rounded ? 'not_rounded' : 'none');
  const diff = abs(b.bill_total - items_total);
  if (b.rounded) return is(unpriced === 0 && diff <= ROUNDED_MAX_MINOR && diff * ROUNDED_SHARE <= b.bill_total ? 'match' : 'not_rounded');
  if (unpriced > 0) return is(items_total < b.bill_total ? 'open' : 'different');
  return is(diff <= LINE_SLACK_MINOR * BigInt(b.amounts.length) ? 'match' : 'different');
}

/** A price as money for a quantity: never divided, so nothing is rounded before it is compared. */
export interface Rate {
  amount: bigint;
  qty: bigint;
}

/** E5-4: more than 50 % away from the reference, up or down. */
export function farFromRate(r: Rate, ref: Rate): boolean {
  const expected = ref.amount * r.qty;
  return 2n * abs(r.amount * ref.qty - expected) > expected;
}

/** A receipt's bill as it stands: each line's amount by `line_no`, the bill total, the rounding. */
export interface BillAmounts {
  amounts: ReadonlyMap<number, bigint | null>;
  bill_total: bigint | null;
  rounded: boolean;
}

/** E5-1: a price event over what stands. `null` takes an amount away; `rounded` is always the event's own. */
export function latestAmounts(
  from: BillAmounts,
  e: { lines: readonly { line_no: number; price_total_minor: string | null }[]; bill_total_minor?: string | null | undefined; rounded?: boolean | undefined },
): BillAmounts {
  const amounts = new Map(from.amounts);
  for (const l of e.lines) amounts.set(l.line_no, l.price_total_minor === null ? null : BigInt(l.price_total_minor));
  const bill_total = e.bill_total_minor === undefined ? from.bill_total : e.bill_total_minor === null ? null : BigInt(e.bill_total_minor);
  return { amounts, bill_total, rounded: e.rounded === true };
}
