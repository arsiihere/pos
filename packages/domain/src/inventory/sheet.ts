// 08 v1.4 Part D S10, S12, S13 (with Dp-3, Dp-5, Dp-17; P-3), v1.0 n-e (pure, browser-safe, never throws).
// The per-A-item daily sheet figures and flags of `DailySheetClosed`, from plain data the close command gathers
// (counts, moves, 08c `theoreticalUsage` fractions, costs, settings). Cooked counts / cooked waste enter as raw
// equivalents through `explode` (08b `explodeStockItem`, passed in by the caller). Every fraction sum is rounded once
// per item with `divRound` (S13, v0.3 m-8).

import type { Explosion } from './costing.js';
import type { Fraction } from './conversions.js';
import { divRound, UNRELIABLE_BELOW_BP } from './sale-cost.js';
import type { Unit } from '../units.js';

/** 08c `theoreticalUsage` figures of one stock item (Part C R-c; exact fractions in the stock unit). */
export interface UsageFigures {
  sold: Fraction;
  comp: Fraction;
  void_waste: Fraction;
  staff_meal: Fraction;
  sold_after_count: Fraction;
  status: 'costed' | 'partial';
}

/** S13 reasons (Dp-5: no `chain_broken`; v1.0 n-e `cooked_excluded`), in the order they are listed. */
export type UnreliableReason =
  | 'baseline'
  | 'coverage'
  | 'estimated'
  | 'no_cost'
  | 'cooked_excluded'
  | 'cooked_partial'
  | 'usage_partial'
  | 'moves_after_count'
  | 'sales_after_count';

export type VarianceFlag = 'ok' | 'over' | 'under';
export type SheetFlag = VarianceFlag | 'unreliable';

export interface SheetSettings {
  pct_bp: number;
  /** `_minor`, a decimal string */
  value_minor: string;
}

/** One A-item of the day's required set still tracked at close. G-7 (b): every figure is in `stock_unit` (the item's
 * current unit); the caller passes only same-unit figures and sets `unit_changed` when the unit changed in the period
 * (figures in the old unit left out) → the item closes as baseline. */
export interface SheetItemInput {
  stock_item_id: string;
  stock_unit: Unit;
  unit_changed?: boolean;
  /** Σ non-reversed moves of the day, stock units */
  received: number;
  transfer_in: number;
  user_waste_raw: number;
  /** the day's latest raw count (non-null: the close requires it) */
  raw_count: { qty: number; is_estimated: boolean };
  /** S6 `todaysCost` at the close: µ-minor decimal string, or null */
  unit_cost_micro: string | null;
  unit_cost_source: 'mwa' | 'menu' | null;
  /** moves ordered after the count, confirmed with `confirm_moves_after_count` (S14) */
  moves_after_count: boolean;
}

export interface PreviousSheet {
  business_day_id: string;
  /** `stock_unit` = the unit the previous sheet's row was in (G-7 b) */
  items: readonly { stock_item_id: string; stock_unit: Unit; closing: number }[];
}

export interface SheetInputs {
  business_day_id: string;
  /** the immediately previous business day (by `day_seq`), null when this is the first */
  previous_business_day_id: string | null;
  /** the latest sheet before this day, or null */
  previous_sheet: PreviousSheet | null;
  settings: SheetSettings;
  coverage_bp: number;
  a_items: readonly SheetItemInput[];
  /** the day's latest count per tracked cooked item still tracked (cooked stock units) */
  cooked_counts: readonly { stock_item_id: string; qty: number; is_estimated: boolean }[];
  /** Σ non-reversed cooked waste of the day per cooked item (cooked stock units) */
  cooked_waste: readonly { stock_item_id: string; qty: number }[];
  /** cooked items of the frozen set no longer tracked at close (S2 v0.4 n-3; v1.0 n-e) */
  excluded_cooked_ids: readonly string[];
  /** 08c `theoreticalUsage(...).items`; an item absent = nothing sold */
  usage: ReadonlyMap<string, UsageFigures>;
  /** 08b `explodeStockItem(inputs, id, qty)` bound to the snapshot applied at the close (stubbed in tests) */
  explode: (cooked_stock_item_id: string, qty: bigint) => Explosion;
}

export interface SheetItem {
  stock_item_id: string;
  /** G-7 (b): the unit of every figure of the row (= the event item's `stock_unit`) */
  stock_unit: Unit;
  opening: number | null;
  received: number;
  transfer_in: number;
  user_waste: number;
  closing: number;
  closing_raw: number;
  closing_cooked_equiv: number;
  actual_usage: number | null;
  sold: number;
  comp: number;
  void_waste: number;
  staff_meal: number;
  theoretical_usage: number;
  sold_after_count_qty: number;
  variance_qty: number | null;
  variance_bp: number | null;
  variance_value_minor: string | null;
  unit_cost_micro: string | null;
  unit_cost_source: 'mwa' | 'menu' | null;
  cost_from: 'close';
  variance_flag: VarianceFlag | null;
  flag: SheetFlag;
  unreliable_reasons: UnreliableReason[];
}

export interface FlagSummary {
  over: number;
  under: number;
  unreliable: number;
  ok: number;
}

export interface Sheet {
  business_day_id: string;
  /** Dp-5: always one id */
  period_business_day_ids: string[];
  baseline: boolean;
  settings: SheetSettings;
  coverage_bp: number;
  items: SheetItem[];
  flag_summary: FlagSummary;
}

/** Dp-5: the period is one business day; a previous business day without a sheet (or no previous day) → baseline. */
export function sheetPeriod(input: { business_day_id: string; previous_business_day_id: string | null; previous_sheet_business_day_id: string | null }): {
  period_business_day_ids: string[];
  baseline: boolean;
} {
  const baseline = input.previous_business_day_id === null || input.previous_sheet_business_day_id !== input.previous_business_day_id;
  return { period_business_day_ids: [input.business_day_id], baseline };
}

const abs = (n: bigint): bigint => (n < 0n ? -n : n);

/**
 * S13: `over` ⇔ variance > 0, `under` ⇔ < 0, only when |variance_bp| > pct_bp (theoretical 0 with a non-zero
 * variance passes) **and** |variance_value_minor| > value_minor; else `ok`; `null` when actual (variance) or the value
 * is null. Never throws (null).
 */
export function varianceFlag(
  v: { variance_qty: number | null; variance_bp: number | null; variance_value_minor: string | null; theoretical_usage: number },
  s: SheetSettings,
): VarianceFlag | null {
  try {
    if (v.variance_qty === null || v.variance_value_minor === null) return null;
    if (v.variance_qty === 0) return 'ok';
    const pct = v.theoretical_usage === 0 ? true : v.variance_bp !== null && Math.abs(v.variance_bp) > s.pct_bp;
    const value = abs(BigInt(v.variance_value_minor)) > BigInt(s.value_minor);
    if (!pct || !value) return 'ok';
    return v.variance_qty > 0 ? 'over' : 'under';
  } catch {
    return null;
  }
}

/** S13: the list-view flag = `unreliable` when any reason, else `variance_flag`. */
export function flagOf(variance_flag: VarianceFlag | null, reasons: readonly UnreliableReason[]): SheetFlag {
  if (reasons.length > 0) return 'unreliable';
  // flagOf(null, []) is unreachable from computeSheet: variance_flag is null only when actual (→ `baseline`) or the
  // cost (→ `no_cost`) is null, and each adds a reason; `unreliable` is the safe answer anyway
  return variance_flag ?? 'unreliable';
}

/** `daily_sheets.flag_summary` (v0.3 m-11): counts of `flag`. */
export function flagSummary(items: readonly Pick<SheetItem, 'flag'>[]): FlagSummary {
  const out: FlagSummary = { over: 0, under: 0, unreliable: 0, ok: 0 };
  for (const i of items) out[i.flag] += 1;
  return out;
}

const REASON_ORDER: readonly UnreliableReason[] = [
  'baseline',
  'coverage',
  'estimated',
  'no_cost',
  'cooked_excluded',
  'cooked_partial',
  'usage_partial',
  'moves_after_count',
  'sales_after_count',
];

// exact fraction sums (BigInt), rounded once at the end
class Sum {
  num = 0n;
  den = 1n;
  add(f: Fraction): this {
    if (f.den <= 0n) return this;
    this.num = this.num * f.den + f.num * this.den;
    this.den = this.den * f.den;
    const g = gcd(this.num, this.den);
    if (g > 1n) {
      this.num /= g;
      this.den /= g;
    }
    return this;
  }
  round(): number {
    return Number(divRound(this.num, this.den));
  }
  positive(): boolean {
    return this.num > 0n;
  }
}

// same as sale-cost.ts gcd (private there)
function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

const ZERO: Fraction = { num: 0n, den: 1n };
const sumOf = (...fs: Fraction[]): Sum => fs.reduce<Sum>((s, f) => s.add(f), new Sum());
const sumFor = (m: Map<string, Sum>, id: string): Sum => {
  let s = m.get(id);
  if (s === undefined) m.set(id, (s = new Sum()));
  return s;
};

/**
 * S10 / S12 / S13 (Dp-3, Dp-5, v1.0 n-e): the sheet of one business day. Per A-item: opening = the previous business
 * day's sheet `closing` (no sheet on that day, the item not on it, its row in another unit, or `unit_changed` → baseline,
 * G-7 b); `user_waste` = raw waste + the raw
 * equivalent of the cooked waste; `closing` = raw count + the raw equivalent of the cooked counts (each equivalent
 * sum rounded once per item); `actual_usage = opening + received + transfer_in − user_waste − closing`;
 * `theoretical_usage = divRound(sold + comp + void_waste + staff_meal)` (08c fractions, one rounding; the four columns
 * are each rounded once for display); variance qty / bp / value; `variance_flag`, `unreliable_reasons`, `flag`.
 * Excluded cooked items (no longer tracked) add nothing and mark `cooked_excluded` by the same rule as
 * `cooked_partial`: the A-items in usage ∪ `partial_items`, or every A-item when partial with an empty set. A `partial` cooked explosion marks the A-items in its `partial_items`
 * `cooked_partial`, or every A-item when `partial_items` is empty (Dp-3, AD-26). A cooked quantity of 0 adds nothing
 * and flags no `cooked_partial` (an estimated 0 still flags `estimated`). `explode` throwing counts as a partial
 * explosion with an empty set. Inputs are the caller's validated integers (quantities ≤ 10⁹, settings in range).
 */
export function computeSheet(input: SheetInputs): Sheet {
  const period = sheetPeriod({
    business_day_id: input.business_day_id,
    previous_business_day_id: input.previous_business_day_id,
    previous_sheet_business_day_id: input.previous_sheet?.business_day_id ?? null,
  });
  const aIds = new Set(input.a_items.map((a) => a.stock_item_id));
  const excluded = new Set(input.excluded_cooked_ids);
  const closingEquiv = new Map<string, Sum>();
  const wasteEquiv = new Map<string, Sum>();
  const estimated = new Set<string>();
  const cookedPartial = new Set<string>();
  const cookedExcluded = new Set<string>();

  const markAll = (target: Set<string>): void => {
    for (const id of aIds) target.add(id);
  };
  const explodeInto = (cookedId: string, qty: number, into: Map<string, Sum>, isEstimated: boolean): void => {
    if (!Number.isSafeInteger(qty) || qty < 0) return;
    if (qty === 0) {
      // nothing to add, nothing left out; an estimated 0 still makes the A-items it uses `estimated`
      if (isEstimated) for (const id of safeExplode(input, cookedId, 1n).usage.keys()) if (aIds.has(id)) estimated.add(id);
      return;
    }
    const ex = safeExplode(input, cookedId, BigInt(qty));
    for (const [id, f] of ex.usage) {
      if (!aIds.has(id)) continue;
      sumFor(into, id).add(f);
      if (isEstimated) estimated.add(id);
    }
    if (ex.status === 'partial') {
      if (ex.partial_items.size === 0) markAll(cookedPartial);
      else for (const id of ex.partial_items) if (aIds.has(id)) cookedPartial.add(id);
    }
  };

  // v1.0 n-e with the cooked explosion's rule (Dp-3, AD-26): the A-items in usage ∪ partial_items; every A-item when
  // the explosion is partial with an empty partial_items (archived / recipe gone)
  for (const id of excluded) {
    const ex = safeExplode(input, id, 1n);
    if (ex.status === 'partial' && ex.partial_items.size === 0) markAll(cookedExcluded);
    else for (const k of [...ex.usage.keys(), ...ex.partial_items]) if (aIds.has(k)) cookedExcluded.add(k);
  }
  for (const c of input.cooked_counts) if (!excluded.has(c.stock_item_id)) explodeInto(c.stock_item_id, c.qty, closingEquiv, c.is_estimated === true);
  for (const w of input.cooked_waste) if (!excluded.has(w.stock_item_id)) explodeInto(w.stock_item_id, w.qty, wasteEquiv, false);

  const previous = new Map<string, { stock_unit: Unit; closing: number }>();
  if (!period.baseline && input.previous_sheet !== null) for (const p of input.previous_sheet.items) previous.set(p.stock_item_id, p);

  const items = input.a_items.map((a): SheetItem => {
    const u = input.usage.get(a.stock_item_id);
    const sold = u?.sold ?? ZERO;
    const comp = u?.comp ?? ZERO;
    const void_waste = u?.void_waste ?? ZERO;
    const staff_meal = u?.staff_meal ?? ZERO;
    const sac = sumOf(u?.sold_after_count ?? ZERO);
    const theoretical_usage = sumOf(sold, comp, void_waste, staff_meal).round();
    const closing_raw = a.raw_count.qty;
    const closing_cooked_equiv = closingEquiv.get(a.stock_item_id)?.round() ?? 0;
    const closing = closing_raw + closing_cooked_equiv;
    const user_waste = a.user_waste_raw + (wasteEquiv.get(a.stock_item_id)?.round() ?? 0);
    // G-7 (b): an opening only in the same unit and with no unit change in the period; else baseline
    const prev = previous.get(a.stock_item_id);
    const opening = prev === undefined || prev.stock_unit !== a.stock_unit || a.unit_changed === true ? null : prev.closing;
    const actual_usage = opening === null ? null : opening + a.received + a.transfer_in - user_waste - closing;
    const variance_qty = actual_usage === null ? null : actual_usage - theoretical_usage;
    const variance_bp = variance_qty === null || theoretical_usage === 0 ? null : Number(divRound(BigInt(variance_qty) * 10_000n, BigInt(theoretical_usage)));
    const cost = costOf(a.unit_cost_micro);
    const variance_value_minor = variance_qty === null || cost === null ? null : divRound(BigInt(variance_qty) * cost, 1_000_000n).toString();
    const variance_flag = varianceFlag({ variance_qty, variance_bp, variance_value_minor, theoretical_usage }, input.settings);

    const on = new Set<UnreliableReason>();
    if (opening === null) on.add('baseline');
    if (input.coverage_bp < UNRELIABLE_BELOW_BP) on.add('coverage');
    if (a.raw_count.is_estimated || estimated.has(a.stock_item_id)) on.add('estimated');
    if (cost === null) on.add('no_cost');
    if (cookedExcluded.has(a.stock_item_id)) on.add('cooked_excluded');
    if (cookedPartial.has(a.stock_item_id)) on.add('cooked_partial');
    if (u?.status === 'partial') on.add('usage_partial');
    if (a.moves_after_count) on.add('moves_after_count');
    if (sac.positive()) on.add('sales_after_count');
    const unreliable_reasons = REASON_ORDER.filter((r) => on.has(r));

    return {
      stock_item_id: a.stock_item_id,
      stock_unit: a.stock_unit,
      opening,
      received: a.received,
      transfer_in: a.transfer_in,
      user_waste,
      closing,
      closing_raw,
      closing_cooked_equiv,
      actual_usage,
      sold: sumOf(sold).round(),
      comp: sumOf(comp).round(),
      void_waste: sumOf(void_waste).round(),
      staff_meal: sumOf(staff_meal).round(),
      theoretical_usage,
      sold_after_count_qty: sac.round(),
      variance_qty,
      variance_bp,
      variance_value_minor,
      unit_cost_micro: cost === null ? null : a.unit_cost_micro,
      unit_cost_source: cost === null ? null : a.unit_cost_source,
      cost_from: 'close',
      variance_flag,
      flag: flagOf(variance_flag, unreliable_reasons),
      unreliable_reasons,
    };
  });

  return {
    business_day_id: input.business_day_id,
    period_business_day_ids: period.period_business_day_ids,
    baseline: period.baseline,
    settings: input.settings,
    coverage_bp: input.coverage_bp,
    items,
    flag_summary: flagSummary(items),
  };
}

function costOf(micro: string | null): bigint | null {
  return typeof micro === 'string' && /^\d+$/.test(micro) ? BigInt(micro) : null;
}

function safeExplode(input: SheetInputs, id: string, qty: bigint): Explosion {
  try {
    return input.explode(id, qty);
  } catch {
    return { usage: new Map(), status: 'partial', partial_items: new Set() };
  }
}
