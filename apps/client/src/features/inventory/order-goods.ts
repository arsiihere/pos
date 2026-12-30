import { arrivedEnough, fillOrders, orderDifference, takesGoods, type OrderDifference, type Unit } from '@pos/domain';
import type { PurchaseOrderWire } from '@pos/events';
import { addDays } from '../purchase/model';
import { amountOf, goodOf, inUnit, isOut, type BillItem } from './bill';
import type { ForOrders, Line, PickedOrder, ReceiveForm } from './draft';
import { CHUNK, EMPTY_LINE, isBlank, type FormItem } from './forms';

// 15 v0.3 §3.4 (O-18 – O-26): Receive with the orders the goods are for. Pure; whole stock units.

/** one rate is for this much of the stock unit */
const per = (unit: string): number => (unit === 'piece' ? 1 : 1_000);

export const pickedOf = (o: PurchaseOrderWire): PickedOrder => ({
  order_id: o.order_id,
  order_no: o.order_no,
  due_date: o.due_date,
  seen_seq: o.last_seq,
  lines: o.lines.map(({ order_line_id, stock_item_id, name, stock_unit, qty, arrived, rate_minor, closed_reason }) => ({ order_line_id, stock_item_id, name, stock_unit, qty, arrived, rate_minor, closed_reason })),
});

/** what the picked orders say of one item */
export interface ItemOrdered {
  stock_item_id: string;
  name: string;
  stock_unit: Unit;
  ordered: number;
  /** came before this delivery */
  before: number;
  rest: number;
  /** something of it is still to come: a line that lacks at most 2 % has arrived (O-24, QA P8B-39) */
  waits: boolean;
  rate_minor: number | null;
}
export function orderedItems(orders: readonly PickedOrder[]): ItemOrdered[] {
  const out = new Map<string, ItemOrdered>();
  for (const o of [...orders].sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : a.order_no - b.order_no)))
    for (const l of o.lines) {
      if (!takesGoods(l.closed_reason)) continue;
      const was = out.get(l.stock_item_id);
      const rest = Math.max(0, l.qty - l.arrived);
      const waits = !arrivedEnough(l.qty, l.arrived);
      if (was === undefined) out.set(l.stock_item_id, { stock_item_id: l.stock_item_id, name: l.name, stock_unit: l.stock_unit, ordered: l.qty, before: l.arrived, rest, waits, rate_minor: l.rate_minor });
      // what is missing of a line that has arrived is not asked for with another one's rest
      else out.set(l.stock_item_id, { ...was, ordered: was.ordered + l.qty, before: was.before + l.arrived, rest: was.waits === waits ? was.rest + rest : waits ? rest : was.rest, waits: was.waits || waits, rate_minor: was.rate_minor ?? l.rate_minor });
    }
  return [...out.values()];
}

const known = (o: ItemOrdered, items: readonly FormItem[]): FormItem | undefined => items.find((x) => x.stock_item_id === o.stock_item_id && x.stock_unit === o.stock_unit);
/** O-25: switched off, or counted in another unit now: only the order can close it */
export const offItems = (f: ForOrders, items: readonly FormItem[]): ItemOrdered[] => orderedItems(f.orders ?? []).filter((o) => o.waits && known(o, items) === undefined);

/**
 * O-18: the orders are picked. `rows`: 'write' = each item stands with an empty quantity (O-18a, unless the branch says
 * otherwise), 'filled' = its rest stands in it, 'none' = what is typed stays alone (O-23 "Yes, order 41")
 */
export function withOrders(f: ReceiveForm, orders: PickedOrder[], items: readonly FormItem[], unitFor: (id: string) => string, rows: 'write' | 'filled' | 'none' = 'write'): ReceiveForm {
  // what is written already hides nothing any more
  const typed = f.lines.filter((l) => !isBlank(l)).map((l) => (l.qty.trim() === '' ? l : { ...l, seen: true as const }));
  const had = new Set(orderedItems(f.orders ?? []).filter((o) => o.waits).map((o) => o.stock_item_id));
  const next: ReceiveForm = { ...f, orders, separate: undefined, only_typed: rows === 'none' ? true : undefined, lines: typed };
  const lines = rows === 'none' ? typed : withRoom(next, items, unitFor, rows === 'filled', (o) => !had.has(o.stock_item_id)).lines;
  return { ...next, lines: lines.length < CHUNK && lines.every((l) => !isBlank(l)) ? [...lines, EMPTY_LINE] : lines };
}

/** rows that go into the delivery: at most CHUNK; one that "did not come" takes no place */
const taken = (lines: readonly Line[]): number => lines.filter((l) => !isBlank(l) && l.absent !== true).length;
/** O-18a: ordered items without a row: nothing is said of them, and nothing may be told (their goods may lie at the door) */
export const outside = (f: ReceiveForm, items: readonly FormItem[]): ItemOrdered[] =>
  f.only_typed === true ? [] : orderedItems(f.orders ?? []).filter((o) => o.waits && known(o, items) !== undefined && !f.lines.some((l) => l.stock_item_id === o.stock_item_id));

/** O-18a: a place that got free goes to the next ordered item; one too many ("it came after all") takes the last empty row's */
export function withRoom(f: ReceiveForm, items: readonly FormItem[], unitFor: (id: string) => string, filled: boolean, wanted: (o: ItemOrdered) => boolean = () => true): ReceiveForm {
  const lines = [...f.lines];
  const of = new Set(orderedItems(f.orders ?? []).map((o) => o.stock_item_id));
  while (taken(lines) > CHUNK) {
    const at = lines.findLastIndex((l) => of.has(l.stock_item_id) && l.absent !== true && l.qty.trim() === '');
    if (at < 0) break;
    lines.splice(at, 1);
  }
  const add = outside({ ...f, lines }, items).filter(wanted).slice(0, Math.max(0, CHUNK - taken(lines))).map((o): Line => {
    const item = known(o, items)!;
    const at = { ...EMPTY_LINE, stock_item_id: o.stock_item_id, ...inUnit(o.rest, item, unitFor(o.stock_item_id)) };
    return filled ? { ...at, seen: true as const } : { ...at, qty: '', unit: unitFor(o.stock_item_id) || item.stock_unit };
  });
  if (add.length === 0) return lines.length === f.lines.length ? f : { ...f, lines };
  const written = lines.filter((l) => !isBlank(l));
  const all = [...written, ...add];
  return { ...f, lines: written.length < lines.length && taken(all) < CHUNK ? [...all, EMPTY_LINE] : all };
}

/** the form without its orders: a row nobody wrote in goes, what was written stays (`filled`: also a row still as it was filled) */
export function withoutOrders(f: ReceiveForm, items: readonly FormItem[], filled: boolean): ReceiveForm {
  const was = orderedItems(f.orders ?? []);
  const untouched = (l: Line): boolean => {
    const o = was.find((x) => x.stock_item_id === l.stock_item_id);
    if (o === undefined) return false;
    const item = known(o, items);
    return l.qty.trim() === '' || l.absent === true || (filled && item !== undefined && l.bad === undefined && l.qty === inUnit(o.rest, item, l.unit).qty);
  };
  const lines = f.lines.filter((l) => !isBlank(l) && !untouched(l));
  return { ...f, orders: undefined, separate: undefined, only_typed: undefined, picked_here: undefined, rest: undefined, billing: undefined, lines: lines.length < CHUNK ? [...lines, EMPTY_LINE] : lines };
}

/**
 * O-25 (QA P8B-46): the form was open when an ordered item was switched off: its row has no box any more, so it goes, and
 * the other goods are received as usual. `lost` = what stood written in one: the form says it by name.
 */
export function withoutOff(f: ReceiveForm, items: readonly FormItem[]): { form: ReceiveForm; lost: Array<{ name: string; line: Line }> } {
  const off = orderedItems(f.orders ?? []).filter((o) => known(o, items) === undefined);
  const gone = f.lines.filter((l) => off.some((o) => o.stock_item_id === l.stock_item_id));
  if (items.length === 0 || gone.length === 0) return { form: f, lost: [] };
  const lines = f.lines.filter((l) => !gone.includes(l));
  const lost = gone.filter((l) => l.absent !== true && l.qty.trim() !== '');
  return { form: { ...f, lines: lines.every((l) => !isBlank(l)) && lines.length < CHUNK ? [...lines, EMPTY_LINE] : lines }, lost: lost.map((line) => ({ line, name: off.find((o) => o.stock_item_id === line.stock_item_id)!.name })) };
}

/** O-18: the order's rate stands where last time's would, grey */
export function atOrderRates<T extends BillItem>(items: readonly T[], orders: readonly PickedOrder[] | undefined): T[] {
  const rates = new Map(orderedItems(orders ?? []).flatMap((o) => (o.rate_minor === null || o.rate_minor === 0 ? [] : [[o.stock_item_id, o] as const])));
  return items.map((x) => {
    const o = rates.get(x.stock_item_id);
    if (o === undefined || o.stock_unit !== x.stock_unit) return x;
    return { ...x, of_order: true, last_delivery: { business_date: '', price_total_minor: String(o.rate_minor), qty_stock_units: per(o.stock_unit), display_per: { unit: o.stock_unit === 'g' ? 'kg' : o.stock_unit === 'ml' ? 'l' : 'piece', minor: String(o.rate_minor) } as NonNullable<BillItem['last_delivery']>['display_per'] } };
  });
}

/** a fraction of a unit in whole stock units, rounded as the hub does */
function stock(q: { qty_num: number; qty_den: number } | null, item: BillItem, unit: string): number | null {
  const u = item.units.find((x) => x.unit_name === unit);
  if (q === null || u === undefined) return null;
  const [num, den] = [BigInt(q.qty_num) * BigInt(u.num), BigInt(q.qty_den) * BigInt(u.den)];
  return Number((2n * num + den) / (2n * den));
}
/** good stock units of a row; 0 = nothing of it, null = no number yet */
export const goodStock = (l: Line, item: BillItem | undefined): number | null => (isOut(l) ? 0 : item === undefined ? null : stock(goodOf(l), item, l.unit));
/** what an amount is for (O-27) */
export const chargedStock = (l: Line, item: BillItem): number | null => (l.bad?.charged === true ? stock(goodOf({ ...l, bad: undefined }), item, l.unit) : goodStock(l, item));

export interface Left {
  stock_item_id: string;
  name: string;
  stock_unit: Unit;
  /** of how much */
  of: number;
  qty: number;
}
/** O-18a: an item of the picked orders with nothing said yet: the row to write in */
export const unwritten = (f: ReceiveForm): number => {
  const of = new Set(orderedItems(f.orders ?? []).map((o) => o.stock_item_id));
  return f.lines.findIndex((l) => of.has(l.stock_item_id) && l.absent !== true && l.qty.trim() === '');
};
/** O-24: what stays open once this is saved, of the items with a number that was left (O-18a: the others would tell it); null = none has one */
export function leftOf(f: ReceiveForm, items: readonly FormItem[]): { orders: Array<{ order: PickedOrder; line_ids: string[] }>; items: Left[] } | null {
  const orders = f.orders ?? [];
  if (orders.length === 0) return { orders: [], items: [] };
  const goods: Array<{ stock_item_id: string; qty: number }> = [];
  // one that is switched off cannot come in here: only the order closes it (O-25), so no day and no weight is said of it
  const unknown = new Set([...outside(f, items), ...offItems(f, items)].map((o) => o.stock_item_id));
  for (const l of f.lines) {
    if (l.stock_item_id === '') continue;
    if (l.absent !== true && l.seen !== true) unknown.add(l.stock_item_id);
    else if (isOut(l)) continue;
    if (unknown.has(l.stock_item_id)) continue;
    const qty = goodStock(l, items.find((x) => x.stock_item_id === l.stock_item_id));
    if (qty === null) unknown.add(l.stock_item_id);
    else goods.push({ stock_item_id: l.stock_item_id, qty });
  }
  if (orderedItems(orders).every((o) => unknown.has(o.stock_item_id))) return null;
  const got = fillOrders(orders, goods).flat();
  const left = new Map<string, Left>();
  const open = orders.flatMap((order) => {
    const line_ids = order.lines.flatMap((l) => {
      if (unknown.has(l.stock_item_id)) return [];
      const qty = got.reduce((n, x) => (x.order_id === order.order_id && x.order_line_id === l.order_line_id ? n + x.qty : n), 0);
      const arrived = l.arrived + qty;
      // goods open a closed line again (R24); one that nobody touched stays closed
      if (!takesGoods(l.closed_reason) || (l.closed_reason !== null && qty === 0) || arrivedEnough(l.qty, arrived)) return [];
      const was = left.get(l.stock_item_id);
      left.set(l.stock_item_id, { stock_item_id: l.stock_item_id, name: l.name, stock_unit: l.stock_unit, of: (was?.of ?? 0) + l.qty, qty: (was?.qty ?? 0) + l.qty - arrived });
      return [l.order_line_id];
    });
    return line_ids.length === 0 ? [] : [{ order, line_ids }];
  });
  return { orders: open, items: [...left.values()] };
}
/** the day the hub gives a rest when nothing is said */
export const restDay = (o: PickedOrder, today: string): string => (o.due_date > addDays(today, 1) ? o.due_date : addDays(today, 1));

/** O-19: what is different from the order; null = the item was not ordered, or a number is missing */
export function differenceOf(l: Line, item: BillItem, o: ItemOrdered | undefined): OrderDifference | null {
  const came = goodStock(l, item);
  const charged = chargedStock(l, item);
  if (o === undefined || came === null || charged === null) return null;
  const a = amountOf(l, item);
  return orderDifference({ stock_unit: o.stock_unit, ordered: o.rest, rate_minor: o.rate_minor === null || o.rate_minor === 0 ? null : BigInt(o.rate_minor), came, charged, amount_minor: a.k === 'typed' ? a.minor : null });
}
