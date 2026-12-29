// 14 v0.3 P-42 `PrintSupplierStatement`: the statement on the report printer, the rows of the screen. A print, no event.
// No printer routed → `printed: false` (as PrintShiftReport). Urdu is a picture, which the 58 mm paper does not take:
// there the paper is English. On 80 mm an English paper with words typed in Urdu is a picture too (08e P7B-07).
import { currencyExponent, currencyText, DomainError, formatMoney, isUrduText, printablePart, statementDoc } from '@pos/domain';
import { PrintSupplierStatementPayload, STATEMENT_PRINT_MAX_ROWS } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { activePrinter } from '../../billing/commands/print-check-bill.js';
import type { PrintReportResult } from '../../billing/commands/print-report.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { billPrinterFor, printDocument } from '../../print/api.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { supplierStatement } from '../queries/suppliers.js';

export function registerPrintSupplierStatement(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'PrintSupplierStatement',
      payloadSchema: PrintSupplierStatementPayload,
      sessionKind: 'device',
      permission: 'manage-suppliers',
      handle(ctx, { lang, ...q }): { events: []; result: PrintReportResult } {
        const { db } = ctx.tx;
        const config = branchConfig();
        const s = supplierStatement({ db, directory: ctx.directory, state: ctx.state, branchConfig: config, now: ctx.clock.branchNow() }, ctx.actor.staffId!, q);
        if (s.rows.length > STATEMENT_PRINT_MAX_ROWS) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'from', message: `more than ${STATEMENT_PRINT_MAX_ROWS} lines: a shorter period` }] });
        const routed = billPrinterFor(db, { report: true });
        const printer = routed === null ? null : activePrinter(db, routed);
        if (printer === null) return { events: [], result: { printed: false, job_id: null, printer_name: null } };
        const currency = config?.currency_code ?? 'PKR';
        const number = (minor: number): string => formatMoney(minor, currencyExponent(currency));
        const cols = printer.paper_width_mm === 58 ? 32 : 48;
        const doc = statementDoc(
          { ...s, supplier_name: s.supplier.name },
          { lang: cols === 32 ? 'en' : lang, number, money: (minor) => `${currencyText(currency)} ${number(minor)}` },
          cols,
          (text) => {
            const p = printablePart(text);
            return p.lost && isUrduText(text) ? `${p.text} (Urdu)`.trim() : p.text; // P7B-07: only the 58 mm paper leaves them out, and says so
          },
        );
        const { job_id } = printDocument(ctx.tx, printer.printer_id, doc, { kind_label: 'Supplier statement' });
        return { events: [], result: { printed: true, job_id, printer_name: printer.name } };
      },
    }),
  );
}
