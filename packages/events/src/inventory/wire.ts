import { z } from 'zod';
import { DailySheetClosedPayload, DailySheetItem, UncalculatedEntry } from '../events/inventory/DailySheetClosed.v1.js';
import { WASTE_REASONS } from '../events/inventory/WasteRecorded.v1.js';
import { PurchaseCloseReason, PurchaseDate, PurchaseOrderId } from '../events/purchase/parts.js';
import { SupplierId, SupplierSettleChoice } from '../events/supplier/parts.js';
import { DecimalString, InventoryBusinessDate, InventoryId, MAX_QTY, PriceTotalMinor, Qty, QTY_DEN_MAX } from '../events/inventory/parts.js';

// 08 v1.4 Part D §4.2, §6 (with the v1.0.1 patch Dp-2, Dp-4, Dp-7, Dp-9, Dp-12): TodaysCostWire, the six command
// payloads / results and the device query wires, shared by the hub and apps/client (browser-safe: zod only).
// Command payloads are .strict() (hub precedent); results and responses are plain objects. µ-minor and _minor values
// are decimal strings; quantities are integers.

const Unit = z.enum(['piece', 'g', 'ml']);

// -------------------------------------------------------------------------------------------------- §4.2

/** §4.2: `todaysCost` on the wire; `source: 'menu'` is labelled "Menu cost" (S18). */
export const TodaysCostWire = z.object({
  unit_cost_micro: DecimalString, // µ-minor per stock unit; §5.3 `z.string().regex(/^-?\d+$/)`
  source: z.enum(['mwa', 'menu']),
  display_per: z.object({ unit: z.enum(['kg', 'l', 'piece']), minor: DecimalString }),
});
export type TodaysCostWire = z.infer<typeof TodaysCostWire>;

// ------------------------------------------------------------------------------------------- pieces (§3.3)

const QtyNum = z.number().int().min(1).max(MAX_QTY);
const QtyDen = z.number().int().min(1).max(QTY_DEN_MAX).default(1);
const UnitName = z.string().min(1);
const Note = z.string().max(200);
const ReversalNote = z.string().min(1).max(200);

function onePerItem(rows: readonly { stock_item_id: string }[], ctx: z.RefinementCtx, field: string): void {
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    if (seen.has(row.stock_item_id)) ctx.addIssue({ code: 'custom', path: [field, i, 'stock_item_id'], message: 'one line per item' });
    seen.add(row.stock_item_id);
  });
}

// ------------------------------------------------------------------------------------------- §6.1 ReceiveGoods

export const ReceiveGoodsLine = z
  .object({
    stock_item_id: InventoryId,
    unit_name: UnitName,
    qty_num: QtyNum,
    qty_den: QtyDen,
    piece_count: z.number().int().min(1).max(100_000).optional(),
    price_total_minor: PriceTotalMinor.optional(),
    confirm_large: z.boolean().optional(),
    confirm_large_price: z.boolean().optional(), // ⚠️ 08 v1.4.8 E5-4
  })
  .strict();

/** ⚠️ 08 v1.4.8 E5-2: the paper bill of a receipt. */
const BillFields = { rounded: z.literal(true).optional(), confirm_bill_difference: z.boolean().optional() };

/** ⚠️ 08 v1.4.5 S1b-5 (T0-14): the open day the sender saw; another one open → `409 other_day_open`. Never in a `replacement`. */
const ExpectedDay = { expected_open_day_id: InventoryId.optional() };

/** ⚠️ 14 v0.3 P-15: "add it again" after `409 SUPPLIER_BILL_SAME`. */
const ConfirmSame = { confirm_same: z.boolean().optional() };

/** ⚠️ 15 v0.3 O-26 (08 row I-3): bad goods, sent back at the door; `charged` = they are in the bill all the same. */
const RefusedLine = z.object({ stock_item_id: InventoryId, unit_name: UnitName, qty_num: QtyNum, qty_den: QtyDen, charged: z.boolean() }).strict();
const PickedOrders = z
  .array(z.object({ order_id: PurchaseOrderId, seen_seq: z.number().int().nonnegative() }).strict())
  .min(1)
  .max(5)
  .refine((o) => new Set(o.map((x) => x.order_id)).size === o.length, 'one entry per order');
const Separate = z.object({ separate: z.literal(true) }).strict();
/** ⚠️ 15 v0.3 O-18, O-23, O-24: the orders these goods are for; `rest` = the day or the end of all their rests, absent = tomorrow or their own later day. */
export const ReceivePurchase = z.union([
  z
    .object({
      orders: PickedOrders,
      rest: z.union([z.object({ due_date: PurchaseDate }).strict(), z.object({ close: PurchaseCloseReason.exclude(['came', 'declined']) }).strict()]).optional(),
    })
    .strict(),
  Separate,
]);
export type ReceivePurchase = z.infer<typeof ReceivePurchase>;

const GoodsFields = { supplier_name_freetext: z.string().max(60).optional(), bill_total_minor: PriceTotalMinor.optional(), ...BillFields };
const GoodsLines = { lines: z.array(ReceiveGoodsLine).min(1).max(20) };

export const ReceiveGoodsPayload = z
  .object({
    ...GoodsFields,
    ...GoodsLines,
    ...ExpectedDay,
    counted_day_id: InventoryId.optional() /* ⚠️ 08 v1.4.8 E5-12 */,
    // ⚠️ 14 v0.3 P-19 (08 row I-1): the supplier, how it is settled, and the note of "Owner paid"
    supplier_id: SupplierId.optional(),
    settle: SupplierSettleChoice.optional(),
    note: ReversalNote.optional(),
    ...ConfirmSame,
    purchase: ReceivePurchase.optional(), // ⚠️ 15 v0.3 O-18
    refused: z.array(RefusedLine).min(1).max(20).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if ((p.supplier_id === undefined) !== (p.settle === undefined)) ctx.addIssue({ code: 'custom', path: ['settle'], message: 'supplier_id and settle go together' });
    if ((p.settle === 'owner') !== (p.note !== undefined)) ctx.addIssue({ code: 'custom', path: ['note'], message: "'owner' needs a note, no other choice takes one" });
    onePerItem(p.lines, ctx, 'lines');
    onePerItem(p.refused ?? [], ctx, 'refused');
    if (p.counted_day_id !== undefined && p.expected_open_day_id !== undefined) ctx.addIssue({ code: 'custom', path: ['counted_day_id'], message: 'not with expected_open_day_id' });
  });
export type ReceiveGoodsPayload = z.infer<typeof ReceiveGoodsPayload>;
export type ReceiveGoodsRequest = z.input<typeof ReceiveGoodsPayload>;

export const InventoryMoveResultLine = z.object({
  stock_item_id: z.string(),
  qty_stock_units: Qty,
  todays_cost: TodaysCostWire.nullable(),
});

export const ReceiveGoodsResult = z.object({
  grn_id: z.string(),
  lines: z.array(InventoryMoveResultLine),
  /** ⚠️ 14 v0.3 P-19: with a supplier: its bill, and the last line of its page */
  bill_id: z.string().optional(),
  seen_seq: z.number().int().optional(),
  /** ⚠️ 15 v0.3 O-20: the order that was made of it afterwards */
  after_order_no: z.number().int().optional(),
  /** what is left to pay of it, an advance they hold taken off (P-11); null = its amount is to follow */
  open_minor: z.number().int().nullable().optional(),
});
export type ReceiveGoodsResult = z.infer<typeof ReceiveGoodsResult>;

// ---------------------------------------------------------------------------------------- §6.2 ReceiveTransfer

export const ReceiveTransferLine = z
  .object({
    stock_item_id: InventoryId,
    unit_name: UnitName,
    qty_num: QtyNum,
    qty_den: QtyDen,
    confirm_large: z.boolean().optional(),
  })
  .strict();

const TransferFields = {
  from_label: z.string().max(40), // S8: ≤ 40
  lines: z.array(ReceiveTransferLine).min(1).max(20),
};

export const ReceiveTransferPayload = z
  .object({ ...TransferFields, ...ExpectedDay })
  .strict()
  .superRefine((p, ctx) => onePerItem(p.lines, ctx, 'lines'));
export type ReceiveTransferPayload = z.infer<typeof ReceiveTransferPayload>;
export type ReceiveTransferRequest = z.input<typeof ReceiveTransferPayload>;

export const ReceiveTransferResult = z.object({ transfer_id: z.string(), lines: z.array(InventoryMoveResultLine) });
export type ReceiveTransferResult = z.infer<typeof ReceiveTransferResult>;

// --------------------------------------------------------------------------------------------- §6.3 RecordWaste

const WasteFields = {
  stage: z.enum(['raw', 'cooked']),
  stock_item_id: InventoryId,
  unit_name: UnitName,
  qty_num: QtyNum,
  qty_den: QtyDen,
  reason: z.enum(WASTE_REASONS),
  note: Note.optional(),
  confirm_large: z.boolean().optional(),
};

function otherNeedsNote(p: { reason: string; note?: string | undefined; stage: string }, ctx: z.RefinementCtx): void {
  // ⚠️ 14 v0.3 I-3: goods go back as they came
  if (p.reason === 'sent_back' && p.stage !== 'raw') ctx.addIssue({ code: 'custom', path: ['reason'], message: 'sent_back only with stage raw' });
  // §3.3: "Waste `reason = 'other'` without `note`" → 400; "any `note` ≤ 200" (no minimum, no trim)
  if (p.reason === 'other' && p.note === undefined) {
    ctx.addIssue({ code: 'custom', path: ['note'], message: "reason 'other' needs a note" });
  }
}

/** ⚠️ Changed by 08d v1.0.1 (Dp-4): `business_day_id` only with `stage: 'cooked'` (raw → 400). */
export const RecordWastePayload = z
  .object({ ...WasteFields, business_day_id: InventoryId.optional(), ...ExpectedDay })
  .strict()
  .superRefine((p, ctx) => {
    otherNeedsNote(p, ctx);
    if (p.business_day_id !== undefined && p.stage !== 'cooked') {
      ctx.addIssue({ code: 'custom', path: ['business_day_id'], message: 'business_day_id only with stage cooked' });
    }
    if (p.business_day_id !== undefined && p.expected_open_day_id !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['expected_open_day_id'], message: 'not with business_day_id' });
    }
  });
export type RecordWastePayload = z.infer<typeof RecordWastePayload>;
export type RecordWasteRequest = z.input<typeof RecordWastePayload>;

export const RecordWasteResult = z.object({
  waste_id: z.string(),
  qty_stock_units: Qty,
  unit_cost: TodaysCostWire.nullable(),
});
export type RecordWasteResult = z.infer<typeof RecordWasteResult>;

// --------------------------------------------------------------------------------------------- §6.4 RecordCount

export const RecordCountEntry = z
  .object({
    stock_item_id: InventoryId,
    qty: z
      .object({ unit_name: UnitName, qty_num: z.number().int().min(0).max(MAX_QTY), qty_den: QtyDen })
      .strict()
      .nullable(), // null = not counted (S9)
    is_estimated: z.boolean().default(false),
    confirm_large: z.boolean().optional(),
  })
  .strict();

/** Dp-12: the screen always sends `business_day_id`; optional on the wire (default for tests / admin, §6.4). */
export const RecordCountPayload = z
  .object({
    business_day_id: InventoryId.optional(),
    entries: z.array(RecordCountEntry).min(1).max(20),
  })
  .strict()
  .superRefine((p, ctx) => onePerItem(p.entries, ctx, 'entries'));
export type RecordCountPayload = z.infer<typeof RecordCountPayload>;
export type RecordCountRequest = z.input<typeof RecordCountPayload>;

/** ⚠️ Changed by 08d v1.0.1 (Dp-7): no `sheet_out_of_date`; `superseded` = S9 same-day recount. */
export const RecordCountResult = z.object({
  business_day_id: z.string(),
  counts: z.array(z.object({ stock_item_id: z.string(), qty_stock_units: Qty.nullable(), superseded: z.boolean() })),
});
export type RecordCountResult = z.infer<typeof RecordCountResult>;

// ---------------------------------------------------------------------------------- §6.5 ReverseInventoryEntry

/** A replacement waste takes the reversed event's day: no `business_day_id` of its own (S19). */
export const WasteReplacement = z.object(WasteFields).strict().superRefine(otherNeedsNote);

/** The reversed command's payload without command fields; matched to the reversed type by the handler (else 400). */
// ⚠️ 08 v1.4.8 E5-8: a receipt's correction says which old line each line was, and which amounts it had seen.
const GoodsReplacement = z
  .object({
    ...GoodsFields,
    lines: z.array(ReceiveGoodsLine.extend({ from_line_no: z.number().int().nullable().optional() }).strict()).min(1).max(20),
    seen_price_event_id: InventoryId.nullable().optional(),
    confirm_price_removed: z.boolean().optional(),
    // ⚠️ 14 v0.3 P-10 (08 row I-2): only when the correction names another supplier; `settle` when it had none
    supplier_id: SupplierId.optional(),
    settle: z.enum(['later', 'petty_cash']).optional(),
    ...ConfirmSame,
    // ⚠️ 15 v0.3 O-29: absent = the order and the bad goods stay as they were; `refused: []` = there were none
    purchase: z.union([z.object({ orders: PickedOrders }).strict(), Separate]).optional(),
    refused: z.array(RefusedLine).max(20).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    onePerItem(p.lines, ctx, 'lines');
    onePerItem(p.refused ?? [], ctx, 'refused');
    const named = p.lines.map((l) => l.from_line_no ?? null);
    named.forEach((n, i) => {
      if (n !== null && named.indexOf(n) !== i) ctx.addIssue({ code: 'custom', path: ['lines', i, 'from_line_no'], message: 'one line per old line' });
    });
  });
export type GoodsReplacement = z.infer<typeof GoodsReplacement>;
const TransferReplacement = z.object(TransferFields).strict().superRefine((p, ctx) => onePerItem(p.lines, ctx, 'lines'));
export const InventoryReplacement = z.union([GoodsReplacement, TransferReplacement, WasteReplacement]);
export type InventoryReplacement = z.infer<typeof InventoryReplacement>;

// ---------------------------------------------------------------------------- ⚠️ 08 v1.4.8 E5-5 PriceReceipt

export const PriceReceiptPayload = z
  .object({
    event_id: InventoryId, // the receipt
    seen_price_event_id: InventoryId.nullable(),
    lines: z.array(z.object({ line_no: z.number().int(), price_total_minor: PriceTotalMinor.nullable(), confirm_large_price: z.boolean().optional() }).strict()).max(20),
    bill_total_minor: PriceTotalMinor.nullable().optional(),
    ...BillFields,
    note: ReversalNote.optional(),
    ...ConfirmSame,
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.lines.length === 0 && p.bill_total_minor === undefined) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'a line or a bill total' });
    p.lines.forEach((l, i) => {
      if (p.lines.findIndex((o) => o.line_no === l.line_no) !== i) ctx.addIssue({ code: 'custom', path: ['lines', i, 'line_no'], message: 'one entry per line' });
    });
  });
export type PriceReceiptPayload = z.infer<typeof PriceReceiptPayload>;
export type PriceReceiptRequest = z.input<typeof PriceReceiptPayload>;

export const PriceReceiptResult = z.object({
  event_id: z.string(),
  price_event_id: z.string(),
  items: z.array(z.object({ stock_item_id: z.string(), before: TodaysCostWire.nullable(), after: TodaysCostWire.nullable() })),
});
export type PriceReceiptResult = z.infer<typeof PriceReceiptResult>;

export const ReverseInventoryEntryPayload = z
  .object({
    event_id: InventoryId,
    note: ReversalNote,
    replacement: InventoryReplacement.optional(),
  })
  .strict();
export type ReverseInventoryEntryPayload = z.infer<typeof ReverseInventoryEntryPayload>;
export type ReverseInventoryEntryRequest = z.input<typeof ReverseInventoryEntryPayload>;

/** ⚠️ Changed by 08d v1.0.1 (Dp-2, Dp-7): the replacement's handler-minted id, no `replacement_event_id`, no `sheet_out_of_date`. */
export const ReplacementRef = z.union([
  z.object({ grn_id: z.string() }).strict(),
  z.object({ transfer_id: z.string() }).strict(),
  z.object({ waste_id: z.string() }).strict(),
]);
export const ReverseInventoryEntryResult = z.object({
  reversed_event_id: z.string(),
  replacement_ref: ReplacementRef.optional(),
  items: z.array(z.object({ stock_item_id: z.string(), todays_cost: TodaysCostWire.nullable() })),
});
export type ReverseInventoryEntryResult = z.infer<typeof ReverseInventoryEntryResult>;

// ----------------------------------------------------------------------------------------- §6.7 CloseDailySheet

/** ⚠️ Changed by 08d v1.0.1 (Dp-7): no `supersedes` / `note` (08d-3); `.strict()` refuses them. */
export const CloseDailySheetPayload = z
  .object({
    business_day_id: InventoryId,
    confirm_moves_after_count: z.boolean().optional(),
  })
  .strict();
export type CloseDailySheetPayload = z.infer<typeof CloseDailySheetPayload>;

export const FlagSummary = z.object({
  over: z.number().int().nonnegative(),
  under: z.number().int().nonnegative(),
  unreliable: z.number().int().nonnegative(),
  ok: z.number().int().nonnegative(),
});
export type FlagSummary = z.infer<typeof FlagSummary>;

export const CloseDailySheetResult = z.object({
  event_id: z.string(),
  business_day_id: z.string(),
  items: z.array(DailySheetItem),
  flag_summary: FlagSummary,
  uncalculated: z.array(UncalculatedEntry).optional(), // ⚠️ 08 v1.4.6 E3-11
});
export type CloseDailySheetResult = z.infer<typeof CloseDailySheetResult>;

// ------------------------------------------------------------------- §6.6 GET /queries/inventory-day (device)

export const InventoryDayQuery = z.object({ business_day_id: InventoryId.optional() });

export const InventoryCountWire = z.object({
  qty_stock_units: Qty.nullable(),
  is_estimated: z.boolean(),
  counted_by_name: z.string().nullable(),
  counted_at: z.number().int(),
});
export type InventoryCountWire = z.infer<typeof InventoryCountWire>;

/** A unit the item can be entered in (08a resolveUnit): num / den stock units per unit, decimal strings (BIGINT). */
export const InventoryUnitWire = z.object({ unit_name: z.string(), num: DecimalString, den: DecimalString });

/** ⚠️ 08 v1.4.8 E5-11: an item's latest priced delivery: the amount and quantity behind `display_per`. */
export const LastDeliveryWire = z.object({
  display_per: TodaysCostWire.shape.display_per,
  business_date: InventoryBusinessDate,
  price_total_minor: DecimalString,
  qty_stock_units: Qty,
});
export type LastDeliveryWire = z.infer<typeof LastDeliveryWire>;

/** ⚠️ 08 v1.4.6 E3-1 */
export const CountOnlyReason = z.enum(['no_recipe', 'recipe_incomplete', 'uses_no_counted_ingredient']);
export type CountOnlyReason = z.infer<typeof CountOnlyReason>;

export const InventoryDayResponse = z.object({
  business_day_id: z.string(),
  business_date: InventoryBusinessDate,
  day_state: z.enum(['open', 'closed']),
  sheet: z.object({ event_id: z.string(), flag_summary: FlagSummary, out_of_date: z.boolean() }).nullable(),
  /**
   * G-18 (a): only when the shown day is open, the latest closed business day with no sheet and no later sheet (the
   * day a Close daily sheet would still be taken for); else null.
   */
  closable_day: z.object({ business_day_id: z.string(), business_date: InventoryBusinessDate }).nullable(),
  /** ⚠️ 08 v1.4.6 E3-12: a later day has opened: a count of this one is an estimate (E3-10) */
  next_day_open: z.boolean(),
  required_frozen: z.boolean(),
  no_longer_tracked: z.array(z.string()),
  a_items: z.array(
    z.object({
      stock_item_id: z.string(),
      name: z.string(),
      code: z.string().nullable(),
      kind: z.enum(['ingredient', 'packet']),
      stock_unit: Unit,
      units: z.array(InventoryUnitWire),
      must_weigh_on_receipt: z.boolean(),
      track_piece_count: z.boolean(),
      todays_cost: TodaysCostWire.nullable(),
      received: z.number().int(),
      received_pieces: z.number().int(),
      transfer_in: z.number().int(),
      user_waste_raw: z.number().int(),
      count: InventoryCountWire.nullable(),
      moves_after_count: z.boolean(),
      last_delivery: LastDeliveryWire.nullable(), // ⚠️ 08 v1.4.8 E5-11
    }),
  ),
  cooked_items: z.array(
    z.object({
      stock_item_id: z.string(),
      name: z.string(),
      stock_unit: Unit,
      user_waste: z.number().int(),
      count: InventoryCountWire.nullable(),
      moves_after_count: z.boolean(),
      /** ⚠️ 08 v1.4.6 E3-1: counted, in no calculation: why; null = linked */
      count_only: CountOnlyReason.nullable(),
    }),
  ),
  /** ⚠️ 08 v1.4.6 E3-12: the ingredients and packets that are not counted daily: received and wasted, on no sheet */
  other_items: z.array(
    z.object({
      stock_item_id: z.string(),
      name: z.string(),
      code: z.string().nullable(),
      kind: z.enum(['ingredient', 'packet']),
      stock_unit: Unit,
      units: z.array(InventoryUnitWire),
      must_weigh_on_receipt: z.boolean(),
      track_piece_count: z.boolean(),
      received: z.number().int(),
      received_pieces: z.number().int(),
      transfer_in: z.number().int(),
      user_waste_raw: z.number().int(),
      last_delivery: LastDeliveryWire.nullable(),
    }),
  ),
  /** ⚠️ 15 v0.3 O-2, I-1: counted once a week, outside the sheet (each is in `other_items` too) */
  weekly_items: z.array(
    z.object({
      stock_item_id: z.string(),
      name: z.string(),
      stock_unit: Unit,
      units: z.array(InventoryUnitWire),
      /** 1 = Monday … 7 */
      count_weekday: z.number().int().min(1).max(7),
      /** this day's count */
      count: InventoryCountWire.nullable(),
      /** the last count that holds a number, of a day before this one */
      last_count: z.object({ business_date: InventoryBusinessDate, qty_stock_units: z.number().int().nonnegative() }).nullable(),
    }),
  ),
  dropped: z.number().int().nonnegative(),
  my_entries: z.array(
    z.object({
      event_id: z.string(),
      type: z.enum(['GoodsReceived', 'StockTransferReceived', 'WasteRecorded', 'CountRecorded']),
      summary: z.string(),
      reversible: z.boolean(),
    }),
  ),
});
export type InventoryDayResponse = z.infer<typeof InventoryDayResponse>;

// --------------------------------------------- ⚠️ 08 v1.4.8 E5-10 GET /queries/receipts (device): deliveries and bills

export const ReceiptsQuery = z.object({
  show: z.enum(['missing', 'all']).default('missing'),
  event_id: InventoryId.optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ReceiptsQuery = z.infer<typeof ReceiptsQuery>;

export const ReceiptWire = z.object({
  event_id: z.string(),
  business_day_id: z.string(),
  business_date: InventoryBusinessDate,
  supplier: z.string().nullable(),
  received_by_name: z.string().nullable(),
  received_at: z.number().int(),
  already_counted: z.boolean(),
  price_event_id: z.string().nullable(),
  priced_by_name: z.string().nullable(),
  priced_at: z.number().int().nullable(),
  bill_total_minor: DecimalString.nullable(),
  rounded: z.boolean(),
  /** the one amount of the delivery: the bill total, else the sum when every line has an amount */
  amount_minor: DecimalString.nullable(),
  reversible: z.boolean(),
  /** ⚠️ 14 v0.3 I-2: its bill as it stands now; null = from before the list of suppliers */
  bill: z
    .object({ bill_id: z.string(), supplier_id: z.string().nullable(), settle: z.enum(['later', 'counter', 'owner', 'petty_cash']), sent_back_minor: z.number().int(), paid_minor: z.number().int() })
    .nullable(),
  /** ⚠️ 15 v0.3 I-3: the orders picked for it, or the one made of it afterwards; null = from before 8B */
  purchase: z
    .object({ orders: z.array(z.object({ order_id: z.string(), order_no: z.number().int(), last_seq: z.number().int() })), after: z.object({ order_id: z.string(), order_no: z.number().int() }).nullable() })
    .nullable(),
  refused: z.array(z.object({ stock_item_id: z.string(), name: z.string(), stock_unit: Unit, unit_name: z.string(), qty_num: z.number().int(), qty_den: z.number().int(), qty_stock_units: Qty, charged: z.boolean() })),
  lines: z.array(
    z.object({
      line_no: z.number().int(),
      stock_item_id: z.string(),
      name: z.string(),
      stock_unit: Unit,
      unit_name: z.string(),
      qty_num: z.number().int(),
      qty_den: z.number().int(),
      conv_num: z.number().int(),
      conv_den: z.number().int(),
      qty_stock_units: Qty,
      piece_count: z.number().int().nullable(),
      price_total_minor: DecimalString.nullable(),
      last_delivery: LastDeliveryWire.nullable(),
    }),
  ),
});
export type ReceiptWire = z.infer<typeof ReceiptWire>;
export const ReceiptsResponse = z.object({ total: z.number().int().nonnegative(), receipts: z.array(ReceiptWire), next_cursor: z.string().nullable() });
export type ReceiptsResponse = z.infer<typeof ReceiptsResponse>;

// ------------------------------------------- §6.8 GET /queries/daily-sheets?from=&to= (device; Dp-9: last 14 default)

export const DailySheetsQuery = z.object({ from: InventoryBusinessDate.optional(), to: InventoryBusinessDate.optional() });

export const DailySheetsResponse = z.object({
  sheets: z.array(
    z.object({
      business_day_id: z.string(),
      business_date: InventoryBusinessDate,
      flag_summary: FlagSummary,
      out_of_date: z.boolean(),
      closed_by: z.string().nullable(),
      closed_at: z.number().int(),
    }),
  ),
});
export type DailySheetsResponse = z.infer<typeof DailySheetsResponse>;

// ------------------------------------------- §6.9 GET /queries/daily-sheet?business_day_id= (device; Dp-9, Dp-10)

export const DailySheetQuery = z.object({ business_day_id: InventoryId });

/** The current sheet + the period's moves (piece_count, reversed lines and replacements marked) + counts with
 *  "counted by". No supersedes history in the pilot (Dp-7). */
export const DailySheetResponse = z.object({
  event_id: z.string(),
  sheet: DailySheetClosedPayload,
  closed_by: z.string().nullable(),
  closed_at: z.number().int(),
  moves: z.array(
    z.object({
      event_id: z.string(),
      event_type: z.enum(['GoodsReceived', 'StockTransferReceived', 'WasteRecorded']),
      stage: z.enum(['raw', 'cooked']).nullable(),
      stock_item_id: z.string(),
      qty_stock_units: Qty,
      piece_count: z.number().int().nullable(),
      unit_cost_micro: DecimalString.nullable(),
      unit_cost_source: z.enum(['mwa', 'menu']).nullable(),
      reversed: z.boolean(),
      replaces_event_id: z.string().nullable(),
      recorded_by_name: z.string().nullable(),
      recorded_at: z.number().int(),
    }),
  ),
  counts: z.array(
    z.object({
      stock_item_id: z.string(),
      qty_stock_units: Qty.nullable(),
      is_estimated: z.boolean(),
      counted_by_name: z.string().nullable(),
      counted_at: z.number().int(),
    }),
  ),
});
export type DailySheetResponse = z.infer<typeof DailySheetResponse>;
