import { z } from 'zod';

// 08 v1.4 Part D §5.3: pieces shared by the six inventory event schemas (stream 'inventory', S1). Frozen v1 shapes:
// any field change is a new version (D46). µ-minor and _minor values are decimal strings; quantities are integers.

export const InventoryId = z.string().min(1);
/** `YYYY-MM-DD` (01a business date, the day's label; C1). */
export const InventoryBusinessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** §5.3: µ-minor and _minor values, `z.string().regex(/^-?\d+$/)`. */
export const DecimalString = z.string().regex(/^-?\d+$/);
/** §3.3: quantities ≤ 10⁹. */
export const MAX_QTY = 1_000_000_000;
export const QTY_DEN_MAX = 1_000_000;

/** S3: the entered quantity and the conversion used (frozen), as the command received and resolved them. */
export const EnteredQty = {
  unit_name: z.string().min(1),
  qty_num: z.number().int().min(1).max(MAX_QTY),
  qty_den: z.number().int().min(1).max(QTY_DEN_MAX),
  conv_num: z.number().int().positive(),
  conv_den: z.number().int().positive(),
};
/** S3: ≥ 1 for receipts / transfers / waste. */
export const MoveStockUnits = z.number().int().min(1).max(MAX_QTY);
/** §3.3: 1 … 20 lines per command; line_no is the line's place. */
export const LineNo = z.number().int().min(1).max(20);

/** S2 / v0.3 M-5: a day's frozen required set. */
export const RequiredSet = z
  .object({ a_item_ids: z.array(InventoryId), cooked_item_ids: z.array(InventoryId) })
  .strict();

/** S6, S8, S11: who priced a frozen cost. */
export const UnitCostSource = z.enum(['mwa', 'menu']);
