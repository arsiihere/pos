import { registerAuditAction } from '@pos/domain';
import type { PurchaseOrderLinesClosedPayload, PurchaseOrderMovedPayload, PurchaseOrderSentPayload } from '@pos/events';
import { totalOf } from './reads.js';

// 15 v0.3 row A-1: the audit actions of the purchase orders, registered at this module's load (as 14's). Subject: the order.
// Ids, numbers and amounts only: no supplier's or item's name.
registerAuditAction('PurchaseOrderSent', (e) => {
  const p = e.payload as PurchaseOrderSentPayload;
  const { minor, without_rate } = totalOf(p.lines);
  return {
    action: 'purchase_order_sent', subject_type: 'purchase_order', subject_id: p.order_id, ...(minor === null ? {} : { amount_minor: Number(minor) }),
    detail: { order_no: p.order_no, version: p.version, supplier_id: p.supplier_id, due_date: p.due_date, items: p.lines.length, without_rate, by: p.by, waits: p.waits },
  };
});
registerAuditAction('PurchaseOrderMoved', (e) => {
  const p = e.payload as PurchaseOrderMovedPayload;
  return { action: 'purchase_order_moved', subject_type: 'purchase_order', subject_id: p.order_id, detail: { due_date: p.due_date } };
});
registerAuditAction('PurchaseOrderLinesClosed', (e) => {
  const p = e.payload as PurchaseOrderLinesClosedPayload;
  return { action: 'purchase_order_lines_closed', subject_type: 'purchase_order', subject_id: p.order_id, reason: p.reason, detail: { lines: p.line_ids.length } };
});
