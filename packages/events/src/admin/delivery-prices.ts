import { z } from 'zod';
import { BranchRateWire, DisplayPerWire } from './inventory.js';
// 08 v1.4.9 Part D §3.7 (E6-4, E6-8, E6-10): a delivery's rate against the owner's set price. Shared by the cloud routes
// and apps/client (browser-safe). BIGINT values travel as decimal strings (08a m-12).

const Id = z.string().min(1);
const Decimal = z.string().regex(/^\d+$/);

export const DeliveryLineWire = z.object({
  receipt_event_id: z.string(),
  line_no: z.number().int(),
  business_date: z.string(),
  amount_minor: Decimal,
  qty_stock_units: Decimal,
  /** ⚠️ 15 v0.3 O-27: what the amount was asked for, when bad goods were charged too */
  billed_qty: Decimal.optional(),
  supplier: z.string().nullable(),
});
export type DeliveryLineWire = z.infer<typeof DeliveryLineWire>;

export const DeliveryPriceWire = z.object({
  stock_item_id: z.string(),
  name: z.string(),
  stock_unit: z.enum(['g', 'ml', 'piece']),
  newest: DeliveryLineWire,
  /** null = nothing to show as dearer or cheaper: no line before, the same rate, or older than 30 days (E6-12) */
  before: DeliveryLineWire.nullable(),
  before_same_supplier: z.boolean(),
  change_bp: z.number().int().nullable(),
  effect_minor: z.string().regex(/^-?\d+$/).nullable(),
  set_price: z
    .object({ price_id: z.string(), display_per: DisplayPerWire, scope: z.enum(['branch', 'every_branch']), valid_until_at: z.number().nullable() })
    .nullable(),
  gap_bp: z.number().int().nullable(),
  ask: z.enum(['price_differs', 'no_price']).nullable(),
  kept: z.boolean(),
});
export type DeliveryPriceWire = z.infer<typeof DeliveryPriceWire>;

const Count = z.number().int().nonnegative();
/** ⚠️ 15 v0.4 O-40 to O-42: one supplier's goods of 30 dates; the rates are paisa per kg, litre or piece, null = none yet */
export const BoughtFromWire = z.object({
  supplier_id: z.string(),
  /** as he is called today; null = the cloud does not know him */
  name: z.string().nullable(),
  /** the priced ones; `unpriced` are beside them */
  deliveries: Count,
  unpriced: Count,
  came_qty: Count,
  rate_minor: Count.nullable(),
  real_rate_minor: Count.nullable(),
  bad_charged_qty: Count,
  bad_not_charged_qty: Count,
  last: z.object({ business_date: z.string(), rate_minor: Count.nullable() }).nullable(),
  orders: Count,
  short: Count,
  late: Count,
  no_answer: Count,
});
export type BoughtFromWire = z.infer<typeof BoughtFromWire>;
/** ⚠️ 15 v0.4 O-39, O-43: an item two or more suppliers brought; `suppliers`: who brought most first */
export const BoughtItemWire = z.object({
  stock_item_id: z.string(),
  name: z.string(),
  stock_unit: z.enum(['g', 'ml', 'piece']),
  /** deliveries of it without a supplier */
  no_supplier: Count,
  suppliers: z.array(BoughtFromWire),
});
export type BoughtItemWire = z.infer<typeof BoughtItemWire>;

export const DeliveryPricesQuery = z.object({ branch_id: Id });
export const DeliveryPricesResponse = z.object({
  data: z.object({
    can_edit_tenant: z.boolean(),
    branch_id: z.string(),
    /** null = no delivery prices from this branch yet (E6-4) */
    as_of: z.number().nullable(),
    earlier_hub: z.boolean(),
    alert_bp: z.number().int(),
    unpriced_receipts: z.number().int(),
    /** ⚠️ 15 v0.3 O-37: the last 7 dates' deliveries; `unknown_days` came from an older hub; null = none is known */
    purchases: z.object({ received: z.number().int(), without_order: z.number().int(), unknown_days: z.number().int() }).nullable(),
    items: z.array(DeliveryPriceWire),
    /** ⚠️ 15 v0.4 O-43: the item with the most money first; null = the branch has not sent it */
    buying: z.array(BoughtItemWire).nullable(),
    branch_rates: z.array(BranchRateWire.extend({ stock_item_id: z.string() })),
  }),
});
export type DeliveryPricesData = z.infer<typeof DeliveryPricesResponse>['data'];

/** E6-10: the line, the amount and the price the owner was looking at. */
export const KeepDeliveryPriceBody = z
  .object({
    branch_id: Id,
    stock_item_id: Id,
    receipt_event_id: Id.max(64),
    line_no: z.number().int().min(0).max(1_000),
    amount_minor: Decimal.max(16).refine((s) => Number.isSafeInteger(Number(s)), 'too large'),
    price_id: Id.nullable(),
  })
  .strict();
export type KeepDeliveryPriceBody = z.infer<typeof KeepDeliveryPriceBody>;
export const KeepDeliveryPriceResponse = z.object({ data: z.object({ branch_id: z.string(), stock_item_id: z.string() }) });
