import { z } from 'zod';
import { InventoryBusinessDate } from '../events/inventory/parts.js';
import { PurchaseCloseReason, PurchaseDate, PurchaseLineId, PurchaseOrderId, PurchaseQty, PurchaseRateMinor, PurchaseRatePer, PurchaseSentBy, PurchaseSupplierId, ratePerFits } from '../events/purchase/parts.js';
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
  /** O-6: a dish bought for that uses it has an incomplete recipe, so more is needed than the sum knows */
  need_about: z.boolean(),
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
  /** O-6: its last count, delivery, transfer or waste, whichever is newest; an amount written on the tablet before it is old */
  changed_seq: z.number().int().nonnegative().default(0),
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

// ------------------------------------------------------------------------------------------------ §3.3 the order

const SeenSeq = z.number().int().nonnegative();
/** the unit decides what a rate is per; the hub checks it against the item's */
const SendLine = z
  .object({
    order_line_id: PurchaseLineId,
    stock_item_id: z.string().min(1).max(64),
    stock_unit: Unit,
    qty: PurchaseQty,
    proposed_qty: z.number().int().nonnegative().nullable(),
    rate_minor: PurchaseRateMinor.optional(),
    rate_per: PurchaseRatePer.optional(),
  })
  .strict()
  .refine(ratePerFits, { path: ['rate_per'], message: 'a rate per the unit of the item' });
const unique = (ids: readonly string[]): boolean => new Set(ids).size === ids.length;

/** O-9, O-10, O-11: `as_of_seq` = `order-needs`' answer; `sent_here` = this tablet's other orders of the same sum. */
export const SendPurchaseOrderPayload = z
  .object({
    order_id: PurchaseOrderId,
    supplier_id: PurchaseSupplierId,
    due_date: PurchaseDate,
    lines: z.array(SendLine).min(1).max(20).refine((l) => unique(l.map((x) => x.stock_item_id)) && unique(l.map((x) => x.order_line_id)), 'one line per item'),
    as_of_seq: SeenSeq,
    sent_here: z.array(PurchaseOrderId).max(20).optional(),
    by: PurchaseSentBy,
    confirm_changed: z.boolean().optional(),
    replaces_seen_seq: SeenSeq.optional(),
  })
  .strict();
export type SendPurchaseOrderPayload = z.infer<typeof SendPurchaseOrderPayload>;
export const SendPurchaseOrderResult = z.object({ order_id: z.string(), order_no: z.number().int(), version: z.number().int(), waits: z.boolean() });
export type SendPurchaseOrderResult = z.infer<typeof SendPurchaseOrderResult>;

/** `PURCHASE_ORDER_CHANGED`: what came to be since (O-9), or the order itself as it is now (O-11 – O-13). */
export const PurchaseChangedDetails = z.object({
  order_id: z.string().optional(),
  last_seq: z.number().int().optional(),
  orders: z.array(z.object({ order_id: z.string(), order_no: z.number().int(), stock_item_id: z.string(), name: z.string(), stock_unit: Unit, qty: Qty, waits: z.boolean(), at: z.number().int(), by_name: z.string().nullable() })).optional(),
  receipts: z.array(z.object({ event_id: z.string(), stock_item_id: z.string(), stock_unit: Unit, qty: Qty, at: z.number().int(), by_name: z.string().nullable() })).optional(),
});
export type PurchaseChangedDetails = z.infer<typeof PurchaseChangedDetails>;

/** O-12 */
export const MovePurchaseOrderPayload = z.object({ order_id: PurchaseOrderId, due_date: PurchaseDate, seen_seq: SeenSeq }).strict();
export type MovePurchaseOrderPayload = z.infer<typeof MovePurchaseOrderPayload>;

/** O-13; `declined` = not approved (O-10) */
export const ClosePurchaseOrderLinesPayload = z
  .object({ order_id: PurchaseOrderId, line_ids: z.array(PurchaseLineId).min(1).max(20).refine(unique, 'one entry per line'), reason: PurchaseCloseReason, seen_seq: SeenSeq })
  .strict();
export type ClosePurchaseOrderLinesPayload = z.infer<typeof ClosePurchaseOrderLinesPayload>;

/** O-17: a print, no event */
export const PrintPurchaseOrderPayload = z.object({ order_id: PurchaseOrderId, lang: z.enum(['en', 'ur']) }).strict();
export type PrintPurchaseOrderPayload = z.infer<typeof PrintPurchaseOrderPayload>;

/** O-23: `PURCHASE_ORDER_OPEN`: open orders of that supplier with one of these items; nobody said which these goods are */
export const PurchaseOpenDetails = z.object({ orders: z.array(z.object({ order_id: z.string(), order_no: z.number().int(), due_date: InventoryBusinessDate, last_seq: z.number().int() })) });
export type PurchaseOpenDetails = z.infer<typeof PurchaseOpenDetails>;

/** `did_not_come` = late, or closed before all of it came (O-24); `receive` = what goods of today may be for (O-18). `open` = on the way, waiting and late, all of them; `done` = by its day, the last 30 days unless a period is given */
export const PurchaseOrdersQuery = z
  .object({ state: z.enum(['open', 'done', 'did_not_come', 'receive']).default('open'), supplier_id: PurchaseSupplierId.optional(), from: PurchaseDate.optional(), to: PurchaseDate.optional() })
  .strict();
export type PurchaseOrdersQuery = z.infer<typeof PurchaseOrdersQuery>;
export const PURCHASE_ORDERS_MAX = 200;

const OrderLine = z.object({
  order_line_id: z.string(),
  stock_item_id: z.string(),
  name: z.string(),
  stock_unit: Unit,
  qty: Qty,
  proposed_qty: Qty.nullable(),
  rate_minor: z.number().int().nullable(),
});
export const PurchaseOrderWire = z.object({
  order_id: z.string(),
  order_no: z.number().int(),
  supplier_id: z.string(),
  supplier_name: z.string().nullable(),
  due_date: InventoryBusinessDate,
  first_due_date: InventoryBusinessDate,
  version: z.number().int(),
  state: z.enum(['waiting', 'sent', 'part', 'done']),
  /** due before today and not finished */
  late: z.boolean(),
  sent_by: PurchaseSentBy,
  sent_at: z.number().int(),
  by_name: z.string().nullable(),
  /** the supplier was told of an earlier version or of this one */
  first_sent_at: z.number().int().nullable(),
  /** null = no line has a rate */
  total_minor: z.number().int().nullable(),
  without_rate: Qty,
  lines: z.array(OrderLine.extend({ /** O-21, O-24: what came of it; `rest` is 0 when the line is closed or at most 2 % is left */ arrived: Qty, rest: Qty, closed_reason: PurchaseCloseReason.nullable(), pack_qty: z.number().int().positive().nullable() })),
  last_seq: z.number().int(),
});
export type PurchaseOrderWire = z.infer<typeof PurchaseOrderWire>;
export const PurchaseOrdersResponse = z.object({ today: InventoryBusinessDate, orders: z.array(PurchaseOrderWire) });
export type PurchaseOrdersResponse = z.infer<typeof PurchaseOrdersResponse>;

export const PurchaseOrderQuery = z.object({ order_id: PurchaseOrderId }).strict();
export const PurchaseOrderResponse = z.object({
  today: InventoryBusinessDate,
  /** the restaurant, for the text (O-17) */
  shop: z.string(),
  order: PurchaseOrderWire,
  /** oldest first, the one that stands last (O-11) */
  versions: z.array(z.object({ version: z.number().int(), at: z.number().int(), by_name: z.string().nullable(), by: PurchaseSentBy, waits: z.boolean(), due_date: InventoryBusinessDate, lines: z.array(OrderLine) })),
  /** when the version the supplier was told of before this one was sent; null = none */
  replaces_at: z.number().int().nullable(),
  /** this person may approve (O-10) */
  may_approve: z.boolean(),
  /** what came for it, oldest first; `order_line_id` null = an item that was not ordered (O-21) */
  deliveries: z.array(
    z.object({
      event_id: z.string(),
      business_date: InventoryBusinessDate,
      at: z.number().int(),
      by_name: z.string().nullable(),
      lines: z.array(z.object({ order_line_id: z.string().nullable(), stock_item_id: z.string(), name: z.string().nullish(), stock_unit: Unit, qty: Qty, came: Qty, charged: Qty, price_total_minor: z.number().int().nullable() })),
      refused: z.array(z.object({ stock_item_id: z.string(), name: z.string().nullish(), stock_unit: Unit, qty: Qty, charged: z.boolean() })),
    }),
  ),
});
export type PurchaseOrderResponse = z.infer<typeof PurchaseOrderResponse>;
