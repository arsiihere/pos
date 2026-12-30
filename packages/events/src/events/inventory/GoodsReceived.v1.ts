import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PurchaseLineId, PurchaseOrderId } from '../purchase/parts.js';
import { EnteredQty, InventoryBusinessDate, InventoryId, LineNo, MoveStockUnits, PriceTotalMinor, StockUnit } from './parts.js';

// 08 v1.4 Part D §5.3, S3–S5: stream 'inventory', stream_id "grn:<grn_id>". The only receiving event; mode
// 'quick_receive' is the only v1 value (a later mode is a v2 with an identity upcaster, D46).
// ⚠️ 15 v0.3 I-3 (O-21): which order's line these goods fill; `order_line_id` null = an item that is in none of the picked orders
export const GoodsFill = z.object({ order_id: PurchaseOrderId, order_line_id: PurchaseLineId.nullable(), qty: MoveStockUnits }).strict();
export type GoodsFill = z.infer<typeof GoodsFill>;

/** ⚠️ 15 v0.3 O-18, O-20: the orders picked for it, or the one that was made of it afterwards. Absent = from before 8B. */
export const GoodsPurchase = z.union([
  z.object({ orders: z.array(PurchaseOrderId).min(1).max(5) }).strict(),
  z.object({ after: z.object({ order_id: PurchaseOrderId, order_no: z.number().int().min(1) }).strict() }).strict(),
]);
export type GoodsPurchase = z.infer<typeof GoodsPurchase>;

/** ⚠️ 15 v0.3 O-26: bad goods that went back at the door: never in stock, cost quantity or what arrived. */
export const GoodsRefused = z.object({ stock_item_id: InventoryId, stock_unit: StockUnit, ...EnteredQty, qty_stock_units: MoveStockUnits, charged: z.boolean() }).strict();
export type GoodsRefused = z.infer<typeof GoodsRefused>;

export const GoodsReceivedLine = z
  .object({
    line_no: LineNo,
    stock_item_id: InventoryId,
    stock_unit: StockUnit, // G-7 (b): frozen at record time
    ...EnteredQty,
    qty_stock_units: MoveStockUnits,
    piece_count: z.number().int().min(1).max(100_000).optional(), // S4: track_piece_count items only
    price_total_minor: PriceTotalMinor.optional(), // S5: the line is the price observation, 1 … 10¹⁰ (§3.3)
    confirm_large: z.boolean().optional(), // S19
    confirm_large_price: z.boolean().optional(), // ⚠️ 08 v1.4.8 E5-4
    fills: z.array(GoodsFill).min(1).max(5).optional(), // ⚠️ 15 v0.3 O-21
  })
  .strict();

export const GoodsReceivedPayload = z
  .object({
    grn_id: InventoryId,
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    mode: z.enum(['quick_receive']),
    supplier_name_freetext: z.string().max(60).optional(),
    // ⚠️ 14 v0.3 I-1 (P-19, P-20): additive, optional; read by 14's projection only. `null` = written with the list of
    // suppliers and without one ("No supplier", P-18); absent = from before it, never on a supplier's page
    supplier_id: InventoryId.nullable().optional(),
    settle: z.enum(['later', 'counter', 'owner', 'petty_cash']).optional(),
    replaces_event_id: InventoryId.optional(), // set when written as a reversal's replacement (S19)
    // ⚠️ 08 v1.4.8 E5-1: additive, optional
    bill_total_minor: PriceTotalMinor.optional(), // the paper's own total
    rounded: z.literal(true).optional(), // "Rounded by the seller"
    confirm_bill_difference: z.boolean().optional(),
    already_counted: z.literal(true).optional(), // E5-12: the goods were in that day's count
    lines: z.array(GoodsReceivedLine).min(1).max(20),
    purchase: GoodsPurchase.optional(),
    refused: z.array(GoodsRefused).min(1).max(20).optional(),
  })
  .strict();
export type GoodsReceivedPayload = z.infer<typeof GoodsReceivedPayload>;

export const GoodsReceived = defineEvent({ eventType: 'GoodsReceived', version: 1, payload: GoodsReceivedPayload });
