// 15 v0.3 O-17 `PrintPurchaseOrder`: the order on the report printer. A print, no event; no printer routed → `printed: false`.
// Urdu is a picture, which the 58 mm paper does not take: there the paper is English (as 14 P-42).
import { currencyExponent, currencyText, DomainError, formatMoney, orderDoc, withoutUrdu } from '@pos/domain';
import { PrintPurchaseOrderPayload } from '@pos/events';
import { activePrinter } from '../../billing/commands/print-check-bill.js';
import type { PrintReportResult } from '../../billing/commands/print-report.js';
import { defineCommand } from '../../commands/registry.js';
import { billPrinterFor, printDocument } from '../../print/api.js';
import { hubTime } from '../../lib/hub-time.js';
import { clock12 } from '../../print/render/jobs.js';
import { localDate } from '../../commands/open-business-day.js';
import { supplierList } from '../../suppliers/list.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { orderDayOf } from '../today.js';
import { packOf, readOrders, replacedAt, versionsOf } from '../reads.js';

export const PrintPurchaseOrder = defineCommand({
  commandType: 'PrintPurchaseOrder',
  payloadSchema: PrintPurchaseOrderPayload,
  sessionKind: 'device',
  permission: 'order-stock',
  handle(ctx, { order_id, lang }): { events: []; result: PrintReportResult } {
    const { db } = ctx.tx;
    const config = branchConfig();
    const o = readOrders(db, 'o.order_id = @order_id', { order_id })[0];
    if (o === undefined) throw new DomainError('PURCHASE_ORDER_NOT_FOUND', { order_id });
    // O-10: one that waits for approval goes to nobody
    if (o.waits === 1) throw new DomainError('PURCHASE_ORDER_CHANGED', { order_id, last_seq: o.last_seq });
    const routed = billPrinterFor(db, { report: true });
    const printer = routed === null ? null : activePrinter(db, routed);
    if (printer === null) return { events: [], result: { printed: false, job_id: null, printer_name: null } };
    const currency = config?.currency_code ?? 'PKR';
    const number = (minor: number): string => formatMoney(minor, currencyExponent(currency));
    const cols = printer.paper_width_mm === 58 ? 32 : 48;
    const replaced = replacedAt(versionsOf(db, order_id));
    const doc = orderDoc(
      {
        shop: ctx.config.provisioned?.branch_name ?? '', order_no: o.order_no, supplier_name: supplierList(db, config).find((s) => s.supplier_id === o.supplier_id)?.name ?? '', due_date: o.due_date,
        lines: o.lines.map((l) => ({ ...l, pack_qty: packOf(config, o.supplier_id, l) })), replaces: replaced === null ? null : clock12(replaced, hubTime(ctx.clock).utc_offset_ms),
        replaces_date: replaced === null || localDate(replaced) === orderDayOf(ctx.state.business_day, config, ctx.clock.branchNow()).today ? null : localDate(replaced),
      },
      { lang: cols === 32 ? 'en' : lang, number, money: (minor) => `${currencyText(currency)} ${number(minor)}` },
      cols,
      withoutUrdu,
    );
    const { job_id } = printDocument(ctx.tx, printer.printer_id, doc, { kind_label: 'Purchase order' });
    return { events: [], result: { printed: true, job_id, printer_name: printer.name } };
  },
});
