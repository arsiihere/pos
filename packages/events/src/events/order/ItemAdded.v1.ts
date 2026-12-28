import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 01c v1.1.1 §4.3 exactly (03a owns this file, C-1). station_id is the home route (D25).
export const ItemAddedPayload = z.object({
  order_id: z.string(),
  order_item_id: z.string(),
  parent_order_item_id: z.string().nullable(),
  line_kind: z.enum(['item', 'option_child', 'deal', 'deal_part']),
  item_id: z.string().nullable(),
  deal_id: z.string().nullable(),
  deal_part_id: z.string().nullable(),
  option_id: z.string().nullable(),
  option_quantity: z.number().int().nullable(),
  variant_group_id: z.string().nullable(),
  variant_group_name: z.string().nullable(),
  variant_name: z.string().nullable(),
  name: z.string(),
  category_id: z.string(),
  requires_weighing: z.boolean(),
  quantity: z.number().int().nullable(),
  sale_unit: z.enum(['piece', 'g', 'ml']),
  price_minor: z.number().int(),
  extra_price_minor: z.number().int().nullable(),
  allocated_price_minor: z.number().int().nullable(),
  tax_class_id: z.string().nullable(),
  station_id: z.string().nullable(),
  program_id: z.string().nullable(),
  stock_program_id: z.string().nullable(),
  program_cook_time_ms: z.number().int().nullable(),
  stock_program_cook_time_ms: z.number().int().nullable(),
  serve_mode: z.enum(['immediate', 'sync']).nullable(),
  prep_buffer_ms: z.number().int().nullable(),
  cook_time_ms: z.number().int().nullable(),
  stock_time_ms: z.number().int().nullable(),
  out_of_stock_behaviour: z.enum(['cook_fresh', 'sold_out']).nullable(),
  stock_draws: z.array(z.object({ stock_item_id: z.string(), quantity: z.number().int() })),
  options: z.array(
    z.object({
      option_id: z.string(),
      modifier_group_id: z.string(),
      name: z.string(),
      price_minor: z.number().int(),
      quantity: z.number().int(),
      charge_minor: z.number().int(),
    }),
  ),
  line_total_minor: z.number().int().nullable(),
  kitchen_note: z.string().max(80).nullable(),
  // 01c v1.1.2 C-1, 03a v1.2 §4.2: additive at v1, no upcaster; an event logged without them parses as null / false.
  served_from_zone_id: z.string().nullable().default(null),
  is_ready_item: z.boolean().default(false),
  // 02b AD-15, owner 2026-11-11; 03a §4.2 / 02b §6.19 text bump pending. On a return line's ItemAdded (02b §3.8
  // ReturnToKitchen, fix and remake): the order_item_id of the line it returns; absent on every other line.
  return_of: z.string().optional(),
  // 02b v1.0.20 §3.2 step 4a, §4.5 (STAB-5): on every part of a line split per unit on a slot station, the first part's
  // order_item_id (a child: the first part's child id); absent on an unsplit line. Additive at v1, no upcaster.
  part_of: z.string().min(1).optional(),
  // 01c v1.1.4 §4.3, 03a v1.2.10 §3.5.7 PR-1 (STAB-7): the D25 copy of the effective max delay (02b v1.0.24 §3.2 step
  // 4b); null = no limit; absent on an older event (= null). Additive at v1, no upcaster.
  max_delay_ms: z.number().int().min(60_000).max(1_800_000).nullable().optional(),
  // 02q §5.2, additive at v1, absent on a staff line: the weight a guest asked for (grams), the item whose suggestion
  // brought the line, and how many of its units each phone added (before `expandParts` they sum to the line's units).
  wanted_g: z.number().int().min(1).optional(),
  suggested_from: z.string().optional(),
  guest_units: z.array(z.object({ member_id: z.string(), units: z.number().int().min(1) })).optional(),
});
export type ItemAddedPayload = z.infer<typeof ItemAddedPayload>;

export const ItemAdded = defineEvent({ eventType: 'ItemAdded', version: 1, payload: ItemAddedPayload });
