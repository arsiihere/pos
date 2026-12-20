import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// ⚠️ 05 v1.0.101 row FB-10 (05-Q1, owner 2026-12-20): a "Final bill" (system only) invoice sent to the branch's tax
// authority later. Stream `bill` (the invoice's bill). The branch's current authority snapshot at the time it is sent:
// the billing fold turns the invoice's `fiscal_outbox` row from `not_required` into `pending` with these values and
// `queued_at` = the event's time; the fiscal worker then sends it like any row (B20). Ids, codes, dates and the invoice's own number and amounts (no buyer data, no text).
export const InvoiceFiscalizedLaterPayload = z
  .object({
    invoice_id: z.string(),
    jurisdiction_id: z.string(),
    adapter_key: z.string(),
    pos_id: z.string().nullable(),
    /** the business day it was sent on (FB-3: an invoice of an earlier day counts as "Sent later" on this day's Z) */
    business_date: z.string(),
    // for the audit row and the Z's `sent_later` line without a second read (FB-6, FB-3): the invoice's own facts
    invoice_no: z.string(),
    gross_minor: z.number().int(),
    tax_minor: z.number().int(),
    issued_business_date: z.string(),
    // ⚠️ 05 v1.0.103 FB-13 (2) (R29 additive): set when a manager's approve of the `fiscalize_later` request applies it —
    // the request's alert id, its requester and the answerer; absent on a direct send
    alert_id: z.string().optional(),
    requester_staff_id: z.string().optional(),
    approver_staff_id: z.string().optional(),
  })
  .strict();
export type InvoiceFiscalizedLaterPayload = z.infer<typeof InvoiceFiscalizedLaterPayload>;

export const InvoiceFiscalizedLater = defineEvent({ eventType: 'InvoiceFiscalizedLater', version: 1, payload: InvoiceFiscalizedLaterPayload });
