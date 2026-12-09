// 08 v1.4 Part D S3, S6, S7, S19, §5.2 "Fold state" (pure, browser-safe: no node:* import, never throws).
// One fold for the MWA ("today's cost") and the count-anchored on_hand: live apply = one `stepItemCost`; the reversal
// recompute and a projection rebuild = `foldItemCost` over the same steps in `(order_seq, seq)` order (reversed events
// left out by the caller), so all three give the same `avg_micro`, `on_hand` and `max_seen`.
// Integers: quantities in stock units (number, ≤ 10⁹ per line); money in µ-minor per stock unit (bigint inside,
// decimal string in the state); one `divRound` (08c AD-8, re-exported, never reimplemented) per update.

import type { Fraction } from './conversions.js';
import { toStockUnits } from './conversions.js';
import { divRound } from './sale-cost.js';

export { divRound };

/** §5.2 (v0.4 n-6): one line of one item, built from `inventory_moves` / `inventory_count_history` rows (live: from
 * the event's lines). `order_seq` = the line's own `seq`, or the reversed event's `order_seq` for a replacement. */
export type ItemStep =
  | {
      kind: 'move';
      order_seq: number;
      seq: number;
      day_seq: number;
      /** + received / transfer_in, − raw waste (stock units) */
      qty_signed: number;
      /** a priced receipt line (S5): `_minor` as a decimal string; absent / null = unpriced */
      price_total_minor?: string | null;
    }
  | { kind: 'raw_count'; order_seq: number; seq: number; day_seq: number; qty: number | null }
  | { kind: 'cooked_count'; order_seq: number; seq: number; day_seq: number; qty: number | null }
  | { kind: 'cooked_waste'; order_seq: number; seq: number; day_seq: number; qty: number };

export interface FoldAnchor {
  day_seq: number;
  order_seq: number;
  qty: number;
}

export interface FoldPending {
  day_seq: number;
  order_seq: number;
  qty_signed: number;
}

/** §5.2 fold state (stored as JSON in `inventory_item_cost.fold_state`). */
export interface ItemFoldState {
  avg_micro: string | null;
  anchor: FoldAnchor | null;
  pending: FoldPending[];
  max_seen: number | null;
}

export const INITIAL_FOLD_STATE: Readonly<ItemFoldState> = Object.freeze({ avg_micro: null, anchor: null, pending: [], max_seen: null });

export const MICRO_PER_MINOR = 1_000_000n;

/** S19: a line above LARGE_QTY_FACTOR × `max_seen` needs `confirm_large`. */
export const LARGE_QTY_FACTOR = 5;

export function initialFoldState(): ItemFoldState {
  return { avg_micro: null, anchor: null, pending: [], max_seen: null };
}

// §5.2: on_hand = anchor.qty + Σ pending after the anchor (later business day, or the anchor day ordered after it).
export function onHand(state: ItemFoldState): number {
  try {
    const a = state.anchor;
    let total = a === null ? 0 : a.qty;
    for (const p of state.pending) if (after(p, a)) total += p.qty_signed;
    return total;
  } catch {
    return 0;
  }
}

function after(p: { day_seq: number; order_seq: number }, a: FoldAnchor | null): boolean {
  return a === null || p.day_seq > a.day_seq || (p.day_seq === a.day_seq && p.order_seq > a.order_seq);
}

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);

function seen(max: number | null, qty: number): number | null {
  return qty > 0 && (max === null || qty > max) ? qty : max;
}

function priceOf(p: string | null | undefined): bigint | null {
  return typeof p === 'string' && /^[1-9]\d*$/.test(p) ? BigInt(p) : null;
}

/**
 * §5.2 / S6 / S7 / S19: one step of one item. A move adds to `pending` (a priced receipt first updates `avg_micro`
 * with S6 on the current `on_hand`, one divRound); a non-null raw count with `day_seq ≥ anchor.day_seq`
 * re-anchors and prunes `pending` not after the new anchor; a cooked count only raises the cooked item's `max_seen`;
 * a cooked waste changes nothing (S19: the cooked guard is against the largest cooked count). G-6: a pure function of
 * the events — it reads no item kind (a packet's priced line updates `avg_micro` too; the packet rule "cost is always
 * menu" is applied at read time; cooked steps are told apart by the caller-built step `kind`). `max_seen` = the largest
 * positive receipt line or count (raw waste never). Pure: returns a new state. Never throws (the state unchanged).
 */
export function stepItemCost(state: ItemFoldState, step: ItemStep): ItemFoldState {
  try {
    switch (step.kind) {
      case 'move': {
        if (!isInt(step.qty_signed) || !isInt(step.day_seq) || !isInt(step.order_seq)) return state;
        let avg = state.avg_micro;
        const price = priceOf(step.price_total_minor);
        if (price !== null && step.qty_signed > 0) {
          const qty = BigInt(step.qty_signed);
          const oh = BigInt(onHand(state));
          avg =
            oh <= 0n || avg === null
              ? divRound(price * MICRO_PER_MINOR, qty).toString()
              : divRound(oh * BigInt(avg) + price * MICRO_PER_MINOR, oh + qty).toString();
        }
        return {
          avg_micro: avg,
          anchor: state.anchor,
          pending: [...state.pending, { day_seq: step.day_seq, order_seq: step.order_seq, qty_signed: step.qty_signed }],
          max_seen: step.qty_signed > 0 ? seen(state.max_seen, step.qty_signed) : state.max_seen,
        };
      }
      case 'raw_count': {
        if (step.qty === null || !isInt(step.qty) || step.qty < 0) return state;
        const max_seen = seen(state.max_seen, step.qty);
        // a null raw count ("not counted", S9) returned above: it never un-anchors — the anchor stays the last
        // non-null count (as-built AD)
        if (state.anchor !== null && step.day_seq < state.anchor.day_seq) return { ...state, max_seen };
        const anchor: FoldAnchor = { day_seq: step.day_seq, order_seq: step.order_seq, qty: step.qty };
        return { avg_micro: state.avg_micro, anchor, pending: state.pending.filter((p) => after(p, anchor)), max_seen };
      }
      case 'cooked_count':
        if (step.qty === null || !isInt(step.qty) || step.qty < 0) return state;
        return { ...state, max_seen: seen(state.max_seen, step.qty) };
      case 'cooked_waste':
        // no-op: §5.2 lists cooked waste among the steps, but S19 guards cooked lines against the largest cooked
        // COUNT only, and a cooked item has no MWA / on_hand here (valued at close, S11) — as-built AD
        return state;
      default:
        return state;
    }
  } catch {
    return state;
  }
}

/** (order_seq, seq) order — the one order of the fold (S7, v0.4 N-1). */
export function compareSteps(a: Pick<ItemStep, 'order_seq' | 'seq'>, b: Pick<ItemStep, 'order_seq' | 'seq'>): number {
  return a.order_seq - b.order_seq || a.seq - b.seq;
}

/** S7 / S19 recompute and rebuild: `steps.reduce(stepItemCost, init)` in `(order_seq, seq)` order (sorted here, a copy);
 * the caller leaves the reversed events out. */
export function foldItemCost(steps: readonly ItemStep[]): ItemFoldState {
  try {
    return [...steps].sort(compareSteps).reduce<ItemFoldState>((s, st) => stepItemCost(s, st), initialFoldState());
  } catch {
    return initialFoldState();
  }
}

/** S3: the entered `qty_num / qty_den` of a unit with conversion `conv` → stock units, exact through 08a
 * `toStockUnits`, rounded once (`divRound`). Invalid input (den ≤ 0, negative) → 0n; never throws. */
export function qtyStockUnits(qty_num: bigint, qty_den: bigint, conv: Fraction): bigint {
  try {
    // §3.3: qty_num 1 … 10⁹ (counts 0 … 10⁹) — never negative; 0 stays 0 (an explicit zero count)
    if (qty_num < 0n || qty_den <= 0n || conv.den <= 0n) return 0n;
    const f = toStockUnits(qty_num, { num: conv.num, den: conv.den * qty_den });
    return divRound(f.num, f.den);
  } catch {
    return 0n;
  }
}

/** S19 guard: a line needs `confirm_large` when its quantity exceeds 5 × the item's `max_seen`; nothing seen → never. */
export function exceedsLargeQuantity(qty_stock_units: number, max_seen: number | null): boolean {
  try {
    if (max_seen === null) return false;
    return BigInt(qty_stock_units) > BigInt(LARGE_QTY_FACTOR) * BigInt(max_seen);
  } catch {
    return false;
  }
}
