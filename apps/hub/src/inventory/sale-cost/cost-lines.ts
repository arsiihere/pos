// 08 v1.4 Part C C6, C4a, C8, C14, C16 (C§11 task 5; 08c plan k2): the sale-line costing core. PURE (no DB, no
// clock, no config read) and it NEVER throws (Part B B9 / B11, C2a): a garbage row is skipped and named, a bad JSON
// column makes that line `partial`. b1 (`costOnBillClose`, C§6.1) and b2 (`costOnDayClose`, C§6.2) run their read 1,
// pass its rows here with the memoised CostInputs of the applied config (C5, C8), and wrap each group into one
// `OrderCosted` draft per order (C§6.7), validated with `OrderCostedPayload.safeParse` inside their try (C2a).
import { dealCost, plateCost, roundMinor, type CostInputs, type Fraction, type PlateStatus, type SaleLineShape, type SaleUnit } from '@pos/domain';
import type { OrderCostedPayload } from '@pos/events';

/**
 * One row of read 1 (C§6.1 step 1 / C§6.2 step 1): a line to cost. The read returns, per line, exactly these columns
 * (SQLite values: integers as numbers, booleans as 0 / 1, JSON as TEXT). `L` = the line's own `order_lines` row;
 * `PD` = its parent deal line (`order_lines` where `order_item_id = L.parent_order_item_id`, for a `deal_part`);
 * `O` = for a remake, the FIRST original: `return_of` walked with a bounded `WITH RECURSIVE` inside the order
 * (depth ≤ 5) to the first line whose `return_of IS NULL` (C6, m-1); `OPD` = O's parent deal line.
 *
 * Read 1 MUST `ORDER BY order_id, added_seq, order_item_id` (deterministic drafts: line order inside an order follows
 * it; a deal header is moved right after its last part). A repeated `order_item_id` is costed once (the first row
 * wins; the rest are `skipped` as `duplicate`). Extra columns (e.g. b2's flag for `sale_cost.line_after_close`) are
 * ignored here.
 */
export interface CostRow {
  /** `L.order_item_id` */
  order_item_id: string;
  /** `L.order_id` (the copy `order_lines` keeps, C17) */
  order_id: string;
  /** `L.line_kind`: 'item' | 'option_child' | 'deal' | 'deal_part' */
  line_kind: string;
  /** `L.parent_order_item_id` */
  parent_order_item_id: string | null;
  /** `L.item_id` (null on a deal header) */
  item_id: string | null;
  /** `L.deal_id` */
  deal_id: string | null;
  /** `L.sale_unit`: 'piece' | 'g' | 'ml' */
  sale_unit: string;
  /** `L.units` (02b §3.4 ledger units) */
  units: number;
  /** `L.quantity` — the LIVE quantity (null: weight never set; a weighed remake's own is null, AD-24) */
  quantity: number | null;
  /** `L.option_refs_json` — `[{ option_id, quantity }]` or NULL (02b-TK, hub 0029) */
  option_refs_json: string | null;
  /** `L.return_of` — set on a fix or a remake line */
  return_of: string | null;
  /**
   * C14: for a line with `return_of` only, `EXISTS (SELECT 1 FROM events_stream … WHERE event_type = 'ItemReturned'
   * AND json_extract(payload, '$.replacement_order_item_id') = L.order_item_id)` on the line's own order stream; 0 when
   * `return_of IS NULL`. `return_of` set and 0 → a fix: dropped here (C14).
   */
  is_remake: number | boolean;
  /** `L.added_seq` (O-3) */
  added_seq: number;
  /**
   * The placing day: the `event_id` of the `BusinessDayOpened` from the MATERIALIZED opens CTE with
   * `open_seq < L.added_seq < next open's seq` (C17, C19). NULL (no open below the line) → skipped here as
   * `no_business_day`; b1 / b2 log `sale_cost.line_without_day` once per close.
   */
  business_day_id: string | null;
  /** `PD.quantity` for a `deal_part` line (the deal count: `deal_qty`, C6, t-3); NULL otherwise */
  parent_deal_quantity: number | null;
  /** remake only (else NULL): `O.item_id` */
  orig_item_id: string | null;
  /** remake only: `O.sale_unit` */
  orig_sale_unit: string | null;
  /** remake only: `O.quantity` (its weight for a g / ml original, M-1) */
  orig_quantity: number | null;
  /** remake only: `O.option_refs_json` (O's plain options; never the remake's own, which carries the children as options) */
  orig_option_refs_json: string | null;
  /** remake only: `O.line_kind` ('item' | 'option_child' | 'deal_part'); a g / ml `deal_part` needs `orig_parent_deal_quantity` */
  orig_line_kind: string | null;
  /** remake only: `OPD.quantity` when O is a `deal_part` (its `deal_qty`); NULL otherwise */
  orig_parent_deal_quantity: number | null;
  /**
   * remake only: O's live station-less linked children, as `(SELECT json_group_array(json_object('item_id', c.item_id,
   * 'quantity', c.quantity)) FROM order_lines c WHERE c.parent_order_item_id = O.order_item_id
   * AND c.line_kind = 'option_child' AND c.station_id IS NULL AND c.units - c.removed_units - c.voided_units > 0)`.
   * `quantity` is the CHILD LINE's `order_lines.quantity` (not `option_quantity`, M-2). Children are costed as
   * `piece` lines (an option child is always piece, `build-submit.ts:258`). NULL or '[]' = none.
   */
  orig_linked_json: string | null;
  /**
   * C4a: 1 when the row is a re-cost (a weighed, non-remake line with a cost row whose `quantity IS NOT L.quantity`,
   * placing open = the newest open, and the bound flag `ctx.state.business_day?.closed_at === null`); 0 for a line
   * with no `sale_line_costs` row. Re-costs go to the `weight_change` group. A re-costed g `deal_part` goes there
   * WITHOUT its deal header: the header's stored cost is informational (C1, never summed) and may go stale.
   */
  recost: number | boolean;
}

export type CostedLine = OrderCostedPayload['lines'][number];

/** One order's lines for one `OrderCosted` draft. */
export interface CostedOrder {
  order_id: string;
  lines: CostedLine[];
}

export interface CostLinesResult {
  /** lines with no cost row: one draft per order, `trigger` `bill_close` (b1) or `day_close` (b2) */
  new_lines: CostedOrder[];
  /** C4a re-costs: one draft per order, `trigger: 'weight_change'` */
  weight_change: CostedOrder[];
  /** rows that cannot make a schema-valid line (for the caller's log; fix lines are NOT listed: they are dropped by rule) */
  skipped: { order_item_id: string | null; reason: 'no_business_day' | 'malformed' | 'duplicate' }[];
}

export interface CostCtx {
  branch_id: string | null;
  now_ms: number;
}

type Ids = CostedLine['recipe_version_ids'];
interface Part {
  value: Fraction;
  status: PlateStatus;
  known: boolean;
}

const ZERO: Fraction = { num: 0n, den: 1n };
const KINDS = new Set(['item', 'option_child', 'deal', 'deal_part']);
const UNITS = new Set(['piece', 'g', 'ml']);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const truthy = (v: unknown): boolean => v === true || v === 1;
const strOrNull = (v: unknown): string | null => (isStr(v) ? v : null);

/** `[{ option_id, quantity }]` from a JSON column; `bad` when the text or an element is malformed (element dropped). */
function parseOptions(json: unknown): { options: SaleLineShape['options']; bad: boolean } {
  if (json === null || json === undefined) return { options: [], bad: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(json));
  } catch {
    return { options: [], bad: true };
  }
  if (!Array.isArray(parsed)) return { options: [], bad: true };
  const options: SaleLineShape['options'] = [];
  let bad = false;
  for (const e of parsed) {
    if (typeof e === 'object' && e !== null && isStr((e as Record<string, unknown>).option_id) && isPosInt((e as Record<string, unknown>).quantity)) {
      const o = e as { option_id: string; quantity: number };
      options.push({ option_id: o.option_id, quantity: BigInt(o.quantity) });
    } else bad = true;
  }
  return { options, bad };
}

/** A remake's linked children `[{ item_id, quantity }]` (always piece lines). */
function parseLinked(json: unknown): { linked: { item_id: string; quantity: number }[]; bad: boolean } {
  if (json === null || json === undefined) return { linked: [], bad: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(json));
  } catch {
    return { linked: [], bad: true };
  }
  if (!Array.isArray(parsed)) return { linked: [], bad: true };
  const linked: { item_id: string; quantity: number }[] = [];
  let bad = false;
  for (const e of parsed) {
    const r = typeof e === 'object' && e !== null ? (e as Record<string, unknown>) : null;
    if (r !== null && isStr(r.item_id) && isPosInt(r.quantity)) {
      linked.push({ item_id: r.item_id, quantity: r.quantity });
    } else bad = true;
  }
  return { linked, bad };
}

/** What one line costs before rounding: C6 plateCost (or the null-quantity rule), with its recorded ids. */
interface Costed {
  part: Part;
  ids: Ids;
  /** money unknown: a weighed line with no quantity that has a recipe (C6) */
  moneyNull: boolean;
}

/**
 * C6 on one item-shaped line. A null quantity: C16 looks the recipe up at quantity 1 to record its ids; if the line
 * has no recipe (or inventory is not configured) → `no_recipe`, 0 ("no recipe beats no quantity", C8, m-4); else
 * `partial`, money null.
 */
function costItem(inputs: CostInputs, ctx: CostCtx, notConfigured: boolean, line: { item_id: string | null; sale_unit: SaleUnit; quantity: number | null; deal_qty: number | null; options: SaleLineShape['options'] }): Costed {
  const optionIds = (rvs: { option_id: string; recipe_version_id: string | null }[]): Ids['options'] =>
    line.options.map((o, i) => ({ option_id: o.option_id, recipe_version_id: rvs[i]?.recipe_version_id ?? null, quantity: Number(o.quantity) }));
  if (line.item_id === null) {
    return { part: { value: ZERO, status: 'no_recipe', known: false }, ids: { item: null, options: optionIds([]), linked: [] }, moneyNull: false };
  }
  const known = line.quantity !== null;
  const shape: SaleLineShape = { kind: 'item', item_id: line.item_id, sale_unit: line.sale_unit, quantity: BigInt(known ? line.quantity! : 1), options: line.options };
  if (line.deal_qty !== null) shape.deal_qty = BigInt(line.deal_qty);
  const r = plateCost(inputs, shape, ctx.branch_id, ctx.now_ms);
  const ids: Ids = { item: r.recipe_version_ids.item, options: optionIds(r.recipe_version_ids.options), linked: [] };
  if (notConfigured || r.status === 'no_recipe') return { part: { value: ZERO, status: 'no_recipe', known: false }, ids, moneyNull: false };
  if (!known) return { part: { value: ZERO, status: 'partial', known: false }, ids, moneyNull: true };
  return { part: { value: r.value, status: r.status, known: r.known }, ids, moneyNull: false };
}

function minorOf(value: Fraction): number | null {
  const m = roundMinor(value); // C6: once per figure
  return m >= 0n && m <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(m) : null;
}

interface Pending {
  row: CostRow;
  recost: boolean;
  line: CostedLine | null; // null: a deal header, filled after its parts
  part: Part | null;
}

/**
 * C6 / C14 / C16 / C4a: cost read 1's rows. Fix lines dropped; remakes costed from the first original (weight,
 * options, parent deal_qty) plus its live station-less linked children at the child line's quantity (`linked[]`);
 * deal parts costed before their deal, the deal = `dealCost` over them (ids `{ item: null, options: [] }`), emitted
 * after its last part. Recipe versions are those of `inputs` (the config applied now, C5). Never throws.
 */
export function costLines(inputs: CostInputs, rows: readonly CostRow[], ctx: CostCtx): CostLinesResult {
  const result: CostLinesResult = { new_lines: [], weight_change: [], skipped: [] };
  try {
    if (!Array.isArray(rows)) return result;
    const safeInputs: CostInputs =
      inputs !== null && typeof inputs === 'object' && inputs.items instanceof Map
        ? inputs
        : { items: new Map(), units: new Map(), prices: new Map(), yields: new Map(), versions: new Map(), publishedByOwner: new Map(), dropped: 0 };
    const notConfigured = safeInputs.items.size === 0; // C8: key absent, or no items
    const pending: Pending[] = [];
    const seen = new Set<string>();
    const lostParts = new Set<string>(); // deal headers (order_item_id) with a part row skipped
    for (const raw of rows) {
      const r = typeof raw === 'object' && raw !== null ? (raw as unknown as Record<string, unknown>) : null;
      const id = r === null ? null : strOrNull(r.order_item_id);
      if (id !== null && seen.has(id)) {
        result.skipped.push({ order_item_id: id, reason: 'duplicate' }); // one cost line per order_item_id (C17)
        continue;
      }
      const p = costRow(safeInputs, ctx, notConfigured, raw, result);
      if (id !== null) seen.add(id);
      if (p === null && r !== null && r.line_kind === 'deal_part' && result.skipped.at(-1)?.order_item_id === id) lostParts.add(strOrNull(r.parent_order_item_id) ?? '');
      if (p !== null) pending.push(p);
    }
    // deals: dealCost over their parts in the same group (parts were costed above, before their deal)
    for (const p of pending) {
      if (p.row.line_kind !== 'deal') continue;
      const parts = pending.filter((q) => q.recost === p.recost && q.row.order_id === p.row.order_id && q.row.line_kind === 'deal_part' && q.row.parent_order_item_id === p.row.order_item_id && q.part !== null);
      const d = dealCost(parts.map((q) => q.part!));
      // Informational (C1: never summed with the parts). A part with money null (weight unknown) adds 0 here and makes
      // the header `partial`; a part row that was skipped makes it `partial` too (never silently cheaper; a deal is
      // covered only when every part is, C17).
      const minor = minorOf(d.value);
      const lost = lostParts.has(p.row.order_item_id);
      p.line = baseLine(p.row, {
        quantity: isNonNegInt(p.row.quantity) ? p.row.quantity : null,
        ids: { item: null, options: [], linked: [] },
        line_cost_minor: notConfigured ? 0 : minor,
        cost_status: notConfigured ? 'no_recipe' : minor === null || lost ? 'partial' : d.status,
      });
    }
    // group by order (first appearance first); a deal header goes right after its last part in its group
    const emit = (recost: boolean): CostedOrder[] => {
      const group = pending.filter((p) => p.recost === recost);
      const orders = new Map<string, CostedLine[]>();
      const lastPart = new Map<string, number>();
      group.forEach((p, i) => {
        if (p.row.line_kind === 'deal_part' && p.row.parent_order_item_id !== null) lastPart.set(`${strOrNull(p.row.order_id) ?? ''}\u0000${strOrNull(p.row.parent_order_item_id) ?? ''}`, i);
      });
      const deferred = new Map<number, Pending[]>();
      const order: Pending[] = [];
      group.forEach((p, i) => {
        const after = p.row.line_kind === 'deal' ? lastPart.get(`${strOrNull(p.row.order_id) ?? ''}\u0000${strOrNull(p.row.order_item_id) ?? ''}`) : undefined;
        if (after !== undefined && after > i) deferred.set(after, [...(deferred.get(after) ?? []), p]);
        else order.push(p);
        for (const d of deferred.get(i) ?? []) order.push(d);
      });
      for (const p of order) {
        if (p.line === null) continue;
        const list = orders.get(p.row.order_id);
        if (list === undefined) orders.set(p.row.order_id, [p.line]);
        else list.push(p.line);
      }
      return [...orders].map(([order_id, lines]) => ({ order_id, lines }));
    };
    result.new_lines = emit(false);
    result.weight_change = emit(true);
    return result;
  } catch {
    return { new_lines: [], weight_change: [], skipped: result.skipped }; // unreachable by construction
  }
}

function baseLine(row: CostRow, o: { quantity: number | null; ids: Ids; line_cost_minor: number | null; cost_status: PlateStatus }): CostedLine {
  return {
    order_item_id: row.order_item_id,
    line_kind: row.line_kind as CostedLine['line_kind'],
    parent_order_item_id: strOrNull(row.parent_order_item_id),
    item_id: strOrNull(row.item_id),
    deal_id: strOrNull(row.deal_id),
    sale_unit: row.sale_unit as CostedLine['sale_unit'],
    units: row.units,
    return_of: strOrNull(row.return_of),
    business_day_id: row.business_day_id!,
    added_seq: row.added_seq,
    quantity: o.quantity,
    recipe_version_ids: o.ids,
    line_cost_minor: o.line_cost_minor,
    cost_status: o.cost_status,
  };
}

function costRow(inputs: CostInputs, ctx: CostCtx, notConfigured: boolean, raw: unknown, result: CostLinesResult): Pending | null {
  const id = typeof raw === 'object' && raw !== null ? strOrNull((raw as Record<string, unknown>).order_item_id) : null;
  try {
    if (typeof raw !== 'object' || raw === null) {
      result.skipped.push({ order_item_id: null, reason: 'malformed' });
      return null;
    }
    const row = raw as CostRow;
    if (id === null || !isStr(row.order_id) || !KINDS.has(row.line_kind) || !UNITS.has(row.sale_unit) || !isPosInt(row.units) || !isPosInt(row.added_seq)) {
      result.skipped.push({ order_item_id: id, reason: 'malformed' });
      return null;
    }
    if (!isStr(row.business_day_id)) {
      result.skipped.push({ order_item_id: id, reason: 'no_business_day' });
      return null;
    }
    const returnOf = strOrNull(row.return_of);
    const remake = returnOf !== null && truthy(row.is_remake);
    if (returnOf !== null && !remake) return null; // C14: a fix is never costed
    const recost = truthy(row.recost);
    const quantity = isNonNegInt(row.quantity) ? row.quantity : null;
    if (row.line_kind === 'deal') return { row, recost, line: null, part: null }; // after its parts

    let c: Costed;
    let outQuantity: number | null;
    let partial = false;
    if (remake) {
      // C6: from the first original — its item, unit, weight, plain options, parent deal qty — plus its linked children
      const origFound = isStr(row.orig_item_id) && isStr(row.orig_sale_unit) && UNITS.has(row.orig_sale_unit);
      // the original not found: costed from the remake's own item, no options (its own refs carry the children), partial
      const opts = origFound ? parseOptions(row.orig_option_refs_json) : { options: [], bad: false };
      const unit = (origFound ? row.orig_sale_unit : row.sale_unit) as SaleUnit;
      outQuantity = origFound ? (isNonNegInt(row.orig_quantity) ? row.orig_quantity : null) : quantity;
      const dealQty = origFound && isPosInt(row.orig_parent_deal_quantity) ? row.orig_parent_deal_quantity : null;
      c = costItem(inputs, ctx, notConfigured, { item_id: origFound ? row.orig_item_id : strOrNull(row.item_id), sale_unit: unit, quantity: outQuantity, deal_qty: dealQty, options: opts.options });
      partial = opts.bad || !origFound;
      if (origFound && row.orig_line_kind === 'deal_part' && unit !== 'piece' && dealQty === null) partial = true; // t-3
      const linked = origFound ? parseLinked(row.orig_linked_json) : { linked: [], bad: false };
      if (linked.bad) partial = true;
      const children = linked.linked.map((k) => ({ k, c: costItem(inputs, ctx, notConfigured, { item_id: k.item_id, sale_unit: 'piece', quantity: k.quantity, deal_qty: null, options: [] }) }));
      c.ids.linked = children.map(({ k, c: cc }) => ({ item_id: k.item_id, recipe_version_id: cc.ids.item, quantity: k.quantity }));
      if (children.length > 0) {
        // the remake's one cost = the original's + each child's; status by the deal rule (no_recipe only when all are)
        c.part = dealCost([c.part, ...children.map((x) => x.c.part)]);
      }
    } else {
      const opts = parseOptions(row.option_refs_json);
      partial = opts.bad;
      const dealQty = row.line_kind === 'deal_part' && isPosInt(row.parent_deal_quantity) ? row.parent_deal_quantity : null;
      if (row.line_kind === 'deal_part' && dealQty === null && row.sale_unit !== 'piece') partial = true; // t-3 needs it
      outQuantity = quantity;
      c = costItem(inputs, ctx, notConfigured, { item_id: strOrNull(row.item_id), sale_unit: row.sale_unit as SaleUnit, quantity, deal_qty: dealQty, options: opts.options });
    }

    let status: PlateStatus = c.part.status;
    let minor: number | null;
    if (notConfigured || status === 'no_recipe') {
      status = 'no_recipe'; // C8: no recipe beats no quantity and a bad column
      minor = 0;
    } else {
      minor = c.moneyNull ? null : minorOf(c.part.value);
      if (partial || minor === null) status = 'partial';
    }
    const part: Part = { value: c.part.value, status, known: c.part.known };
    return { row, recost, part, line: baseLine(row, { quantity: outQuantity, ids: c.ids, line_cost_minor: minor, cost_status: status }) };
  } catch {
    result.skipped.push({ order_item_id: id, reason: 'malformed' });
    return null;
  }
}
