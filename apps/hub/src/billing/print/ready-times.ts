import type { BillHead } from '../commands/ensure-bill.js';
import { GUEST_ACTOR_ID, isRealStaffId, type DocTokenBlock, type FiscalSaleInvoiceFields, type Identifier } from '@pos/domain';
import type { EngineLine, EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import { billTablesLabel } from '../queries/bill.js';
import { clock12, kitchenBarText } from '../../print/render/jobs.js';
import { counterOnlyLines, customerReadyAt, tokenReadyOf } from '../../print/render/ready-at.js';
import { branchConfig } from '../../sync/branch-config-holder.js';

// 05 v1.0.33 §3.16 (STAB-5): the customer ready time a takeaway receipt prints, from the engine state at the print
// (memory only, no statement): a line's time = its land (done_at, else the booked cook end; + carry_ms) + the order's
// padding (03c §4.2 `customerReadyAt`), 12-hour clock in the branch zone; only the invoice's own lines still in the
// engine and not served; nothing when `show_part_times_to_customers` is off.
// ⚠️ Changed by 03c v1.0.17 SL-4 / 05 v1.0.41 DB-17 (owner 2026-11-29 DESK-BUILD, R14; README P7): no per-item ready
// times on the receipt any more — one `Ready ~time` (the latest) in the token block on top of a takeaway receipt.
// Parking and dine-in receipts print none.

const LIVE = new Set<EngineLine['stage']>(['added', 'cooking', 'done']);

/**
 * ⚠️ 05 v1.0.54 QA5-18 guard (lead triage process (3)): a customer slip (receipt, check bill) names a token "TOKEN 57",
 * never "#57" — the kitchen bar's own text (03c SL-3) keeps its form on the kitchen ticket.
 */
export function customerLabel(label: string): string {
  return label.replace(/^TAKEAWAY #(\d+)/, 'TOKEN $1').replace(/#(\d+)/, 'TOKEN $1');
}

/** SL-4: the latest customer ready time of the invoice's live lines, or null. */
export function customerReadyAtOf(state: EngineState, invoice: Pick<FiscalSaleInvoiceFields, 'lines'>): number | null {
  if ((branchConfig()?.engine_settings.show_part_times_to_customers ?? true) === false) return null;
  let at: number | null = null;
  for (const il of invoice.lines) {
    const l = state.lines[il.order_item_id];
    if (l === undefined || !LIVE.has(l.stage)) continue;
    const ready = customerReadyAt(state, l);
    if (ready !== null) at = Math.max(at ?? -Infinity, ready.ready_at);
  }
  return at;
}

/**
 * ⚠️ 05 v1.0.56 L1 (lead 2026-12-02, R5-54; supersedes 05 v1.0.48 QB-16's engine read and its "never before the
 * print" clamp): a token receipt's "Ready ~" is the token's ONE stored time (`orders.ready_at_ms`, computed once at
 * accept; 03c v1.0.18 RT-2 `tokenReadyOf` over the bill's live orders) — the same as the token slip and the kitchen
 * ticket; a kitchen delay never rewrites it. Memory only (the rows come with the bill's orders).
 */
export function tokenReadyAt(orders: readonly ReceiptOrder[]): number | null {
  if ((branchConfig()?.engine_settings.show_part_times_to_customers ?? true) === false) return null;
  return tokenReadyOf(orders.map((o) => ({ cancelled_at: null, ready_at_ms: o.ready_at_ms })));
}

/**
 * ⚠️ 05 v1.0.76 QA17 NIT 40: the receipt's "Ready ~" text — the stored time (L1) while it is still ahead of the print;
 * a time already past (Token 4 printed 4:37, "Ready ~4:24") is not printed: the slip says "Show this at pickup".
 */
export function receiptReadyText(ready: number | null, now: number, utc_offset_ms: number): string | null {
  return ready === null || ready < now ? null : clock12(ready, utc_offset_ms);
}

/**
 * ⚠️ 05 v1.0.81 QA21-11: every line of the invoice is made at a counter station (01a `is_counter`, 03a LN-5: done at
 * its fire). A line the engine no longer holds is not known: false. Memory only.
 */
// ⚠️ 05 v1.0.88 QA24-14: the one rule (`counterOnlyLines`, render/ready-at.ts), also the slip's and open-orders'
export function counterOnlyInvoice(state: EngineState, config: BranchConfig, invoice: Pick<FiscalSaleInvoiceFields, 'lines'>): boolean {
  return counterOnlyLines(state, config, invoice.lines.map((il) => il.order_item_id));
}

export interface ReceiptOrder {
  order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery'; // ⚠️ 05 v1.0.99 BL-6: delivery has no ready-time line (12 annex A)
  placed_by: string;
  token: number | null;
  car_number: string | null;
  /** ⚠️ 05 v1.0.56 L1: the order's ready time stored at accept */
  ready_at_ms: number | null;
}

/**
 * ⚠️ 03c v1.0.17 SL-4: the receipt's order type line and names — `TABLE 7` (the kitchen bar's rule), `TAKEAWAY #57`,
 * `PARKING LEA-4471`; the dine-in waiter (the first order's taker) beside the cashier; the takeaway token block
 * (`TOKEN 57 - PAID`, the latest ready time). Memory only (config, engine, directory).
 */
export function receiptLabels(
  o: { head: BillHead; config: BranchConfig; orders: readonly ReceiptOrder[]; state: EngineState; invoice: FiscalSaleInvoiceFields; utc_offset_ms: number; now: number },
  nameOf: (staff_id: string) => string | null,
): { type_label: string | null; waiter_name: string | null; token_block: DocTokenBlock | null } {
  const first = o.orders[0];
  let id: Identifier | null = null;
  // ⚠️ 05 v1.0.44 DB-40: a merged seating's every table ("TABLE 4 + 5"), by the bill view's one function
  if (o.head.seating !== null) id = { kind: 'table', label: billTablesLabel(o.head, o.config) };
  else if (first?.order_type === 'takeaway' && first.token !== null) id = { kind: 'token', token: first.token, date: null };
  else if (first?.order_type === 'parking' && first.car_number !== null) id = { kind: 'parking', car_number: first.car_number, car_type: 'sedan' };
  // ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-6): a delivery receipt's type line "DELIVERY D12"; no token block, no ready time
  else if (first?.order_type === 'delivery' && first.token !== null) id = { kind: 'delivery', token: first.token, date: null };
  const token = o.invoice.order_type === 'takeaway' ? (first?.token ?? null) : null;
  const ready = token === null ? null : tokenReadyAt(o.orders); // ⚠️ 05 v1.0.56 L1: the stored token time
  // ⚠️ 05 v1.0.81 QA21-11: a token of counter-station lines only (Chai: "ready at once", done at its fire) is ready now —
  // the kitchen ticket's READY NOW, the cart's "Now" and the list's "Ready — hand over" — never its padded 12:31
  const counterOnly = token !== null && counterOnlyInvoice(o.state, o.config, o.invoice);
  // 02q X-9: a guest is no waiter; the table's holder is, and nobody while nobody has taken it
  const waiter = o.head.seating === null || first === undefined ? null : first.placed_by === GUEST_ACTOR_ID ? o.head.seating.holder_staff_id : first.placed_by;
  return {
    type_label: id === null ? null : customerLabel(kitchenBarText(id)), // ⚠️ 05 v1.0.54 QA5-18 guard
    waiter_name: isRealStaffId(waiter) ? nameOf(waiter) : null,
    token_block: token === null ? null : counterOnly ? { token, ready_text: null, ready_now: true } : { token, ready_text: receiptReadyText(ready, o.now, o.utc_offset_ms) },
  };
}
