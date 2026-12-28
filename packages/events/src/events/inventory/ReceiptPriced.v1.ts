import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { InventoryBusinessDate, InventoryId, LineNo, PriceTotalMinor } from './parts.js';

// 08 v1.4.8 Part D E5-1: what a receipt's bill says, added or changed later. Stream 'inventory', the receipt's own
// "grn:<grn_id>"; the day is the receipt's. The latest by `seq` wins, per line and for the bill total; `null` takes an
// amount away; `rounded` is the bill's as it stands after this event (absent = not rounded).
export const ReceiptPricedPayload = z
  .object({
    receipt_event_id: InventoryId,
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    lines: z
      .array(
        z
          .object({
            line_no: LineNo,
            stock_item_id: InventoryId,
            price_total_minor: PriceTotalMinor.nullable(),
            confirm_large_price: z.boolean().optional(),
          })
          .strict(),
      )
      .max(20),
    bill_total_minor: PriceTotalMinor.nullable().optional(),
    rounded: z.literal(true).optional(),
    confirm_bill_difference: z.boolean().optional(),
    note: z.string().min(1).max(200).optional(),
  })
  .strict();
export type ReceiptPricedPayload = z.infer<typeof ReceiptPricedPayload>;

export const ReceiptPriced = defineEvent({ eventType: 'ReceiptPriced', version: 1, payload: ReceiptPricedPayload });
