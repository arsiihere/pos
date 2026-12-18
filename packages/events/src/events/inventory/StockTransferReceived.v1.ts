import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { costPairIssue, DecimalString, EnteredQty, InventoryBusinessDate, InventoryId, LineNo, MoveStockUnits, StockUnit } from './parts.js';

// 08 v1.4 Part D §5.3, S8: stream 'inventory', stream_id "xfer:<transfer_id>". Branch side, packets only; each line
// freezes the packet's menu cost at receipt (null / null when it has no price). Kept in 08d-1 (Dp-8).
export const StockTransferReceivedLine = z
  .object({
    line_no: LineNo,
    stock_item_id: InventoryId,
    stock_unit: StockUnit, // G-7 (b): frozen at record time
    ...EnteredQty,
    qty_stock_units: MoveStockUnits,
    unit_cost_micro: DecimalString.nullable(),
    unit_cost_source: z.enum(['menu']).nullable(),
    confirm_large: z.boolean().optional(),
  })
  .strict()
  .superRefine(costPairIssue); // S8: null / null when the packet has no price

export const StockTransferReceivedPayload = z
  .object({
    transfer_id: InventoryId,
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    from_label: z.string().max(40), // S8: ≤ 40
    replaces_event_id: InventoryId.optional(),
    lines: z.array(StockTransferReceivedLine).min(1).max(20),
  })
  .strict();
export type StockTransferReceivedPayload = z.infer<typeof StockTransferReceivedPayload>;

export const StockTransferReceived = defineEvent({ eventType: 'StockTransferReceived', version: 1, payload: StockTransferReceivedPayload });
