// 15 v0.3 §5: the projection `purchase`: the orders as they stand. Live and catch-up run the same code.
import type { DeliverySupplierChangedPayload, GoodsReceivedPayload, InventoryEntryReversedPayload, PosEvent, PurchaseOrderLinesClosedPayload, PurchaseOrderMovedPayload, PurchaseOrderSentPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { Projection, ProjectionRegistry } from '../projections/registry.js';

export const PURCHASE_PROJECTION = 'purchase';
export const PURCHASE_EVENT_TYPES = ['PurchaseOrderSent', 'PurchaseOrderMoved', 'PurchaseOrderLinesClosed', 'GoodsReceived', 'InventoryEntryReversed', 'DeliverySupplierChanged'] as const;
export const PURCHASE_TABLES = ['purchase_orders', 'purchase_order_lines', 'purchase_number', 'purchase_fills'] as const;

// O-11: a new version changes the whole order; its number, its first day and when the supplier was first told stay
const PUT_ORDER = `INSERT INTO purchase_orders (order_id, order_no, supplier_id, due_date, first_due_date, version, waits, sent_by, sent_at, actor_id, first_sent_at, first_sent_seq, last_seq)
  VALUES (@order_id, @order_no, @supplier_id, @due_date, @due_date, @version, @waits, @by, @at, @actor_id, @told_at, @told_seq, @seq)
  ON CONFLICT (order_id) DO UPDATE SET supplier_id = excluded.supplier_id, due_date = excluded.due_date, version = excluded.version, waits = excluded.waits,
    sent_by = excluded.sent_by, sent_at = excluded.sent_at, actor_id = excluded.actor_id, last_seq = excluded.last_seq,
    first_sent_at = COALESCE(purchase_orders.first_sent_at, excluded.first_sent_at), first_sent_seq = COALESCE(purchase_orders.first_sent_seq, excluded.first_sent_seq)`;
const PUT_LINE = `INSERT INTO purchase_order_lines (order_id, order_line_id, position, stock_item_id, name, stock_unit, proposed_qty, qty, rate_minor, rate_per)
  VALUES (@order_id, @order_line_id, @position, @stock_item_id, @name, @stock_unit, @proposed_qty, @qty, @rate_minor, @rate_per)`;

const RAISE_NO = 'INSERT INTO purchase_number (one, last_no) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET last_no = MAX(last_no, excluded.last_no)';

/** The delivery a correction goes back to: the first of its chain that knows the list of suppliers, as its bill does (14 P-10). */
const ROOT = `WITH RECURSIVE chain (event_id, was, known, n) AS (
  SELECT event_id, json_extract(payload, '$.replaces_event_id'), json_type(payload, '$.supplier_id') IS NOT NULL, 0 FROM events WHERE event_id = ?
  UNION ALL
  SELECT e.event_id, json_extract(e.payload, '$.replaces_event_id'), json_type(e.payload, '$.supplier_id') IS NOT NULL, n + 1 FROM chain c JOIN events e ON e.event_id = c.was)
SELECT event_id FROM chain WHERE known ORDER BY n DESC LIMIT 1`;

const PUT_FILL = 'INSERT INTO purchase_fills (receipt_event_id, line_no, order_id, order_line_id, qty, root_event_id) VALUES (?, ?, ?, ?, ?, ?)';
/** O-21, O-29: what stands now is what arrived. */
const COUNT_ARRIVED = `UPDATE purchase_order_lines AS l SET arrived = (SELECT COALESCE(SUM(f.qty), 0) FROM purchase_fills f WHERE f.order_id = l.order_id AND f.order_line_id = l.order_line_id AND f.undone = 0)
 WHERE l.order_id IN (SELECT value FROM json_each(?))`;
const OPEN_AGAIN = 'UPDATE purchase_order_lines SET closed_reason = NULL, closed_seq = NULL WHERE order_id = ? AND order_line_id = ?';

interface Fill {
  order_id: string;
  order_line_id: string | null;
}
function touched(tx: Database.Database, fills: readonly Fill[], seq: number): void {
  const ids = JSON.stringify([...new Set(fills.map((f) => f.order_id))]);
  tx.prepare(COUNT_ARRIVED).run(ids);
  tx.prepare('UPDATE purchase_orders SET last_seq = ? WHERE order_id IN (SELECT value FROM json_each(?))').run(seq, ids);
}
const openAgain = (tx: Database.Database, fills: readonly Fill[]): void => {
  for (const f of fills) if (f.order_line_id !== null) tx.prepare(OPEN_AGAIN).run(f.order_id, f.order_line_id);
};

function apply(tx: Database.Database, e: PosEvent): void {
  switch (e.event_type) {
    case 'PurchaseOrderSent': {
      const p = e.payload as PurchaseOrderSentPayload;
      tx.prepare(PUT_ORDER).run({
        order_id: p.order_id, order_no: p.order_no, supplier_id: p.supplier_id, due_date: p.due_date, version: p.version, waits: p.waits ? 1 : 0,
        by: p.by, at: e.recorded_at, actor_id: e.actor_id, told_at: p.waits ? null : e.recorded_at, told_seq: p.waits ? null : e.seq, seq: e.seq,
      });
      tx.prepare('DELETE FROM purchase_order_lines WHERE order_id = ?').run(p.order_id);
      const put = tx.prepare(PUT_LINE);
      p.lines.forEach((l, i) => put.run({ ...l, order_id: p.order_id, position: i, rate_minor: l.rate_minor ?? null, rate_per: l.rate_per ?? null }));
      tx.prepare(RAISE_NO).run(p.order_no);
      return;
    }
    case 'PurchaseOrderMoved': {
      const p = e.payload as PurchaseOrderMovedPayload;
      tx.prepare('UPDATE purchase_orders SET due_date = ?, last_seq = ? WHERE order_id = ?').run(p.due_date, e.seq, p.order_id);
      return;
    }
    case 'PurchaseOrderLinesClosed': {
      const p = e.payload as PurchaseOrderLinesClosedPayload;
      tx.prepare('UPDATE purchase_order_lines SET closed_reason = ?, closed_seq = ? WHERE order_id = ? AND order_line_id IN (SELECT value FROM json_each(?))').run(p.reason, e.seq, p.order_id, JSON.stringify(p.line_ids));
      tx.prepare('UPDATE purchase_orders SET last_seq = ? WHERE order_id = ?').run(e.seq, p.order_id);
      return;
    }
    case 'GoodsReceived': {
      const p = e.payload as GoodsReceivedPayload;
      if (p.purchase !== undefined && 'after' in p.purchase) tx.prepare(RAISE_NO).run(p.purchase.after.order_no); // O-14, O-20
      const fills = p.lines.flatMap((l) => (l.fills ?? []).map((f) => ({ ...f, line_no: l.line_no })));
      // a correction: its reversal came just before (Dp-2)
      const was = p.replaces_event_id === undefined ? [] : (tx.prepare('SELECT order_id, order_line_id FROM purchase_fills WHERE receipt_event_id = ?').all(p.replaces_event_id) as Fill[]);
      if (fills.length === 0 && was.length === 0) return;
      if (fills.length > 0) {
        const root = (tx.prepare(ROOT).pluck().get(e.event_id) as string | undefined) ?? e.event_id;
        const put = tx.prepare(PUT_FILL);
        for (const f of fills) put.run(e.event_id, f.line_no, f.order_id, f.order_line_id, f.qty, root);
      }
      // a closed line that takes goods is open again (O-21), and so is one whose goods are taken away; one that keeps them stays as it is
      const same = (a: Fill, b: Fill): boolean => a.order_id === b.order_id && a.order_line_id === b.order_line_id;
      openAgain(tx, [...fills.filter((f) => !was.some((w) => same(w, f))), ...was.filter((w) => !fills.some((f) => same(w, f)))]);
      touched(tx, [...fills, ...was], e.seq);
      return;
    }
    case 'InventoryEntryReversed': {
      const p = e.payload as InventoryEntryReversedPayload;
      if (p.reversed_event_type !== 'GoodsReceived') return;
      const fills = tx.prepare('UPDATE purchase_fills SET undone = 1 WHERE receipt_event_id = ? AND undone = 0 RETURNING order_id, order_line_id').all(p.reversed_event_id) as Fill[];
      if (fills.length === 0) return;
      if (p.replaced !== true) openAgain(tx, fills);
      touched(tx, fills, e.seq);
      return;
    }
    case 'DeliverySupplierChanged': {
      const p = e.payload as DeliverySupplierChangedPayload;
      const fills = tx
        .prepare('UPDATE purchase_fills SET undone = 1 WHERE root_event_id = ? AND undone = 0 AND order_id NOT IN (SELECT order_id FROM purchase_orders WHERE supplier_id = ?) RETURNING order_id, order_line_id')
        .all(p.bill_id, p.supplier_id) as Fill[];
      if (fills.length === 0) return;
      openAgain(tx, fills); // O-29: they no longer fill an order of the old one
      touched(tx, fills, e.seq);
      return;
    }
  }
}

export function purchaseProjection(): Projection {
  return {
    name: PURCHASE_PROJECTION,
    eventTypes: [...PURCHASE_EVENT_TYPES],
    apply,
    reset(tx) {
      for (const t of PURCHASE_TABLES) tx.prepare(`DELETE FROM ${t}`).run();
    },
  };
}

export function registerPurchaseProjection(projections: ProjectionRegistry): void {
  projections.register(purchaseProjection());
}
