// 08 v1.4 Part D S6, S8, S18, S19, §4.2 (todaysCost, TodaysCostWire), Dp-16 (D§11 step 7; 08d plan h2). Today's cost
// of an A-item and the S19 large-quantity guard. Integers only: µ-minor per stock unit as bigint inside, decimal
// strings on the wire; one divRound (08c AD-8) per converted menu cost.
import {
  DomainError,
  displayPer,
  divRound,
  effectiveMenuPrice,
  exceedsLargeQuantity,
  initialFoldState,
  MICRO_PER_MINOR,
  normaliseUnitName,
  pricePerStockUnit,
  stateForUnit,
  type CostInputs,
  type CostItem,
  type ItemUnitRow,
  type Unit,
} from '@pos/domain';
import type { TodaysCostWire } from '@pos/events';
import type Database from 'better-sqlite3';

/**
 * 08a's `resolveUnit` / `effectiveMenuPrice` take a `Unit`, while 08b's `CostItem.stock_unit` is any string. A stock
 * unit other than g / ml / piece (never sent by the cloud: its CHECK) cannot be resolved nor priced here, so 08d
 * reads such an item as unreadable (as-built AD: like an element dropped by 08b's parse).
 */
export function narrowStockUnit(stockUnit: string): Unit | null {
  return stockUnit === 'g' || stockUnit === 'ml' || stockUnit === 'piece' ? stockUnit : null;
}

/**
 * Dp-16: 08a `ItemUnitRow`s from 08b `CostUnit`s. The snapshot sends one row per name in the item's current stock
 * unit, so `unit_row_id` = the name, `base_unit` = the item's `stock_unit`, `created_at` = 0. An unreadable stock unit
 * → no rows.
 */
export function itemUnitRows(inputs: CostInputs, item: CostItem): ItemUnitRow[] {
  const base = narrowStockUnit(item.stock_unit);
  if (base === null) return [];
  return (inputs.units.get(item.stock_item_id) ?? []).map((u) => {
    const name = normaliseUnitName(u.unit_name);
    return { unit_row_id: name, unit_name: name, base_unit: base, factor_num: u.factor.num, factor_den: u.factor.den, created_at: 0 };
  });
}

/** §4.2 `todaysCost`: µ-minor per stock unit and its source; `null` = none (never 0). */
export interface TodaysCost {
  unit_cost_micro: bigint;
  source: 'mwa' | 'menu';
}

/** The branch and the moment of the menu-cost lookup (08a I7): the command's / query's branch and clock. */
export interface CostAt {
  branch_id: string | null;
  now_ms: number;
}

/** The part of an `inventory_item_cost` row today's cost and the S19 guard read (absent row = no history yet).
 * `stock_unit` = the fold's unit (G-7 b): the unit of `avg_micro` and `max_seen`. */
export interface ItemCostRow {
  avg_micro: string | null;
  max_seen: number | null;
  stock_unit: string | null;
}

/**
 * G-10 (owner ruling a, G-7): the row's history as read in the item's current unit (the config applied now). A unit
 * change is the one seen in the steps (the fold); every read compares the fold's `stock_unit` with the current unit
 * through domain `stateForUnit`: on a mismatch (a config change with no step in the new unit yet, or a row with no
 * unit) the item has no history — no average, no `max_seen`. g → piece → g with nothing recorded reads the g run again;
 * after a piece step the fold is the piece run alone (never mixed with g). 0 statements.
 */
export function historyInUnit(row: ItemCostRow | null | undefined, currentUnit: Unit): { avg_micro: string | null; max_seen: number | null } {
  if (row === null || row === undefined) return { avg_micro: null, max_seen: null };
  const state = stateForUnit({ ...initialFoldState(), avg_micro: row.avg_micro, max_seen: row.max_seen, stock_unit: narrowStockUnit(row.stock_unit ?? '') }, currentUnit);
  return { avg_micro: state.avg_micro, max_seen: state.max_seen };
}

const AVG_RE = /^\d+$/;

/**
 * S6 (v0.3 M-7) on an already-read cost row (0 statements; the commands read their lines' rows once, `IN`):
 * an `ingredient` with an `avg_micro` in its current stock unit (G-10: `historyInUnit`) → that, source `'mwa'`; else (and always for a `packet`, m-3) the 08a menu cost
 * `pricePerStockUnit(effectiveMenuPrice(rows, branch_id, now, stock_unit))` → `divRound(num × 10⁶, den)`, source
 * `'menu'`; else `null`. A prepared item, an unknown item or an unreadable stock unit → `null`.
 *
 * G-6 (owner): the kind is decided only here, at read time, from `inputs` (the config applied now). The fold keeps an
 * average for every item, packets included, so an item re-kinded packet → ingredient reads its older receipts'
 * average at once, and back to packet reads menu again; nothing is re-folded.
 *
 * An `avg_micro` of "0" is a real average, not "none": the fold's one `divRound(price_total_minor × 10⁶, qty)` rounds
 * to 0 when a priced line costs below ½ µ-minor per stock unit (e.g. Rs 0.01 for 3 000 000 g). It is returned as
 * `0n` with source `'mwa'`; never replaced by the menu cost, and `null` stays the only "no cost".
 */
export function todaysCostFromRow(inputs: CostInputs, stockItemId: string, row: ItemCostRow | null | undefined, at: CostAt): TodaysCost | null {
  const item = inputs.items.get(stockItemId);
  if (item === undefined || (item.kind !== 'ingredient' && item.kind !== 'packet')) return null;
  const stockUnit = narrowStockUnit(item.stock_unit);
  if (stockUnit === null) return null;
  const avg = historyInUnit(row, stockUnit).avg_micro;
  // ⚠️ 08 v1.4.6 E3-13: an item that is not counted daily has no average worth reading (nothing ever checks its stock)
  if (item.is_a_item && item.kind === 'ingredient' && avg !== null && AVG_RE.test(avg)) return { unit_cost_micro: BigInt(avg), source: 'mwa' };
  const price = effectiveMenuPrice(inputs.prices.get(stockItemId) ?? [], at.branch_id, at.now_ms, stockUnit);
  if (price === null) return null;
  const per = pricePerStockUnit(price);
  return { unit_cost_micro: divRound(per.num * MICRO_PER_MINOR, per.den), source: 'menu' };
}

const COST_ROW = 'SELECT avg_micro, max_seen, stock_unit FROM inventory_item_cost WHERE stock_item_id = ?';

/** §4.2 `todaysCost(db, inputs, stockItemId)` (+ the lookup moment): 1 statement (the item's cost row), then S6. */
export function todaysCost(db: Database.Database, inputs: CostInputs, stockItemId: string, at: CostAt): TodaysCost | null {
  const row = db.prepare(COST_ROW).get(stockItemId) as ItemCostRow | undefined;
  return todaysCostFromRow(inputs, stockItemId, row, at);
}

/**
 * §4.2 `TodaysCostWire`: µ-minor as a decimal string; `display_per` = 08a `displayPer` of 1 kg / 1 L / 1 piece.
 * displayPer's `below_one_minor` rule (08a m-1) applies here too: a cost above 0 whose kg / L / piece price rounds to 0
 * minor shows as minor "1" (read "< Rs 0.01"), so a real cost never reads Rs 0 — the same "never 0" as S6's `null`.
 * §4.2's wire has no flag field, so only that minor "1" is carried; an avg of exactly "0" shows minor "0".
 */
export function toTodaysCostWire(cost: TodaysCost | null, stockUnit: Unit): TodaysCostWire | null {
  if (cost === null) return null;
  const { unit, minor } = displayPer({ num: cost.unit_cost_micro, den: MICRO_PER_MINOR }, stockUnit);
  return { unit_cost_micro: cost.unit_cost_micro.toString(), source: cost.source, display_per: { unit, minor } };
}

/**
 * S19: a receive / transfer / raw-waste / raw-count line (cooked lines: against the cooked item's largest count)
 * whose `qty_stock_units` exceeds 5 × `max_seen` (the fold's, from the item's cost row) needs `confirm_large`, else
 * `422 INVENTORY_LARGE_QUANTITY`. Nothing seen yet (`null`) → no guard. G-10: `max_seen` is read only when the row's
 * unit is the item's current unit (`historyInUnit`); otherwise the item has no guard history.
 */
export function guardLargeQuantity(
  line: { stock_item_id: string; qty_stock_units: number; confirm_large?: boolean | undefined },
  row: ItemCostRow | null | undefined,
  currentUnit: Unit,
): void {
  const maxSeen = historyInUnit(row, currentUnit).max_seen;
  if (line.confirm_large === true || !exceedsLargeQuantity(line.qty_stock_units, maxSeen)) return;
  throw new DomainError('INVENTORY_LARGE_QUANTITY', { stock_item_id: line.stock_item_id, qty_stock_units: line.qty_stock_units, max_seen: maxSeen });
}
