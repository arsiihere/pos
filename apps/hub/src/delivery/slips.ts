// ⚠️ 12 v1.4 R-6 (03c P-1), ⚠️ 12 v1.5 DR-6, DR-9, DR-3: the rider slips, shared by DispatchTrip (#2) and
// ReprintRiderSlip (#13). One slip per key on the calling device's bill printer, inside the transaction. COLLECT from
// `keyCashDue`'s dues: cash and each active wallet-class mode S-12 would accept (payment_class ≠ cash, kind ≠ card, a
// rate, an authority code when the bill is fiscalized); a paid key → PAID. DR-9: the customer's name, "by {promised}",
// the charge line among the items, "Rider {first name} - bag {n} of {m}" (dispatch order), the tender's change
// (DR-3, omitted when ≤ 0 or paid) and the order note. DR-6: a reprint prints REPRINT; before dispatch NOT SENT YET and
// no rider line. Statements: the device's bill printer 1 + its width 0–1, then — with a printer — texts 1,
// keyCashDue 0–2 (the unpaid keys), 2 per slip job. No printer → `false`, never a refusal (D3-M13).
import { currencyExponent, currencyText, formatMoney, type Doc } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { keyCashDue } from '../billing/delivery-reads.js';
import { hubBilling } from '../billing/defaults.js';
import type { CommandCtx } from '../commands/registry.js';
import { hubTime } from '../lib/hub-time.js';
import type { orderLines } from '../orders/exports.js';
import { printDocument } from '../print/api.js';
import { billPrinterFor } from '../print/bill-routes.js';
import { clock12 } from '../print/render/jobs.js';
import { buildRiderSlipDoc, collectLines } from '../print/render/rider-slip.js';
import { branchConfig } from '../sync/branch-config-holder.js';

export const RIDER_SLIP_KIND_LABEL = 'Rider slip';

export interface SlipKey {
  order_id: string;
  bill_key: string;
  area_name: string;
  phone: string | null;
  token: number | null;
  business_date: string | null;
  customer_name: string | null;
  promised_at: number;
  pays_with_minor: number | null;
  paid: boolean;
  /** the keys of this key's trip, in dispatch order, and the rider's first name; null before dispatch */
  trip: { rider_first_name: string; position: number; of: number } | null;
}

// 1: the orders' own address / landmark / note copies (§3.3 append)
const TEXTS = "SELECT subject_id, field, text FROM delivery_texts WHERE field IN ('address_text', 'landmark', 'note') AND subject_id IN (SELECT value FROM json_each(?))";

export function printRiderSlips(
  ctx: CommandCtx,
  keys: readonly SlipKey[],
  lines: ReturnType<typeof orderLines>,
  ordersOf: ReadonlyMap<string, ReadonlyArray<{ order_id: string }>>,
  o: { reprint: boolean; not_sent: boolean },
): boolean {
  const db = ctx.tx.db;
  const printer_id = billPrinterFor(db, { device_id: ctx.actor.deviceId ?? undefined }); // 1
  const printer = printer_id === null ? undefined : (db.prepare('SELECT paper_width_mm FROM printers WHERE printer_id = ? AND archived_at IS NULL').get(printer_id) as { paper_width_mm: number } | undefined);
  if (printer_id === null || printer === undefined) return false;
  const cols = printer.paper_width_mm <= 58 ? 32 : 48;
  const config = branchConfig()!;
  const billing = hubBilling(config);
  const exponent = currencyExponent(config.currency_code);
  const money = (minor: number) => `${currencyText(config.currency_code)} ${formatMoney(minor, exponent)}`.trim();
  const texts = db.prepare(TEXTS).all(JSON.stringify(keys.map((k) => k.order_id))) as Array<{ subject_id: string; field: string; text: string }>; // 1
  const textOf = (id: string, field: string) => texts.find((t) => t.subject_id === id && t.field === field)?.text ?? null;
  const dues = keyCashDue(db, keys.filter((k) => !k.paid).map((k) => k.bill_key)); // 0–2
  const f = billing.settings.fiscal;
  const fiscalized = f.fiscalize_by_order_type.delivery && billing.jurisdiction.adapter_key !== 'none' && (f.switched_at === null || ctx.clock.branchNow() >= Date.parse(f.switched_at));
  const accepted = billing.settings.payment_modes.filter(
    (m) => m.is_active && (m.payment_class === 'cash' || (m.kind !== 'card' && (!fiscalized || m.authority_codes.some((c) => c.adapter_key === billing.jurisdiction.adapter_key)))),
  );
  const { utc_offset_ms } = hubTime(ctx.clock);
  const today = (ctx.state as EngineState).business_day?.business_date ?? null;
  for (const k of keys) {
    const items = new Map<string, number>();
    for (const order of ordersOf.get(k.order_id) ?? []) {
      for (const l of lines.get(order.order_id) ?? []) {
        // ⚠️ 12 v1.5 DR-9: the delivery charge line prints among the items now
        if (l.live_units <= 0 || l.line_kind === 'option_child' || l.line_kind === 'deal_part') continue;
        items.set(l.name, (items.get(l.name) ?? 0) + l.live_units);
      }
    }
    const due = dues.get(k.bill_key);
    const prices = k.paid || due === undefined ? null : accepted.flatMap((m) => {
      const d = due.dues_by_mode.find((x) => x.mode_id === m.mode_id);
      return d === undefined ? [] : [{ name: m.name, due_minor: d.due_minor }];
    });
    const change = k.paid || due === undefined || k.pays_with_minor === null ? 0 : k.pays_with_minor - due.cash_due_minor;
    const doc: Doc = buildRiderSlipDoc(
      {
        reprint: o.reprint,
        not_sent: o.not_sent,
        token_label: `D${k.token ?? 0}${k.business_date === today ? '' : ` ${k.business_date}`}`,
        area: k.area_name,
        time_text: clock12(ctx.clock.branchNow(), utc_offset_ms),
        by_text: clock12(k.promised_at, utc_offset_ms),
        customer_name: k.customer_name,
        address: textOf(k.order_id, 'address_text') ?? '',
        landmark: textOf(k.order_id, 'landmark'),
        phone: k.phone,
        rider_line: k.trip === null ? null : `Rider ${k.trip.rider_first_name} - bag ${k.trip.position} of ${k.trip.of}`,
        items: [...items].map(([name, units]) => ({ units, name })),
        collect: prices === null ? null : prices.length === 0 ? [money(due!.cash_due_minor)] : collectLines(prices, money),
        tender_line: change > 0 ? `THEY GIVE ${money(k.pays_with_minor!)} - BRING CHANGE ${money(change)}` : null,
        note: textOf(k.order_id, 'note'),
      },
      cols,
    );
    printDocument(ctx.tx, printer_id, doc, { kind_label: RIDER_SLIP_KIND_LABEL, order_id: k.order_id }); // 2 (a reprint: the doc's REPRINT line)
  }
  return true;
}
