// 15 v0.3 §3.2, O-12, §6: `order-needs`: everything the order sum is made of. The sum itself is @pos/domain `orderNeed`,
// run by the screen on each change. Reads only, a fixed number of statements (11) whatever the number of items, orders or days:
//   1 the business days of the last weeks · 2 each item's last count · 3 the moves after them · 4 the sold lines (after
//   the counts, and of the days copied) · 5 their voids · 6 the lines no bill has costed yet · 7 the open order lines ·
//   8 who brought what · 9 who was sent an order for what · 10 the last event · 11 what happened
//   to orders of the days that are kept. (+ 1 for the hub's own suppliers)
import { divRound, DomainError, explodeStockItem, usageShares, type CostInputs, type Fraction, type SaleUnit, type Unit } from '@pos/domain';
import { OrderNeedsQuery, type BranchConfig, type OrderNeedsDish, type OrderNeedsItem, type OrderNeedsOpenLine, type OrderNeedsResponse } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { narrowStockUnit } from '../../inventory/cost.js';
import { requireInventory, resolvableUnits, type InventoryContext, type TrackedItem } from '../../inventory/items.js';
import { BILL_CLOSE_READ } from '../../inventory/sale-cost/bill-close.js';
import { costLines, type CostedLine, type CostRow } from '../../inventory/sale-cost/cost-lines.js';
import { add, chargeItemOf, explodeLine, isFixLine, readDayOrderEvents, readLinesIn, scale, usageOf, voidsByLine, type DayLine, type LineExplosion } from '../../inventory/usage.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { supplierList } from '../../suppliers/list.js';
import { requirePurchase } from '../rights.js';
import { OPEN_LINE } from '../reads.js';
import { addDays, orderDayOf } from '../today.js';

const ZERO: Fraction = { num: 0n, den: 1n };
const LAST = Number.MAX_SAFE_INTEGER;
const DAY_MS = 86_400_000;
/** O-6: an older count says nothing any more. */
const COUNT_DAYS = 14;
/** O-4: how far back the same weekday is looked for, and how many whole days can be bought for. */
const WEEKS_BACK = 4;
const MAX_WHOLE_DAYS = 7;
const SAFETY_BP = 1_000;
const LEAD_DAYS = 1;

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

// ------------------------------------------------------------------------------------------------ the days

/** 1. The last opened days, newest first (120: 5 weeks, even with several a date). `sold`: a line that was not cancelled. */
const DAYS = `
SELECT o.event_id, o.branch_id, o.seq, o.business_date, o.next_seq,
       EXISTS (SELECT 1 FROM events c WHERE c.stream_type = 'hub' AND c.stream_id = o.stream_id AND c.event_type = 'BusinessDayClosed' AND c.seq > o.seq AND c.seq < o.next_seq) AS closed,
       EXISTS (SELECT 1 FROM order_lines l WHERE l.added_seq > o.seq AND l.added_seq < o.next_seq AND l.units - l.removed_units - l.voided_units > 0) AS sold
  FROM (SELECT event_id, branch_id, stream_id, seq, json_extract(payload, '$.business_date') AS business_date, COALESCE(LEAD(seq) OVER (ORDER BY seq), ${LAST}) AS next_seq
          FROM events WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 120) o
 ORDER BY o.seq DESC`;
export interface OpenedDay {
  event_id: string;
  branch_id: string;
  seq: number;
  business_date: string;
  next_seq: number;
  closed: number;
  sold: number;
}

interface Target {
  date: string;
  rest: boolean;
  copied_from: string | null;
  /** the days to copy: their lines entered after `after_ms` */
  copied: OpenedDay[];
  after_ms: number;
}

/** O-4, O-12: today, whether the open day is stale, and the whole days that can be bought for. */
function calendar(ctx: QueryCtx, days: readonly OpenedDay[]) {
  const { today, open, stale } = orderDayOf(ctx.state.business_day, ctx.branchConfig, ctx.now);
  const taken = new Set(days.map((d) => d.business_date));
  let first = open === null ? today : addDays(today, 1);
  if (open === null) while (taken.has(first)) first = addDays(first, 1);
  return { today, stale_day: stale ? open!.business_date : null, rest: open === null ? null : today, choices: Array.from({ length: MAX_WHOLE_DAYS }, (_, i) => addDays(first, i)) };
}

/** O-4: the same weekday last week, up to 4 weeks back: closed, and something was sold. All days of that date together. */
function target(days: readonly OpenedDay[], date: string, rest: boolean, now: number): Target {
  for (let k = 1; k <= WEEKS_BACK; k += 1) {
    const from = addDays(date, -7 * k);
    const same = days.filter((d) => d.business_date === from && d.closed === 1);
    if (!same.some((d) => d.sold === 1)) continue;
    return { date, rest, copied_from: from, copied: same, after_ms: rest ? now - k * 7 * DAY_MS : Number.NEGATIVE_INFINITY };
  }
  return { date, rest, copied_from: null, copied: [], after_ms: 0 };
}

/** Sorted, overlapping ranges made one. */
function merged(ranges: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ recipes

const NO_VOIDS = { wastage: 0, staff_meal: 0, other: 0 };

/** A line as it would be costed now (O-4: "the recipes published now"); a remake is never copied. */
const asCostRow = (l: DayLine): CostRow => ({
  ...l, business_day_id: 'now', recost: 0, orig_quantity: null, orig_linked_json: null,
});
const withCost = (l: DayLine, c: CostedLine | undefined): DayLine =>
  c === undefined ? l : { ...l, cost_quantity: c.quantity, recipe_ids_json: JSON.stringify(c.recipe_version_ids), line_cost_minor: 0, cost_status: c.cost_status };
const byLine = (r: ReturnType<typeof costLines>): Map<string, CostedLine> => new Map(r.new_lines.flatMap((o) => o.lines.map((c) => [c.order_item_id, c])));

/** O-6: the stock items a dish's published recipe reaches, through prepared goods too. */
function usedByDishes(inputs: CostInputs): Set<string> {
  return usedBy(inputs, [...inputs.publishedByOwner].flatMap(([owner, version_id]) => (owner.startsWith('stock_item:') ? [] : [version_id])));
}
function usedBy(inputs: CostInputs, version_ids: Iterable<string | null>, out = new Set<string>()): Set<string> {
  const visit = (version_id: string | null | undefined): void => {
    for (const l of (version_id === undefined || version_id === null ? undefined : inputs.versions.get(version_id))?.lines ?? []) {
      if (out.has(l.stock_item_id)) continue;
      out.add(l.stock_item_id);
      visit(inputs.publishedByOwner.get(`stock_item:${l.stock_item_id}`));
    }
  };
  for (const version_id of version_ids) visit(version_id);
  return out;
}

const exact = (u: ReadonlyMap<string, Fraction>): OrderNeedsDish['usage'] => [...u].map(([stock_item_id, f]) => ({ stock_item_id, num: f.num.toString(), den: f.den.toString() }));

/** What one day sold: whole plates, and what they use by the recipes of now. Fractions, so days add up exactly. */
export interface DaySales {
  dishes: Map<string, { item_id: string; name: string; sale_unit: SaleUnit; plates: number; usage: Map<string, Fraction> }>;
  left_out: Map<string, OrderNeedsResponse['left_out'][number]>;
  /** O-6: what the dishes with an incomplete recipe use */
  gaps: Set<string>;
}
function salesOf(inputs: CostInputs, rows: readonly DayLine[], voids: ReturnType<typeof voidsByLine>, charge: string | null, branch_id: string | null, now_ms: number): DaySales {
  const counted = rows.filter((l) => l.line_kind !== 'deal' && l.item_id !== null && l.item_id !== charge && !isFixLine(l) && l.return_of === null);
  const now = byLine(costLines(inputs, counted.map(asCostRow), { branch_id, now_ms }));
  const memo = new Map<string, LineExplosion>();
  const out: DaySales = { dishes: new Map(), left_out: new Map(), gaps: new Set() };
  for (const l of counted) {
    const s = usageShares({ ...l, is_remake: false, voids: voids.get(l.order_item_id) ?? NO_VOIDS });
    const used = s.sold + s.comp + s.staff_meal; // not thrown away, not cancelled
    if (used === 0 || s.units === 0 || l.quantity === null) continue;
    const sale_unit: SaleUnit = l.sale_unit === 'g' || l.sale_unit === 'ml' ? l.sale_unit : 'piece';
    const plates = Number(divRound(BigInt(l.quantity) * BigInt(used), BigInt(s.units)));
    const line = withCost(l, now.get(l.order_item_id));
    const none = line.cost_status === null || line.cost_status === 'no_recipe';
    const ex = none ? null : explodeLine(inputs, line, false, memo);
    if (ex === null || ex.partial || !ex.quantityKnown) {
      const reason = none ? 'no_recipe' : 'recipe_incomplete';
      addLeftOut(out, `${l.item_id} ${sale_unit} ${reason}`, { name: l.name, sale_unit, plates, reason });
      const ids = now.get(l.order_item_id)?.recipe_version_ids;
      if (ids !== undefined && plates > 0) usedBy(inputs, [ids.item, ...ids.options, ...ids.linked].map((v) => (v === null || typeof v === 'string' ? v : v.recipe_version_id)), out.gaps);
      continue;
    }
    addDish(out, `${l.item_id} ${sale_unit}`, { item_id: l.item_id!, name: l.name, sale_unit, plates, usage: new Map([...ex.usage].map(([id, u]) => [id, scale(u, used, s.units)])) });
  }
  return out;
}
function addDish(out: DaySales, key: string, d: DaySales['dishes'] extends Map<string, infer D> ? D : never): void {
  let at = out.dishes.get(key);
  if (at === undefined) out.dishes.set(key, (at = { ...d, plates: 0, usage: new Map() }));
  at.plates += d.plates;
  for (const [id, u] of d.usage) at.usage.set(id, add(at.usage.get(id) ?? ZERO, u));
}
function addLeftOut(out: DaySales, key: string, d: OrderNeedsResponse['left_out'][number]): void {
  const at = out.left_out.get(key);
  if (at === undefined) out.left_out.set(key, { ...d });
  else at.plates += d.plates;
}

/** O-4: the plates of all days bought for. A day copied twice is added twice. */
function plates(sales: readonly DaySales[]): Pick<OrderNeedsResponse, 'dishes' | 'left_out'> {
  const all: DaySales = { dishes: new Map(), left_out: new Map(), gaps: new Set() };
  for (const s of sales) {
    for (const [key, d] of s.dishes) addDish(all, key, d);
    for (const [key, d] of s.left_out) addLeftOut(all, key, d);
  }
  return {
    dishes: [...all.dishes.values()].filter((d) => d.plates > 0).sort((a, b) => b.plates - a.plates || a.name.localeCompare(b.name)).map(({ usage, ...d }) => ({ ...d, usage_plates: d.plates, usage: exact(usage) })),
    left_out: [...all.left_out.values()].filter((d) => d.plates > 0).sort((a, b) => b.plates - a.plates || a.name.localeCompare(b.name)),
  };
}

/** O-4: nothing to copy on any day: every dish with a whole recipe, its plates to be written. */
function menuDishes(ctx: QueryCtx, inputs: CostInputs, charge: string | null): OrderNeedsDish[] {
  const menu = (ctx.branchConfig?.items ?? []).filter((i) => i.item_id !== charge && inputs.publishedByOwner.has(`menu_item:${i.item_id}`));
  const memo = new Map<string, LineExplosion>();
  const line = (item_id: string, name: string): DayLine => ({
    order_item_id: item_id, order_id: item_id, line_kind: 'item', parent_order_item_id: null, item_id, deal_id: null, name, sale_unit: 'piece', units: 1, removed_units: 0, voided_units: 0, comped_units: 0,
    quantity: 1, option_refs_json: null, return_of: null, added_seq: 0, is_remake: 0, parent_deal_quantity: null, orig_item_id: null, orig_sale_unit: null, orig_line_kind: null, orig_option_refs_json: null, orig_parent_deal_quantity: null,
    cost_quantity: 1, recipe_ids_json: JSON.stringify({ item: inputs.publishedByOwner.get(`menu_item:${item_id}`) ?? null, options: [], linked: [] }), line_cost_minor: null, cost_status: 'costed',
  });
  return menu
    .flatMap((i): OrderNeedsDish[] => {
      const ex = explodeLine(inputs, line(i.item_id, i.name), false, memo);
      return ex.partial ? [] : [{ item_id: i.item_id, name: i.name, sale_unit: 'piece', plates: null, usage_plates: 1, usage: exact(ex.usage) }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------------------------------------ what is there

/** 2. By 08's own order; a null count never anchors. */
const LAST_COUNTS = `
SELECT h.stock_item_id, h.business_day_id, h.day_seq, h.seq, h.stock_unit, h.qty_stock_units AS qty
  FROM json_each(?) i
  JOIN inventory_count_history h ON h.event_id = (
    SELECT x.event_id FROM inventory_count_history x
     WHERE x.stock_item_id = i.value AND x.qty_stock_units IS NOT NULL ORDER BY x.day_seq DESC, x.seq DESC LIMIT 1)`;
interface Counted {
  stock_item_id: string;
  business_day_id: string;
  day_seq: number;
  seq: number;
  stock_unit: string;
  qty: number;
}

/** 3. A move's `order_seq` is never below its own day's, so `:from` keeps everything after the oldest count. */
const MOVES = `
SELECT stock_item_id, move, stock_unit, qty_stock_units AS qty, day_seq, order_seq
  FROM inventory_moves
 WHERE stock_item_id IN (SELECT value FROM json_each(:ids)) AND order_seq >= :from AND reversed = 0`;
interface Move {
  stock_item_id: string;
  move: 'received' | 'transfer_in' | 'waste_raw' | 'waste_cooked';
  stock_unit: string;
  qty: number;
  day_seq: number;
  order_seq: number;
}
/** 08 mwa.ts `after`: a later business day, or the same day and placed after the count. */
const isAfter = (m: Move, c: Counted): boolean => m.day_seq > c.day_seq || (m.day_seq === c.day_seq && m.order_seq > c.seq);

export const ceilOf = (f: Fraction): number => Number((f.num + f.den - 1n) / f.den);
const floorOf = (f: Fraction): number => Number(f.num / f.den);

/** 6. The lines after `from` that no bill or day close has costed yet, as a bill closing now would cost them (O-6). */
function costOpenLines(db: Database.Database, inputs: CostInputs, rows: readonly DayLine[], from: number, branch_id: string | null, now_ms: number): DayLine[] {
  const open = [...new Set(rows.filter((l) => l.cost_status === null && l.added_seq > from).map((l) => l.order_id))];
  const costed = byLine(costLines(inputs, db.prepare(BILL_CLOSE_READ).all({ order_ids: JSON.stringify(open), branch_id, recost: 0 }) as CostRow[], { branch_id, now_ms }));
  return rows.map((l) => (l.cost_status === null ? withCost(l, costed.get(l.order_item_id)) : l));
}

// ------------------------------------------------------------------------------------------------ the days that are over

/** What one day's lines used of each item since that item's count; `about`: not all of it is known. */
type DayUsage = Map<string, { used: Fraction; about: boolean }>;
/**
 * §6: what the days before the last opened one sold and used is worked out once and kept, until the config or the calendar
 * date changes, or something happens to one of a day's orders (TOUCHED). The last opened day is worked out at every read.
 */
interface KeptDays {
  inputs: CostInputs;
  today: string;
  /** every event up to here has been looked at */
  seq: number;
  sales: Map<string, DaySales>;
  usage: Map<string, DayUsage>;
}
const KEEP_AT_MOST = 100; // answers of a day each; a branch asks for about 30
export const keptDays = new WeakMap<Database.Database, KeptDays>();

/** The lines whose order had an event since; whatever changes a line, its cost or its voids is on its order's stream. */
const TOUCHED = `
SELECT DISTINCT l.added_seq FROM events e JOIN order_lines l ON l.order_id = e.stream_id
 WHERE e.seq > ? AND e.stream_type = 'order' AND l.added_seq < ?`;

function kept(db: Database.Database, inputs: CostInputs, today: string, at_seq: number, days: readonly OpenedDay[]): KeptDays {
  let k = keptDays.get(db);
  const touched = db.prepare(TOUCHED).pluck().all(k?.seq ?? at_seq, days[0]?.seq ?? 0) as number[];
  if (k === undefined || k.inputs !== inputs || k.today !== today || k.seq > at_seq) k = { inputs, today, seq: at_seq, sales: new Map(), usage: new Map() };
  for (const d of days) {
    if (!touched.some((seq) => seq > d.seq && seq < d.next_seq)) continue;
    for (const m of [k.sales, k.usage]) for (const key of m.keys()) if (key.startsWith(d.event_id)) m.delete(key);
  }
  for (const m of [k.sales, k.usage]) if (m.size > KEEP_AT_MOST) m.clear();
  k.seq = at_seq;
  keptDays.set(db, k);
  return k;
}

// ------------------------------------------------------------------------------------------------ orders, suppliers

/** 7. `came`: the item's latest delivery since the supplier was first told; from 8B on only one without a supplier (O-12). */
const OPEN_LINES = `
SELECT o.order_id, o.order_no, l.order_line_id, o.supplier_id, l.stock_item_id, l.name, l.stock_unit, l.qty - l.arrived AS qty, o.due_date, o.waits, o.sent_at AS at, o.actor_id, o.last_seq,
       (SELECT json_object('event_id', m.event_id, 'qty', m.qty_stock_units, 'at', r.recorded_at, 'supplier_id', b.supplier_id)
          FROM inventory_moves m JOIN inventory_receipts r ON r.event_id = m.event_id LEFT JOIN supplier_bills b ON b.receipt_event_id = m.event_id
         WHERE o.waits = 0 AND m.stock_item_id = l.stock_item_id AND m.move = 'received' AND m.reversed = 0 AND m.order_seq > o.first_sent_seq AND (r.for_order = 0 OR (r.for_order = 1 AND b.supplier_id IS NULL))
         ORDER BY m.seq DESC, m.line_no DESC LIMIT 1) AS came
  FROM purchase_order_lines l JOIN purchase_orders o ON o.order_id = l.order_id
 WHERE ${OPEN_LINE}
 ORDER BY o.due_date, o.order_no, l.position`;

export function openLines(ctx: QueryCtx): OrderNeedsOpenLine[] {
  const rows = ctx.db.prepare(OPEN_LINES).all() as Array<Omit<OrderNeedsOpenLine, 'waits' | 'came' | 'by_name'> & { waits: number; actor_id: string | null; came: string | null }>;
  return rows.map(({ actor_id, waits, came, ...r }) => ({
    ...r, waits: waits === 1, by_name: actor_id === null ? null : (ctx.directory.get(actor_id)?.display_name ?? null), came: came === null ? null : (JSON.parse(came) as OrderNeedsOpenLine['came']),
  }));
}

/** 8. Per item and supplier: the last delivery, one with an amount first. */
const BROUGHT = `
SELECT stock_item_id, supplier_id, stock_unit, price, qty, business_date FROM (
  SELECT m.stock_item_id, b.supplier_id, m.stock_unit, m.price_total_minor AS price, COALESCE(m.charged_qty, m.qty_stock_units) AS qty, m.business_date,
         ROW_NUMBER() OVER (PARTITION BY m.stock_item_id, b.supplier_id ORDER BY m.price_total_minor IS NULL, m.day_seq DESC, m.order_seq DESC, m.line_no DESC) AS n
    FROM supplier_bills b JOIN inventory_moves m ON m.event_id = b.receipt_event_id
   WHERE b.supplier_id IS NOT NULL AND b.gone = 0 AND m.move = 'received' AND m.reversed = 0)
 WHERE n = 1 ORDER BY business_date DESC`;
interface Brought {
  stock_item_id: string;
  supplier_id: string;
  stock_unit: string;
  price: number | null;
  qty: number;
  business_date: string;
}

/** 9. */
const ORDERED = `SELECT DISTINCT l.stock_item_id, o.supplier_id FROM purchase_order_lines l JOIN purchase_orders o ON o.order_id = l.order_id WHERE o.first_sent_seq IS NOT NULL`;

/** O-1, O-8: per kg, litre or piece. */
export const ratePer = (price: number, qty: number, unit: Unit): number => Number(divRound(BigInt(price) * (unit === 'piece' ? 1n : 1_000n), BigInt(qty)));

/** 10. Per item: its newest move that stands. */
const NEWEST = `
SELECT i.value AS stock_item_id, (SELECT m.order_seq FROM inventory_moves m WHERE m.stock_item_id = i.value AND m.reversed = 0 ORDER BY m.order_seq DESC LIMIT 1) AS seq
  FROM json_each(?) i`;

function groupBy<T>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(key(r));
    if (list === undefined) out.set(key(r), [r]);
    else list.push(r);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the answer

function rawItems(inv: InventoryContext): TrackedItem[] {
  return [...inv.inputs.items.values()].flatMap((item): TrackedItem[] => {
    const stock_unit = narrowStockUnit(item.stock_unit);
    return stock_unit !== null && (item.kind === 'ingredient' || item.kind === 'packet') ? [{ item, stock_unit }] : [];
  });
}

/** Everything `order-needs` and the owner's stock (O-44) read of the hub, at one moment. */
export interface Moment {
  db: Database.Database;
  config: BranchConfig | null;
  inv: InventoryContext;
  now: number;
  today: string;
  at_seq: number;
  opened: readonly OpenedDay[];
}
export const readOpened = (db: Database.Database): OpenedDay[] => db.prepare(DAYS).all() as OpenedDay[];

/** O-6. `known` false: no recipe uses the item and the day it was counted on is over, so nothing says what was used of it. */
interface Stands {
  counted: Counted | 'never' | 'old' | 'unit';
  known: boolean;
  there: OrderNeedsItem['there'];
  not_included: OrderNeedsItem['not_included'];
}
/** The days whose sales are asked for; `after_ms`: only what was entered after it. */
interface Copy {
  d: OpenedDay;
  rest: boolean;
  after_ms: number;
}

/**
 * O-6, O-4: what is there of each item, and what the days of `copies` sold. Two steps, because the days that are not kept
 * are the heavy part: `order-needs` reads them all at once, the owner's worker one by one.
 */
export function onHand({ db, config, inv, now, today, at_seq, opened }: Moment, wanted: readonly Copy[]) {
  const { inputs } = inv;
  const branch_id = opened[0]?.branch_id ?? null; // the hub's own, as the bill close uses it
  // the counts that still say something
  const raw = rawItems(inv);
  const cooked = [...inv.sets.cooked.values()];
  const ids = [...raw, ...cooked].map((t) => t.item.stock_item_id);
  const counts = new Map((db.prepare(LAST_COUNTS).all(JSON.stringify(ids)) as Counted[]).map((c) => [c.stock_item_id, c]));
  const dayOf = new Map(opened.map((d) => [d.event_id, d]));
  const usable = (t: TrackedItem): Counted | 'never' | 'old' | 'unit' => {
    const c = counts.get(t.item.stock_item_id);
    if (c === undefined) return 'never';
    const day = dayOf.get(c.business_day_id);
    if (day === undefined || daysBetween(day.business_date, today) > COUNT_DAYS) return 'old';
    return c.stock_unit === t.stock_unit ? c : 'unit';
  };
  const inRecipe = usedByDishes(inputs);
  const latest = opened[0]?.event_id;
  /** a late count of last night takes the whole of the next day */
  const soldFrom = (c: Counted): number => Math.min(c.seq, dayOf.get(c.business_day_id)!.next_seq);

  const known = raw.map((t) => ({ t, c: usable(t) }));
  const anchors = known.flatMap(({ t, c }) => (typeof c === 'string' ? [] : [{ id: t.item.stock_item_id, c }]));
  const floors = new Map(anchors.filter((a) => inRecipe.has(a.id)).map((a) => [a.id, soldFrom(a.c)]));
  const from = Math.min(LAST, ...floors.values());
  const moves = db.prepare(MOVES).all({ ids: JSON.stringify(ids), from: Math.min(LAST, ...anchors.map((a) => a.c.day_seq)) }) as Move[];

  // each day apart: its lines are read only when its answer is not kept
  const charge = chargeItemOf(config);
  const keep = kept(db, inputs, today, at_seq, opened);
  const sinceCount = opened
    .filter((d) => d.next_seq > from)
    .map((d) => {
      const own = new Map([...floors].filter(([, f]) => f < d.next_seq).map(([id, f]) => [id, Math.max(f, d.seq)]));
      const key = `${d.event_id} ${JSON.stringify([...own].map(([id, f]) => (f === d.seq ? id : [id, f])))}`;
      return { d, own, key, done: keep.usage.get(key) };
    });
  const copies = wanted.map((c) => ({ ...c, done: c.rest ? undefined : keep.sales.get(c.d.event_id) }));
  const linesOf = (all: readonly DayLine[], d: OpenedDay) => all.filter((l) => l.added_seq > d.seq && l.added_seq < d.next_seq);

  function read(days: ReadonlySet<OpenedDay>): void {
    const lines = readLinesIn(db, merged([...days].map((d): [number, number] => [d.seq, d.next_seq])));
    const voidEvents = readDayOrderEvents(db, [...new Set(lines.map((l) => l.order_id))], ['ItemVoided']);
    const known_lines = costOpenLines(db, inputs, lines, from, branch_id, now);
    for (const s of sinceCount) {
      if (s.done !== undefined || !days.has(s.d)) continue;
      const first = Math.min(...s.own.values());
      const day: DayUsage = new Map();
      for (const [id, u] of usageOf(inputs, linesOf(known_lines, s.d).filter((l) => l.added_seq > first), [], voidEvents, s.own).items) if (s.own.has(id)) day.set(id, { used: u.used_after_count, about: u.used_after_open || u.status === 'partial' });
      if (s.d.next_seq !== LAST) keep.usage.set(s.key, day);
      s.done = day;
    }
    const voids = voidsByLine(voidEvents);
    for (const c of copies) {
      if (c.done !== undefined || !days.has(c.d)) continue;
      c.done = c.rest ? undefined : keep.sales.get(c.d.event_id);
      if (c.done !== undefined) continue;
      c.done = salesOf(inputs, linesOf(lines, c.d).filter((l) => (l.added_at ?? 0) > c.after_ms), voids, charge, branch_id, now);
      if (!c.rest && c.d.next_seq !== LAST) keep.sales.set(c.d.event_id, c.done);
    }
  }

  function result() {
    const used: DayUsage = new Map();
    for (const { done } of sinceCount) {
      for (const [id, u] of done!) {
        const at = used.get(id);
        used.set(id, at === undefined ? u : { used: add(at.used, u.used), about: at.about || u.about });
      }
    }
    // prepared goods: what one count of them, and what was thrown away of them, is as raw goods
    const cookedParts = cooked.map((t) => {
      const id = t.item.stock_item_id;
      const c = usable(t);
      return { t, c: typeof c === 'string' ? null : c, waste: moves.filter((m) => m.stock_item_id === id && m.move === 'waste_cooked' && m.stock_unit === t.stock_unit), one: explodeStockItem(inputs, id, 1n).usage };
    });
    const movesOf = groupBy(moves, (m) => m.stock_item_id);
    const stands = (t: TrackedItem, c: Stands['counted']): Stands => {
      const id = t.item.stock_item_id;
      const not_included: Stands['not_included'] = [];
      if (typeof c === 'string') return { counted: c, known: false, there: null, not_included };
      const sum = { received: 0, transfer_in: 0, waste_raw: 0, waste_cooked: 0 };
      for (const m of movesOf.get(id) ?? []) if (m.stock_unit === t.stock_unit && isAfter(m, c)) sum[m.move] += m.qty;
      let prepared = ZERO;
      let cookedWaste = ZERO;
      for (const p of cookedParts) {
        const each = p.one.get(id);
        if (each === undefined) continue;
        const with_it = p.c !== null && p.c.business_day_id === c.business_day_id ? p.c : null;
        if (with_it !== null) prepared = add(prepared, scale(each, with_it.qty, 1));
        else if (p.c !== null && p.c.qty > 0) not_included.push({ name: p.t.item.name, stock_unit: p.t.stock_unit, qty: p.c.qty, business_date: dayOf.get(p.c.business_day_id)!.business_date });
        const thrown = p.waste.filter((m) => isAfter(m, with_it ?? c)).reduce((n, m) => n + m.qty, 0);
        if (thrown > 0) cookedWaste = add(cookedWaste, scale(each, thrown, 1));
      }
      const in_recipe = inRecipe.has(id);
      const u = used.get(id);
      const came = sum.received + sum.transfer_in;
      const wasted = sum.waste_raw + ceilOf(cookedWaste);
      const eaten = u === undefined ? 0 : ceilOf(u.used);
      const raw_part = floorOf(prepared);
      return {
        counted: c, known: in_recipe || c.business_day_id === latest, not_included,
        there: { qty: c.qty + came + raw_part - wasted - eaten, came, wasted, used: in_recipe ? eaten : null, prepared: raw_part, about: u !== undefined && u.about },
      };
    };
    return { items: known.map(({ t, c }) => ({ t, stands: stands(t, c) })), counts, dayOf, inRecipe, sales: copies.map((c) => c.done!) };
  }

  return { missing: new Set([...sinceCount, ...copies].filter((x) => x.done === undefined).map((x) => x.d)), read, result };
}

export function orderNeeds(ctx: QueryCtx, q: OrderNeedsQuery): OrderNeedsResponse {
  requirePurchase(ctx, ['order-stock']);
  const inv = requireInventory(ctx.branchConfig);
  const { db, now } = ctx;
  const { inputs } = inv;
  const at_seq = db.prepare('SELECT COALESCE(MAX(seq), 0) FROM events').pluck().get() as number;

  const opened = readOpened(db);
  const cal = calendar(ctx, opened);
  const until = q.until ?? cal.choices[0]!;
  if (!cal.choices.includes(until)) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'until', message: 'not a day that can be bought for' }] });
  const whole = cal.choices.slice(0, cal.choices.indexOf(until) + 1);
  const targets = [...(cal.rest === null ? [] : [target(opened, cal.rest, true, now)]), ...whole.map((d) => target(opened, d, false, now))];

  const hand = onHand({ db, config: ctx.branchConfig, inv, now, today: cal.today, at_seq, opened }, targets.flatMap((t) => t.copied.map((d) => ({ d, rest: t.rest, after_ms: t.after_ms }))));
  hand.read(hand.missing);
  const { items: known, counts, dayOf, inRecipe, sales } = hand.result();

  const ordering = new Map((ctx.branchConfig?.ordering?.items ?? []).map((o) => [o.stock_item_id, o]));
  const newest = new Map((db.prepare(NEWEST).all(JSON.stringify(known.map(({ t }) => t.item.stock_item_id))) as Array<{ stock_item_id: string; seq: number | null }>).map((r) => [r.stock_item_id, r.seq ?? 0]));
  const brought = groupBy(db.prepare(BROUGHT).all() as Brought[], (r) => r.stock_item_id);
  const ordered = groupBy(db.prepare(ORDERED).all() as Array<{ stock_item_id: string; supplier_id: string }>, (r) => r.stock_item_id);

  const gaps = new Set(sales.flatMap((s) => [...s.gaps]));
  const items = known.map(({ t, stands }): OrderNeedsItem => {
    const id = t.item.stock_item_id;
    const unit = t.stock_unit;
    const last = counts.get(id);
    const o = ordering.get(id);
    const fits = o !== undefined && o.stock_unit === unit; // O-3: typed in another unit → ignored
    const rates = new Map((brought.get(id) ?? []).map((b) => [b.supplier_id, b]));
    const rateOf = (supplier_id: string) => {
      const b = rates.get(supplier_id);
      return b === undefined || b.price === null || b.stock_unit !== unit ? null : { rate_minor: ratePer(b.price, b.qty, unit), business_date: b.business_date };
    };
    const listed = (o?.suppliers ?? []).map((s) => ({ supplier_id: s.supplier_id, listed: true, pack_qty: fits ? (s.pack_qty ?? null) : null, lead_days: s.lead_days, last_rate: rateOf(s.supplier_id) }));
    const others = [...new Set([...rates.keys(), ...(ordered.get(id) ?? []).map((r) => r.supplier_id)])].filter((s) => !listed.some((l) => l.supplier_id === s));
    return {
      stock_item_id: id,
      name: t.item.name,
      code: t.item.code,
      stock_unit: unit,
      units: resolvableUnits(inv, t),
      in_recipe: inRecipe.has(id),
      need_about: gaps.has(id),
      there: stands.known ? stands.there : null,
      // O-6: nothing says what was used of an item no recipe knows, once the day it was counted on is over
      why_not: typeof stands.counted === 'string' ? stands.counted : stands.known ? null : 'used_not_known',
      last_count: last === undefined || last.stock_unit !== unit || !dayOf.has(last.business_day_id) ? null : { business_date: dayOf.get(last.business_day_id)!.business_date, qty: last.qty },
      changed_seq: Math.max(newest.get(id) ?? 0, last?.seq ?? 0),
      not_included: stands.not_included,
      limits: fits && o.min_qty !== undefined && o.max_qty !== undefined && o.max_qty > o.min_qty ? { min: o.min_qty, max: o.max_qty } : null,
      safety_bp: (fits ? o.safety_bp : undefined) ?? SAFETY_BP,
      suppliers: [...listed, ...others.map((supplier_id) => ({ supplier_id, listed: false, pack_qty: null, lead_days: LEAD_DAYS, last_rate: rateOf(supplier_id) }))],
    };
  });

  return {
    as_of_seq: at_seq,
    now,
    today: cal.today,
    stale_day: cal.stale_day,
    until,
    choices: cal.choices,
    days: targets.map(({ date, rest, copied_from }) => ({ date, rest, copied_from })),
    ...(targets.every((t) => t.copied_from === null) ? { dishes: menuDishes(ctx, inputs, chargeItemOf(ctx.branchConfig)), left_out: [] } : plates(sales)),
    items: items.sort((a, b) => a.name.localeCompare(b.name) || (a.stock_item_id < b.stock_item_id ? -1 : 1)),
    open_lines: openLines(ctx),
    suppliers: supplierList(db, ctx.branchConfig).map(({ supplier_id, name, active }) => ({ supplier_id, name, active })),
  };
}

export function registerOrderNeedsQuery(app: FastifyInstance): void {
  queryRegistry(app).register(defineQuery({ resource: 'order-needs', sessionKind: 'device', session: 'required', querySchema: OrderNeedsQuery, handle: (ctx, q) => ({ data: orderNeeds(ctx, q) }) }));
}
