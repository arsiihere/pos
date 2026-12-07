// ⚠️ 05 v1.0.67 SM-4 (system map r1 B7.2, lead 2026-12-06): `PrintShiftReport { shift_id }` — the shift report slip at
// shift close. A print, not a money event: no event, one 03c `document` job ("Shift report"). The figures are the hub's
// own shift view (queries/shift.ts `shiftView`: its grant — manage-own-shift, another person's shift needs
// close-shift-for-others — and its blind-count rule, B23): only a COUNTED shift prints; one not counted yet answers the
// existing `409 SHIFT_ALREADY_OPEN { shift_id }` (no new error code). Printer: the `report` route, else
// the default; none → `printed: false` (as PrintReport, R8). Staff names reach the Doc only (H16-5).
// Statements: shiftView (5) + printer (2) + printDocument (2) = 9, fixed.
import { buildShiftReportDoc, currencyExponent, DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { hubTime } from '../../lib/hub-time.js';
import { billPrinterFor, printDocument } from '../../print/api.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { shiftView } from '../queries/shift.js';
import { activePrinter } from './print-check-bill.js';
import type { PrintReportResult } from './print-report.js';

export const PrintShiftReportPayload = z.object({ shift_id: z.string().min(1).max(64) }).strict();

export function registerPrintShiftReport(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'PrintShiftReport',
      payloadSchema: PrintShiftReportPayload,
      sessionKind: 'device',
      permission: 'manage-own-shift',
      handle(ctx, p): { events: []; result: PrintReportResult } {
        const db = ctx.tx.db;
        const config = branchConfig();
        const view = shiftView({ db, directory: ctx.directory, config, staffId: ctx.actor.staffId, deviceId: ctx.actor.deviceId }, p.shift_id); // 5
        if (view.counted_minor === null) throw new DomainError('SHIFT_ALREADY_OPEN', { shift_id: view.shift_id });
        const routed = billPrinterFor(db, { report: true }); // +1
        const printer = routed === null ? null : activePrinter(db, routed); // +1
        if (printer === null) {
          app.log.info({ shift_id: view.shift_id, command_type: 'PrintShiftReport' }, 'shift report print skipped: no printer routed');
          return { events: [], result: { printed: false, job_id: null, printer_name: null } };
        }
        const at = ctx.clock.branchNow();
        const currency = config?.currency_code ?? 'PKR';
        const net = (x: (typeof view.takings)[number]) => (x.in_minor ?? 0) - (x.out_minor ?? 0) - (x.change_minor ?? 0);
        const doc = buildShiftReportDoc(
          {
            staff_name: view.staff_name,
            drawer_name: view.drawer_name,
            opened_at: view.opened_at,
            closed_at: at,
            float_minor: view.float_minor,
            cash_taken_minor: view.takings.filter((x) => x.payment_class === 'cash').reduce((a, x) => a + net(x), 0),
            cash_back_minor: view.takings.filter((x) => x.payment_class === 'cash').reduce((a, x) => a + (x.out_minor ?? 0), 0), // ⚠️ 05 v1.0.70 QA12-11
            methods: view.takings.filter((x) => x.payment_class !== 'cash').map((x) => ({ name: x.mode_name, net_minor: net(x) })),
            petty_in_minor: view.petty.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount_minor, 0),
            petty_out_minor: view.petty.filter((x) => x.kind !== 'in').reduce((a, x) => a + x.amount_minor, 0),
            cash_to_safe_minor: view.cash_to_safe.amount_minor,
            expected_minor: view.expected_minor,
            counted_minor: view.counted_minor,
            variance_minor: view.variance_minor,
            not_received_minor: view.not_received_minor,
          },
          { width_cols: printer.paper_width_mm === 58 ? 32 : 48, currency_exponent: currencyExponent(currency), utc_offset_ms: hubTime({ branchNow: () => at }).utc_offset_ms },
        );
        const { job_id } = printDocument(ctx.tx, printer.printer_id, doc, { kind_label: 'Shift report' }); // +2
        return { events: [], result: { printed: true, job_id, printer_name: printer.name } };
      },
    }),
  );
}
