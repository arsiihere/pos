import type { Unit } from '@pos/domain';
import { z } from 'zod';

// 08 v1.4 Part D §5.3: pieces shared by the six inventory event schemas (stream 'inventory', S1). Frozen v1 shapes:
// any field change is a new version (D46). µ-minor and _minor values are decimal strings; quantities are integers.

export const InventoryId = z.string().min(1);
/** `YYYY-MM-DD` (01a business date, the day's label; C1). */
export const InventoryBusinessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** §5.3: µ-minor and _minor values, `z.string().regex(/^-?\d+$/)`. */
const DECIMAL = /^-?\d+$/;
export const DecimalString = z.string().regex(DECIMAL);
/** A §5.3 decimal string whose value is in [min, max] (zod 4 runs a refine even after the regex failed: guard it). */
const decimalIn = (min: bigint, max: bigint) => (s: string) => DECIMAL.test(s) && BigInt(s) >= min && BigInt(s) <= max;
/** S5, §3.3: `price_total_minor` 1 … 10¹⁰, a §5.3 decimal string (any string of that regex in range, "01" included). */
export const PriceTotalMinor = DecimalString.refine(decimalIn(1n, 10_000_000_000n), {
  message: 'price_total_minor 1 … 10^10',
});
/** S16: `inventory_variance_value_minor` 0 … 10⁸, frozen by the close (a §5.3 decimal string in range). */
export const SettingsValueMinor = DecimalString.refine(decimalIn(0n, 100_000_000n), {
  message: 'value_minor 0 … 10^8',
});
/** §5.3: "quantities are `number` (≤ 10⁹)"; §5.2: "quantities stay `INTEGER` (≤ 10⁹)". */
export const MAX_QTY = 1_000_000_000;
/** §5.3 / §5.2: a quantity with no lower bound stated (sheet figures, result wires). */
export const Qty = z.number().int().max(MAX_QTY);
export const QTY_DEN_MAX = 1_000_000;

/** S3: the entered quantity and the conversion used (frozen), as the command received and resolved them. */
export const EnteredQty = {
  unit_name: z.string().min(1),
  qty_num: z.number().int().min(1).max(MAX_QTY),
  qty_den: z.number().int().min(1).max(QTY_DEN_MAX),
  conv_num: z.number().int().positive(),
  conv_den: z.number().int().positive(),
};
/** G-7 (b): the item's stock unit, frozen on every inventory event line (the hub fills it from the snapshot at record
 * time; command wires never carry it). A unit change restarts the MWA / on_hand fold (domain `mwa.ts`). */
export const StockUnit = z.enum(['g', 'ml', 'piece'] as const satisfies readonly Unit[]);

/** S3: ≥ 1 for receipts / transfers / waste. */
export const MoveStockUnits = z.number().int().min(1).max(MAX_QTY);
/** §5.3: `line_no`, the line's place. Part D states no range for it (§3.3's 1 … 20 is the lines array's length). */
export const LineNo = z.number().int();

/** S2 / v0.3 M-5: a day's frozen required set. */
export const RequiredSet = z
  .object({ a_item_ids: z.array(InventoryId), cooked_item_ids: z.array(InventoryId) })
  .strict();

/**
 * ⚠️ 08 v1.4.6 E3-3: what a prepared item touches (its recipe exploded for 1, A-items only): `usage` the A-items it uses,
 * `partial` the A-items left out of it (a missing yield, …), `all` = incomplete with nothing named, so any A-item.
 */
export const Reach = z.object({ usage: z.array(InventoryId), partial: z.array(InventoryId), all: z.literal(true).optional() }).strict();
export type Reach = z.infer<typeof Reach>;
/** E3-3: a reach with its prepared item. Always written from v1.4.6 on (`[]` = none linked); absent = not known. */
export const CookedReach = z.array(Reach.extend({ stock_item_id: InventoryId }).strict());
export type CookedReach = z.infer<typeof CookedReach>;

/** S6, S8, S11: who priced a frozen cost. */
export const UnitCostSource = z.enum(['mwa', 'menu']);

/** S6 `todaysCost` is one value — `{ unit_cost_micro, source }` or none — so a frozen cost is both fields or neither
 * (S8 "null / null", S11, S13). For a `.strict()` object's `.superRefine`. */
export function costPairIssue(v: { unit_cost_micro: string | null; unit_cost_source: string | null }, ctx: z.RefinementCtx): void {
  if ((v.unit_cost_micro === null) !== (v.unit_cost_source === null))
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['unit_cost_source'], message: 'unit_cost_micro and unit_cost_source are both null or both set' });
}
