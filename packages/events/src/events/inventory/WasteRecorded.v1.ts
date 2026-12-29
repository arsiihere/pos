import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { costPairIssue, DecimalString, EnteredQty, InventoryBusinessDate, InventoryId, MoveStockUnits, UnitCostSource, StockUnit } from './parts.js';

export const WASTE_REASONS = ['spoiled', 'expired', 'dropped', 'burnt', 'quality_reject', 'sent_back', 'other'] as const; // ⚠️ 14 v0.3 I-3: + sent_back (raw only)

// 08 v1.4 Part D §5.3, S11: stream 'inventory', stream_id "waste:<waste_id>". User waste only; raw → an A-item,
// cooked → a tracked cooked item. Only raw waste freezes a cost (cooked: null / null, valued at close).
export const WasteRecordedPayload = z
  .object({
    waste_id: InventoryId,
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    stage: z.enum(['raw', 'cooked']),
    replaces_event_id: InventoryId.optional(),
    stock_item_id: InventoryId,
    stock_unit: StockUnit, // G-7 (b): frozen at record time
    ...EnteredQty,
    qty_stock_units: MoveStockUnits,
    reason: z.enum(WASTE_REASONS),
    note: z.string().max(200).optional(),
    unit_cost_micro: DecimalString.nullable(),
    unit_cost_source: UnitCostSource.nullable(),
    confirm_large: z.boolean().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    costPairIssue(v, ctx);
    // S11 / §5.3 "raw only": cooked waste freezes no cost (valued at close through its raw equivalents)
    if (v.stage === 'cooked' && (v.unit_cost_micro !== null || v.unit_cost_source !== null))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['unit_cost_micro'], message: 'cooked waste freezes no cost (S11)' });
  });
export type WasteRecordedPayload = z.infer<typeof WasteRecordedPayload>;

export const WasteRecorded = defineEvent({ eventType: 'WasteRecorded', version: 1, payload: WasteRecordedPayload });
