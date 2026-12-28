// 15 v0.3 §5, §6: the orders as they stand, for the commands and the queries.
import { orderTotal, type Unit } from '@pos/domain';
import type { BranchConfig, PosEvent, PurchaseOrderSentPayload, PurchaseOrderWire } from '@pos/events';
import type Database from 'better-sqlite3';
import type { SessionDirectory } from '../auth/staff-directory.js';

/** 15 v0.3 O-14: the last number given + 1; orders "made afterwards" (8B) take theirs from the same row. 1 statement. */
export const nextOrderNo = (db: Database.Database): number =>
  ((db.prepare('SELECT last_no FROM purchase_number WHERE one = 1').pluck().get() as number | undefined) ?? 0) + 1;

export interface OrderRow {
  order_id: string;
  order_no: number;
  supplier_id: string;
  due_date: string;
  first_due_date: string;
  version: number;
  waits: number;
  sent_by: PurchaseOrderWire['sent_by'];
  sent_at: number;
  actor_id: string | null;
  first_sent_at: number | null;
  first_sent_seq: number | null;
  last_seq: number;
}
export interface OrderLineRow {
  order_id: string;
  order_line_id: string;
  stock_item_id: string;
  name: string;
  stock_unit: Unit;
  proposed_qty: number | null;
  qty: number;
  rate_minor: number | null;
  rate_per: string | null;
  closed_reason: PurchaseOrderWire['lines'][number]['closed_reason'];
}
export interface Order extends OrderRow {
  lines: OrderLineRow[];
}

/** 2 statements. `where` binds `params`. */
export function readOrders(db: Database.Database, where: string, params: Record<string, unknown>): Order[] {
  const orders = db.prepare(`SELECT * FROM purchase_orders o WHERE ${where} ORDER BY o.due_date, o.order_no`).all(params) as OrderRow[];
  const lines = db.prepare('SELECT * FROM purchase_order_lines WHERE order_id IN (SELECT value FROM json_each(?)) ORDER BY order_id, position').all(JSON.stringify(orders.map((o) => o.order_id))) as OrderLineRow[];
  const byOrder = new Map(orders.map((o): [string, Order] => [o.order_id, { ...o, lines: [] }]));
  for (const l of lines) byOrder.get(l.order_id)!.lines.push(l);
  return [...byOrder.values()];
}

/** The versions as they were sent, oldest first. 1 statement. */
export function versionsOf(db: Database.Database, order_id: string): Array<{ seq: number; at: number; actor_id: string | null; payload: PurchaseOrderSentPayload }> {
  const rows = db.prepare(`SELECT seq, recorded_at, actor_id, payload FROM events WHERE stream_type = 'purchase' AND stream_id = ? AND event_type = 'PurchaseOrderSent' ORDER BY seq`).all(order_id) as Array<Pick<PosEvent, 'seq' | 'recorded_at' | 'actor_id'> & { payload: string }>;
  return rows.map((r) => ({ seq: r.seq, at: r.recorded_at, actor_id: r.actor_id, payload: JSON.parse(r.payload) as PurchaseOrderSentPayload }));
}

/** O-11: the last version before this one that the supplier was told of. */
export const replacedAt = (versions: ReturnType<typeof versionsOf>): number | null => versions.slice(0, -1).findLast((v) => !v.payload.waits)?.at ?? null;

/** O-8: the sum of the lines. */
export const totalOf = (lines: ReadonlyArray<{ stock_unit: Unit; qty: number; rate_minor?: number | null | undefined }>) =>
  orderTotal(lines.map((l) => ({ stock_unit: l.stock_unit, qty: BigInt(l.qty), rate_minor: l.rate_minor == null ? null : BigInt(l.rate_minor) })));

export function packOf(config: BranchConfig | null, supplier_id: string, l: Pick<OrderLineRow, 'stock_item_id' | 'stock_unit'>): number | null {
  const o = config?.ordering?.items.find((x) => x.stock_item_id === l.stock_item_id);
  return o === undefined || o.stock_unit !== l.stock_unit ? null : (o.suppliers.find((s) => s.supplier_id === supplier_id)?.pack_qty ?? null);
}

export function orderWire(o: Order, at: { today: string; config: BranchConfig | null; directory: SessionDirectory; suppliers: ReadonlyMap<string, string> }): PurchaseOrderWire {
  const done = o.lines.every((l) => l.closed_reason !== null);
  const total = totalOf(o.lines);
  return {
    order_id: o.order_id, order_no: o.order_no, supplier_id: o.supplier_id, supplier_name: at.suppliers.get(o.supplier_id) ?? null,
    due_date: o.due_date, first_due_date: o.first_due_date, version: o.version,
    state: done ? 'done' : o.waits === 1 ? 'waiting' : 'sent', late: !done && o.due_date < at.today,
    sent_by: o.sent_by, sent_at: o.sent_at, by_name: o.actor_id === null ? null : (at.directory.get(o.actor_id)?.display_name ?? null), first_sent_at: o.first_sent_at,
    total_minor: total.minor === null ? null : Number(total.minor), without_rate: total.without_rate,
    lines: o.lines.map((l) => ({ order_line_id: l.order_line_id, stock_item_id: l.stock_item_id, name: l.name, stock_unit: l.stock_unit, qty: l.qty, proposed_qty: l.proposed_qty, rate_minor: l.rate_minor, closed_reason: l.closed_reason, pack_qty: packOf(at.config, o.supplier_id, l) })),
    last_seq: o.last_seq,
  };
}
