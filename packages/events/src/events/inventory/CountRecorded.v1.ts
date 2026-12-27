import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { InventoryBusinessDate, CookedReach, InventoryId, MAX_QTY, QTY_DEN_MAX, Reach, RequiredSet, StockUnit } from './parts.js';

// 08 v1.4 Part D §5.3, S9: stream 'inventory', stream_id "sheet:<business_day_id>". One closing count per
// (business day, item); a later one supersedes (by seq). null = not counted; an explicit 0 is zero. One total from
// everywhere (Dp-6). required_set only on the day's first CountRecorded (v0.4 N-2): inventory_day_sets derives from it.
export const CountRecordedPayload = z
  .object({
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    stock_item_id: InventoryId,
    stock_unit: StockUnit, // G-7 (b): frozen at record time
    kind: z.enum(['closing']),
    entered: z
      .object({
        unit_name: z.string().min(1),
        qty_num: z.number().int().min(0).max(MAX_QTY),
        qty_den: z.number().int().min(1).max(QTY_DEN_MAX),
        conv_num: z.number().int().positive(),
        conv_den: z.number().int().positive(),
      })
      .strict()
      .nullable(),
    qty_stock_units: z.number().int().min(0).max(MAX_QTY).nullable(),
    is_estimated: z.boolean(),
    confirm_large: z.boolean().optional(),
    required_set: RequiredSet.extend({ cooked_reach: CookedReach.optional() }).strict().optional(), // ⚠️ 08 v1.4.6 E3-3: + cooked_reach
    reach: Reach.nullable().optional(), // ⚠️ 08 v1.4.6 E3-3: a prepared item's count; null = count-only; absent = not known
  })
  .strict();
export type CountRecordedPayload = z.infer<typeof CountRecordedPayload>;

export const CountRecorded = defineEvent({ eventType: 'CountRecorded', version: 1, payload: CountRecordedPayload });
