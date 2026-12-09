// 08 v1.4 Part D S2, S3, S4, S8, §3.3, §6.6, Dp-3, Dp-14, Dp-15, Dp-22 (D§11 step 7; 08d plan h2). What 08d tracks,
// read only from the module-08 CostInputs memo (`costInputsFor`, 08c; never a parse of the `inventory` key here):
// the A-items, the tracked cooked items, the ticked prepared items it ignores, "not configured", the per-line item
// checks, unit resolution (08a I5 through the Dp-16 adapter) with the S4 / Dp-14 weigh rule, the piece-count rule and
// the day set frozen into a day's first CountRecorded. Pure: 0 statements.
import { BUILTIN_UNITS, DomainError, explodeStockItem, normaliseUnitName, resolveUnit, type BuiltinUnitName, type CostInputs, type CostItem, type Fraction, type Unit } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import { itemUnitRows, narrowStockUnit } from './cost.js';
import { costInputsFor } from './inputs.js';

export type IgnoredReason = 'uses_no_a_item' | 'no_recipe';

/** An item 08d tracks, with its stock unit narrowed to g / ml / piece. */
export interface TrackedItem {
  item: CostItem;
  stock_unit: Unit;
}

export interface TrackedSets {
  /** S2: `is_a_item` ∧ kind ∈ ingredient, packet. */
  a_items: Map<string, TrackedItem>;
  /** S2: ticked prepared items whose published batch recipe, exploded for 1, uses ≥ 1 A-item. */
  cooked: Map<string, TrackedItem>;
  /** §6.6: ticked prepared items that are not counted, by id. */
  ignored_ticked: { stock_item_id: string; name: string; reason: IgnoredReason }[];
  /** §6.6: `CostInputs.dropped` + items whose stock unit is unreadable (as-built AD). */
  dropped: number;
}

export interface InventoryContext {
  inputs: CostInputs;
  sets: TrackedSets;
}

/** S2 (v0.4 N-2): a day's required set, as written into its first `CountRecorded.required_set`. */
export interface RequiredSet {
  a_item_ids: string[];
  cooked_item_ids: string[];
}

/** raw: receive, raw waste · cooked: cooked waste · transfer: S8 packets · count: an A-item or a tracked cooked item. */
export type LineKind = 'raw' | 'cooked' | 'transfer' | 'count';

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// one TrackedSets per CostInputs object (the memo swaps inputs per applied snapshot, so the old sets go with them)
const memo = new WeakMap<CostInputs, TrackedSets>();

function build(inputs: CostInputs): TrackedSets {
  const a_items = new Map<string, TrackedItem>();
  const ticked: TrackedItem[] = [];
  let unreadable = 0;
  for (const item of inputs.items.values()) {
    const stock_unit = narrowStockUnit(item.stock_unit);
    if (stock_unit === null) {
      unreadable += 1;
      continue;
    }
    if (!item.is_a_item) continue;
    if (item.kind === 'ingredient' || item.kind === 'packet') a_items.set(item.stock_item_id, { item, stock_unit });
    else if (item.kind === 'prepared') ticked.push({ item, stock_unit });
  }
  const cooked = new Map<string, TrackedItem>();
  const ignored_ticked: TrackedSets['ignored_ticked'] = [];
  for (const t of ticked) {
    const x = explodeStockItem(inputs, t.item.stock_item_id, 1n);
    if ([...x.usage.keys()].some((id) => a_items.has(id))) cooked.set(t.item.stock_item_id, t);
    else {
      // v0.4 nit-2: 'no_recipe' = partial with empty usage (no published batch recipe, or one that cannot be exploded)
      const reason: IgnoredReason = x.status === 'partial' && x.usage.size === 0 ? 'no_recipe' : 'uses_no_a_item';
      ignored_ticked.push({ stock_item_id: t.item.stock_item_id, name: t.item.name, reason });
    }
  }
  ignored_ticked.sort((a, b) => byCodePoint(a.stock_item_id, b.stock_item_id));
  return { a_items, cooked, ignored_ticked, dropped: inputs.dropped + unreadable };
}

/** S2: the tracked sets of `inputs` (built once per inputs object). */
export function trackedSets(inputs: CostInputs): TrackedSets {
  let sets = memo.get(inputs);
  if (sets === undefined) {
    sets = build(inputs);
    memo.set(inputs, sets);
  }
  return sets;
}

/** S2 / §3.3 (v0.4 N-3, 08b's words): configured = the `inventory` key is present and `buildCostInputs` returns items. */
export function inventoryConfigured(config: BranchConfig | null, inputs: CostInputs): boolean {
  return config !== null && config.inventory !== undefined && config.inventory !== null && inputs.items.size > 0;
}

/** Every 08d command and query: the memo's inputs (Dp-22) and the tracked sets, else `409 INVENTORY_NOT_CONFIGURED`. */
export function requireInventory(config: BranchConfig | null): InventoryContext {
  const inputs = costInputsFor(config);
  if (!inventoryConfigured(config, inputs)) throw new DomainError('INVENTORY_NOT_CONFIGURED');
  return { inputs, sets: trackedSets(inputs) };
}

function notTracked(stock_item_id: string, reason: 'not_a_item' | 'not_cooked_item' | 'not_packet'): DomainError {
  return new DomainError('INVENTORY_ITEM_NOT_TRACKED', { stock_item_id, reason });
}

/**
 * S2 / S8 / §3.3 per line: unknown, archived (not in the snapshot), dropped by the parse or unreadable → `404
 * STOCK_ITEM_NOT_FOUND`; else the line kind's set, or `422 INVENTORY_ITEM_NOT_TRACKED` with its reason.
 */
export function checkLineItem(ctx: InventoryContext, stockItemId: string, kind: LineKind): { tracked: TrackedItem; stage: 'raw' | 'cooked' } {
  const item = ctx.inputs.items.get(stockItemId);
  if (item === undefined || narrowStockUnit(item.stock_unit) === null) throw new DomainError('STOCK_ITEM_NOT_FOUND', { stock_item_id: stockItemId });
  const a = ctx.sets.a_items.get(stockItemId);
  const cooked = ctx.sets.cooked.get(stockItemId);
  switch (kind) {
    case 'raw':
      if (a !== undefined) return { tracked: a, stage: 'raw' };
      throw notTracked(stockItemId, 'not_a_item');
    case 'cooked':
      if (cooked !== undefined) return { tracked: cooked, stage: 'cooked' };
      throw notTracked(stockItemId, 'not_cooked_item');
    case 'transfer':
      if (a === undefined) throw notTracked(stockItemId, 'not_a_item');
      if (a.item.kind !== 'packet') throw notTracked(stockItemId, 'not_packet');
      return { tracked: a, stage: 'raw' };
    case 'count':
      if (a !== undefined) return { tracked: a, stage: 'raw' };
      if (cooked !== undefined) return { tracked: cooked, stage: 'cooked' };
      throw notTracked(stockItemId, item.kind === 'prepared' ? 'not_cooked_item' : 'not_a_item');
  }
}

function unitInvalid(field: string, reason: 'not_convertible' | 'weigh_required'): DomainError {
  return new DomainError('CONFIG_REFERENCE_INVALID', { field, reason });
}

function isBuiltinOn(name: string, base: Unit): boolean {
  return Object.prototype.hasOwnProperty.call(BUILTIN_UNITS, name) && BUILTIN_UNITS[name as BuiltinUnitName].base === base;
}

/**
 * S3 / 08a I5 through the Dp-16 adapter: the conversion of `unitName` to the item's stock unit, else `422
 * CONFIG_REFERENCE_INVALID { field, reason: 'not_convertible' }`. With `weigh` (a receipt line, S4) on a `g` item
 * with `must_weigh_on_receipt`: only `g` and the built-ins on `g` (kg, pao, maund, lb, oz) are allowed; every item
 * unit (also one that shadows a built-in name) → `reason: 'weigh_required'` (Dp-14).
 */
export function resolveLineUnit(ctx: InventoryContext, tracked: TrackedItem, unitName: string, opts: { field: string; weigh?: boolean }): Fraction {
  const rows = itemUnitRows(ctx.inputs, tracked.item);
  const conv = resolveUnit({ stock_unit: tracked.stock_unit }, unitName, rows);
  if (conv === null) throw unitInvalid(opts.field, 'not_convertible');
  if (opts.weigh === true && tracked.item.must_weigh_on_receipt === true && tracked.stock_unit === 'g') {
    const name = normaliseUnitName(unitName);
    const viaItemUnit = name !== 'g' && rows.some((r) => r.unit_name === name);
    if (viaItemUnit || (name !== 'g' && !isBuiltinOn(name, 'g'))) throw unitInvalid(opts.field, 'weigh_required');
  }
  return conv;
}

/** S4: `piece_count` required on a `track_piece_count` item's receipt line, refused on any other item (`400`). */
export function checkPieceCount(tracked: TrackedItem, pieceCount: number | undefined, field: string): void {
  const wanted = tracked.item.track_piece_count === true;
  if (wanted && pieceCount === undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: field, message: 'piece_count_required' }] });
  if (!wanted && pieceCount !== undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: field, message: 'piece_count_not_allowed' }] });
}

/**
 * §6.6 `units: [...resolvable]`: the stock unit, then the item units (snapshot order), then the built-ins on the
 * stock unit that no item unit shadows (BUILTIN_UNITS order); each with the conversion `resolveUnit` gives it.
 */
export function resolvableUnits(ctx: InventoryContext, tracked: TrackedItem): { unit_name: string; num: string; den: string }[] {
  const rows = itemUnitRows(ctx.inputs, tracked.item);
  const names: string[] = [tracked.stock_unit];
  for (const r of rows) if (!names.includes(r.unit_name)) names.push(r.unit_name);
  for (const b of Object.keys(BUILTIN_UNITS)) if (isBuiltinOn(b, tracked.stock_unit) && !names.includes(b)) names.push(b);
  const out: { unit_name: string; num: string; den: string }[] = [];
  for (const unit_name of names) {
    const conv = resolveUnit({ stock_unit: tracked.stock_unit }, unit_name, rows);
    if (conv !== null) out.push({ unit_name, num: conv.num.toString(), den: conv.den.toString() });
  }
  return out;
}

/** S2 (v0.3 M-5, v0.4 N-2): the required set as of now (code-point sorted), for a day's first `CountRecorded`. */
export function requiredSetNow(sets: TrackedSets): RequiredSet {
  return { a_item_ids: [...sets.a_items.keys()].sort(byCodePoint), cooked_item_ids: [...sets.cooked.keys()].sort(byCodePoint) };
}

/** S2 (v0.4 n-3) / §6.6 (v1.0 nit-c): ids of a frozen set that are no longer tracked (code-point sorted). */
export function noLongerTracked(frozen: RequiredSet, sets: TrackedSets): string[] {
  const gone = [...frozen.a_item_ids.filter((id) => !sets.a_items.has(id)), ...frozen.cooked_item_ids.filter((id) => !sets.cooked.has(id))];
  return [...new Set(gone)].sort(byCodePoint);
}
