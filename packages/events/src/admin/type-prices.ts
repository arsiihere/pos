import { z } from 'zod';
import { ORDER_TYPES_PRICED } from '../config-type-prices.js';

// 20 §4: the owner's page of prices by order type. One branch, the whole set every time.

const Id = z.string().min(1).max(40);
const OrderType = z.enum(ORDER_TYPES_PRICED);
export const TypePriceKind = z.enum(['item', 'option', 'deal']);

/** P-5: −90 to +200 %, at most one decimal; `category_id` null = the whole type. */
export const TypePercent = z.object({ order_type: OrderType, category_id: Id.nullable(), percent_bp: z.number().int().min(-9_000).max(20_000).multipleOf(10) }).strict();
export type TypePercent = z.infer<typeof TypePercent>;
export const TypeFixedPrice = z.object({ order_type: OrderType, kind: TypePriceKind, ref_id: Id, price_minor: z.number().int().min(0).max(1_000_000_000) }).strict();
export type TypeFixedPrice = z.infer<typeof TypeFixedPrice>;

const once = <T>(ctx: z.RefinementCtx, path: string, rows: readonly T[], key: (row: T) => string): void => {
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    if (seen.has(key(row))) ctx.addIssue({ code: 'custom', path: [path, i], message: 'the same twice' });
    seen.add(key(row));
  });
};

export const PutTypePricesBody = z
  .object({ branch_id: Id, version: z.string().min(1).max(64), percents: z.array(TypePercent).max(4_000), fixed: z.array(TypeFixedPrice).max(4_000) })
  .strict()
  .superRefine((body, ctx) => {
    once(ctx, 'percents', body.percents, (p) => `${p.order_type}|${p.category_id ?? ''}`);
    once(ctx, 'fixed', body.fixed, (f) => `${f.order_type}|${f.kind}|${f.ref_id}`);
  });
export type PutTypePricesBody = z.infer<typeof PutTypePricesBody>;

export const TypePriceThing = z.object({
  kind: TypePriceKind,
  ref_id: z.string(),
  /** null for an extra: it belongs to dishes of many categories (P-8) */
  category_id: z.string().nullable(),
  name: z.string(),
  size: z.string().nullable(),
  /** an item's sale unit: its price is per piece, per kg (g) or per litre (ml) */
  per: z.enum(['piece', 'g', 'ml']),
  menu_minor: z.number().int(),
  /** P-8: an extra without a price of its own follows this item's type price */
  follows_item_id: z.string().nullable(),
});
export type TypePriceThing = z.infer<typeof TypePriceThing>;

export const TypePricesData = z.object({
  branch_id: z.string(),
  version: z.string(),
  currency_code: z.string(),
  /** in the menu's order; only those with a thing here */
  categories: z.array(z.object({ category_id: z.string(), name: z.string() })),
  percents: z.array(TypePercent),
  fixed: z.array(TypeFixedPrice),
  things: z.array(TypePriceThing),
  surcharges: z.array(z.object({ deal_id: z.string(), deal_part_id: z.string(), item_id: z.string(), menu_minor: z.number().int() })),
  /** things with an entry that are archived or not sold here; a save never touches their entries */
  sleeping: z.array(z.object({ kind: z.enum(['item', 'option', 'deal', 'category']), ref_id: z.string() })),
  hub_ready: z.boolean(),
});
export type TypePricesData = z.infer<typeof TypePricesData>;
export const TypePricesResponse = z.object({ data: TypePricesData });
export const PutTypePricesResponse = z.object({ data: z.object({ branch_id: z.string(), version: z.string() }) });
