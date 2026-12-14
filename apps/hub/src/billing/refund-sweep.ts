// ⚠️ 05 v1.0.84 QA22-1 (MAJOR), 03b v1.0.38 KQ22-1: the one-off clean-up of lines a return left cooking before this build
// (QA22 T9's Halwa Puri, T7's Paye: returned from one part of a split bill, still on the Pass, "not started", Late, carried
// into every close). Not a replay: once per hub start (lib/boot.ts, after listen, beside the billing workers) it
// closes every unserved line that every live sale invoice carrying it has returned in full, of an order the engine still
// holds, with the same drafts a return's approval now writes (orders/refund-cancel.ts), stamped with its bill's latest
// return's alert_id; envelope actor null, device 'hub'. Nothing to close → 1 statement, no transaction.
// Statements: 1 (the bills with a returned, unserved line); when any: + 1 (their live invoices) + the drafts' reads.
import type { EngineState } from '@pos/engine';
import type { EventDraft, PosEvent } from '@pos/events';
import type { HubDeps } from '../server.js';
import { refundCancelDrafts } from '../orders/refund-cancel.js';
import { returnedLinesOfBills } from './commands/return-items.js';

/** Bills with a returned line not served yet, each with its latest return's alert_id. 1 statement. */
const CANDIDATES = `SELECT b.bill_id,
       (SELECT r2.alert_id FROM bill_returns r2 WHERE r2.bill_id = b.bill_id ORDER BY r2.returned_at DESC, r2.return_id DESC LIMIT 1) AS alert_id
  FROM (SELECT DISTINCT r.bill_id FROM bill_returns r
          JOIN bill_return_lines rl ON rl.return_id = r.return_id
          JOIN order_lines l ON l.order_item_id = rl.order_item_id
         WHERE l.served_at IS NULL) b
 ORDER BY b.bill_id`;

/** The one-off sweep; returns the events it appended (none when nothing was stuck). */
export function sweepRefundedLines(deps: Pick<HubDeps, 'db' | 'writer' | 'state' | 'clock'>): PosEvent[] {
  if (deps.db.prepare(CANDIDATES).all().length === 0) return [];
  return deps.writer.run((tx) => {
    const bills = tx.db.prepare(CANDIDATES).all() as Array<{ bill_id: string; alert_id: string }>;
    const lines = returnedLinesOfBills(
      tx.db,
      bills.map((b) => b.bill_id),
    );
    const now = deps.clock.branchNow();
    const state = deps.state.get() as EngineState;
    const env = { occurred_at: now, actor_id: null, device_id: 'hub' };
    const drafts: EventDraft[] = [];
    for (const b of bills) {
      const returned = lines.get(b.bill_id) ?? [];
      if (returned.length > 0) drafts.push(...refundCancelDrafts(tx.db, state, returned, env, now, b.alert_id));
    }
    if (drafts.length > 0) tx.append(drafts);
  }).appended;
}
