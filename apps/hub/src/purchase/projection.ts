// 15 v0.3 §5: the projection `purchase`: the orders as they stand. Live and catch-up run the same code.
import type { PosEvent, PurchaseOrderLinesClosedPayload, PurchaseOrderMovedPayload, PurchaseOrderSentPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { Projection, ProjectionRegistry } from '../projections/registry.js';

export const PURCHASE_PROJECTION = 'purchase';
export const PURCHASE_EVENT_TYPES = ['PurchaseOrderSent', 'PurchaseOrderMoved', 'PurchaseOrderLinesClosed'] as const;
export const PURCHASE_TABLES = ['purchase_orders', 'purchase_order_lines', 'purchase_number'] as const;

// O-11: a new version changes the whole order; its number, its first day and when the supplier was first told stay
const PUT_ORDER = `INSERT INTO purchase_orders (order_id, order_no, supplier_id, due_date, first_due_date, version, waits, sent_by, sent_at, actor_id, first_sent_at, first_sent_seq, last_seq)
  VALUES (@order_id, @order_no, @supplier_id, @due_date, @due_date, @version, @waits, @by, @at, @actor_id, @told_at, @told_seq, @seq)
  ON CONFLICT (order_id) DO UPDATE SET supplier_id = excluded.supplier_id, due_date = excluded.due_date, version = excluded.version, waits = excluded.waits,
    sent_by = excluded.sent_by, sent_at = excluded.sent_at, actor_id = excluded.actor_id, last_seq = excluded.last_seq,
    first_sent_at = COALESCE(purchase_orders.first_sent_at, excluded.first_sent_at), first_sent_seq = COALESCE(purchase_orders.first_sent_seq, excluded.first_sent_seq)`;
const PUT_LINE = `INSERT INTO purchase_order_lines (order_id, order_line_id, position, stock_item_id, name, stock_unit, proposed_qty, qty, rate_minor, rate_per)
  VALUES (@order_id, @order_line_id, @position, @stock_item_id, @name, @stock_unit, @proposed_qty, @qty, @rate_minor, @rate_per)`;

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
      tx.prepare('INSERT INTO purchase_number (one, last_no) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET last_no = MAX(last_no, excluded.last_no)').run(p.order_no);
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
