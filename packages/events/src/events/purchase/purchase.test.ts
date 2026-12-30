import { describe, expect, it } from 'vitest';
import { InventoryElementsLenient, SnapshotOrderingSchema } from '../../config.js';
import { PurchaseOrderLinesClosedPayload } from './PurchaseOrderLinesClosed.v1.js';
import { PurchaseOrderSentPayload } from './PurchaseOrderSent.v1.js';

const line = { order_line_id: 'L1', stock_item_id: 'I1', name: 'Chicken', stock_unit: 'g', proposed_qty: 24_000, qty: 12_000, rate_minor: 170_000, rate_per: 'kg' };
const order = { order_id: 'PO1', order_no: 41, version: 1, supplier_id: 'S1', due_date: '2026-12-29', lines: [line], by: 'copy', waits: false };
const ok = (o: unknown): boolean => PurchaseOrderSentPayload.safeParse(o).success;

describe('purchase order events [15 §5, O-9, O-13]', () => {
  it('an order: 1 to 20 lines, one per item, a rate only with its unit', () => {
    expect(ok(order)).toBe(true);
    const noRate = { ...line, rate_minor: undefined, rate_per: undefined };
    expect(ok({ ...order, lines: [noRate] })).toBe(true);
    expect(ok({ ...order, lines: [{ ...noRate, rate_minor: 5 }] })).toBe(false);
    expect(ok({ ...order, lines: [{ ...line, rate_per: 'l' }] })).toBe(false);
    expect(ok({ ...order, lines: [] })).toBe(false);
    expect(ok({ ...order, lines: [line, { ...line, order_line_id: 'L2' }] })).toBe(false);
    expect(ok({ ...order, lines: Array.from({ length: 21 }, (_, i) => ({ ...line, order_line_id: `L${i}`, stock_item_id: `I${i}` })) })).toBe(false);
    expect(ok({ ...order, lines: [{ ...line, qty: 0 }] })).toBe(false);
    expect(ok({ ...order, due_date: '2026-02-31' })).toBe(false);
  });
  it('carries no supplier name and no free text', () => {
    expect(ok({ ...order, supplier_name: 'Karim' })).toBe(false);
    expect(ok({ ...order, note: 'x' })).toBe(false);
  });
  it('a line is closed with one of the six reasons', () => {
    expect(PurchaseOrderLinesClosedPayload.safeParse({ order_id: 'PO1', line_ids: ['L1'], reason: 'had_none' }).success).toBe(true);
    expect(PurchaseOrderLinesClosedPayload.safeParse({ order_id: 'PO1', line_ids: ['L1'], reason: 'late' }).success).toBe(false);
  });
});

describe('the snapshot [15 §4 C-1]', () => {
  it('ordering: an item with and without limits; a field a hub does not know is kept', () => {
    expect(SnapshotOrderingSchema.safeParse({ items: [{ stock_item_id: 'I1', stock_unit: 'g', suppliers: [{ supplier_id: 'S1', pack_qty: 5000, lead_days: 1, later: 1 }] }, { stock_item_id: 'I2', stock_unit: 'g', min_qty: 5000, max_qty: 20_000, safety_bp: 0, suppliers: [] }] }).success).toBe(true);
    expect(SnapshotOrderingSchema.safeParse({ items: [{ stock_item_id: 'I1', stock_unit: 'g', safety_bp: 5001, suppliers: [] }] }).success).toBe(false);
  });
  it('a weekday that is none reads as absent, the item is kept', () => {
    const item = { stock_item_id: 'I1', kind: 'ingredient', name: 'Oil', code: null, stock_unit: 'ml', cost_category: 'food', is_a_item: false };
    expect(InventoryElementsLenient.item.parse({ ...item, count_weekday: 1 }).count_weekday).toBe(1);
    expect(InventoryElementsLenient.item.parse({ ...item, count_weekday: 9 }).count_weekday).toBeUndefined();
  });
});
