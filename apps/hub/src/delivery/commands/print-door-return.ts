// 12r v0.10 §6.4a `PrintDoorReturnSlip { alert_id }` (03c v1.0.46 row P-1), `settle-rider-cash`: the slip of an approved return
// of a door payment, on the caller's bill printer. The desk that asked sends it when the approval arrives (an approval
// cannot print); the same command prints it again from Rider cash → Door payments, on any desk. No printer → `printed:
// false`, never a refusal. Not an approved return, or one of Rs 0 → 404. No event.
// COPY: an earlier job of this return is in the print queue, or the return is older than the queue's own memory (03c §5:
// 7 days), when nobody can tell any more. Statements ≤ 5: the return 1, the printer 1, an earlier print 0–1, the job 2.
import { carriedSql, labelDate } from '../../kds/token-date.js';
import { currencyExponent, currencyText, DomainError, formatMoney } from '@pos/domain';
import { DoorPaymentReturnedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hubBilling } from '../../billing/defaults.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { hubTime } from '../../lib/hub-time.js';
import { printDocument } from '../../print/api.js';
import { slipPrinterRow } from '../../print/bill-routes.js';
import { buildDoorReturnSlipDoc } from '../../print/render/door-return-slip.js';
import { clock12, dayText } from '../../print/render/jobs.js';
import { PRINT_RETENTION_MS } from '../../print/retention.js';
import { branchConfig } from '../../sync/branch-config-holder.js';

export const DOOR_RETURN_SLIP_KIND_LABEL = 'Door return slip';

// 1: the return this approval wrote (its order's own stream), its order, who asked and who approved
const RETURN = `
SELECT e.payload, e.occurred_at, a.requester_staff_id, a.closed_by_staff_id, o.token, o.business_date, ${carriedSql('o')} AS carried
  FROM alerts a
  JOIN events e ON e.stream_type = 'delivery' AND e.stream_id = a.subject_stream_id AND e.event_type = 'DoorPaymentReturned' AND json_extract(e.payload, '$.alert_id') = a.alert_id
  JOIN orders o ON o.order_id = a.subject_stream_id
 WHERE a.alert_id = ? AND a.kind = 'door_payment_return'`;
const PRINTED = `SELECT 1 FROM print_jobs WHERE kind = 'document' AND order_id = ? AND cancelled_at IS NULL AND json_extract(payload, '$.alert_id') = ? LIMIT 1`;

export const PrintDoorReturnSlip = defineCommand({
  commandType: 'PrintDoorReturnSlip',
  payloadSchema: z.object({ alert_id: z.string().min(1).max(64) }).strict(),
  sessionKind: 'device',
  permission: 'settle-rider-cash',
  handle(ctx, p) {
    const db = ctx.tx.db;
    const row = db.prepare(RETURN).get(p.alert_id) as
      | { payload: string; occurred_at: number; requester_staff_id: string; closed_by_staff_id: string; token: number | null; business_date: string; carried: number }
      | undefined; // 1
    const r = row === undefined ? undefined : DoorPaymentReturnedPayload.parse(JSON.parse(row.payload));
    if (row === undefined || r === undefined || r.cash_minor === 0) throw new DomainError('DOOR_PAYMENT_NOT_FOUND', { alert_id: p.alert_id });
    const config = branchConfig();
    const printer = slipPrinterRow(db, { device_id: ctx.actor.deviceId }); // 1
    const name = (staff_id: string) => ctx.directory.get(staff_id)?.display_name ?? staff_id;
    // ⚠️ v0.12 second round (QA R-25): who gets how much, so a desk that was reloaded can say it
    const date = labelDate(row, r.business_date); // ⚠️ 12 v1.8.1 SD-1
    const token_label = `D${row.token ?? 0}${date === null ? '' : ` ${date}`}`;
    const rider_name = r.to === 'rider' ? name(r.rider_staff_id ?? '') : null;
    const said = { token_label, to: r.to, name: rider_name, cash_minor: r.cash_minor };
    if (config === null || printer === null) return { events: [], result: { printed: false, ...said } };

    const copy = ctx.clock.branchNow() - row.occurred_at > PRINT_RETENTION_MS || db.prepare(PRINTED).get(r.order_id, p.alert_id) !== undefined; // 0–1
    const exponent = currencyExponent(config.currency_code);
    const money = (minor: number) => `${currencyText(config.currency_code)} ${formatMoney(minor, exponent)}`.trim();
    const { utc_offset_ms } = hubTime(ctx.clock);
    const day = dayText(row.occurred_at, utc_offset_ms).split(' ').slice(0, 2).join(' '); // "30 Dec"
    const mode = hubBilling(config).settings.payment_modes.find((m) => m.mode_id === r.mode_id);
    const doc = buildDoorReturnSlipDoc(
      {
        copy,
        branch_name: ctx.config.provisioned?.branch_name ?? '',
        token_label,
        time_text: `${day} ${clock12(row.occurred_at, utc_offset_ms)}`,
        rider_name,
        cash_text: money(r.cash_minor),
        found: r.mode_id === undefined || r.seen_minor === undefined ? null : { mode_name: mode?.name ?? r.mode_id, seen_text: money(r.seen_minor) },
        asked_by: name(row.requester_staff_id),
        approved_by: name(row.closed_by_staff_id),
      },
      printer.paper_width_mm <= 58 ? 32 : 48,
    );
    printDocument(ctx.tx, printer.printer_id, doc, { kind_label: DOOR_RETURN_SLIP_KIND_LABEL, order_id: r.order_id, alert_id: p.alert_id }); // 2
    return { events: [], result: { printed: true, ...said } };
  },
});

export function registerPrintDoorReturnSlip(app: FastifyInstance): void {
  commandRegistry(app).register(PrintDoorReturnSlip);
}
