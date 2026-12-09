import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { EnteredQty, InventoryBusinessDate, InventoryId, LineNo, MoveStockUnits, PriceTotalMinor, StockUnit } from './parts.js';

// 08 v1.4 Part D §5.3, S3–S5: stream 'inventory', stream_id "grn:<grn_id>". The only receiving event; mode
// 'quick_receive' is the only v1 value (a later mode is a v2 with an identity upcaster, D46).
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
  })
  .strict();

export const GoodsReceivedPayload = z
  .object({
    grn_id: InventoryId,
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    mode: z.enum(['quick_receive']),
    supplier_name_freetext: z.string().max(60).optional(),
    replaces_event_id: InventoryId.optional(), // set when written as a reversal's replacement (S19)
    lines: z.array(GoodsReceivedLine).min(1).max(20),
  })
  .strict();
export type GoodsReceivedPayload = z.infer<typeof GoodsReceivedPayload>;

export const GoodsReceived = defineEvent({ eventType: 'GoodsReceived', version: 1, payload: GoodsReceivedPayload });
