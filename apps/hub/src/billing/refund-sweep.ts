// ⚠️ 05 v1.0.84 QA22-1 (MAJOR), 03b v1.0.38 KQ22-1: the one-off clean-up of lines a return left cooking before this build
// (QA22 T9's Halwa Puri, T7's Paye: returned from one part of a split bill, still on the Pass, "not started", Late, carried
// into every close). Not a replay: the first tick pass after the hub starts (once per hub process, never again until a
// restart) closes every unserved line that every live sale invoice carrying it has returned in full, of an order the
// engine still holds, with the same drafts a return's approval now writes (orders/refund-cancel.ts), stamped with its
// bill's latest return's alert_id; envelope actor null, device 'hub'. A bill with nothing to close writes nothing.
// Statements (once): 1 (the bills with a returned, unserved line) + 1 (their live invoices) + 1 per bill that closes a line.
import type { EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import type { TickDef } from '../alerts/tick.js';
import { rawDbOf } from '../engine-host/read-only-tx.js';
import { refundCancelDrafts } from '../orders/refund-cancel.js';
import { returnedLinesOfBills } from './commands/return-items.js';

export const REFUND_SWEEP_TICK = 'refund_sweep';

/** The hubs (their connections) this process has swept: a test process runs many hubs, each sweeps once. */
const swept = new WeakSet<Database.Database>();

/** Bills with a returned line not served yet, each with its latest return's alert_id. 1 statement. */
const CANDIDATES = `SELECT b.bill_id,
       (SELECT r2.alert_id FROM bill_returns r2 WHERE r2.bill_id = b.bill_id ORDER BY r2.returned_at DESC, r2.return_id DESC LIMIT 1) AS alert_id
  FROM (SELECT DISTINCT r.bill_id FROM bill_returns r
          JOIN bill_return_lines rl ON rl.return_id = r.return_id
          JOIN order_lines l ON l.order_item_id = rl.order_item_id
         WHERE l.served_at IS NULL) b
 ORDER BY b.bill_id`;

export const refundSweepTick: TickDef = {
  name: REFUND_SWEEP_TICK,
  due(db) {
    return !swept.has(rawDbOf(db));
  },
  intents(tx, state, now) {
    // marked first: a throw is logged once by the tick loop, never retried every pass
    swept.add(rawDbOf(tx.db));
    const bills = tx.db.prepare(CANDIDATES).all() as Array<{ bill_id: string; alert_id: string }>;
    if (bills.length === 0) return [];
    const lines = returnedLinesOfBills(
      tx.db,
      bills.map((b) => b.bill_id),
    );
    const env = { occurred_at: now, actor_id: null, device_id: 'hub' };
    const drafts: EventDraft[] = [];
    for (const b of bills) {
      const returned = lines.get(b.bill_id) ?? [];
      if (returned.length > 0) drafts.push(...refundCancelDrafts(tx.db, state, returned, env, now, b.alert_id));
    }
    return drafts;
  },
};
