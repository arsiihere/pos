// ⚠️ 12 v1.4 R-6 (03c P-1), ⚠️ 12 v1.5 DR-6, DR-9, DR-3: the rider slips, shared by DispatchTrip (#2) and
// ReprintRiderSlip (#13). One slip per key on the calling device's bill printer, inside the transaction. COLLECT from
// `keyCashDue`'s dues: cash and each active wallet-class mode S-12 would accept (payment_class ≠ cash, kind ≠ card unless
// the branch's `door_card_enabled` is on (12r DP-2), a rate, an authority code when the bill is fiscalized); a paid key → PAID. DR-9: the customer's name, "by {promised}",
// the charge line among the items, "Rider {first name} - bag {n} of {m}" (dispatch order), the tender's change
// (DR-3, omitted when ≤ 0 or paid) and the order note. DR-6: a reprint prints REPRINT; before dispatch NOT SENT YET and
// no rider line. Statements: the device's bill printer 1 + its width 0–1, then — with a printer — texts 1,
// keyCashDue 0–2 (the unpaid keys), 2 per slip job. No printer → `false`, never a refusal (D3-M13).
import { buildCheckBillDoc, currencyExponent, currencyText, DomainError, formatMoney, printablePart, type Doc, type DocDeliveryBlock } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { keyCashDue } from '../billing/delivery-reads.js';
import { checkBillOf } from '../billing/commands/print-check-bill.js';
import { openBillOf } from '../billing/commands/ensure-bill.js';
import { hubBilling } from '../billing/defaults.js';
import type { CommandCtx } from '../commands/registry.js';
import { hubTime } from '../lib/hub-time.js';
import { tokenDate } from '../kds/token-date.js';
import { doorModes } from './door-modes.js';
import type { orderLines } from '../orders/exports.js';
import { printDocument } from '../print/api.js';
import { billPrinterFor } from '../print/bill-routes.js';
import { clock12 } from '../print/render/jobs.js';
import { buildRiderSlipDoc, collectLines } from '../print/render/rider-slip.js';
import { branchConfig } from '../sync/branch-config-holder.js';

export const RIDER_SLIP_KIND_LABEL = 'Rider slip';
/** ⚠️ 12 v1.7 DB-1 */
export const DELIVERY_BILL_KIND_LABEL = 'Delivery bill';

export interface SlipKey {
  order_id: string;
  bill_key: string;
  area_name: string;
  phone: string | null;
  token: number | null;
  business_date: string | null;
  /** ⚠️ 12 v1.8.1 SD-1: when the root was placed: a key of an earlier day of the same date keeps its date */
  placed_at: number | null;
  customer_name: string | null;
  promised_at: number;
  pays_with_minor: number | null;
  paid: boolean;
  /** the keys of this key's trip, in dispatch order, and the rider's first name; null before dispatch */
  trip: { rider_first_name: string; position: number; of: number } | null;
}

// 1: the orders' own address / landmark / note copies (§3.3 append)
const TEXTS = "SELECT subject_id, field, text FROM delivery_texts WHERE field IN ('address_text', 'landmark', 'note') AND subject_id IN (SELECT value FROM json_each(?))";

/** ⚠️ 12 v1.8.1 SD-1: the D number, with its date when it was carried over a day close, also onto the SAME date. */
function slipLabel(state: Pick<EngineState, 'business_day'>, k: SlipKey): string {
  const date = k.business_date === null ? null : tokenDate(state, { business_date: k.business_date, root_placed_at: k.placed_at });
  return `D${k.token ?? 0}${date === null ? '' : ` ${date}`}`;
}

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
  const accepted = doorModes(billing, ctx.clock.branchNow(), { card: config.delivery?.door_card_enabled }); // ⚠️ 12r v0.10 DP-2
  const { utc_offset_ms } = hubTime(ctx.clock);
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
        token_label: slipLabel(ctx.state as EngineState, k),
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
    // ⚠️ 12 v1.7 DB-1 (owner 2026-12-22): an unpaid (COD) key's customer copy, right after its slip on the same printer
    if (!k.paid) {
      printDeliveryBill(ctx, printer_id, cols, k, {
        reprint: o.reprint,
        not_sent: o.not_sent,
        by_text: clock12(k.promised_at, utc_offset_ms),
        address: textOf(k.order_id, 'address_text') ?? '',
        landmark: textOf(k.order_id, 'landmark'),
        note: textOf(k.order_id, 'note'),
        rider_line: k.trip === null ? null : `Rider ${k.trip.rider_first_name} - bag ${k.trip.position} of ${k.trip.of}`,
        tender_line: change > 0 ? `THEY GIVE ${money(k.pays_with_minor!)} - BRING CHANGE ${money(change)}` : null,
        door: new Set(accepted.map((m) => m.mode_id)),
      });
    }
  }
  return true;
}

/**
 * ⚠️ 12 v1.7 DB-1: the delivery bill — 05's check bill of the key's bill (`checkBillOf`: the same lines, taxes and
 * totals), only the door methods, with the delivery block. Statements: the bill head 1–2, `checkBillReads` ≤ 4, the
 * job 2. A bill that cannot be read as a check bill (`BILL_NOT_OPEN`) prints nothing: printing never refuses (R8).
 */
function printDeliveryBill(
  ctx: CommandCtx,
  printer_id: string,
  cols: 32 | 48,
  k: SlipKey,
  t: { reprint: boolean; not_sent: boolean; by_text: string; address: string; landmark: string | null; note: string | null; rider_line: string | null; tender_line: string | null; door: ReadonlySet<string> },
): void {
  const db = ctx.tx.db;
  const config = branchConfig()!;
  const { head } = openBillOf(db, { order_id: k.order_id }, ctx.state.business_day?.business_date ?? null); // 1–2
  let check;
  try {
    check = checkBillOf(db, config, head, head.bill_id === null, { modes: (id) => t.door.has(id) }); // ≤ 4
  } catch (e) {
    if (e instanceof DomainError) return;
    throw e;
  }
  const [name, address, landmark, note] = [k.customer_name ?? '', t.address, t.landmark ?? '', t.note ?? ''].map((x) => printablePart(x));
  const doc = buildDeliveryBillDoc(check, {
    printed_at: ctx.clock.branchNow(),
    width_cols: cols,
    utc_offset_ms: hubTime(ctx.clock).utc_offset_ms,
    branch_name: ctx.config.provisioned?.branch_name ?? '',
    delivery: {
      reprint: t.reprint,
      not_sent: t.not_sent,
      customer_name: name!.text === '' ? null : name!.text,
      by_text: t.by_text,
      address: address!.text,
      landmark: landmark!.text === '' ? null : landmark!.text,
      phone: k.phone,
      rider_line: t.rider_line,
      note: note!.text === '' ? null : note!.text,
      tender_line: t.tender_line,
      urdu_lost: [name, address, landmark, note].some((x) => x!.lost),
    },
  });
  printDocument(ctx.tx, printer_id, doc, { kind_label: DELIVERY_BILL_KIND_LABEL, order_id: k.order_id }); // 2
}

function buildDeliveryBillDoc(
  check: ReturnType<typeof checkBillOf>,
  o: { printed_at: number; width_cols: 32 | 48; utc_offset_ms: number; branch_name: string; delivery: DocDeliveryBlock },
): Doc {
  return buildCheckBillDoc(
    { ...check.doc_input, bill_code: null, who: null, delivery: o.delivery, printed_at: o.printed_at },
    { width_cols: o.width_cols, utc_offset_ms: o.utc_offset_ms, branch_name: o.branch_name, ...check.doc_money },
  );
}
