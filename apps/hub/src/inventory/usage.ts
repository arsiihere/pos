// 08 v1.4 Part C §6.4, C12 – C19 (C§11 task 9; 08c plan q1): `theoreticalUsage` — the day's food usage per stock item
// (08 v1.2 S12 / R-c verbatim), coverage by revenue and the day's revenue. Consumed by 08d `CloseDailySheet` (once,
// one-day period, §4.3) and by the Food cost day query (§6.6: reads 1 and 2 as here, read 3 widened).
//
// Statements: **3, fixed** for any number of lines (C19; metered by test #24):
//   read 1 — the day's lines: an index range on `order_lines_added_seq` with BOTH bounds (the day's open seq and the next
//            open's seq, or 2^63 − 1), each with its parent deal's quantity, a remake's first original (bounded
//            `WITH RECURSIVE`, depth ≤ 5, C6 m-1), the C14 `ItemReturned` EXISTS for return lines only, and its
//            `sale_line_costs` row (LEFT JOIN by key);
//   read 2 — the invoice lines of the DISTINCT bills of the day's orders (`bill_orders` → `invoices_bill`), N-3;
//   read 3 — one `events_stream` pass over the day's order streams, filtered to `ItemVoided` (C13).
// `:order_ids` (the distinct order ids of read 1) is bound to reads 2 and 3 as a JSON array (run 2 N-4).
// CostInputs = the memo of the APPLIED config (C8): 0 statements.
//
// In memory (never throws; a line that cannot be read adds nothing and is uncovered): fix lines dropped (C14); revenue
// per line = Σ invoiceLineNet, + sale − credit (C18); per non-deal line with a cost row: usageShares (C12 – C14) ×
// explodeUsage of the WHOLE line (stored recipe ids, costed quantity; a remake: the returned line's unit, options,
// deal qty and its stored `linked` children), memoised once per C19 key, added as `usage × figure / units` in exact
// BigInt fractions (no rounding: the figures are fractions); `partial_items` ORed into item status (P-5).
// Coverage (C17, `lineCoverage`): a line is covered when its cost row is `costed` AND its explosion now is not partial (a recipe
// version gone from the applied snapshot: "only coverage shows it", m-14); a deal when every part is.
import { coverageBp, divRound, explodeUsage, invoiceLineNet, usageShares, type CostInputs, type Explosion, type Fraction, type SaleLineUsage, type SaleUnit } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { currentConfigEntry } from '../sync/branch-config-holder.js';
import { costInputsFor } from './inputs.js';
import { orderTrailSql } from '../orders/order-trail.js';

export interface UsageItem {
  /** each in the stock item's stock unit, an exact fraction */
  sold: Fraction;
  comp: Fraction;
  void_waste: Fraction;
  staff_meal: Fraction;
  sold_after_count: Fraction;
  /** ⚠️ 08 v1.4.6 E3-8: sold + comp + void_waste + staff_meal of the lines entered after the item's count time */
  used_after_count: Fraction;
  /** E3-8: such a line used something and names the item as left out, or its quantity is not known */
  used_after_open: boolean;
  status: 'costed' | 'partial';
}

/** ⚠️ 08 v1.4.6 E3-11: a dish of the day whose usage is not fully known, by item, sale unit and reason. */
export interface UncalculatedDish {
  id: string | null;
  name: string;
  unit: SaleUnit;
  /** used, in the sale unit; null = a line's quantity is not known */
  qty: number | null;
  /** the part entered after `after_seq` */
  after_count_qty: number;
  reason: 'no_recipe' | 'option_no_recipe' | 'old_recipe' | 'recipe_incomplete';
}
/** E3-11: `after_seq` = the day's earliest required count; the delivery charge line is no dish. */
export interface UncalculatedQuery {
  after_seq: number;
  charge_item_id: string | null;
}

/** §4.2 R-c verbatim. */
export interface TheoreticalUsage {
  items: Map<string, UsageItem>;
  coverage_bp: number;
  /** Σ line revenue (C18), a decimal string */
  revenue_minor: string;
  uncalculated: UncalculatedDish[];
}

/** One row of read 1 (SQLite values: integers as numbers, JSON as TEXT). */
export interface DayLine {
  order_item_id: string;
  order_id: string;
  line_kind: string;
  parent_order_item_id: string | null;
  item_id: string | null;
  deal_id: string | null;
  name: string;
  sale_unit: string;
  units: number;
  removed_units: number;
  voided_units: number;
  comped_units: number;
  /** the LIVE quantity (usage uses the costed one, C16) */
  quantity: number | null;
  option_refs_json: string | null;
  return_of: string | null;
  added_seq: number;
  /** ⚠️ 15 v0.3 O-4: the moment it was entered */
  added_at?: number;
  /** 21 §4: the line it was ordered as; another one = a part of that line, divided by a change */
  added_order_item_id?: string;
  /** C14: 1 when an `ItemReturned` on the line's own order stream names it (return lines only); 0 otherwise */
  is_remake: number;
  /** the parent deal line's quantity, for a `deal_part` (its deal_qty, t-3) */
  parent_deal_quantity: number | null;
  /** a remake's FIRST original (C6, m-1); NULL otherwise or when the walk did not reach it */
  orig_item_id: string | null;
  orig_sale_unit: string | null;
  orig_line_kind: string | null;
  orig_option_refs_json: string | null;
  /** the first original's parent deal quantity, when it is a `deal_part` */
  orig_parent_deal_quantity: number | null;
  /** `sale_line_costs` (LEFT JOIN): NULL `cost_status` = no cost row */
  cost_quantity: number | null;
  recipe_ids_json: string | null;
  line_cost_minor: number | null;
  cost_status: 'costed' | 'partial' | 'no_recipe' | null;
}

/** One line of read 2: an invoice line of the day's bills, flattened. */
export interface DayInvoiceLine {
  invoice_id: string;
  bill_id: string;
  series: 'sale' | 'credit';
  prices_include_tax: number;
  order_item_id: string | null;
  base_minor: number;
  discount_minor: number;
  /** Σ taxes[].tax_minor of the line */
  tax_minor: number;
}

/** One row of read 3. */
export interface DayOrderEvent {
  seq: number;
  stream_id: string;
  event_type: string;
  payload: string;
}

const MAX_SEQ = '9223372036854775807';

const DAY_RANGE = `
    SELECT o.seq AS open_seq,
           COALESCE((SELECT n.seq FROM events n
                      WHERE n.branch_id = o.branch_id AND n.stream_type = 'hub' AND n.seq > o.seq AND n.event_type = 'BusinessDayOpened'
                      ORDER BY n.seq LIMIT 1), ${MAX_SEQ}) AS next_seq
      FROM events o
     WHERE o.event_id = :business_day_id AND o.event_type = 'BusinessDayOpened' AND o.stream_type = 'hub'`;

/**
 * §6.4 read 1 (one statement). `:business_day_id` must be a `BusinessDayOpened` event id on the `hub` stream; any other
 * id → no rows. Ordered by `added_seq, order_item_id`.
 */
const linesRead = (ranges: string): string => `
WITH RECURSIVE
  d AS MATERIALIZED (${ranges}),
  l AS MATERIALIZED (
    SELECT x.* FROM d JOIN order_lines x ON x.added_seq > d.open_seq AND x.added_seq < d.next_seq),
  walk (id, order_id, cur, depth) AS (
    SELECT order_item_id, order_id, return_of, 1 FROM l WHERE return_of IS NOT NULL
    UNION ALL
    SELECT w.id, w.order_id, p.return_of, w.depth + 1
      FROM walk w JOIN order_lines p ON p.order_item_id = w.cur AND p.order_id = w.order_id
     WHERE p.return_of IS NOT NULL AND w.depth < 5),
  orig AS (
    SELECT w.id, p.order_item_id AS orig_id
      FROM walk w JOIN order_lines p ON p.order_item_id = w.cur AND p.order_id = w.order_id
     WHERE p.return_of IS NULL)
SELECT l.order_item_id, l.order_id, l.line_kind, l.parent_order_item_id, l.item_id, l.deal_id, l.name, l.sale_unit,
       l.units, l.removed_units, l.voided_units, l.comped_units, l.quantity, l.option_refs_json, l.return_of, l.added_seq, l.added_at, l.added_order_item_id,
       CASE WHEN l.return_of IS NULL THEN 0 ELSE EXISTS (
         SELECT 1 FROM events e
          WHERE e.stream_type = 'order' AND e.stream_id = l.added_order_id AND e.event_type = 'ItemReturned'
            AND json_extract(e.payload, '$.replacement_order_item_id') = l.order_item_id) END AS is_remake,
       pd.quantity AS parent_deal_quantity,
       og.item_id AS orig_item_id, og.sale_unit AS orig_sale_unit, og.line_kind AS orig_line_kind,
       og.option_refs_json AS orig_option_refs_json, opd.quantity AS orig_parent_deal_quantity,
       c.quantity AS cost_quantity, c.recipe_ids_json, c.line_cost_minor, c.cost_status
  FROM l
  LEFT JOIN order_lines pd ON l.line_kind = 'deal_part' AND pd.order_item_id = l.parent_order_item_id
  LEFT JOIN orig ON orig.id = l.order_item_id
  LEFT JOIN order_lines og ON og.order_item_id = orig.orig_id
  LEFT JOIN order_lines opd ON og.line_kind = 'deal_part' AND opd.order_item_id = og.parent_order_item_id
  LEFT JOIN sale_line_costs c ON c.order_item_id = l.order_item_id
 ORDER BY l.added_seq, l.order_item_id`;

export const READ_DAY_LINES = linesRead(DAY_RANGE);

/** ⚠️ 15 v0.3 I-2: the same read for the lines above `from` and below `to` of every range (disjoint). */
const READ_LINES_IN = linesRead("SELECT json_extract(value, '$[0]') AS open_seq, json_extract(value, '$[1]') AS next_seq FROM json_each(:ranges)");

/** §6.4 read 2 (one statement): the invoice lines of the distinct bills of `:order_ids` (C18, N-3). */
export const READ_DAY_INVOICE_LINES = `
SELECT i.invoice_id, i.bill_id, i.series, i.prices_include_tax,
       json_extract(j.value, '$.order_item_id') AS order_item_id,
       COALESCE(json_extract(j.value, '$.base_minor'), 0) AS base_minor,
       COALESCE(json_extract(j.value, '$.discount_minor'), 0) AS discount_minor,
       (SELECT COALESCE(SUM(json_extract(t.value, '$.tax_minor')), 0) FROM json_each(j.value, '$.taxes') t) AS tax_minor
  FROM invoices i, json_each(i.doc_json, '$.lines') j
 WHERE i.bill_id IN (SELECT DISTINCT bill_id FROM bill_orders WHERE order_id IN (SELECT value FROM json_each(:order_ids)))`;

/** §6.4 read 3 (one statement): the day's orders' events of `:event_types` — the one event-store pass (C19). 21 §4: and of the orders their dishes came from. */
export const READ_DAY_ORDER_EVENTS = `
SELECT seq, stream_id, event_type, payload
  FROM events
 WHERE stream_type = 'order' AND stream_id IN (${orderTrailSql(':order_ids')})
   AND event_type IN (SELECT value FROM json_each(:event_types))
 ORDER BY seq`;

/** Read 1. One statement. */
export function readDayLines(db: Database.Database, business_day_id: string): DayLine[] {
  return db.prepare(READ_DAY_LINES).all({ business_day_id }) as DayLine[];
}

/** ⚠️ 15 v0.3 I-2. One statement. */
export const readLinesIn = (db: Database.Database, ranges: ReadonlyArray<readonly [from: number, to: number]>): DayLine[] => db.prepare(READ_LINES_IN).all({ ranges: JSON.stringify(ranges) }) as DayLine[];

/** Read 2. One statement. `order_ids`: the distinct order ids of read 1. */
export function readDayInvoiceLines(db: Database.Database, order_ids: readonly string[]): DayInvoiceLine[] {
  return db.prepare(READ_DAY_INVOICE_LINES).all({ order_ids: JSON.stringify(order_ids) }) as DayInvoiceLine[];
}

/** Read 3. One statement. §6.4 reads `['ItemVoided']`; §6.6 widens it to `['ItemVoided', 'LineComped']`. */
export function readDayOrderEvents(db: Database.Database, order_ids: readonly string[], event_types: readonly string[]): DayOrderEvent[] {
  return db.prepare(READ_DAY_ORDER_EVENTS).all({ order_ids: JSON.stringify(order_ids), event_types: JSON.stringify(event_types) }) as DayOrderEvent[];
}

/** C14: a line with `return_of` and no `ItemReturned` naming it is a fix — never costed, never in usage or revenue. */
export const isFixLine = (l: Pick<DayLine, 'return_of' | 'is_remake'>): boolean => l.return_of !== null && !(l.is_remake === 1 || (l.is_remake as unknown) === true);

/** C18: revenue per `order_item_id` of `lineIds` = Σ invoiceLineNet, + sale − credit. Never throws. */
export function lineRevenue(invoiceLines: readonly DayInvoiceLine[], lineIds: ReadonlySet<string>): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const il of invoiceLines) {
    try {
      if (il.order_item_id === null || !lineIds.has(il.order_item_id)) continue;
      const net = invoiceLineNet({ base_minor: Number(il.base_minor), discount_minor: Number(il.discount_minor), taxes: [{ tax_minor: Number(il.tax_minor) }] }, il.prices_include_tax === 1);
      if (!Number.isSafeInteger(net)) continue;
      const signed = il.series === 'credit' ? -BigInt(net) : BigInt(net);
      out.set(il.order_item_id, (out.get(il.order_item_id) ?? 0n) + signed);
    } catch {
      // a malformed invoice line adds nothing
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ fractions

const ZERO: Fraction = { num: 0n, den: 1n };
function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}
function norm(num: bigint, den: bigint): Fraction {
  if (num === 0n) return ZERO;
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}
export const add = (a: Fraction, b: Fraction): Fraction => (b.num === 0n ? a : a.num === 0n ? b : norm(a.num * b.den + b.num * a.den, a.den * b.den));
/** `q × n / d` (d > 0) */
export const scale = (q: Fraction, n: number, d: number): Fraction => (n === 0 ? ZERO : norm(q.num * BigInt(n), q.den * BigInt(d)));

// ------------------------------------------------------------------------------------------------ explosion

const isStr = (v: unknown): v is string => typeof v === 'string';
const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const UNITS = new Set(['piece', 'g', 'ml']);

interface StoredIds {
  item: string | null;
  options: { option_id: string; recipe_version_id: string | null; quantity: number }[];
  linked: { item_id: string; recipe_version_id: string | null; quantity: number }[];
}

function parseIds(json: string | null): StoredIds | null {
  if (json === null) return null;
  const v = JSON.parse(json) as Partial<StoredIds> | null;
  if (v === null || typeof v !== 'object') return null;
  return {
    item: isStr(v.item) ? v.item : null,
    options: Array.isArray(v.options) ? v.options.filter((o) => o !== null && typeof o === 'object' && isStr(o.option_id)) : [],
    linked: Array.isArray(v.linked) ? v.linked.filter((k) => k !== null && typeof k === 'object' && isStr(k.item_id) && isPosInt(k.quantity)) : [],
  };
}

/** `[{ option_id, quantity }]`; `bad` when the column is malformed (element dropped). */
function parseRefs(json: string | null): { options: SaleLineUsage['options']; bad: boolean } {
  if (json === null) return { options: [], bad: false };
  const v: unknown = JSON.parse(json);
  if (!Array.isArray(v)) return { options: [], bad: true };
  const options: SaleLineUsage['options'] = [];
  let bad = false;
  for (const e of v as Array<Record<string, unknown> | null>) {
    if (e !== null && typeof e === 'object' && isStr(e.option_id) && isPosInt(e.quantity)) options.push({ option_id: e.option_id, quantity: BigInt(e.quantity) });
    else bad = true;
  }
  return { options, bad };
}

/** The whole line's usage: its own explosion + a remake's linked children (each a piece line of its item). */
export interface LineExplosion {
  usage: Map<string, Fraction>;
  partial: boolean;
  partial_items: Set<string>;
}

/**
 * C16 / C19 / C6: the explosion of a line WITH a cost row, from its stored recipe ids and costed quantity (null →
 * exploded at quantity 1 only to find the items it touches; it adds nothing). A remake explodes the returned line's
 * unit, plain options and deal qty (the recursive walk of read 1) plus its stored `linked` children, as b1 / b2 costed it
 * (cost-lines.ts). Memoised by the C19 key; the value is the whole line's usage.
 */
export function explodeLine(inputs: CostInputs, l: DayLine, remake: boolean, memo: Map<string, LineExplosion>): LineExplosion & { quantityKnown: boolean } {
  const ids = parseIds(l.recipe_ids_json);
  const origFound = remake && isStr(l.orig_item_id) && isStr(l.orig_sale_unit) && UNITS.has(l.orig_sale_unit);
  const unit = (remake ? (origFound ? l.orig_sale_unit : l.sale_unit) : l.sale_unit) as SaleUnit;
  const dealQty = remake ? (origFound && isPosInt(l.orig_parent_deal_quantity) ? l.orig_parent_deal_quantity : null) : l.line_kind === 'deal_part' && isPosInt(l.parent_deal_quantity) ? l.parent_deal_quantity : null;
  const refsJson = remake ? (origFound ? l.orig_option_refs_json : null) : l.option_refs_json;
  const quantityKnown = isPosInt(l.cost_quantity);
  // a remake whose walk did not reach its first original (C6) is partial: the flag is in the key
  const lost = remake && !origFound;
  const key = JSON.stringify([l.recipe_ids_json, unit, quantityKnown ? l.cost_quantity : null, refsJson, dealQty, lost]);
  const hit = memo.get(key);
  if (hit !== undefined) return { ...hit, quantityKnown };
  let value: LineExplosion;
  if (ids === null || !UNITS.has(unit)) {
    value = { usage: new Map(), partial: true, partial_items: new Set() };
  } else {
    const refs = parseRefs(refsJson);
    const line: SaleLineUsage = {
      kind: 'item',
      item_id: (origFound ? l.orig_item_id : l.item_id) ?? '',
      sale_unit: unit,
      quantity: BigInt(quantityKnown ? l.cost_quantity! : 1),
      options: refs.options,
      recipe_version_ids: { item: ids.item, options: ids.options.map((o) => ({ option_id: o.option_id, recipe_version_id: isStr(o.recipe_version_id) ? o.recipe_version_id : null })) },
    };
    if (dealQty !== null) line.deal_qty = BigInt(dealQty);
    const parts: Explosion[] = [explodeUsage(inputs, line)];
    for (const k of ids.linked) {
      parts.push(explodeUsage(inputs, { kind: 'item', item_id: k.item_id, sale_unit: 'piece', quantity: BigInt(k.quantity), options: [], recipe_version_ids: { item: isStr(k.recipe_version_id) ? k.recipe_version_id : null, options: [] } }));
    }
    value = { usage: new Map(), partial: refs.bad || lost, partial_items: new Set() };
    for (const p of parts) {
      if (p.status === 'partial') value.partial = true;
      for (const id of p.partial_items) value.partial_items.add(id);
      for (const [id, q] of p.usage) value.usage.set(id, add(value.usage.get(id) ?? ZERO, q));
    }
  }
  memo.set(key, value);
  return { ...value, quantityKnown };
}

// ------------------------------------------------------------------------------------------------ coverage

/** The recipe version ids a cost row names: its item's, its options' and its linked children's (strings only). */
function namedVersions(ids: StoredIds): string[] {
  const out: string[] = [];
  if (isStr(ids.item)) out.push(ids.item);
  for (const o of ids.options) if (isStr(o.recipe_version_id)) out.push(o.recipe_version_id);
  for (const k of ids.linked) if (isStr(k.recipe_version_id)) out.push(k.recipe_version_id);
  return out;
}

/** The applied config's recipe version ids (`CostInputs.versions`). */
export interface AppliedVersions {
  has(recipe_version_id: string): boolean;
  readonly size: number;
}

/**
 * The recipe version ids a non-deal line's `costed` cost row names that are not in `versions` (the applied config's),
 * when the row could take reason `recipe_not_in_config` (a recipe and every plain option recorded; owner 2026-12-08);
 * else `[]`. No versions at all (config null, no inventory key, or the CostInputs fell back) → `[]`: nothing to compare
 * against, the reason stays `partial_cost`. A candidate only: the line is uncovered for it when its explosion is partial
 * (`lineCoverage`). Never throws.
 */
export function versionsNotInConfig(l: Pick<DayLine, 'line_kind' | 'cost_status' | 'recipe_ids_json'>, versions: AppliedVersions): string[] {
  try {
    if (versions.size === 0 || l.line_kind === 'deal' || l.cost_status !== 'costed') return [];
    const ids = parseIds(l.recipe_ids_json);
    if (ids === null || ids.item === null || ids.options.some((o) => !isStr(o.recipe_version_id))) return [];
    return namedVersions(ids).filter((v) => !versions.has(v));
  } catch {
    return [];
  }
}

/**
 * §6.6 `uncovered_top` reasons, in the order they are tried. `recipe_not_in_config` (owner 2026-12-08): the cost row is
 * `costed` but a recipe version it names (item / option / linked) is not in the applied config's versions (a recipe
 * republished past the kept superseded versions); tried right before `partial_cost`.
 */
export type UncoveredReason = 'no_cost_row' | 'item_no_recipe' | 'option_no_recipe' | 'recipe_not_in_config' | 'partial_cost';
export interface LineCoverage {
  covered: boolean;
  /** null when covered */
  reason: UncoveredReason | null;
}

/**
 * C17 (strict, owner Q-4 (a); 08c AD for 08 v1.4.1): a non-deal line is covered when its cost row is `costed`, its
 * explosion under the applied config is not partial (a version gone, m-14) and its costed quantity is known. A deal
 * header: pass its parts' coverage — covered when every part is (none → uncovered, `no_cost_row`); its reason is the
 * first uncovered part's. Reasons (§6.6): no cost row; item recipe missing; a plain option without a recipe; a costed
 * row naming a recipe version not in `versions` (the applied config's, owner 2026-12-08; coverage itself unchanged,
 * AD-36); other partial. `ex` = the line's explosion (null when not exploded). Never throws.
 */
export function lineCoverage(
  l: Pick<DayLine, 'line_kind' | 'cost_status' | 'recipe_ids_json'>,
  ex: { partial: boolean; quantityKnown: boolean } | null,
  parts?: readonly LineCoverage[],
  versions?: AppliedVersions,
): LineCoverage {
  try {
    if (l.line_kind === 'deal') {
      const list = parts ?? [];
      if (list.length === 0) return { covered: false, reason: 'no_cost_row' };
      const bad = list.find((p) => !p.covered);
      return bad === undefined ? { covered: true, reason: null } : { covered: false, reason: bad.reason ?? 'partial_cost' };
    }
    if (l.cost_status === null) return { covered: false, reason: 'no_cost_row' };
    if (l.cost_status === 'costed' && ex !== null && !ex.partial && ex.quantityKnown) return { covered: true, reason: null };
    const ids = parseIds(l.recipe_ids_json);
    if (l.cost_status === 'no_recipe' || ids === null || ids.item === null) return { covered: false, reason: 'item_no_recipe' };
    if (ids.options.some((o) => !isStr(o.recipe_version_id))) return { covered: false, reason: 'option_no_recipe' };
    if (versions !== undefined && versionsNotInConfig(l, versions).length > 0) return { covered: false, reason: 'recipe_not_in_config' };
    return { covered: false, reason: 'partial_cost' };
  } catch {
    return { covered: false, reason: 'partial_cost' };
  }
}

// ------------------------------------------------------------------------------------------------ the call

function itemOf(items: Map<string, UsageItem>, id: string): UsageItem {
  let it = items.get(id);
  if (it === undefined) {
    it = { sold: ZERO, comp: ZERO, void_waste: ZERO, staff_meal: ZERO, sold_after_count: ZERO, used_after_count: ZERO, used_after_open: false, status: 'costed' };
    items.set(id, it);
  }
  return it;
}

interface Voids {
  wastage: number;
  staff_meal: number;
  other: number;
}

/** C13: dispositions per `order_item_id` from the `ItemVoided` payloads; `moved` and `null` add nothing. */
export function voidsByLine(events: readonly DayOrderEvent[]): Map<string, Voids> {
  const out = new Map<string, Voids>();
  for (const e of events) {
    try {
      if (e.event_type !== 'ItemVoided') continue;
      const p = JSON.parse(e.payload) as { order_item_id?: unknown; units?: unknown; disposition?: unknown };
      if (!isStr(p.order_item_id) || !isPosInt(p.units)) continue;
      const d = p.disposition;
      if (d !== 'wastage' && d !== 'staff_meal' && d !== 'other') continue;
      const v = out.get(p.order_item_id) ?? { wastage: 0, staff_meal: 0, other: 0 };
      v[d] += p.units;
      out.set(p.order_item_id, v);
    } catch {
      // a malformed payload adds nothing
    }
  }
  return out;
}

/**
 * §6.4 `theoreticalUsage`: exactly 3 statements (reads 1 – 3); the rest in memory. An unknown `business_day_id` reads
 * as a day with no lines (the caller has checked the day). Reads may throw (a DB error is the caller's); the in-memory
 * step never does.
 */
export function theoreticalUsage(db: Database.Database, q: { business_day_id: string; count_seq_by_item: Map<string, number>; uncalculated?: UncalculatedQuery }): TheoreticalUsage {
  const lines = readDayLines(db, q.business_day_id);
  const orderIds = [...new Set(lines.map((l) => l.order_id))];
  const invoiceLines = readDayInvoiceLines(db, orderIds);
  const events = readDayOrderEvents(db, orderIds, ['ItemVoided']);
  const config = currentConfigEntry()?.config ?? null;
  let inputs: CostInputs;
  try {
    inputs = costInputsFor(config);
  } catch {
    inputs = { items: new Map(), units: new Map(), prices: new Map(), yields: new Map(), versions: new Map(), publishedByOwner: new Map(), dropped: 0 };
  }
  return usageOf(inputs, lines, invoiceLines, events, q.count_seq_by_item, q.uncalculated, chargeItemOf(config));
}

const GAP_REASON: Record<UncoveredReason, UncalculatedDish['reason']> = {
  no_cost_row: 'recipe_incomplete',
  item_no_recipe: 'no_recipe',
  option_no_recipe: 'option_no_recipe',
  recipe_not_in_config: 'old_recipe',
  partial_cost: 'recipe_incomplete',
};

/** E3-11: the day's dishes whose usage is not fully known, grouped by item, sale unit and reason, by name. */
function dishGaps(q: UncalculatedQuery | undefined): { add(l: DayLine, used: number, units: number, reason: UncoveredReason | null): void; list(): UncalculatedDish[] } {
  const by = new Map<string, UncalculatedDish>();
  return {
    add(l, used, units, reason) {
      if (q === undefined || used <= 0 || units <= 0 || (l.item_id !== null && l.item_id === q.charge_item_id)) return;
      const why = GAP_REASON[reason ?? 'partial_cost'];
      const unit: SaleUnit = l.sale_unit === 'g' || l.sale_unit === 'ml' ? l.sale_unit : 'piece';
      const key = JSON.stringify([l.item_id, unit, why]);
      let d = by.get(key);
      if (d === undefined) by.set(key, (d = { id: l.item_id, name: l.name, unit, qty: 0, after_count_qty: 0, reason: why }));
      // the whole line's quantity, as it was costed (C16), else as it stands
      const whole = isPosInt(l.cost_quantity) ? l.cost_quantity : l.quantity;
      if (!isPosInt(whole)) {
        d.qty = null;
        return;
      }
      const qty = Number(divRound(BigInt(whole) * BigInt(used), BigInt(units)));
      if (d.qty !== null) d.qty += qty;
      if (l.added_seq > q.after_seq) d.after_count_qty += qty;
    },
    list: () => [...by.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  };
}

/** The delivery charge's item in `config` (12 CH-1); null = none. */
export const chargeItemOf = (config: BranchConfig | null): string | null => config?.delivery?.charge_item?.item_id ?? null;

/**
 * The in-memory step of §6.4 (steps 1 – 5). Never throws. `chargeItemId` (C17, owner D-8): the delivery charge's lines
 * count in `revenue_minor`, never in `coverage_bp`.
 */
export function usageOf(inputs: CostInputs, rows: readonly DayLine[], invoiceLines: readonly DayInvoiceLine[], events: readonly DayOrderEvent[], countSeqByItem: ReadonlyMap<string, number>, dishes?: UncalculatedQuery, chargeItemId: string | null = null): TheoreticalUsage {
  try {
    const items = new Map<string, UsageItem>();
    const lines = rows.filter((l) => !isFixLine(l)); // step 1 (C14)
    const revenue = lineRevenue(invoiceLines, new Set(lines.map((l) => l.order_item_id))); // step 2 (C18)
    const voids = voidsByLine(events);
    const memo = new Map<string, LineExplosion>();
    const gaps = dishGaps(dishes);
    /** per non-deal line: its C17 coverage (lineCoverage) */
    const coverage = new Map<string, LineCoverage>();
    for (const l of lines) {
      if (l.line_kind === 'deal') continue; // deal headers explode nothing; covered by their parts below
      try {
        const remake = l.return_of !== null; // fix lines are gone: a return line here is a remake
        const s = usageShares({ units: l.units, removed_units: l.removed_units, voided_units: l.voided_units, comped_units: l.comped_units, is_remake: remake, voids: voids.get(l.order_item_id) ?? { wastage: 0, staff_meal: 0, other: 0 } });
        const used = s.sold + s.comp + s.void_waste + s.staff_meal;
        if (l.cost_status === null || l.cost_status === 'no_recipe') {
          coverage.set(l.order_item_id, lineCoverage(l, null)); // no cost row / no recipe: contributes nothing (§6.4)
          gaps.add(l, used, s.units, coverage.get(l.order_item_id)!.reason);
          continue;
        }
        const ex = explodeLine(inputs, l, remake, memo);
        coverage.set(l.order_item_id, lineCoverage(l, ex, undefined, inputs.versions));
        // C17: an item is partial when an EXPLODED line touching it was partial (or it is named, P-5); a line partial
        // only in money (e.g. a missing price) keeps its exact usage and leaves its items' status alone
        const exPartial = ex.partial || !ex.quantityKnown;
        if (exPartial) gaps.add(l, used, s.units, coverage.get(l.order_item_id)!.reason); // E3-11: partial only in money is not listed
        const afterCount = (id: string): boolean => used > 0 && l.added_seq > (countSeqByItem.get(id) ?? Number.POSITIVE_INFINITY);
        for (const id of ex.partial_items) {
          itemOf(items, id).status = 'partial'; // P-5
          if (afterCount(id)) itemOf(items, id).used_after_open = true;
        }
        if (!ex.quantityKnown) {
          for (const id of ex.usage.keys()) {
            itemOf(items, id).status = 'partial'; // C16: adds nothing, its items partial
            if (afterCount(id)) itemOf(items, id).used_after_open = true;
          }
          continue;
        }
        if (s.units === 0) continue;
        for (const [id, u] of ex.usage) {
          const it = itemOf(items, id);
          if (exPartial) it.status = 'partial';
          it.sold = add(it.sold, scale(u, s.sold, s.units));
          it.comp = add(it.comp, scale(u, s.comp, s.units));
          it.void_waste = add(it.void_waste, scale(u, s.void_waste, s.units));
          it.staff_meal = add(it.staff_meal, scale(u, s.staff_meal, s.units));
          if (l.added_seq > (countSeqByItem.get(id) ?? Number.POSITIVE_INFINITY)) it.sold_after_count = add(it.sold_after_count, scale(u, s.sold + s.comp, s.units)); // step 4
          if (afterCount(id)) it.used_after_count = add(it.used_after_count, scale(u, used, s.units)); // E3-8
        }
      } catch {
        coverage.set(l.order_item_id, { covered: false, reason: 'partial_cost' }); // a line that cannot be read adds nothing, uncovered
      }
    }
    // step 5: coverage by revenue (C17); a deal is covered when every one of its parts is (parts grouped once, linear)
    const partsOf = new Map<string, LineCoverage[]>();
    for (const l of lines) {
      if (l.line_kind !== 'deal_part' || l.parent_order_item_id === null) continue;
      const k = `${l.order_id}\u0000${l.parent_order_item_id}`;
      const c = coverage.get(l.order_item_id) ?? { covered: false, reason: 'no_cost_row' as const };
      const list = partsOf.get(k);
      if (list === undefined) partsOf.set(k, [c]);
      else list.push(c);
    }
    let total = 0n;
    let food = 0n; // C17 (owner D-8): the revenue the coverage is of, without the delivery charge
    let covered = 0n;
    for (const l of lines) {
      const r = revenue.get(l.order_item_id) ?? 0n;
      total += r;
      if (r === 0n || (chargeItemId !== null && l.item_id === chargeItemId)) continue;
      food += r;
      const c = l.line_kind === 'deal' ? lineCoverage(l, null, partsOf.get(`${l.order_id}\u0000${l.order_item_id}`) ?? []) : coverage.get(l.order_item_id);
      if (c?.covered === true) covered += r;
    }
    return { items, coverage_bp: coverageBp(covered, food), revenue_minor: total.toString(), uncalculated: gaps.list() };
  } catch {
    return { items: new Map(), coverage_bp: 10_000, revenue_minor: '0', uncalculated: [] }; // unreachable by construction: the empty answer
  }
}
