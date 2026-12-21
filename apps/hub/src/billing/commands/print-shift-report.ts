// ⚠️ 05 v1.0.67 SM-4 (system map r1 B7.2, lead 2026-12-06): `PrintShiftReport { shift_id }` — the shift report slip at
// shift close. A print, not a money event: no event, one 03c `document` job ("Shift report"). The figures are the hub's
// own shift view (queries/shift.ts `shiftView`: its grant — manage-own-shift, another person's shift needs
// close-shift-for-others — and its blind-count rule, B23): only a COUNTED shift prints; one not counted yet answers the
// existing `409 SHIFT_ALREADY_OPEN { shift_id }` (no new error code). Printer: the `report` route, else
// the default; none → `printed: false` (as PrintReport, R8). Staff names reach the Doc only (H16-5).
// Statements: shiftView (5) + printer (2) + printDocument (2) = 9, fixed.
import { buildShiftReportDoc, currencyExponent, DomainError, shiftCashLines } from '@pos/domain';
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
        // ⚠️ 05 v1.0.71 QA13-11: in − out. A takings row's `in` is already tendered − change (PaymentAdded.amount_minor);
        // v1.0.67 took the change off again here (Sana's slip: "Cash taken 3,530" for 4,020, Expected 9,020)
        const net = (x: (typeof view.takings)[number]) => (x.in_minor ?? 0) - (x.out_minor ?? 0);
        const petty_in_minor = view.petty.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount_minor, 0);
        const petty_out_minor = view.petty.filter((x) => x.kind !== 'in').reduce((a, x) => a + x.amount_minor, 0);
        // ⚠️ QA13-11: the one rule the close screen reads too (the slip adds up on its own: the paper guard)
        const cash = shiftCashLines({ takings: view.takings, float_minor: view.float_minor, petty_in_minor, petty_out_minor, cash_to_safe_minor: view.cash_to_safe.amount_minor, expected_minor: view.expected_minor, rider: view.rider }); // ⚠️ 05 v1.0.102 DZ-5
        const doc = buildShiftReportDoc(
          {
            staff_name: view.staff_name,
            drawer_name: view.drawer_name,
            opened_at: view.opened_at,
            closed_at: at,
            float_minor: view.float_minor,
            cash_taken_minor: cash.net_cash_minor,
            cash_back_minor: cash.cash_back_minor, // ⚠️ 05 v1.0.70 QA12-11
            advances_returned_minor: cash.advances_returned_minor, // ⚠️ 05 v1.0.71 QA13-11
            methods: view.takings.filter((x) => x.payment_class !== 'cash').map((x) => ({ name: x.mode_name, net_minor: net(x) })),
            petty_in_minor,
            petty_out_minor,
            cash_to_safe_minor: view.cash_to_safe.amount_minor,
            expected_minor: view.expected_minor,
            counted_minor: view.counted_minor,
            variance_minor: view.variance_minor,
            not_received_minor: view.not_received_minor,
            ...(view.rider === undefined ? {} : { rider: view.rider }), // ⚠️ 05 v1.0.102 DZ-5
            ...(view.delivery_charge_minor === undefined ? {} : { delivery_charge_minor: view.delivery_charge_minor }), // ⚠️ 05 DZ-7
            // ⚠️ 05 v1.0.103 D-19 (owner D-19): the shift's returns, with who approved them
            ...(view.returns === undefined ? {} : { returns: { count: view.returns.count, amount_minor: view.returns.amount_minor, approvers: view.returns.approvers.map((x) => x.name ?? '-') } }),
          },
          { width_cols: printer.paper_width_mm === 58 ? 32 : 48, currency_exponent: currencyExponent(currency), utc_offset_ms: hubTime({ branchNow: () => at }).utc_offset_ms },
        );
        const { job_id } = printDocument(ctx.tx, printer.printer_id, doc, { kind_label: 'Shift report' }); // +2
        return { events: [], result: { printed: true, job_id, printer_name: printer.name } };
      },
    }),
  );
}
