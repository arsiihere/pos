// 15 v0.3 §3.3: sending an order (and approving it, O-10, and changing it, O-11), its day (O-12) and closing what does not
// come (O-13). No stock, no cost, no debt moves (R1); no open day is needed (O-16).
import { DomainError, type Unit } from '@pos/domain';
import {
  ClosePurchaseOrderLinesPayload,
  MovePurchaseOrderPayload,
  payloadSchema,
  SendPurchaseOrderPayload,
  type EventDraft,
  type PurchaseChangedDetails,
  type PurchaseOrderSentPayload,
  type SendPurchaseOrderResult,
} from '@pos/events';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { narrowStockUnit } from '../../inventory/cost.js';
import { requireInventory } from '../../inventory/items.js';
import { requireSupplier } from '../../suppliers/page.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { lineOpen, nextOrderNo, OPEN_LINE, readOrders, totalOf, versionsOf, type Order } from '../reads.js';
import { orderDayOf } from '../today.js';

const right = { sessionKind: 'device', permission: 'order-stock' } as const;
const APPROVE = 'close-shift-for-others';

export const invalid = (path: string, message: string): DomainError => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });
export const changed = (d: PurchaseChangedDetails): DomainError => new DomainError('PURCHASE_ORDER_CHANGED', d);

export function orderDraft(ctx: CommandCtx, event_type: string, payload: { order_id: string } & Record<string, unknown>): EventDraft {
  return {
    stream_type: 'purchase', stream_id: payload.order_id, event_type, schema_version: 1, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId,
    payload: payloadSchema(event_type, 1).parse(payload),
  } as EventDraft;
}

const orderNow = (ctx: CommandCtx, order_id: string): Order | undefined => readOrders(ctx.tx.db, 'o.order_id = @order_id', { order_id })[0];
/** The order as the person saw it, else 404 / 409. */
function seenOrder(ctx: CommandCtx, order_id: string, seen_seq: number): Order {
  const o = orderNow(ctx, order_id);
  if (o === undefined) throw new DomainError('PURCHASE_ORDER_NOT_FOUND', { order_id });
  if (o.last_seq !== seen_seq) throw changed({ order_id, last_seq: o.last_seq });
  return o;
}
export function notBeforeToday(ctx: CommandCtx, date: string): void {
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw invalid('due_date', 'not a date');
  if (date < orderDayOf(ctx.state.business_day, branchConfig(), ctx.clock.branchNow()).today) throw invalid('due_date', 'before today');
}
const nameOf = (ctx: CommandCtx, id: string | null): string | null => (id === null ? null : (ctx.directory.get(id)?.display_name ?? null));

/** O-9: an open order of one of the items that was sent, approved or moved after `from`, and what came of them since. */
const ORDERS_SINCE = `
SELECT o.order_id, o.order_no, l.stock_item_id, l.name, l.stock_unit, l.qty - l.arrived AS qty, o.waits, o.sent_at AS at, o.actor_id
  FROM purchase_order_lines l JOIN purchase_orders o ON o.order_id = l.order_id
 WHERE ${OPEN_LINE} AND l.stock_item_id IN (SELECT value FROM json_each(@items)) AND o.last_seq > @from AND o.order_id NOT IN (SELECT value FROM json_each(@but))
   AND EXISTS (SELECT 1 FROM events e WHERE e.stream_type = 'purchase' AND e.stream_id = o.order_id AND e.seq > @from AND e.event_type IN ('PurchaseOrderSent', 'PurchaseOrderMoved'))
 ORDER BY o.order_no, l.position`;
const RECEIPTS_SINCE = `
SELECT m.event_id, m.stock_item_id, m.stock_unit, m.qty_stock_units AS qty, r.recorded_at AS at, m.actor_id
  FROM inventory_moves m JOIN inventory_receipts r ON r.event_id = m.event_id
 WHERE m.stock_item_id IN (SELECT value FROM json_each(@items)) AND m.move = 'received' AND m.reversed = 0 AND m.order_seq > @from
 ORDER BY m.seq, m.line_no`;

function guardSince(ctx: CommandCtx, items: readonly string[], from: number, but: readonly string[]): void {
  const at = { items: JSON.stringify(items), from };
  const orders = ctx.tx.db.prepare(ORDERS_SINCE).all({ ...at, but: JSON.stringify(but) }) as Array<{ order_id: string; order_no: number; stock_item_id: string; name: string; stock_unit: Unit; qty: number; waits: number; at: number; actor_id: string | null }>;
  const receipts = ctx.tx.db.prepare(RECEIPTS_SINCE).all(at) as Array<{ event_id: string; stock_item_id: string; stock_unit: Unit; qty: number; at: number; actor_id: string | null }>;
  if (orders.length === 0 && receipts.length === 0) return;
  throw changed({
    orders: orders.map(({ actor_id, waits, ...o }) => ({ ...o, waits: waits === 1, by_name: nameOf(ctx, actor_id) })),
    receipts: receipts.map(({ actor_id, ...r }) => ({ ...r, by_name: nameOf(ctx, actor_id) })),
  });
}

type Line = PurchaseOrderSentPayload['lines'][number];
/** The items as they are now: their names go into the order (O-14). */
function linesNow(p: SendPurchaseOrderPayload): Line[] {
  const { inputs } = requireInventory(branchConfig());
  return p.lines.map((l, i) => {
    const item = inputs.items.get(l.stock_item_id);
    if (item === undefined || (item.kind !== 'ingredient' && item.kind !== 'packet')) throw new DomainError('STOCK_ITEM_NOT_FOUND', { stock_item_id: l.stock_item_id });
    if (narrowStockUnit(item.stock_unit) !== l.stock_unit) throw invalid(`lines.${i}.stock_unit`, 'the unit of the item has changed');
    return { order_line_id: l.order_line_id, stock_item_id: l.stock_item_id, name: item.name, stock_unit: l.stock_unit, proposed_qty: l.proposed_qty, qty: l.qty, ...(l.rate_minor === undefined ? {} : { rate_minor: l.rate_minor, rate_per: l.rate_per }) };
  });
}
const content = (supplier_id: string, due_date: string, lines: ReadonlyArray<{ order_line_id: string; stock_item_id: string; qty: number; rate_minor?: number | null | undefined }>): string =>
  JSON.stringify([supplier_id, due_date, ...lines.map((l) => [l.order_line_id, l.stock_item_id, l.qty, l.rate_minor ?? null])]);
const resultOf = (o: Pick<Order, 'order_id' | 'order_no' | 'version'>, waits: boolean): SendPurchaseOrderResult => ({ order_id: o.order_id, order_no: o.order_no, version: o.version, waits });

export const SendPurchaseOrder = defineCommand({
  commandType: 'SendPurchaseOrder',
  payloadSchema: SendPurchaseOrderPayload,
  ...right,
  handle(ctx, p) {
    const { db } = ctx.tx;
    const now = p.replaces_seen_seq === undefined ? orderNow(ctx, p.order_id) : seenOrder(ctx, p.order_id, p.replaces_seen_seq);
    if (p.replaces_seen_seq === undefined && now !== undefined) {
      // sent already, its answer was lost: the same order gives the same answer
      if (content(now.supplier_id, now.due_date, now.lines) === content(p.supplier_id, p.due_date, p.lines)) return { events: [], result: resultOf(now, now.waits === 1) };
      throw changed({ order_id: now.order_id, last_seq: now.last_seq });
    }
    // O-11: until the first goods came or a line was closed
    if (now !== undefined && now.lines.some((l) => l.closed_reason !== null || l.arrived > 0)) throw changed({ order_id: now.order_id, last_seq: now.last_seq });
    requireSupplier(ctx, p.supplier_id, true);
    const lines = linesNow(p);
    notBeforeToday(ctx, p.due_date);

    const limit = branchConfig()?.engine_settings.order_approval_over_minor;
    const total = totalOf(lines);
    const over = limit !== undefined && (total.without_rate > 0 || (total.minor ?? 0n) > BigInt(limit));
    const resolved = ctx.directory.resolve(ctx.actor.staffId!, APPROVE);
    const waits = over && resolved.grant !== 'allowed';
    if (waits && now !== undefined && now.first_sent_seq !== null) throw new DomainError('PERMISSION_DENIED', { permission: APPROVE, grant: resolved.grant });

    if (p.confirm_changed !== true) {
      const from = now === undefined ? p.as_of_seq : versionsOf(db, p.order_id).at(-1)!.seq;
      guardSince(ctx, lines.map((l) => l.stock_item_id), from, [p.order_id, ...(p.sent_here ?? [])]);
    }
    const order = { order_id: p.order_id, order_no: now?.order_no ?? nextOrderNo(db), version: (now?.version ?? 0) + 1 };
    return { events: [orderDraft(ctx, 'PurchaseOrderSent', { ...order, supplier_id: p.supplier_id, due_date: p.due_date, lines, by: p.by, waits })], result: resultOf(order, waits) };
  },
});

export const MovePurchaseOrder = defineCommand({
  commandType: 'MovePurchaseOrder',
  payloadSchema: MovePurchaseOrderPayload,
  ...right,
  handle(ctx, { order_id, due_date, seen_seq }) {
    const o = seenOrder(ctx, order_id, seen_seq);
    if (!o.lines.some(lineOpen)) throw changed({ order_id, last_seq: o.last_seq });
    notBeforeToday(ctx, due_date);
    return { events: o.due_date === due_date ? [] : [orderDraft(ctx, 'PurchaseOrderMoved', { order_id, due_date })], result: { order_id } };
  },
});

export const ClosePurchaseOrderLines = defineCommand({
  commandType: 'ClosePurchaseOrderLines',
  payloadSchema: ClosePurchaseOrderLinesPayload,
  ...right,
  handle(ctx, { order_id, line_ids, reason, seen_seq }) {
    const o = seenOrder(ctx, order_id, seen_seq);
    const lines = line_ids.map((id) => o.lines.find((l) => l.order_line_id === id));
    if (lines.includes(undefined)) throw invalid('line_ids', 'not a line of this order');
    if (lines.some((l) => !lineOpen(l!))) throw changed({ order_id, last_seq: o.last_seq });
    if (reason === 'declined') {
      // O-10: the answer "no" to an order that waits, all of it, by one who may approve
      if (o.waits !== 1 || line_ids.length !== o.lines.length) throw invalid('reason', 'only a whole order that waits is declined');
      const { grant } = ctx.directory.resolve(ctx.actor.staffId!, APPROVE);
      if (grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: APPROVE, grant });
    }
    return { events: [orderDraft(ctx, 'PurchaseOrderLinesClosed', { order_id, line_ids, reason })], result: { order_id } };
  },
});
