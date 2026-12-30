import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PurchaseDate, PurchaseLineId, PurchaseOrderId, PurchaseQty, PurchaseRateMinor, PurchaseRatePer, PurchaseSentBy, PurchaseSupplierId, ratePerFits } from './parts.js';

// 15 v0.3 O-9 – O-11: an order as it was sent, whole: a new version writes all of it again. `waits` = above the limit and
// sent by somebody who may not approve it: nobody has told the supplier yet.
export const PurchaseOrderSentPayload = z
  .object({
    order_id: PurchaseOrderId,
    order_no: z.number().int().min(1),
    version: z.number().int().min(1),
    supplier_id: PurchaseSupplierId,
    due_date: PurchaseDate,
    lines: z
      .array(
        z
          .object({
            order_line_id: PurchaseLineId,
            stock_item_id: z.string().min(1),
            name: z.string().min(1),
            stock_unit: z.enum(['piece', 'g', 'ml']),
            proposed_qty: z.number().int().min(0).nullable(),
            qty: PurchaseQty,
            rate_minor: PurchaseRateMinor.optional(),
            rate_per: PurchaseRatePer.optional(),
          })
          .strict()
          .refine(ratePerFits, { message: 'a rate per the unit of the item', path: ['rate_per'] }),
      )
      .min(1)
      .max(20),
    by: PurchaseSentBy,
    waits: z.boolean(),
  })
  .strict()
  .refine((p) => new Set(p.lines.map((l) => l.stock_item_id)).size === p.lines.length && new Set(p.lines.map((l) => l.order_line_id)).size === p.lines.length, { message: 'one line per item', path: ['lines'] });
export type PurchaseOrderSentPayload = z.infer<typeof PurchaseOrderSentPayload>;

export const PurchaseOrderSent = defineEvent({ eventType: 'PurchaseOrderSent', version: 1, payload: PurchaseOrderSentPayload });
