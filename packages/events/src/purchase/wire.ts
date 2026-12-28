import { z } from 'zod';
import { InventoryBusinessDate } from '../events/inventory/parts.js';
import { InventoryUnitWire } from '../inventory/wire.js';

// 15 v0.3 §6: the purchase order queries and commands, shared by the hub and apps/client (zod only). Quantities are whole
// stock units, money is minor units; what is not known is null, never 0.

const Unit = z.enum(['piece', 'g', 'ml']);
const Qty = z.number().int().nonnegative();
/** an exact fraction, as decimal strings */
const Exact = { num: z.string(), den: z.string() };

export const OrderNeedsQuery = z.object({ until: InventoryBusinessDate.optional() }).strict();
export type OrderNeedsQuery = z.infer<typeof OrderNeedsQuery>;

/** O-4: one dish for all the days together. `usage` is what `usage_plates` of it use. */
export const OrderNeedsDish = z.object({
  item_id: z.string(),
  name: z.string(),
  sale_unit: Unit,
  /** null = no sale to copy: a person writes it */
  plates: Qty.nullable(),
  usage_plates: z.number().int().positive(),
  usage: z.array(z.object({ stock_item_id: z.string(), ...Exact })),
});
export type OrderNeedsDish = z.infer<typeof OrderNeedsDish>;

/** O-7, O-12: an open line of an order that was sent, or that waits for approval. */
export const OrderNeedsOpenLine = z.object({
  order_id: z.string(),
  order_no: z.number().int(),
  order_line_id: z.string(),
  supplier_id: z.string(),
  stock_item_id: z.string(),
  name: z.string(),
  stock_unit: Unit,
  /** what is still to come */
  qty: Qty,
  due_date: InventoryBusinessDate,
  waits: z.boolean(),
  at: z.number().int(),
  by_name: z.string().nullable(),
  /** the order's `seen_seq` */
  last_seq: z.number().int(),
  /** O-12: this item came after the order was first sent, and nobody has said whether it was this order */
  came: z.object({ event_id: z.string(), qty: Qty, at: z.number().int(), supplier_id: z.string().nullable() }).nullable(),
});
export type OrderNeedsOpenLine = z.infer<typeof OrderNeedsOpenLine>;

export const OrderNeedsItem = z.object({
  stock_item_id: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  stock_unit: Unit,
  units: z.array(InventoryUnitWire),
  /** a dish's published recipe uses it (O-6) */
  in_recipe: z.boolean(),
  /** O-6; null = not known, `why_not` says why */
  there: z
    .object({
      /** counted + came + prepared − wasted − used; may be below 0 */
      qty: z.number().int(),
      came: Qty,
      wasted: Qty,
      /** null = no recipe uses it, and it was counted on the current business day */
      used: Qty.nullable(),
      /** the raw part of prepared goods counted on the same business day */
      prepared: Qty,
      about: z.boolean(),
    })
    .nullable(),
  why_not: z.enum(['never', 'old', 'unit', 'used_not_known']).nullable(),
  last_count: z.object({ business_date: InventoryBusinessDate, qty: Qty }).nullable(),
  /** prepared goods made of it that were counted on another day */
  not_included: z.array(z.object({ name: z.string(), stock_unit: Unit, qty: Qty, business_date: InventoryBusinessDate })),
  limits: z.object({ min: Qty, max: Qty }).nullable(),
  safety_bp: z.number().int().min(0).max(5_000),
  /** O-1: the owner's list in its order, then who brought it or was sent an order for it */
  suppliers: z.array(
    z.object({
      supplier_id: z.string(),
      listed: z.boolean(),
      pack_qty: z.number().int().positive().nullable(),
      lead_days: z.number().int().nonnegative(),
      /** per kg, litre or piece: this supplier's own last priced delivery */
      last_rate: z.object({ rate_minor: z.number().int().nonnegative(), business_date: InventoryBusinessDate }).nullable(),
    }),
  ),
});
export type OrderNeedsItem = z.infer<typeof OrderNeedsItem>;

export const OrderNeedsResponse = z.object({
  as_of_seq: z.number().int().nonnegative(),
  now: z.number().int(),
  today: InventoryBusinessDate,
  /** O-12: the open day is stale by 01a's rule; its date */
  stale_day: InventoryBusinessDate.nullable(),
  until: InventoryBusinessDate,
  /** the whole days `until` may be */
  choices: z.array(InventoryBusinessDate),
  /** what is bought for: `rest` = what is left of that date */
  days: z.array(z.object({ date: InventoryBusinessDate, rest: z.boolean(), copied_from: InventoryBusinessDate.nullable() })),
  dishes: z.array(OrderNeedsDish),
  /** O-4: "Not included" */
  left_out: z.array(z.object({ name: z.string(), sale_unit: Unit, plates: Qty, reason: z.enum(['no_recipe', 'recipe_incomplete']) })),
  items: z.array(OrderNeedsItem),
  open_lines: z.array(OrderNeedsOpenLine),
  suppliers: z.array(z.object({ supplier_id: z.string(), name: z.string(), active: z.boolean() })),
});
export type OrderNeedsResponse = z.infer<typeof OrderNeedsResponse>;
