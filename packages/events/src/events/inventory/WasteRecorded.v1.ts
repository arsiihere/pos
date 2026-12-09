import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { DecimalString, EnteredQty, InventoryBusinessDate, InventoryId, MoveStockUnits, UnitCostSource } from './parts.js';

export const WASTE_REASONS = ['spoiled', 'expired', 'dropped', 'burnt', 'quality_reject', 'other'] as const;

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
    ...EnteredQty,
    qty_stock_units: MoveStockUnits,
    reason: z.enum(WASTE_REASONS),
    note: z.string().max(200).optional(),
    unit_cost_micro: DecimalString.nullable(),
    unit_cost_source: UnitCostSource.nullable(),
    confirm_large: z.boolean().optional(),
  })
  .strict();
export type WasteRecordedPayload = z.infer<typeof WasteRecordedPayload>;

export const WasteRecorded = defineEvent({ eventType: 'WasteRecorded', version: 1, payload: WasteRecordedPayload });
