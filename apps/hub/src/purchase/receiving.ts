// 15 v0.3 §3.4: what a delivery's commands ask of the orders: which it is for (O-18, O-21, O-23), the order made of it
// afterwards (O-20), what is left of the picked ones (O-24), and the bad goods (O-26).
import { DomainError, fillOrders, type FillOrder, type OrderFill, type Unit } from '@pos/domain';
import type { EventDraft, GoodsPurchase, GoodsReceivedPayload, GoodsRefused, GoodsReplacement, PurchaseOpenDetails, ReceivePurchase } from '@pos/events';
import type { CommandCtx } from '../commands/registry.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { changed, invalid, notBeforeToday, orderDraft } from './commands/orders.js';
import { lineOpen, nextOrderNo, OPEN_LINE, readOrders, type Order } from './reads.js';
import { addDays, orderDayOf } from './today.js';

export interface GoodsLine {
  stock_item_id: string;
  stock_unit: Unit;
  qty: number;
}
export interface GoodsForOrders {
  purchase: GoodsPurchase | undefined;
  /** per line of the delivery */
  fills: OrderFill[][] | null;
}
type Picked = Array<{ order_id: string; seen_seq: number | null }>;

const byIds = (ctx: CommandCtx, ids: readonly string[]): Order[] => readOrders(ctx.tx.db, 'o.order_id IN (SELECT value FROM json_each(@ids))', { ids: JSON.stringify(ids) });

/** The picked orders as the person saw them, of one supplier. `without` = the delivery that is corrected: it fills anew. 2 statements (+ 1). */
function pickedOrders(ctx: CommandCtx, picked: Picked, supplier_id: string | null, path: string, without?: string): Order[] {
  const found = byIds(ctx, picked.map((p) => p.order_id));
  for (const { order_id, seen_seq } of picked) {
    const o = found.find((x) => x.order_id === order_id);
    if (o === undefined) throw new DomainError('PURCHASE_ORDER_NOT_FOUND', { order_id });
    if (seen_seq !== null && o.last_seq !== seen_seq) throw changed({ order_id, last_seq: o.last_seq }); // O-22
    if (o.supplier_id !== supplier_id) throw invalid(path, 'an order of another supplier');
    if (o.first_sent_seq === null) throw invalid(path, 'an order that waits for approval');
  }
  if (without === undefined) return found;
  const own = ctx.tx.db.prepare('SELECT order_id, order_line_id, SUM(qty) AS qty FROM purchase_fills WHERE receipt_event_id = ? AND undone = 0 GROUP BY order_id, order_line_id').all(without) as Array<{ order_id: string; order_line_id: string | null; qty: number }>;
  return found.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l, arrived: l.arrived - (own.find((f) => f.order_id === o.order_id && f.order_line_id === l.order_line_id)?.qty ?? 0) })) }));
}

/** O-21, O-25: a line whose item is counted in another unit now takes nothing; it can only be closed. */
function filled(orders: readonly Order[], lines: readonly GoodsLine[]): OrderFill[][] {
  const units = new Map(lines.map((l) => [l.stock_item_id, l.stock_unit]));
  const at = orders.map((o): FillOrder => ({ ...o, lines: o.lines.filter((l) => (units.get(l.stock_item_id) ?? l.stock_unit) === l.stock_unit) }));
  return fillOrders(at, lines);
}
const orderIds = (orders: readonly Order[]): GoodsPurchase => ({ orders: [...orders].sort((a, b) => a.order_no - b.order_no).map((o) => o.order_id) });
/** O-20: the order lives on the delivery alone. 1 statement. */
const madeAfterwards = (ctx: CommandCtx): GoodsForOrders => ({ purchase: { after: { order_id: ctx.ids.next(), order_no: nextOrderNo(ctx.tx.db) } }, fills: null });

/** O-23: nobody said which order these goods are for, and one is open. 2 statements. */
function guardNotPicked(ctx: CommandCtx, supplier_id: string, lines: readonly GoodsLine[]): void {
  const open = readOrders(
    ctx.tx.db,
    `o.supplier_id = @supplier_id AND o.first_sent_seq IS NOT NULL AND EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.order_id = o.order_id AND ${OPEN_LINE} AND l.stock_item_id IN (SELECT value FROM json_each(@items)))`,
    { supplier_id, items: JSON.stringify(lines.map((l) => l.stock_item_id)) },
  );
  if (open.length === 0) return;
  throw new DomainError('PURCHASE_ORDER_OPEN', { orders: open.map(({ order_id, order_no, due_date, last_seq }) => ({ order_id, order_no, due_date, last_seq })) } satisfies PurchaseOpenDetails);
}

/** O-18 – O-24: a new delivery. `after` = the events that follow it: the rests' new day, or their end. */
export function ordersOfNew(ctx: CommandCtx, p: { supplier_id?: string | undefined; purchase?: ReceivePurchase | undefined }, lines: readonly GoodsLine[]): GoodsForOrders & { after: EventDraft[] } {
  if (p.purchase === undefined || 'separate' in p.purchase) {
    if (p.purchase === undefined && p.supplier_id !== undefined) guardNotPicked(ctx, p.supplier_id, lines);
    return { ...madeAfterwards(ctx), after: [] };
  }
  const orders = pickedOrders(ctx, p.purchase.orders, p.supplier_id ?? null, 'purchase.orders');
  const fills = filled(orders, lines);
  const rest = p.purchase.rest;
  if (rest !== undefined && 'due_date' in rest) notBeforeToday(ctx, rest.due_date);
  const tomorrow = addDays(orderDayOf(ctx.state.business_day, branchConfig(), ctx.clock.branchNow()).today, 1);
  const got = fills.flat();
  const after = orders.flatMap((o): EventDraft[] => {
    const left = o.lines.filter((l) => {
      const qty = got.reduce((n, f) => (f.order_id === o.order_id && f.order_line_id === l.order_line_id ? n + f.qty : n), 0);
      return lineOpen({ ...l, arrived: l.arrived + qty, closed_reason: qty > 0 ? null : l.closed_reason }); // goods open a closed line again (R24)
    });
    if (left.length === 0) return [];
    if (rest !== undefined && 'close' in rest) return [orderDraft(ctx, 'PurchaseOrderLinesClosed', { order_id: o.order_id, line_ids: left.map((l) => l.order_line_id), reason: rest.close })];
    const due_date = rest?.due_date ?? (o.due_date > tomorrow ? o.due_date : tomorrow);
    return due_date === o.due_date ? [] : [orderDraft(ctx, 'PurchaseOrderMoved', { order_id: o.order_id, due_date })];
  });
  return { purchase: orderIds(orders), fills, after };
}

/** O-29: a correction. The order stays, or the one the form names; another supplier's goods fill none of the old one's. */
export function ordersOfCorrection(ctx: CommandCtx, old: { event_id: string; purchase: GoodsPurchase | undefined }, r: GoodsReplacement, supplier_id: string | null, lines: readonly GoodsLine[]): GoodsForOrders {
  const { purchase } = r;
  if (purchase !== undefined && 'orders' in purchase) {
    const orders = pickedOrders(ctx, purchase.orders, supplier_id, 'replacement.purchase.orders', old.event_id);
    return { purchase: orderIds(orders), fills: filled(orders, lines) };
  }
  const had = old.purchase;
  if (had !== undefined && 'after' in had) return { purchase: had, fills: null };
  if (had === undefined) return purchase === undefined ? { purchase: undefined, fills: null } : madeAfterwards(ctx); // from before 8B: none
  if (purchase !== undefined) return madeAfterwards(ctx);
  const stays = byIds(ctx, had.orders).filter((o) => o.supplier_id === supplier_id);
  if (stays.length === 0) return madeAfterwards(ctx);
  const orders = pickedOrders(ctx, stays.map((o) => ({ order_id: o.order_id, seen_seq: null })), supplier_id, 'replacement.purchase', old.event_id);
  return { purchase: orderIds(orders), fills: filled(orders, lines) };
}

/** O-26: bad goods they charged for stand in the amount of a good line of the same item. */
export function guardRefused(refused: readonly GoodsRefused[], lines: readonly GoodsLine[], path = 'refused'): void {
  refused.forEach((r, i) => {
    if (r.charged && !lines.some((l) => l.stock_item_id === r.stock_item_id && l.stock_unit === r.stock_unit)) throw invalid(`${path}.${i}.charged`, 'no good line of this item');
  });
}
/** The fields of the event. */
export const goodsFields = (g: GoodsForOrders, refused: readonly GoodsRefused[]): Pick<GoodsReceivedPayload, 'purchase' | 'refused'> => ({
  ...(g.purchase === undefined ? {} : { purchase: g.purchase }),
  ...(refused.length === 0 ? {} : { refused: [...refused] }),
});
