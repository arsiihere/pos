import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CookedReach, costPairIssue, DecimalString, InventoryBusinessDate, InventoryId, Qty, RequiredSet, SettingsValueMinor, UnitCostSource, StockUnit } from './parts.js';

// 08 v1.4 Part D §5.3, S13: stream 'inventory', stream_id "sheet:<business_day_id>"; immutable, per A-item.
// ⚠️ Changed by 08d v1.0.1 (Dp-5): the period is one business day — period_business_day_ids always holds exactly one
// id (field kept, frozen shape); 'chain_broken' is gone from the reasons. (Dp-7): supersedes / note / cost_from
// 'superseded' are kept in the frozen v1 shape for 08d-3's corrections; the pilot never writes them (CloseDailySheet
// takes neither, wire.ts).
export const UNRELIABLE_REASONS = [
  'baseline',
  'coverage',
  'estimated',
  'no_cost',
  'cooked_excluded', // v1.0 n-e
  'cooked_partial',
  'usage_partial',
  'moves_after_count',
  'sales_after_count',
] as const;

// §5.3: "quantities are `number` (≤ 10⁹)"; §5.2: INTEGER. No lower bound is stated. S13: only opening, actual_usage,
// variance_*, unit_cost_* may be null. actual_usage / variance_qty are differences: no cap of their own (Diff).
const Diff = z.number().int();
const VarianceFlag = z.enum(['ok', 'over', 'under']);

/** ⚠️ 08 v1.4.6 E3-9: why last night's closing is not a certain opening. */
export const OPENING_DOUBTS = ['estimated', 'used_after_count', 'incomplete_closing'] as const;

/** ⚠️ 08 v1.4.6 E3-11: something used or left over that the recipes could not turn into items. */
export const UncalculatedEntry = z
  .object({
    kind: z.enum(['dish', 'dish_before', 'prepared']),
    id: InventoryId.nullable(),
    name: z.string(),
    unit: StockUnit,
    qty: Qty.nullable(),
    after_count_qty: Qty.optional(),
    reason: z.enum(['no_recipe', 'option_no_recipe', 'old_recipe', 'recipe_incomplete']),
  })
  .strict();
export type UncalculatedEntry = z.infer<typeof UncalculatedEntry>;

export const DailySheetItem = z
  .object({
    stock_item_id: InventoryId,
    stock_unit: StockUnit, // G-7 (b): the item's unit for every figure of this row
    opening: Qty.nullable(), // null: baseline (S13)
    received: Qty,
    transfer_in: Qty,
    user_waste: Qty,
    closing: Qty,
    closing_raw: Qty,
    closing_cooked_equiv: Qty,
    actual_usage: Diff.nullable(),
    sold: Qty,
    comp: Qty,
    void_waste: Qty,
    staff_meal: Qty, // "Staff meal (voided)" (Dp-17)
    theoretical_usage: Qty,
    sold_after_count_qty: Qty,
    variance_qty: Diff.nullable(),
    variance_bp: Diff.nullable(),
    variance_value_minor: DecimalString.nullable(),
    unit_cost_micro: DecimalString.nullable(),
    unit_cost_source: UnitCostSource.nullable(),
    cost_from: z.enum(['close', 'superseded']), // 'superseded': 08d-3 (S20, Dp-7)
    variance_flag: VarianceFlag.nullable(),
    flag: z.enum(['ok', 'over', 'under', 'unreliable']),
    unreliable_reasons: z.array(z.enum(UNRELIABLE_REASONS)),
    // ⚠️ 08 v1.4.6: additive, optional; a row without `used_after_count_qty` was closed before it
    used_after_count_qty: Qty.optional(), // E3-8: sold, comped, voided and eaten after tonight's count
    used_after_open: z.literal(true).optional(), // E3-8: … and more that is not known
    opening_used_after_qty: Qty.optional(), // E3-9: used after last night's count, when above 0
    opening_open: z.literal(true).optional(),
    opening_doubt: z.array(z.enum(OPENING_DOUBTS)).optional(),
    high: z // E3-9: the same figures when the opening is last night's whole closing (the row's own: the low end)
      .object({
        opening: Qty,
        actual_usage: Diff,
        variance_qty: Diff,
        variance_bp: Diff.nullable(),
        variance_value_minor: DecimalString.nullable(),
        variance_flag: VarianceFlag.nullable(),
      })
      .strict()
      .optional(),
    baseline_cause: z.enum(['link_changed']).optional(), // E3-6
    late_count: z.literal(true).optional(), // E3-10
    unpriced_qty: Qty.min(1).optional(), // ⚠️ 08 v1.4.8 E5-9: stock in the average that came without an amount
  })
  .strict()
  .superRefine(costPairIssue); // S13: unit_cost_* = todaysCost at the first close, or null / null
export type DailySheetItem = z.infer<typeof DailySheetItem>;

export const DailySheetClosedPayload = z
  .object({
    business_day_id: InventoryId,
    business_date: InventoryBusinessDate,
    period_business_day_ids: z.array(InventoryId).length(1), // Dp-5
    supersedes: InventoryId.optional(), // 08d-3 (Dp-7): never written in the pilot
    note: z.string().min(1).max(200).optional(), // 08d-3 (Dp-7): never written in the pilot
    confirm_moves_after_count: z.boolean().optional(),
    required: RequiredSet, // the day's frozen set (v0.3 M-5)
    excluded: z.array(z.object({ stock_item_id: InventoryId, reason: z.enum(['no_longer_tracked']) }).strict()).optional(), // v0.4 n-3
    settings: z.object({ pct_bp: z.number().int().min(1).max(10_000), value_minor: SettingsValueMinor }).strict(), // S16 (0 … 10⁸), frozen
    coverage_bp: z.number().int(), // S12 / S13 state no range
    items: z.array(DailySheetItem),
    cooked_reach: CookedReach.optional(), // ⚠️ 08 v1.4.6 E3-6: the prepared items in this closing
    uncalculated: z.array(UncalculatedEntry).optional(), // ⚠️ 08 v1.4.6 E3-11: absent when empty
  })
  .strict();
export type DailySheetClosedPayload = z.infer<typeof DailySheetClosedPayload>;

export const DailySheetClosed = defineEvent({ eventType: 'DailySheetClosed', version: 1, payload: DailySheetClosedPayload });
