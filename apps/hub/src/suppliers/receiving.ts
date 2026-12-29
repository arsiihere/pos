// 14 v0.3 P-9, P-10, P-14, P-15, P-19 (08 rows I-1, I-2): what a delivery's commands ask of the suppliers.
import { settleBills } from '@pos/domain';
import type { EventDraft, GoodsReceivedPayload } from '@pos/events';
import type { CommandCtx } from '../commands/registry.js';
import { paidDraft } from './drafts.js';
import { billNow, closeWaitingFor, guardOpening, guardSameBill, invalid, pageState, requireNoneWaiting, requireSupplier, writeSupplierTexts } from './page.js';
import { deliveryAmount } from './projection.js';
import { linesOf } from './reads.js';

/** 08's one amount of a delivery, from the amounts a command holds; null = to follow. */
export const wholeAmount = (amounts: readonly (bigint | null)[], bill_total: bigint | null): number | null =>
  deliveryAmount(amounts.map((a) => (a === null ? null : Number(a))), bill_total === null ? null : Number(bill_total));

type SupplierOfGoods = Pick<GoodsReceivedPayload, 'supplier_id' | 'settle'>;

/** P-19: a new delivery's supplier, checked. 3 statements with a supplier (+ 1 "Owner paid"), none without. */
export function supplierOfNew(
  ctx: CommandCtx,
  p: { supplier_id?: string | undefined; settle?: 'later' | 'counter' | 'owner' | 'petty_cash' | undefined; confirm_same?: boolean | undefined },
  goods: { date: string; amount_minor: number | null; ordered?: boolean },
): SupplierOfGoods {
  if (p.supplier_id === undefined || p.settle === undefined) return { supplier_id: null };
  requireSupplier(ctx, p.supplier_id, goods.ordered !== true); // ⚠️ 15 v0.3 S-1 (O-25): goods of an order they were sent
  if (goods.amount_minor === null && (p.settle === 'counter' || p.settle === 'owner')) throw invalid('settle', 'the amount is to follow'); // KR-24
  if (p.settle === 'owner') requireNoneWaiting(pageState(ctx.tx.db, p.supplier_id));
  guardOpening(ctx, p.supplier_id, { date: goods.date, seq: null, bill_id: null });
  guardSameBill(ctx, { supplier_id: p.supplier_id, date: goods.date, amount_minor: goods.amount_minor, typed: false }, p.confirm_same);
  return { supplier_id: p.supplier_id, settle: p.settle };
}

/**
 * P-19, after the delivery is appended: "Owner paid" pays what is open of this bill, an advance they hold first. Returns
 * the supplier's last line and what is left of the bill, for the next step of the form. 2 statements (+ the payment's).
 */
export function settleNew(ctx: CommandCtx, bill_id: string, supplier_id: string, settle: SupplierOfGoods['settle'], note: string | undefined): { seen_seq: number; open_minor: number | null } {
  const bill = settleBills(linesOf(ctx.tx.db, supplier_id)).bills.find((b) => b.bill_id === bill_id)!;
  let open_minor = bill.state === 'to_follow' ? null : bill.open_minor;
  if (settle === 'owner') {
    if (bill.open_minor > 0) {
      const entry_id = ctx.ids.next();
      writeSupplierTexts(ctx, entry_id, { note });
      ctx.tx.append([paidDraft(ctx, { entry_id, supplier_id, source: 'owner', amount_minor: bill.open_minor, date: bill.date, bill_ids: [bill_id], requester_staff_id: ctx.actor.staffId! })]);
      open_minor = 0;
    }
  }
  return { seen_seq: pageState(ctx.tx.db, supplier_id).last_seq, open_minor };
}

/** P-15: the first whole amount written to a delivery is asked about as a new bill is. No statement when it had one. */
export function guardFirstAmount(ctx: CommandCtx, receipt_event_id: string, before: number | null, after: number | null, confirm_same: boolean | undefined): void {
  if (before !== null || after === null || confirm_same === true) return;
  const b = billNow(ctx.tx.db, 'receipt_event_id', receipt_event_id);
  if (b === undefined || b.supplier_id === null) return;
  guardSameBill(ctx, { supplier_id: b.supplier_id, date: b.date, amount_minor: after, typed: false, but: b.bill_id }, confirm_same);
}

/** P-10: the supplier a correction carries: as it stands now, or the one it names. `events`: a waiting payment withdrawn. */
export function supplierOfCorrection(
  ctx: CommandCtx,
  old: { event_id: string; date: string; seq: number },
  p: { supplier_id?: string | undefined; settle?: 'later' | 'petty_cash' | undefined; confirm_same?: boolean | undefined },
  amount_minor: number | null,
): { supplier: SupplierOfGoods; events: EventDraft[] } {
  const bill = billNow(ctx.tx.db, 'receipt_event_id', old.event_id);
  const had = bill?.supplier_id ?? null;
  const supplier_id = p.supplier_id ?? had;
  const moves = supplier_id !== had;
  if ((moves && had === null) !== (p.settle !== undefined)) throw invalid('replacement.settle', 'only and always for a delivery without a supplier');
  if (supplier_id === null) return { supplier: bill === undefined ? {} : { supplier_id: null }, events: [] };
  if (moves) {
    requireSupplier(ctx, supplier_id, true);
    guardOpening(ctx, supplier_id, { date: old.date, seq: bill?.seq ?? old.seq, bill_id: bill?.bill_id ?? null });
  }
  if (moves || bill!.amount_minor === null) guardSameBill(ctx, { supplier_id, date: old.date, amount_minor, typed: false, ...(bill === undefined ? {} : { but: bill.bill_id }) }, p.confirm_same);
  return { supplier: { supplier_id, settle: p.settle ?? bill!.settle }, events: moves && bill !== undefined ? closeWaitingFor(ctx, [bill.bill_id]) : [] };
}

/** P-10: a delivery that is undone takes back a payment that waits for it. */
export function withdrawForUndone(ctx: CommandCtx, receipt_event_id: string): EventDraft[] {
  const bill = billNow(ctx.tx.db, 'receipt_event_id', receipt_event_id);
  return bill === undefined || bill.supplier_id === null ? [] : closeWaitingFor(ctx, [bill.bill_id]);
}
