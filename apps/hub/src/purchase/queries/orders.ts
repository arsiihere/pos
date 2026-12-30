// 15 v0.3 §6: `purchase-orders` (4 statements) and `purchase-order` (6, one more when an item that came is archived). Reads only; an order is worked out from its lines.
import { DomainError } from '@pos/domain';
import { PURCHASE_ORDERS_MAX, PurchaseOrderQuery, PurchaseOrdersQuery, type PurchaseOrderResponse, type PurchaseOrdersResponse } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { itemNamer } from '../../inventory/item-names.js';
import { supplierList } from '../../suppliers/list.js';
import { deliveriesOf, OPEN_LINE, orderWire, readOrders, replacedAt, versionsOf } from '../reads.js';
import { requirePurchase } from '../rights.js';
import { addDays, orderDayOf } from '../today.js';

const RIGHTS = ['order-stock', 'receive-stock'] as const;
const DONE_DAYS = 30;
const RECEIVE_DAYS = 7;
const hasLine = (where: string): string => `EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.order_id = o.order_id AND ${where})`;
const OPEN = hasLine(OPEN_LINE);
/** O-24: closed before all of it came */
const SHORT = hasLine("(l.closed_reason NOT IN ('came', 'declined') AND (l.qty - l.arrived) * 50 > l.qty)");
const TOLD = 'o.first_sent_seq IS NOT NULL';
const STATES: Record<PurchaseOrdersQuery['state'], string> = {
  open: OPEN,
  done: `NOT ${OPEN}`,
  did_not_come: `${TOLD} AND ((${OPEN} AND o.due_date < @today) OR ${SHORT})`,
  receive: `${TOLD} AND (${OPEN} OR (${SHORT} AND o.due_date >= @recent))`, // O-18
};

const at = (ctx: QueryCtx) => ({
  today: orderDayOf(ctx.state.business_day, ctx.branchConfig, ctx.now).today,
  config: ctx.branchConfig,
  directory: ctx.directory,
  suppliers: new Map(supplierList(ctx.db, ctx.branchConfig).map((s) => [s.supplier_id, s.name])),
});

export function purchaseOrders(ctx: QueryCtx, q: PurchaseOrdersQuery): PurchaseOrdersResponse {
  requirePurchase(ctx, RIGHTS);
  const now = at(ctx);
  const to = q.to ?? null;
  const from = q.from ?? (q.state === 'done' || q.state === 'did_not_come' ? addDays(to ?? now.today, -DONE_DAYS) : null);
  const orders = readOrders(
    ctx.db,
    `${STATES[q.state]} AND (@supplier_id IS NULL OR o.supplier_id = @supplier_id) AND (@from IS NULL OR o.due_date >= @from) AND (@to IS NULL OR o.due_date <= @to)`,
    { supplier_id: q.supplier_id ?? null, from, to, today: now.today, recent: addDays(now.today, -RECEIVE_DAYS) },
  );
  if (orders.length > PURCHASE_ORDERS_MAX) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'from', message: `more than ${PURCHASE_ORDERS_MAX} orders: a shorter period` }] });
  return { today: now.today, orders: orders.map((o) => orderWire(o, now)) };
}

export function purchaseOrder(ctx: QueryCtx, order_id: string, shop: string): PurchaseOrderResponse {
  const me = requirePurchase(ctx, RIGHTS);
  const o = readOrders(ctx.db, 'o.order_id = @order_id', { order_id })[0];
  if (o === undefined) throw new DomainError('PURCHASE_ORDER_NOT_FOUND', { order_id });
  const now = at(ctx);
  const versions = versionsOf(ctx.db, order_id);
  // an item that came and was not ordered has no line to take its name from (O-21, QA P8B-37); one whose name nobody has any more: null
  const nameOf = itemNamer(ctx.branchConfig, ctx.db);
  const withName = <T extends { stock_item_id: string }>(l: T) => ({ ...l, name: nameOf(l.stock_item_id) === l.stock_item_id ? null : nameOf(l.stock_item_id) });
  return {
    today: now.today,
    shop,
    order: orderWire(o, now),
    versions: versions.map(({ at: sent, actor_id, payload: p }) => ({
      version: p.version, at: sent, by_name: actor_id === null ? null : (ctx.directory.get(actor_id)?.display_name ?? null), by: p.by, waits: p.waits, due_date: p.due_date,
      lines: p.lines.map(({ order_line_id, stock_item_id, name, stock_unit, qty, proposed_qty, rate_minor }) => ({ order_line_id, stock_item_id, name, stock_unit, qty, proposed_qty, rate_minor: rate_minor ?? null })),
    })),
    replaces_at: replacedAt(versions),
    may_approve: ctx.directory.resolve(me, 'close-shift-for-others').grant === 'allowed',
    deliveries: deliveriesOf(ctx.db, order_id).map(({ actor_id, ...d }) => ({ ...d, lines: d.lines.map(withName), refused: d.refused.map(withName), by_name: actor_id === null ? null : (ctx.directory.get(actor_id)?.display_name ?? null) })),
  };
}

export function registerPurchaseOrderQueries(app: FastifyInstance, shop: () => string): void {
  const queries = queryRegistry(app);
  const device = { sessionKind: 'device', session: 'required' } as const;
  queries.register(defineQuery({ resource: 'purchase-orders', ...device, querySchema: PurchaseOrdersQuery, handle: (ctx, q) => ({ data: purchaseOrders(ctx, q) }) }));
  queries.register(defineQuery({ resource: 'purchase-order', ...device, querySchema: PurchaseOrderQuery, handle: (ctx, q) => ({ data: purchaseOrder(ctx, q.order_id, shop()) }) }));
}
