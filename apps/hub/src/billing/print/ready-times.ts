import type { BillHead } from '../commands/ensure-bill.js';
import type { DocTokenBlock, FiscalSaleInvoiceFields, Identifier } from '@pos/domain';
import type { EngineLine, EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import { billTablesLabel } from '../queries/bill.js';
import { clock12, kitchenBarText } from '../../print/render/jobs.js';
import { customerReadyAt, takeawaySlipReadyAt } from '../../print/render/ready-at.js';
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
 * ⚠️ 05 v1.0.48 QB-16 (R2-35): a token receipt's "Ready ~" — the token slip's own time (03c §3.11 `takeawaySlipReadyAt`
 * over the invoice's orders and the first order's pickup time), never before the print (`now`): the receipt and the slip
 * print the same time, and a receipt printed late never promises a time already past. Memory only.
 */
export function tokenReadyAt(state: EngineState, invoice: Pick<FiscalSaleInvoiceFields, 'lines'>, now: number): number | null {
  if ((branchConfig()?.engine_settings.show_part_times_to_customers ?? true) === false) return null;
  const orderIds = [...new Set(invoice.lines.flatMap((il) => { const l = state.lines[il.order_item_id]; return l === undefined ? [] : [l.order_id]; }))];
  if (orderIds.length === 0) return null;
  const pickup = state.orders[orderIds[0]!]?.pickup_at_ms ?? null;
  const at = takeawaySlipReadyAt(state, orderIds, pickup);
  return at === null ? null : Math.max(at, now);
}

interface ReceiptOrder {
  order_type: 'dine_in' | 'takeaway' | 'parking';
  placed_by: string;
  token: number | null;
  car_number: string | null;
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
  const token = o.invoice.order_type === 'takeaway' ? (first?.token ?? null) : null;
  const ready = token === null ? null : tokenReadyAt(o.state, o.invoice, o.now); // ⚠️ 05 v1.0.48 QB-16
  return {
    type_label: id === null ? null : customerLabel(kitchenBarText(id)), // ⚠️ 05 v1.0.54 QA5-18 guard
    waiter_name: o.head.seating !== null && first !== undefined ? nameOf(first.placed_by) : null,
    token_block: token === null ? null : { token, ready_text: ready === null ? null : clock12(ready, o.utc_offset_ms) },
  };
}
