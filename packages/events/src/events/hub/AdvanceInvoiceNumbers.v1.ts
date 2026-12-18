import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 05 v1.0.97 row B-1 (10 v0.19 A24e, §4.3 B-1): the invoice number floors per series, written by 10's restore Confirm
// in the same transaction as `RestoreConfirmed` (stream hub, id branch_id). Folded by `billing` into
// `invoice_number_floors`, its only writer; `nextInvoiceNumber` reads next = max(MAX(number), floor) + 1. B13: the one
// gap per restore is explained by this event.
export const AdvanceInvoiceNumbersPayload = z
  .object({
    reason: z.literal('restore'),
    floors: z
      .object({
        sale: z.number().int().nonnegative(),
        credit: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();
export type AdvanceInvoiceNumbersPayload = z.infer<typeof AdvanceInvoiceNumbersPayload>;

export const AdvanceInvoiceNumbers = defineEvent({ eventType: 'AdvanceInvoiceNumbers', version: 1, payload: AdvanceInvoiceNumbersPayload });
