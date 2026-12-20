// ⚠️ 05 v1.0.101 row FB-10 (05-Q1, owner 2026-12-20): `FiscalizeLater { invoice_id }` — a "Final bill" (system only)
// invoice is sent to the branch's tax authority later ("Send to {AUTHORITY}" on a closed invoice in the bill history;
// late uploads are normal in Pakistan, a week later is common). Device staff session, `fiscalize-invoice-later`.
// Refusals, in order, nothing written (FB-10):
//   unknown invoice → 404 INVOICE_NOT_FOUND
//   a credit invoice → 409 FISCALIZE_LATER_INVALID { reason: 'credit' }
//   already sent (its outbox row is not `not_required`: Final with the authority, or sent later before) → { changed: false }
//   the branch's adapter is `none` or before `switched_at` → 422 FISCAL_NOT_AVAILABLE
//   the invoice already has a credit (reopened or returned) → 409 FISCALIZE_LATER_INVALID { reason: 'credited' }
//   a payment with no authority code in the invoice's snapshot (05-Q4) → 422 PAYMENT_MODE_NOT_FISCAL
// Else `InvoiceFiscalizedLater` on the invoice's bill stream; the billing fold turns the outbox row `pending`.
// Invoice numbers (lead ruling 2026-12-20, floor B-1): this command takes no invoice number at all — the invoice
// keeps its own; it never reaches `nextInvoiceNumber`, and no MAX+1 site exists here (test FB-t9b).
// Statements: the invoice + outbox + its event + a credit + the open day, 1 read; the append.
import { DomainError } from '@pos/domain';
import { draftOf, InvoiceFiscalizedLater, InvoiceFiscalizedLaterPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { hubBilling } from '../defaults.js';
import { NONE_ADAPTER_KEY } from '../fiscal/none.js';

export const FiscalizeLaterPayload = z.object({ invoice_id: z.string().min(1) }).strict();

const READ = `
  SELECT i.series, i.bill_id, i.invoice_ref, i.total_minor, i.tax_minor, i.business_date AS issued_business_date,
         o.state AS outbox_state, e.payload AS event_payload,
         EXISTS (SELECT 1 FROM invoices c WHERE c.ref_invoice_id = i.invoice_id) AS credited,
         (SELECT business_date FROM billing_day WHERE k = 1) AS today
    FROM invoices i
    LEFT JOIN fiscal_outbox o ON o.invoice_id = i.invoice_id
    LEFT JOIN events e ON e.branch_id = ? AND e.seq = o.ord
   WHERE i.invoice_id = ?`;

interface Row {
  series: 'sale' | 'credit';
  bill_id: string;
  invoice_ref: string;
  total_minor: number;
  tax_minor: number;
  issued_business_date: string;
  outbox_state: string | null;
  event_payload: string | null;
  credited: 0 | 1;
  today: string | null;
}

export function fiscalizeLaterCommand() {
  return defineCommand({
    commandType: 'FiscalizeLater',
    payloadSchema: FiscalizeLaterPayload,
    sessionKind: 'device',
    permission: 'fiscalize-invoice-later',
    handle(ctx, payload) {
      const r = ctx.tx.db.prepare(READ).get(ctx.tx.branchId, payload.invoice_id) as Row | undefined; // 1
      if (r === undefined) throw new DomainError('INVOICE_NOT_FOUND', { invoice_id: payload.invoice_id });
      if (r.series === 'credit') throw new DomainError('FISCALIZE_LATER_INVALID', { reason: 'credit' });
      if (r.outbox_state !== null && r.outbox_state !== 'not_required') return { events: [], result: { changed: false } };

      const config = branchConfig();
      if (config === null) throw new DomainError('FISCAL_NOT_AVAILABLE', {});
      const billing = hubBilling(config);
      const f = billing.settings.fiscal;
      const now = ctx.clock.branchNow();
      const afterSwitch = f.switched_at === null || now >= Date.parse(f.switched_at);
      if (billing.jurisdiction.adapter_key === NONE_ADAPTER_KEY || !afterSwitch) throw new DomainError('FISCAL_NOT_AVAILABLE', {});
      if (r.credited === 1) throw new DomainError('FISCALIZE_LATER_INVALID', { reason: 'credited' });

      const issued = r.event_payload === null ? null : (JSON.parse(r.event_payload) as { fiscal?: { payment_codes?: Array<{ payment_id: string; authority_code: string | null }> } });
      const missing = issued?.fiscal?.payment_codes?.find((c) => c.authority_code === null);
      if (missing !== undefined) throw new DomainError('PAYMENT_MODE_NOT_FISCAL', { payment_id: missing.payment_id });
      if (r.today === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');

      const pos_id = f.device_pos_ids.find((d) => d.device_id === ctx.actor.deviceId)?.pos_id ?? f.default_pos_id;
      const event = InvoiceFiscalizedLaterPayload.parse({
        invoice_id: payload.invoice_id,
        jurisdiction_id: billing.jurisdiction.jurisdiction_id,
        adapter_key: billing.jurisdiction.adapter_key,
        pos_id,
        business_date: r.today,
        invoice_no: r.invoice_ref,
        gross_minor: r.total_minor,
        tax_minor: r.tax_minor,
        issued_business_date: r.issued_business_date,
      });
      ctx.tx.append([
        draftOf(InvoiceFiscalizedLater, { stream_type: 'bill', stream_id: r.bill_id, payload: event, occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId }),
      ]);
      return { events: [], result: { changed: true } };
    },
  });
}

export function registerFiscalizeLater(app: FastifyInstance): void {
  commandRegistry(app).register(fiscalizeLaterCommand());
}
