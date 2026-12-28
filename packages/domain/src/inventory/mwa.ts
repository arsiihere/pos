// 08 v1.4 Part D S3, S6, S7, S19, §5.2 "Fold state" (pure, browser-safe: no node:* import, never throws).
// One fold for the MWA ("today's cost") and the count-anchored on_hand: live apply = one `stepItemCost`; the reversal
// recompute and a projection rebuild = `foldItemCost` over the same steps in `(order_seq, seq)` order (reversed events
// left out by the caller), so all three give the same `avg_micro`, `on_hand` and `max_seen`.
// Integers: quantities in stock units (number, ≤ 10⁹ per line); money in µ-minor per stock unit (bigint inside,
// decimal string in the state); one `divRound` (08c AD-8, re-exported, never reimplemented) per update.
// G-7 (b): every step carries the item's frozen `stock_unit`; a unit change restarts the fold (`unitRun`), so g and
// piece quantities never meet in one sum.

import type { Fraction } from './conversions.js';
import { toStockUnits } from './conversions.js';
import { divRound } from './sale-cost.js';
import type { Unit } from '../units.js';

export { divRound };

/** §5.2 (v0.4 n-6): one line of one item, built from `inventory_moves` / `inventory_count_history` rows (live: from
 * the event's lines). `order_seq` = the line's own `seq`, or the reversed event's `order_seq` for a replacement.
 * `stock_unit` = the unit frozen on the event line (G-7 b). `line_no` = the line's index in its event (0 for a
 * single-item event): the last tiebreak of `compareSteps`, so two lines of one item in one event fold in a fixed order. */
export type ItemStep =
  | {
      kind: 'move';
      order_seq: number;
      seq: number;
      line_no: number;
      day_seq: number;
      stock_unit: Unit;
      /** + received / transfer_in, − raw waste (stock units) */
      qty_signed: number;
      /** a priced receipt line (S5): `_minor` as a decimal string; absent / null = unpriced */
      price_total_minor?: string | null;
    }
  | { kind: 'raw_count'; order_seq: number; seq: number; line_no: number; day_seq: number; stock_unit: Unit; qty: number | null }
  | { kind: 'cooked_count'; order_seq: number; seq: number; line_no: number; day_seq: number; stock_unit: Unit; qty: number | null }
  | { kind: 'cooked_waste'; order_seq: number; seq: number; line_no: number; day_seq: number; stock_unit: Unit; qty: number };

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
  /** G-7 (b): the unit of every figure above; null before the first step */
  stock_unit: Unit | null;
  /** G-7 (b): the `seq` of the first step (by `seq`) of the current unit run; null before the first step */
  unit_from_seq: number | null;
  /** ⚠️ 08 v1.4.8 E5-9: stock units that came in without an amount and are still blended into the average */
  unpriced_qty: number;
}

export const INITIAL_FOLD_STATE: Readonly<ItemFoldState> = Object.freeze({
  avg_micro: null,
  anchor: null,
  pending: [],
  max_seen: null,
  stock_unit: null,
  unit_from_seq: null,
  unpriced_qty: 0,
});

export const MICRO_PER_MINOR = 1_000_000n;

/** S19: a line above LARGE_QTY_FACTOR × `max_seen` needs `confirm_large`. */
export const LARGE_QTY_FACTOR = 5;

export function initialFoldState(): ItemFoldState {
  return { avg_micro: null, anchor: null, pending: [], max_seen: null, stock_unit: null, unit_from_seq: null, unpriced_qty: 0 };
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

// §5.3: a `_minor` value is any `/^-?\d+$/` string ("0200000" included); S5: a price is ≥ 1
function priceOf(p: string | null | undefined): bigint | null {
  if (typeof p !== 'string' || !/^-?\d+$/.test(p)) return null;
  const v = BigInt(p);
  return v >= 1n ? v : null;
}

/**
 * §5.2 / S6 / S7 / S19: one step of one item. A move adds to `pending` (a priced receipt first updates `avg_micro`
 * with S6 on the current `on_hand`, one divRound); a non-null raw count with `day_seq ≥ anchor.day_seq`
 * re-anchors and prunes `pending` not after the new anchor; a cooked count only raises the cooked item's `max_seen`;
 * a cooked waste changes nothing (S19: the cooked guard is against the largest cooked count). G-6: a pure function of
 * the events — it reads no item kind (a packet's priced line updates `avg_micro` too; the packet rule "cost is always
 * menu" is applied at read time; cooked steps are told apart by the caller-built step `kind`). `max_seen` = the largest
 * positive receipt line or count (raw waste never). G-7 (b): a step whose `stock_unit` differs from the state's first
 * resets the state to the initial one in the new unit (`unit_from_seq` = the step's `seq`; nothing older counts), then
 * applies; the first step of an empty state only sets the unit. Pure: returns a new state. Never throws (the state
 * unchanged).
 */
export function stepItemCost(state: ItemFoldState, step: ItemStep): ItemFoldState {
  try {
    if (state.stock_unit !== step.stock_unit) {
      if (!isUnit(step.stock_unit)) return state;
      state =
        state.stock_unit === null
          ? { ...state, stock_unit: step.stock_unit, unit_from_seq: step.seq }
          : { ...initialFoldState(), stock_unit: step.stock_unit, unit_from_seq: step.seq };
    }
    return applyStep(state, step);
  } catch {
    return state;
  }
}

const UNITS: readonly Unit[] = ['g', 'ml', 'piece'];
const isUnit = (u: unknown): u is Unit => (UNITS as readonly unknown[]).includes(u);

function applyStep(state: ItemFoldState, step: ItemStep): ItemFoldState {
  try {
    switch (step.kind) {
      case 'move': {
        if (!isInt(step.qty_signed) || !isInt(step.day_seq) || !isInt(step.order_seq)) return state;
        let avg = state.avg_micro;
        let unpriced = state.unpriced_qty;
        const price = priceOf(step.price_total_minor);
        if (price !== null && step.qty_signed > 0) {
          const qty = BigInt(step.qty_signed);
          const oh = BigInt(onHand(state));
          if (oh <= 0n) unpriced = 0; // E5-9: nothing of the unpriced stock is left in the average
          avg =
            oh <= 0n || avg === null
              ? divRound(price * MICRO_PER_MINOR, qty).toString()
              : divRound(oh * BigInt(avg) + price * MICRO_PER_MINOR, oh + qty).toString();
        } else if (step.qty_signed > 0) unpriced += step.qty_signed;
        return {
          ...state,
          avg_micro: avg,
          unpriced_qty: unpriced,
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
        return { ...state, anchor, pending: state.pending.filter((p) => after(p, anchor)), max_seen };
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

/** (order_seq, seq) order — the one order of the fold (S7, v0.4 N-1); `line_no` last, so lines of one event never
 * depend on the input order. */
export function compareSteps(a: Pick<ItemStep, 'order_seq' | 'seq' | 'line_no'>, b: Pick<ItemStep, 'order_seq' | 'seq' | 'line_no'>): number {
  return a.order_seq - b.order_seq || a.seq - b.seq || a.line_no - b.line_no;
}

/** G-10 (owner ruling a): a read in the item's current unit. A unit change is a change seen in the steps (the fold
 * stays pure); a config change with no step yet in the new unit means the item has no history in it. Returns `state`
 * when it is in `currentUnit`, else the initial state in `currentUnit`. Pure. */
export function stateForUnit(state: ItemFoldState, currentUnit: Unit): ItemFoldState {
  return state.stock_unit === currentUnit ? state : { ...initialFoldState(), stock_unit: currentUnit };
}

/**
 * G-7 (b): the current unit run of the steps given (reversed steps already left out by the caller). In `seq` order, the
 * boundary is the `seq` of the last step whose `stock_unit` differs from the step before it (none → the first step);
 * the run = the steps with `seq` ≥ the boundary, all in one unit. Pure; order of the input does not matter.
 */
export function unitRun(steps: readonly ItemStep[]): { stock_unit: Unit | null; unit_from_seq: number | null; steps: ItemStep[] } {
  const bySeq = steps.filter((st) => isUnit(st.stock_unit)).sort((a, b) => a.seq - b.seq || a.line_no - b.line_no);
  if (bySeq.length === 0) return { stock_unit: null, unit_from_seq: null, steps: [] };
  let from = 0;
  for (let i = 1; i < bySeq.length; i += 1) if (bySeq[i]?.stock_unit !== bySeq[i - 1]?.stock_unit) from = i;
  const first = bySeq[from] as ItemStep;
  return { stock_unit: first.stock_unit, unit_from_seq: first.seq, steps: bySeq.slice(from) };
}

/** ⚠️ 08 v1.4.6 E3-14: the frozen day sets (oldest `frozen_seq` first), each with "holds the item among its A-items",
 * and the `opened_seq` of every business day that opened (ascending). */
export interface CostHistory {
  sets: readonly { frozen_seq: number; day_seq: number; holds: boolean }[];
  opened: readonly number[];
}

/** E3-14: this many opened business days without a count start the average again, and are looked back over. */
export const RESTART_DAYS = 7;

/** E3-14 (b): is `set` a restart set: no set before it, or more than 7 days opened since the day of the set before it. */
export function isRestartSet(set: { day_seq: number }, before: { day_seq: number } | undefined, opened: readonly number[]): boolean {
  return before === undefined || opened.filter((d) => d > before.day_seq && d <= set.day_seq).length > RESTART_DAYS;
}

/**
 * E3-14: the `order_seq` from which an item's average and on-hand are folded (0 = its whole run). The later of (a) just
 * after the last day set that does not hold it, and (b) for each restart set that holds it: L = its last priced receipt
 * since the set before; the earliest priced receipt of the 7 opened days that end on L's day, and before the set.
 * `steps` = the item's current unit run.
 */
export function costStart(steps: readonly ItemStep[], h: CostHistory): number {
  const priced = steps.filter((s): s is Extract<ItemStep, { kind: 'move' }> => s.kind === 'move' && s.qty_signed > 0 && priceOf(s.price_total_minor) !== null);
  let start = 0;
  h.sets.forEach((set, i) => {
    if (!set.holds) {
      start = Math.max(start, set.frozen_seq + 1);
      return;
    }
    const before = h.sets[i - 1];
    if (!isRestartSet(set, before, h.opened)) return;
    const own = priced.filter((s) => s.order_seq < set.frozen_seq);
    const last = own.filter((s) => s.order_seq > (before?.frozen_seq ?? 0)).sort(compareSteps).at(-1);
    if (last === undefined) return; // nothing bought since the last count: the average stays
    const from = h.opened.filter((d) => d <= last.day_seq).slice(-RESTART_DAYS)[0] ?? last.day_seq;
    start = Math.max(start, Math.min(...own.filter((s) => s.day_seq >= from && s.day_seq <= last.day_seq).map((s) => s.order_seq)));
  });
  return start;
}

/** S7 / S19 recompute and rebuild: the current unit run (`unitRun`, G-7 b) folded with `stepItemCost` in
 * `(order_seq, seq)` order (sorted here, a copy) from the initial state in that unit — the same state live stepping
 * reaches; the caller leaves the reversed events out. ⚠️ 08 v1.4.6 E3-14: with `history`, the average and the on-hand
 * start at `costStart`; the steps before it only raise `max_seen`. */
export function foldItemCost(steps: readonly ItemStep[], history?: CostHistory): ItemFoldState {
  try {
    const run = unitRun(steps);
    const init: ItemFoldState = { ...initialFoldState(), stock_unit: run.stock_unit, unit_from_seq: run.unit_from_seq };
    const start = history === undefined ? 0 : costStart(run.steps, history);
    return run.steps.sort(compareSteps).reduce<ItemFoldState>((s, st) => {
      const next = stepItemCost(s, st);
      return st.order_seq < start ? { ...s, max_seen: next.max_seen } : next;
    }, init);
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
