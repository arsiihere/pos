// 08 v1.4 Part D S2, S3, S4, S8, §3.3, §6.6, Dp-3, Dp-14, Dp-15, Dp-22 (D§11 step 7; 08d plan h2). What 08d tracks,
// read only from the module-08 CostInputs memo (`costInputsFor`, 08c; never a parse of the `inventory` key here):
// the A-items, the tracked prepared items (⚠️ 08 v1.4.6 E3-1: linked or count-only), "not configured", the per-line item
// checks, unit resolution (08a I5 through the Dp-16 adapter) with the S4 / Dp-14 weigh rule, the piece-count rule and
// the day set frozen into a day's first CountRecorded. Pure: 0 statements.
import { BUILTIN_UNITS, DomainError, explodeStockItem, normaliseUnitName, resolveUnit, type BuiltinUnitName, type CostInputs, type CostItem, type Fraction, type Reach, type Unit } from '@pos/domain';
import type { BranchConfig, CookedReach, CountOnlyReason } from '@pos/events';
import { itemUnitRows, narrowStockUnit } from './cost.js';
import { costInputsFor } from './inputs.js';

/** ⚠️ 14 v0.3 P-39: the items' names, for the goods of a supplier's delivery. */
export const itemNames = (config: BranchConfig | null): Map<string, string> => new Map([...costInputsFor(config).items].map(([id, i]) => [id, i.name]));

/** An item 08d tracks, with its stock unit narrowed to g / ml / piece. */
export interface TrackedItem {
  item: CostItem;
  stock_unit: Unit;
}

/** ⚠️ 08 v1.4.6 E3-1: a ticked prepared item. Linked (`reach`) or counted only (`count_only`: why), never both. */
export type PreparedItem = TrackedItem & ({ reach: Reach; count_only: null } | { reach: null; count_only: CountOnlyReason });

export interface TrackedSets {
  /** S2: `is_a_item` ∧ kind ∈ ingredient, packet. */
  a_items: Map<string, TrackedItem>;
  /** ⚠️ 08 v1.4.6 E3-1: every ticked prepared item with a readable unit, linked or count-only. */
  cooked: Map<string, PreparedItem>;
  /** ⚠️ 15 v0.3 O-2, I-1: ingredients and packets counted once a week. In no required set, on no sheet. */
  weekly: Map<string, TrackedItem & { count_weekday: number }>;
  /**
   * §6.6: `CostInputs.dropped` + every item whose stock unit is unreadable (as-built AD), ticked or not — like 08b's
   * element parse, which drops and counts any bad element, not only A-items.
   */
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

/** raw: receive, raw waste · cooked: cooked waste · transfer: S8 packets · count: an A-item, a tracked cooked item or a weekly one. */
export type LineKind = 'raw' | 'cooked' | 'transfer' | 'count';

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// one TrackedSets per CostInputs object (the memo swaps inputs per applied snapshot, so the old sets go with them)
const memo = new WeakMap<CostInputs, TrackedSets>();

function build(inputs: CostInputs): TrackedSets {
  const a_items = new Map<string, TrackedItem>();
  const ticked: TrackedItem[] = [];
  const weekly: TrackedSets['weekly'] = new Map();
  let unreadable = 0;
  for (const item of inputs.items.values()) {
    const stock_unit = narrowStockUnit(item.stock_unit);
    if (stock_unit === null) {
      unreadable += 1; // before the tick test: an unreadable item counts whatever its is_a_item
      continue;
    }
    // G-6 (owner): the kind is read here, from the config applied now — never from what an event or fold recorded.
    // S2: is_a_item alone is not "tracked": an A-item is also an ingredient or packet; a ticked prepared item is
    // tracked only as a cooked item (below).
    if (!item.is_a_item) {
      if (item.count_weekday !== undefined && (item.kind === 'ingredient' || item.kind === 'packet')) weekly.set(item.stock_item_id, { item, stock_unit, count_weekday: item.count_weekday });
      continue;
    }
    if (item.kind === 'ingredient' || item.kind === 'packet') a_items.set(item.stock_item_id, { item, stock_unit });
    else if (item.kind === 'prepared') ticked.push({ item, stock_unit });
  }
  const aIds = [...a_items.keys()].sort(byCodePoint);
  const cooked = new Map(ticked.map((t) => [t.item.stock_item_id, preparedItem(inputs, t, aIds)]));
  return { a_items, cooked, weekly, dropped: inputs.dropped + unreadable };
}

/** ⚠️ 08 v1.4.6 E3-1, E3-3: a ticked prepared item, exploded for 1: linked (its reach), or count-only and why. */
function preparedItem(inputs: CostInputs, t: TrackedItem, aIds: readonly string[]): PreparedItem {
  const id = t.item.stock_item_id;
  const x = explodeStockItem(inputs, id, 1n);
  const usage = aIds.filter((a) => x.usage.has(a));
  const partial = aIds.filter((a) => x.partial_items.has(a));
  if (usage.length > 0 || partial.length > 0) {
    return { ...t, reach: { usage, partial, ...(x.status === 'partial' && x.partial_items.size === 0 ? { all: true as const } : {}) }, count_only: null };
  }
  const count_only = !inputs.publishedByOwner.has(`stock_item:${id}`) ? 'no_recipe' : x.status === 'partial' ? 'recipe_incomplete' : 'uses_no_counted_ingredient';
  return { ...t, reach: null, count_only };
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
  const stock_unit = item === undefined ? null : narrowStockUnit(item.stock_unit);
  if (item === undefined || stock_unit === null) throw new DomainError('STOCK_ITEM_NOT_FOUND', { stock_item_id: stockItemId });
  const a = ctx.sets.a_items.get(stockItemId);
  const cooked = ctx.sets.cooked.get(stockItemId);
  switch (kind) {
    case 'raw':
      // ⚠️ 08 v1.4.6 E3-2: ticked or not
      if (item.kind === 'ingredient' || item.kind === 'packet') return { tracked: a ?? { item, stock_unit }, stage: 'raw' };
      throw notTracked(stockItemId, 'not_a_item');
    case 'cooked':
      if (cooked !== undefined) return { tracked: cooked, stage: 'cooked' };
      throw notTracked(stockItemId, 'not_cooked_item');
    case 'transfer':
      // S8 (v0.3 m-19): packets only — any other kind is `not_packet`; ⚠️ 08 v1.4.6 E3-2: ticked or not
      if (item.kind !== 'packet') throw notTracked(stockItemId, 'not_packet');
      return { tracked: a ?? { item, stock_unit }, stage: 'raw' };
    case 'count': {
      if (a !== undefined) return { tracked: a, stage: 'raw' };
      if (cooked !== undefined) return { tracked: cooked, stage: 'cooked' };
      const weekly = ctx.sets.weekly.get(stockItemId);
      if (weekly !== undefined) return { tracked: weekly, stage: 'raw' }; // ⚠️ 15 v0.3 I-1
      throw notTracked(stockItemId, item.kind === 'prepared' ? 'not_cooked_item' : 'not_a_item');
    }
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
 * CONFIG_REFERENCE_INVALID { field, reason: 'not_convertible' }`.
 *
 * With `weigh` (a receipt line) on an item with `must_weigh_on_receipt`, S4: the entered unit must resolve through `g`,
 * "never piece". Allowed: `g` and the built-ins on `g` (kg, pao, maund, lb, oz) on a `g` item; every item unit (also
 * one that shadows a built-in name) → `reason: 'weigh_required'` (Dp-14). A known unit that is not a weight (`piece`,
 * `ml`, darjan, l, an item unit) → `weigh_required` even where 08a I5 would not resolve it (spec edge "Paye in
 * `piece`"); a name known nowhere stays `not_convertible`. The flag on a `piece` / `ml` item (the cloud refuses it,
 * S4 CHECK + 400, but the hub reads what the snapshot holds): nothing resolves through `g`, so every known unit →
 * `weigh_required`.
 */
export function resolveLineUnit(ctx: InventoryContext, tracked: TrackedItem, unitName: string, opts: { field: string; weigh?: boolean }): Fraction {
  const rows = itemUnitRows(ctx.inputs, tracked.item);
  const conv = resolveUnit({ stock_unit: tracked.stock_unit }, unitName, rows);
  if (opts.weigh === true && tracked.item.must_weigh_on_receipt === true) {
    const name = normaliseUnitName(unitName);
    const itemUnit = rows.some((r) => r.unit_name === name);
    const throughG = conv !== null && tracked.stock_unit === 'g' && !itemUnit && (name === 'g' || isBuiltinOn(name, 'g'));
    const known = itemUnit || name === 'g' || name === 'ml' || name === 'piece' || Object.prototype.hasOwnProperty.call(BUILTIN_UNITS, name);
    if (!throughG && known) throw unitInvalid(opts.field, 'weigh_required');
  }
  if (conv === null) throw unitInvalid(opts.field, 'not_convertible');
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

/** ⚠️ 08 v1.4.6 E3-3: what each linked prepared item touches as of now, for `cooked_reach`. */
export function cookedReachNow(sets: TrackedSets): CookedReach {
  return [...sets.cooked.values()]
    .flatMap((t) => (t.reach === null ? [] : [{ stock_item_id: t.item.stock_item_id, ...t.reach }]))
    .sort((a, b) => byCodePoint(a.stock_item_id, b.stock_item_id));
}

/**
 * S2 (v0.4 n-3) / §6.6 (v1.0 nit-c): ids of a frozen set that are no longer tracked (code-point sorted). Tracked = the
 * S2 sets now: an A-item (`is_a_item` ∧ ingredient / packet) or a tracked cooked item, whichever list the id was
 * frozen in (G-6: a re-kinded item that is still tracked stays required).
 */
export function noLongerTracked(frozen: RequiredSet, sets: TrackedSets): string[] {
  const tracked = (id: string): boolean => sets.a_items.has(id) || sets.cooked.has(id);
  const gone = [...frozen.a_item_ids, ...frozen.cooked_item_ids].filter((id) => !tracked(id));
  return [...new Set(gone)].sort(byCodePoint);
}
