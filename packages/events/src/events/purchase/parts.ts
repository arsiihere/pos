import { z } from 'zod';
import { SupplierDate, SupplierId } from '../supplier/parts.js';

// 15 v0.3 §5: pieces shared by the purchase order events (stream 'purchase', stream_id = order_id). Ids, item names and
// units as they were, amounts: no supplier's name, no phone, no free text.
export const PurchaseOrderId = z.string().min(1).max(64);
export const PurchaseLineId = z.string().min(1).max(64);
export const PurchaseDate = SupplierDate;
export const PurchaseSupplierId = SupplierId;
/** in the item's stock unit: g, ml or piece */
export const PurchaseQty = z.number().int().min(1).max(1_000_000_000);
/** O-9: told the supplier how */
export const PurchaseSentBy = z.enum(['print', 'copy', 'phone']);
/** O-13; `declined` = not approved (O-10) */
export const PurchaseCloseReason = z.enum(['had_none', 'elsewhere', 'not_needed', 'was_bad', 'came', 'declined']);
export type PurchaseCloseReason = z.infer<typeof PurchaseCloseReason>;
/** per kg, litre or piece, by the item's unit */
export const PurchaseRatePer = z.enum(['kg', 'l', 'piece']);
export const PurchaseRateMinor = z.number().int().min(1).max(1_000_000_000_000);

const PER = { g: 'kg', ml: 'l', piece: 'piece' } as const;
/** a rate and what it is per come together, and fit the unit */
export const ratePerFits = (l: { stock_unit: 'g' | 'ml' | 'piece'; rate_minor?: number | undefined; rate_per?: string | undefined }): boolean =>
  l.rate_minor === undefined ? l.rate_per === undefined : l.rate_per === PER[l.stock_unit];
