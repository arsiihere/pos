import { liveHold } from '../../billing/hold.js';
import { openBillOf, type OpenBill } from '../../billing/commands/ensure-bill.js';
import { MANAGER_REQUEST_FILTER } from '../../billing/manager-requests.js';
import type { CommandCtx } from '../../commands/registry.js';
import { openRounds, type BillGroup } from './dishes.js';

// 21 R-16: when not. Each row of the table is one `blocker`; the sheet has the sentence and the way out.
export type Side = 'source' | 'target';
export type Blocker =
  | { side: Side; blocker: 'paid' }
  | { side: Side; blocker: 'corrections' } // a bill that can only be reopened for corrections
  | { side: Side; blocker: 'money'; amount_minor: number }
  | { side: Side; blocker: 'split_closed' }
  | { side: Side; blocker: 'discount' }
  | { side: Side; blocker: 'request'; kinds: string[] }
  | { side: Side; blocker: 'paying'; staff_name: string | null }
  | { side: Side; blocker: 'rider' }
  | { side: Side; blocker: 'bag' }
  /** R-4: done or from no kitchen, and nobody said whether the guest has it */
  | { side: 'source'; blocker: 'guest_has'; order_item_ids: string[] }
  /** R-18: a round on hold goes where there is no hold, and nobody said "send" or "leave out" */
  | { side: 'source'; blocker: 'held'; order_item_ids: string[] };

const MONEY = `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_minor ELSE -amount_minor END), 0) AS net FROM bill_payments WHERE bill_id = ? AND removed_at IS NULL`;
const CLOSED_PART = "SELECT EXISTS (SELECT 1 FROM bill_splits WHERE bill_id = ? AND state = 'closed')";
const REQUESTS = `SELECT DISTINCT kind FROM alerts WHERE state = 'open' AND ${MANAGER_REQUEST_FILTER}
   AND ((subject_stream_type = 'order' AND subject_stream_id IN (SELECT value FROM json_each(@orders))) OR (subject_stream_type = 'bill' AND subject_stream_id = @bill))
   ORDER BY kind`;
const KEY = 'SELECT state, bag FROM delivery_keys WHERE bill_key = ?';

/** The bill of a group's open rounds; null when it has none. */
export function billOfGroup(ctx: CommandCtx, g: BillGroup): OpenBill | null {
  const open = openRounds(g)[0];
  return open === undefined ? null : openBillOf(ctx.tx.db, { order_id: open.order_id }, ctx.state.business_day?.business_date ?? null);
}

/** Every row of R-16 that holds for one side, in the table's order. ≤ 5 statements. */
export function blockersOf(ctx: CommandCtx, side: Side, g: BillGroup, bill: OpenBill | null, named: readonly string[]): Blocker[] {
  const db = ctx.tx.db;
  const out: Blocker[] = [];
  const key = g.order_type === 'delivery' ? (db.prepare(KEY).get(g.bill_key) as { state: string; bag: string | null } | undefined) : undefined;
  // the other bill of the same table or car goes on as if that one were closed
  if (g.orders.some((o) => o.corrections === 1 && (named.includes(o.order_id) || bill === null))) return [{ side, blocker: 'corrections' }];
  if (bill === null || g.orders.some((o) => o.billed_at !== null && named.includes(o.order_id))) out.push({ side, blocker: 'paid' });
  const head = bill?.head;
  if (head !== undefined && head.bill_id !== null) {
    const { net } = db.prepare(MONEY).get(head.bill_id) as { net: number };
    if (net !== 0) out.push({ side, blocker: 'money', amount_minor: net });
    if ((db.prepare(CLOSED_PART).pluck().get(head.bill_id) as number) === 1) out.push({ side, blocker: 'split_closed' });
    if (head.discount !== null) out.push({ side, blocker: 'discount' });
  }
  const kinds = db.prepare(REQUESTS).pluck().all({ orders: JSON.stringify(g.orders.map((o) => o.order_id)), bill: head?.bill_id ?? '' }) as string[];
  if (kinds.length > 0) out.push({ side, blocker: 'request', kinds });
  const now = ctx.clock.branchNow();
  const hold = liveHold(bill?.hold ?? null, now);
  if (hold !== null && hold.device_id !== ctx.actor.deviceId) out.push({ side, blocker: 'paying', staff_name: ctx.directory.get(hold.staff_id)?.display_name ?? null });
  // 'settled' again open = its bill was reopened; the food is with the customer all the same (R-4)
  if (key?.state === 'out' || key?.state === 'delivered' || key?.state === 'settled') out.push({ side, blocker: 'rider' });
  if (key?.state === 'came_back' && key.bag === 'waiting') out.push({ side, blocker: 'bag' });
  return out;
}
