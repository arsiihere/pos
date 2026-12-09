import type { EventDraft } from '@pos/events';
import type { CommandCtx } from '../commands/registry.js';

// 05 v1.0.78 §6.12 step 6, §4.2 (08c row Q-1): the bill-close appenders, an ordered list in registration order (the
// registerDayCloseAppender pattern, commands/close-business-day.ts). CloseSplit calls them only at the last open split,
// right after the OrdersBilled / BillClosed drafts, and appends their drafts in its one transaction. Not called by
// BillClosedEmpty, ReopenBill, ReturnItems or an earlier split close. Unregistered → today's behaviour. A repeat
// registration is ignored. An appender must not throw (08c C2a: it wraps its whole body and returns [] on error) —
// except C2a's run 2 N-1 case: an error that has ended the transaction (`!ctx.tx.db.inTransaction`, e.g. SQLITE_FULL /
// IOERR / NOMEM) is rethrown, so the close fails cleanly and nothing is half-committed.
export type BillCloseAppender = (ctx: CommandCtx, input: { bill_id: string; order_ids: string[] }) => EventDraft[];

const billCloseAppenders: BillCloseAppender[] = [];

export function registerBillCloseAppender(fn: BillCloseAppender): void {
  if (!billCloseAppenders.includes(fn)) billCloseAppenders.push(fn);
}

/** Tests only: back to "no appender registered". */
export function resetBillCloseAppenders(): void {
  billCloseAppenders.length = 0;
}

/** CloseSplit's last open split: every appender's drafts, in registration order. None → [] (0 statements). */
export function runBillCloseAppenders(ctx: CommandCtx, input: { bill_id: string; order_ids: string[] }): EventDraft[] {
  return billCloseAppenders.flatMap((appender) => appender(ctx, input));
}
