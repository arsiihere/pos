import { z } from 'zod';
import { DisplayPerWire } from './inventory.js';

// 15 v0.3 O-1, O-3 (S-7): how one item is ordered at one branch: its limits, what is added for safety and its suppliers in
// the owner's order. Every quantity is in the item's stock unit (g, ml, piece).

const Unit = z.enum(['g', 'ml', 'piece']);
export const ORDERING_QTY_MAX = 1_000_000_000;
export const ORDERING_SUPPLIERS_MAX = 10;
export const ORDERING_LEAD_DAYS_MAX = 14;
export const ORDERING_LEAD_DAYS_PRESET = 1;
export const ORDERING_SAFETY_BP_MAX = 5_000;
/** O-3: what an item without its own `safety_bp` gets */
export const ORDERING_SAFETY_BP_PRESET = 1_000;
/** 15 v0.4 O-45 */
export const ORDERING_KEEP_DAYS_MAX = 90;

const MinQty = z.number().int().min(0).max(ORDERING_QTY_MAX).nullable();
const Qty = z.number().int().min(1).max(ORDERING_QTY_MAX).nullable();
const SafetyBp = z.number().int().min(0).max(ORDERING_SAFETY_BP_MAX).nullable();
const KeepDays = z.number().int().min(1).max(ORDERING_KEEP_DAYS_MAX).nullable();
const LeadDays = z.number().int().min(0).max(ORDERING_LEAD_DAYS_MAX);

export const PutStockOrderingBody = z
  .object({
    expected_version: z.string().min(1),
    /** the unit the numbers were typed in; another one than the item's now → 409 CONFIG_STALE */
    stock_unit: Unit,
    min_qty: MinQty,
    max_qty: Qty,
    safety_bp: SafetyBp,
    /** ⚠️ 15 v0.4 O-45: "Enough for how many days?"; only for "Money in stock", the hub never gets it */
    keep_days: KeepDays,
    /** the first choice first */
    suppliers: z
      .array(z.object({ supplier_id: z.string().min(1).max(64), pack_qty: Qty.default(null), lead_days: LeadDays.default(ORDERING_LEAD_DAYS_PRESET) }).strict())
      .max(ORDERING_SUPPLIERS_MAX)
      .refine((list) => new Set(list.map((s) => s.supplier_id)).size === list.length, { message: 'a supplier stands once in the list' }),
  })
  .strict()
  .refine((b) => (b.min_qty === null) === (b.max_qty === null), { path: ['min_qty'], message: 'both limits or neither' })
  .refine((b) => b.min_qty === null || b.max_qty === null || b.max_qty > b.min_qty, { path: ['max_qty'], message: 'max_qty must be above min_qty' });
export type PutStockOrderingRequest = z.input<typeof PutStockOrderingBody>;
export type PutStockOrderingInput = z.output<typeof PutStockOrderingBody>;

/** That supplier's own last delivery of the item with an amount (R16); null = none is known here: "No rate yet", never 0. */
export const LastRateWire = z.object({ business_date: z.string(), display_per: DisplayPerWire }).nullable();
export type LastRateWire = z.infer<typeof LastRateWire>;

export const StockOrderingWire = z.object({
  stock_item_id: z.string(),
  branch_id: z.string(),
  /** the item's unit now */
  stock_unit: Unit,
  /** the unit the stored numbers were typed in; null = nothing is stored */
  typed_unit: Unit.nullable(),
  /** limits, a safety or packs typed in another unit than the item has now: the hub ignores the row, "Enter the limits again" */
  unit_changed: z.boolean(),
  min_qty: MinQty,
  max_qty: Qty,
  /** null = the preset */
  safety_bp: SafetyBp,
  /** null = not set */
  keep_days: KeepDays,
  suppliers: z.array(
    z.object({
      supplier_id: z.string(),
      name: z.string(),
      /** 14 P-4: false = he keeps his place here and gets no order until he is used again */
      active: z.boolean(),
      pack_qty: Qty,
      lead_days: LeadDays,
      last_rate: LastRateWire,
    }),
  ),
  /** the branch's other suppliers in use; those who brought the item first, then by name */
  not_listed: z.array(z.object({ supplier_id: z.string(), name: z.string(), brought: z.boolean(), last_rate: LastRateWire })),
  version: z.string(),
});
export type StockOrderingWire = z.infer<typeof StockOrderingWire>;
export const StockOrderingResponse = z.object({ data: z.object({ ordering: StockOrderingWire }) });
