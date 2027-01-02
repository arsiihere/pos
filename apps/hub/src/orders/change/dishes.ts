import { DomainError } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import { HELD_AFTER_SQL, TICKET_PRINTED } from '../exports.js';
import { chargeItemId } from '../charge-line.js';
import type { OrderType } from '../contracts.js';
import { orderMoved } from './moved.js';

// 21 §1: the two words everything here is about. A bill group: the orders one bill collects. A dish: one line as staff sees
// it with its extras, its deal parts and its remakes; nothing of it ever goes alone (R-7, §4 "A dish with its remakes").

export interface GroupOrder {
  order_id: string;
  order_type: OrderType;
  table_key: string;
  bill_key: string | null;
  business_date: string;
  token: number | null;
  car_number: string | null;
  car_type: 'sedan' | 'mini' | 'large' | null;
  customer_name: string | null;
  phone: string | null;
  placed_by: string;
  placed_at: number;
  first_placed_at: number | null;
  pickup_at_ms: number | null;
  pickup_boosted: number;
  held: number;
  held_after: string | null;
  billed_at: number | null;
  /** its bill is open for corrections only: not billed, and still no round of the table's, car's or token's bill of now */
  corrections: number;
  cancelled_at: number | null;
  seating_id: string | null;
  customer_id: string | null;
}

export interface BillGroup {
  order_type: OrderType;
  /** of a table; null for the others */
  seating_id: string | null;
  /** of a token, a car of the day, a delivery; null for a table */
  bill_key: string | null;
  /** the live rounds, paid ones too, oldest first */
  orders: GroupOrder[];
  /** every round that ever stood here, for what was served at the table */
  all_ids: string[];
}

const ORDERS = `SELECT o.order_id, o.order_type, o.table_key, o.bill_key, o.business_date, o.token, o.car_number, o.car_type, o.customer_name, o.phone,
    o.placed_by, o.placed_at, o.first_placed_at, o.pickup_at_ms, o.pickup_boosted, o.held, ${HELD_AFTER_SQL} AS held_after, o.billed_at, o.cancelled_at,
    so.seating_id, co.customer_id,
    EXISTS (SELECT 1 FROM bill_orders bo JOIN bills x ON x.bill_id = bo.bill_id WHERE bo.order_id = o.order_id AND x.reopen_mode = 'corrections' AND x.state <> 'closed') AS corrections
  FROM orders o LEFT JOIN seating_orders so ON so.order_id = o.order_id LEFT JOIN customer_orders co ON co.order_id = o.order_id`;

/** the rounds of the bill that is open now */
export const openRounds = (g: BillGroup): GroupOrder[] => g.orders.filter((o) => o.billed_at === null && o.corrections === 0);

export function groupOfSeating(db: Database.Database, seating_id: string): BillGroup {
  const rows = db.prepare(`${ORDERS} WHERE so.seating_id = ? ORDER BY o.placed_at, o.order_id`).all(seating_id) as GroupOrder[];
  return { order_type: 'dine_in', seating_id, bill_key: null, orders: rows.filter((o) => o.cancelled_at === null), all_ids: rows.map((o) => o.order_id) };
}

export function groupOfKey(db: Database.Database, order_type: OrderType, bill_key: string): BillGroup {
  const rows = db.prepare(`${ORDERS} WHERE o.bill_key = ? ORDER BY o.placed_at, o.order_id`).all(bill_key) as GroupOrder[];
  return { order_type, seating_id: null, bill_key, orders: rows.filter((o) => o.cancelled_at === null), all_ids: rows.map((o) => o.order_id) };
}

/** The bill group of `order_ids`: all of them of one bill, else 400. An order whose dishes all went elsewhere → ORDER_MOVED. */
export function groupOf(db: Database.Database, order_ids: readonly string[], path: string): BillGroup {
  const named = db.prepare(`${ORDERS} WHERE o.order_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(order_ids)) as GroupOrder[];
  const byId = new Map(named.map((o) => [o.order_id, o]));
  for (const order_id of order_ids) if (!byId.has(order_id)) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  const live = named.find((o) => o.cancelled_at === null);
  if (live === undefined) {
    for (const order_id of order_ids) {
      const moved = orderMoved(db, order_id);
      if (moved !== null) throw moved;
    }
    throw new DomainError('ORDER_CHANGE_INVALID', { reason: 'nothing_left' });
  }
  const same = (o: GroupOrder) => (live.order_type === 'dine_in' ? o.seating_id !== null && o.seating_id === live.seating_id : o.bill_key === live.bill_key);
  if (!named.every(same)) throw new DomainError('VALIDATION_FAILED', { issues: [{ path, message: 'orders of one bill only' }] });
  return live.seating_id !== null ? groupOfSeating(db, live.seating_id) : groupOfKey(db, live.order_type, live.bill_key!);
}

export interface ChangeLine {
  order_item_id: string;
  order_id: string;
  parent_order_item_id: string | null;
  line_kind: 'item' | 'option_child' | 'deal' | 'deal_part';
  item_id: string | null;
  deal_id: string | null;
  deal_part_id: string | null;
  option_id: string | null;
  sale_unit: 'piece' | 'g' | 'ml';
  quantity: number | null;
  units: number;
  removed_units: number;
  voided_units: number;
  comped_units: number;
  return_of: string | null;
  part_of: string | null;
  served_from_zone_id: string | null;
  served_at: number | null;
  served_as: OrderType | null;
  is_food: number;
  station_id: string | null;
  tax_profile_id: string | null;
  line_total_minor: number | null;
  option_refs_json: string | null;
  option_prices_json: string | null;
  price_minor: number | null;
  extra_price_minor: number | null;
  allocated_price_minor: number | null;
  pack: number;
  printed: number;
  /** the Pass gave it to a waiter who has not said "Served" yet */
  handed: number;
  added_seq: number | null;
}

const LINES = `SELECT l.order_item_id, l.order_id, l.parent_order_item_id, l.line_kind, l.item_id, l.deal_id, l.deal_part_id, l.option_id, l.sale_unit, l.quantity,
    l.units, l.removed_units, l.voided_units, l.comped_units, l.return_of, l.part_of, l.served_from_zone_id, l.served_at, l.served_as, l.is_food, l.station_id,
    l.tax_profile_id, l.line_total_minor, l.option_refs_json, l.option_prices_json, l.pack, l.added_seq,
    l.price_minor, l.extra_price_minor, l.allocated_price_minor, ${TICKET_PRINTED('l')} AS printed,
    EXISTS (SELECT 1 FROM handover_lines hl WHERE hl.order_item_id = l.order_item_id AND hl.settled_at IS NULL) AS handed
  FROM order_lines l WHERE l.order_id IN (SELECT value FROM json_each(?)) ORDER BY l.added_at, l.rowid`;

export interface Dish {
  order_id: string;
  /** the line staff sees: an item or a deal, the first of a chain of remakes */
  root: ChangeLine;
  /** every line of it, also those with no piece left */
  lines: ChangeLine[];
  /** pieces still on the bill; a dish made again counts once */
  live: number;
}

export const livePieces = (l: Pick<ChangeLine, 'units' | 'removed_units' | 'voided_units'>): number => l.units - l.removed_units - l.voided_units;

/** The dishes of these orders, without the delivery's charge line (R-9: a charge is no dish). 1 statement. */
export function dishesOf(db: Database.Database, order_ids: readonly string[]): { dishes: Dish[]; charge: ChangeLine | null } {
  const charge_item = chargeItemId();
  const rows = db.prepare(LINES).all(JSON.stringify(order_ids)) as ChangeLine[];
  const byId = new Map(rows.map((l) => [l.order_item_id, l]));
  const up = (l: ChangeLine): ChangeLine => {
    const over = byId.get(l.parent_order_item_id ?? l.return_of ?? '');
    return over === undefined ? l : up(over);
  };
  const dishes = new Map<string, Dish>();
  let charge: ChangeLine | null = null;
  for (const l of rows) {
    if (charge_item !== null && l.item_id === charge_item && l.station_id === null) {
      charge = l;
      continue;
    }
    const root = up(l);
    const dish = dishes.get(root.order_item_id) ?? { order_id: root.order_id, root, lines: [], live: 0 };
    dish.lines.push(l);
    dishes.set(root.order_item_id, dish);
  }
  for (const d of dishes.values()) {
    const ends = d.lines.filter((l) => l.parent_order_item_id === null && l.line_kind !== 'deal').map(livePieces);
    const parts = d.lines.filter((l) => l.line_kind === 'deal_part').map(livePieces);
    d.live = d.root.line_kind === 'deal' ? Math.min(livePieces(d.root), Math.max(0, ...parts)) : Math.max(0, ...ends);
  }
  return { dishes: [...dishes.values()], charge };
}

/** R-5: no cook makes it (a cola, a ready item, a dish from the zone's counter): only its "Served" says how far it is. */
const noKitchen = (l: ChangeLine): boolean => l.is_food === 0;
const isPiece = (l: ChangeLine): boolean => l.line_kind !== 'deal' && livePieces(l) > 0;

export class Kitchen {
  constructor(private readonly state: EngineState) {}

  stageOf(l: ChangeLine): string {
    return this.state.lines[l.order_item_id]?.stage ?? (l.served_at === null ? 'added' : 'served');
  }
  /** the guest has it, or the Pass gave it to the waiter (R-4) */
  served(l: ChangeLine): boolean {
    return l.served_at !== null || l.handed === 1 || this.state.lines[l.order_item_id]?.stage === 'served';
  }
  /** R-5, for one line */
  lineStarted(l: ChangeLine): boolean {
    if (this.served(l)) return true;
    if (noKitchen(l)) return false;
    const stage = this.stageOf(l);
    return stage === 'cooking' || stage === 'done' || l.printed === 1;
  }
  /** R-7: one started piece, and all of the dish has started; a dish sent back was served once */
  started(d: Dish): boolean {
    return d.lines.some((l) => l.line_kind !== 'deal' && (l.return_of !== null || (isPiece(l) && this.lineStarted(l))));
  }
  /** what the guest has; a dish sent back is made again, so the guest has it only when the new one is served */
  servedPieces(d: Dish): ChangeLine[] {
    const back = new Set(d.lines.filter((l) => l.return_of !== null && livePieces(l) > 0).map((l) => l.return_of));
    return d.lines.filter((l) => isPiece(l) && this.served(l) && !back.has(l.order_item_id));
  }
  /** R-4: done at the Pass and not marked served, or nothing a cook makes: nobody knows whether the guest has it */
  unsure(d: Dish): boolean {
    return d.lines.some((l) => l.line_kind !== 'option_child' && isPiece(l) && !this.served(l) && (noKitchen(l) || this.stageOf(l) === 'done'));
  }
  /** §4 "Which pieces go": the least far first */
  far(d: Dish): number {
    const rank = (l: ChangeLine): number => {
      if (this.served(l)) return 5;
      const line = this.state.lines[l.order_item_id];
      if (line?.stage === 'done') return 4;
      if (line?.stage === 'cooking') return 3;
      if (l.printed === 1) return 2;
      return line !== undefined && line.fired_at !== null ? 1 : 0;
    };
    return Math.max(0, ...d.lines.filter(isPiece).map(rank));
  }
  fireOf(d: Dish): number {
    return Math.max(0, ...d.lines.map((l) => this.state.lines[l.order_item_id]?.fire_ms ?? 0));
  }
  inEngine(d: Dish): boolean {
    return d.lines.some((l) => this.state.lines[l.order_item_id] !== undefined);
  }
}

/** a dish that goes: whole, or `units` pieces of its one line */
export interface Chosen {
  dish: Dish;
  units: number | null;
}

const notDividable = (order_item_id: string) => new DomainError('ORDER_CHANGE_INVALID', { reason: 'not_dividable', order_item_id });

/**
 * R-1, §4: what goes. 'all' = every dish with a piece left. An entry without `units` is that dish; with `units` so many pieces
 * of its row (order, `part_of`), the least far first, whole lines before a part of one.
 */
export function choose(db: Database.Database, dishes: readonly Dish[], lines: 'all' | ReadonlyArray<{ order_item_id: string; units?: number | undefined }>, kitchen: Kitchen): Chosen[] {
  const open = dishes.filter((d) => d.live > 0);
  if (lines === 'all') return open.map((dish) => ({ dish, units: null }));
  const out = new Map<Dish, Chosen>();
  const invalid = (i: number, message: string) => new DomainError('VALIDATION_FAILED', { issues: [{ path: `lines.${i}`, message }] });
  lines.forEach((entry, i) => {
    const named = dishes.find((d) => d.root.order_item_id === entry.order_item_id);
    const row = named?.root.part_of ?? entry.order_item_id;
    if (entry.units === undefined) {
      if (named === undefined) {
        if (dishes.some((d) => d.lines.some((l) => l.order_item_id === entry.order_item_id))) throw notDividable(entry.order_item_id); // a part of a deal, an extra
        throw elsewhere(db, entry.order_item_id) ?? invalid(i, 'not a dish of this order');
      }
      if (named.live < 1) throw new DomainError('ORDER_CHANGE_INVALID', { reason: 'nothing_left', order_item_id: entry.order_item_id });
      if (out.has(named)) throw invalid(i, 'named twice');
      out.set(named, { dish: named, units: null });
      return;
    }
    const mine = open
      .filter((d) => (named === undefined || d.order_id === named.order_id) && (d === named || (d.root.part_of ?? d.root.order_item_id) === row) && !out.has(d))
      .sort((a, b) => kitchen.far(a) - kitchen.far(b) || kitchen.fireOf(b) - kitchen.fireOf(a) || (b.root.added_seq ?? 0) - (a.root.added_seq ?? 0));
    if (mine.length === 0) throw elsewhere(db, entry.order_item_id) ?? invalid(i, 'not a dish of this order');
    let left = entry.units;
    for (const dish of mine) {
      if (left === 0) break;
      if (dish.live <= left) {
        out.set(dish, { dish, units: null });
        left -= dish.live;
        continue;
      }
      // a part of one line: pieces no kitchen holds, of a plain dish without extras and never sent back
      if (dish.root.line_kind !== 'item' || dish.root.sale_unit !== 'piece' || dish.lines.length > 1 || kitchen.inEngine(dish)) throw notDividable(dish.root.order_item_id);
      out.set(dish, { dish, units: left });
      left = 0;
    }
    if (left > 0) throw new DomainError('ORDER_CHANGE_INVALID', { reason: 'nothing_left', order_item_id: entry.order_item_id });
  });
  return [...out.values()];
}

/** somebody moved this dish meanwhile: where it is now */
function elsewhere(db: Database.Database, order_item_id: string): DomainError | null {
  const order_id = db.prepare('SELECT order_id FROM order_lines WHERE order_item_id = ? AND order_id <> COALESCE(added_order_id, order_id)').pluck().get(order_item_id) as string | undefined;
  return order_id === undefined ? null : orderMoved(db, order_id, { itself: true });
}
