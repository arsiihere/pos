import type Database from 'better-sqlite3';
import { TableMarksChanged, TableMarksChangedPayload, draftOf } from '@pos/events';
import type { Writer } from '../engine-host/writer.js';
import type { SentJob } from '../print/worker.js';
import { holdFrames } from './hold.js';

// ⚠️ 05 v1.0.65 QA10-1 (R10-1; lead ruling 2026-12-05): THE one place "Check bill printed" comes from — a printer
// ACKNOWLEDGEMENT of that bill's check bill job (03c print_jobs.acked_at of a `bill_print_jobs` row, doc_kind 'check').
// A tap that does not print (printer off, failing, no printer) sets nothing; the stamp is the print time (the ack), never
// the tap and never the seating's bill request (the desk's open-bills H6-9 "max with the ask" rule is removed).
// Every reader takes it from here: the table tile marks (billing/tile-marks.ts → 02a tablet chip and floor), the desk's
// open-bills rows (queries/open-bills.ts), the bill view and its head (commands/ensure-bill.ts → queries/bill.ts).
// `bills.check_printed_at` (the CheckBillPrinted projection) keeps the TAP time: the "asked" sort of a key bill only.

/** the bill's latest acked check bill print (Unix ms), or NULL — a scalar SQL expression over the bill alias `b` */
export const CHECK_PRINTED_AT = (b: string): string =>
  `(SELECT MAX(cpj.acked_at) FROM bill_print_jobs cbj JOIN print_jobs cpj ON cpj.job_id = cbj.job_id
     WHERE cbj.bill_id = ${b}.bill_id AND cbj.doc_kind = 'check' AND cpj.acked_at IS NOT NULL)`;

/**
 * ⚠️ 05 v1.0.68 QA11-9 (R11-9; lead ruling): when the paper of the bill's latest ACKED check bill was made (its job's
 * `created_at`, the tap): what it shows. A check bill that printed late shows the bill as it was at the tap.
 */
export const CHECK_PRINTED_AS_OF = (b: string): string =>
  `(SELECT cbj.created_at FROM bill_print_jobs cbj JOIN print_jobs cpj ON cpj.job_id = cbj.job_id
     WHERE cbj.bill_id = ${b}.bill_id AND cbj.doc_kind = 'check' AND cpj.acked_at IS NOT NULL ORDER BY cpj.acked_at DESC LIMIT 1)`;

/**
 * ⚠️ 05 v1.0.94 D7G-2 (owner ruling 2026-12-15): the bills of an order (an expression) — its
 * `bill_orders` rows, its seating's bills and its bill key's bills (open or paid). A row-set SQL subquery.
 */
const LINE_BILLS = (order: string): string =>
  `SELECT lbo.bill_id FROM bill_orders lbo WHERE lbo.order_id = ${order}
   UNION SELECT lb.bill_id FROM seating_orders lso JOIN bills lb ON lb.seating_id = lso.seating_id WHERE lso.order_id = ${order}
   UNION SELECT lb.bill_id FROM orders lko JOIN bills lb ON lb.table_key = lko.bill_key WHERE lko.order_id = ${order}`;

/**
 * ⚠️ 07 v0.9.1 §4.3 (05 patch, owner Y-4; N-5): did a printed check of the bill SHOW a line before time `t`? 1 when some
 * check print of `b` was acked before `t` AND that print's job was made (the tap, as `CHECK_PRINTED_AS_OF`) at or after
 * the line was `added`; else 0. 07's E6 ("a void of a line that was on a printed check") reads it; scalar SQL.
 */
export const CHECK_SHOWED_BEFORE = (b: string, added: string, t: string, left?: string): string =>
  `EXISTS (SELECT 1 FROM bill_print_jobs cbj JOIN print_jobs cpj ON cpj.job_id = cbj.job_id
     WHERE cbj.bill_id = ${b}.bill_id AND cbj.doc_kind = 'check' AND cpj.acked_at IS NOT NULL AND cpj.acked_at < ${t}
       AND cbj.created_at >= ${added}${left === undefined ? '' : ` AND (${left} IS NULL OR cbj.created_at < ${left})`})`;

/**
 * 21 §4 (05 v1.0.120 CO-2): since when a dish (added at `added`) is on the bill of order `o` (an `orders` alias): a round
 * that came by a change is on its bill since the change, however old its dishes are.
 */
export const ON_BILL_SINCE = (o: string, added: string): string => `(CASE WHEN ${o}.moved_from_order_id IS NULL THEN ${added} ELSE MAX(${added}, ${o}.placed_at) END)`;

/**
 * ⚠️ 07 v0.9.7 §21 Q07-68 (with §4.3's CHECK_SHOWED_BEFORE): did a printed check of ANY bill the order was on show its
 * line before `t`? The order's bills: its bill_orders rows, its seating's bills, and its bill key's bills (a takeaway /
 * parking bill paid later has no bill_orders row while open). Open or paid. The key is a JOIN term only (07 R4-M-2), so
 * it stays here in 05's file: 07's folder never names it (§7.5, T24a). 0 / 1, scalar SQL.
 * 21 §4: a dish that came by a change was on the bills of the orders before, too, each for the time it was there.
 */
export const ORDER_CHECK_SHOWED_BEFORE = (order: string, added: string, t: string): string => {
  const showed = CHECK_SHOWED_BEFORE('ob', 'h.since', t, 'h.until');
  return `(EXISTS (
    WITH RECURSIVE h (order_id, since, until, came_from) AS (
      SELECT ${order}, COALESCE((SELECT ${ON_BILL_SINCE('mo', added)} FROM orders mo WHERE mo.order_id = ${order}), ${added}), NULL,
             (SELECT mo.moved_from_order_id FROM orders mo WHERE mo.order_id = ${order})
      UNION ALL
      SELECT p.order_id, ${ON_BILL_SINCE('p', added)}, n.placed_at, p.moved_from_order_id
        FROM h JOIN orders p ON p.order_id = h.came_from JOIN orders n ON n.order_id = h.order_id)
    SELECT 1 FROM h
     WHERE EXISTS (SELECT 1 FROM bill_orders obo JOIN bills ob ON ob.bill_id = obo.bill_id WHERE obo.order_id = h.order_id AND ${showed})
        OR EXISTS (SELECT 1 FROM seating_orders oso JOIN bills ob ON ob.seating_id = oso.seating_id WHERE oso.order_id = h.order_id AND ${showed})
        OR EXISTS (SELECT 1 FROM orders oko JOIN bills ob ON ob.table_key = oko.bill_key WHERE oko.order_id = h.order_id AND ${showed})))`;
};

/**
 * ⚠️ 07 re-check F2 (as ORDER_CHECK_SHOWED_BEFORE): the first order of bill `b` by its bill key, for a takeaway / parking
 * bill paid later (no bill_orders row while open; the X finds its orders the same way). The key is a JOIN term only
 * (07 R4-M-2), so it stays here in 05's file: 07's folder never names it (§7.5, T24a). Scalar SQL (an order id or NULL).
 */
export const BILL_KEY_FIRST_ORDER = (b: string): string =>
  `(SELECT ko.order_id FROM bills kb JOIN orders ko ON ko.bill_key = kb.table_key WHERE kb.bill_id = ${b}.bill_id ORDER BY ko.order_id LIMIT 1)`;

/** ⚠️ 05 v1.0.68 QA11-9: when a seating's newest live line was added (its open, unbilled orders) — scalar SQL */
export const SEATING_LAST_ADDED = (seating: string): string =>
  `(SELECT MAX(${ON_BILL_SINCE('co', 'cl.added_at')}) FROM seating_orders cx JOIN orders co ON co.order_id = cx.order_id JOIN order_lines cl ON cl.order_id = cx.order_id
     WHERE cx.seating_id = ${seating} AND co.cancelled_at IS NULL AND co.billed_at IS NULL AND cl.units - cl.removed_units - cl.voided_units > 0)`;

/**
 * ⚠️ 05 v1.0.68 QA11-9 (R11-9): THE "Old amount — print again" rule — the bill's printed check bill was made BEFORE a live
 * line of the bill was added (the paper shows an older amount; QA: printed at 3:40 showing Rs 4,471, the bill Rs 6,480
 * since 3:37). The desk's bill head (bill view), its open-bills row and the tablet's tile chip (tile marks) read it;
 * 0 / 1 in SQL. A seating bill (dine-in, the chip's case); `seating` is its seating id expression.
 */
export const CHECK_OLD_AMOUNT = (b: string, seating: string): string =>
  `(CASE WHEN ${seating} IS NULL THEN 0 ELSE COALESCE(${SEATING_LAST_ADDED(seating)} > ${CHECK_PRINTED_AS_OF(b)}, 0) END)`;

const CHECK_JOB = `SELECT bj.bill_id, b.state, b.absorbed_into, s.seating_id, s.state AS s_state, s.primary_table_id
  FROM bill_print_jobs bj JOIN bills b ON b.bill_id = bj.bill_id LEFT JOIN seatings s ON s.seating_id = b.seating_id
 WHERE bj.job_id = ? AND bj.doc_kind = 'check'`;

/**
 * The print worker's `acked` / `failed` hook part (print/boot.ts): a check bill job's state changed — the bill's views
 * re-read LIVE (R10-10): its `bill_hold` frame to the take-payment sockets (the desk re-reads its rows and bill), and on
 * an ack of a dine-in bill on a seating that is not CLOSED, 02a `TableMarksChanged { seating_id }` (ids only) so the
 * tablet's tile and chip re-read their marks. 1 statement for any job (0 events unless a check bill acked on a table).
 */
export function checkBillPrintHook(o: { db: Database.Database; writer: Writer }): (job: Pick<SentJob, 'job_id' | 'kind'>, at: number, acked: boolean) => void {
  const read = o.db.prepare(CHECK_JOB);
  return (job, at, acked) => {
    if (job.kind !== 'document') return;
    const r = read.get(job.job_id) as { bill_id: string; state: string; absorbed_into: string | null; seating_id: string | null; s_state: string | null; primary_table_id: string | null } | undefined;
    if (r === undefined) return;
    if (acked && r.seating_id !== null && r.primary_table_id !== null && r.s_state !== 'CLOSED' && r.state !== 'closed' && r.absorbed_into === null) {
      const payload = TableMarksChangedPayload.parse({ seating_id: r.seating_id });
      o.writer.run((tx) => tx.append([draftOf(TableMarksChanged, { stream_type: 'table', stream_id: r.primary_table_id!, payload, occurred_at: at, actor_id: null, device_id: 'hub' })]));
    }
    holdFrames([r.bill_id]);
  };
}

// 21 §4: the order the line stood in when it was removed (it may have gone on since)
const REMOVED_ON = 'COALESCE(ra.order_id, ol.order_id)';

/**
 * ⚠️ 05 v1.0.94 D7G-2 (owner ruling 2026-12-15): THE "Removed after check bill" rule, one row per removal
 * (`@removals`: JSON [{ seq, id, at }] — the `item_removed` audit row's seq, its order line, its time). A removal counts
 * when (a) a printed check of any bill / bill key of the line's order showed the line before it — 07's own
 * `ORDER_CHECK_SHOWED_BEFORE`, reused (07 "Void value (after print)", one rule) — AND (b) the bill was not already
 * paid: no `bill_reopened` of any of the line's bills before the removal (a removal during the reopen of a paid bill is
 * part of the refund / reopen). One statement; 0 / 1.
 */
export const REMOVALS_AFTER_CHECK = `
SELECT json_extract(j.value, '$.seq') AS seq,
       (${ORDER_CHECK_SHOWED_BEFORE(REMOVED_ON, 'ol.added_at', "json_extract(j.value, '$.at')")}
        AND NOT EXISTS (SELECT 1 FROM audit_entries lra WHERE lra.action = 'bill_reopened' AND lra.subject_type = 'bill'
                          AND lra.subject_id IN (${LINE_BILLS(REMOVED_ON)}) AND lra.seq < json_extract(j.value, '$.seq'))) AS after_check
  FROM json_each(@removals) j JOIN order_lines ol ON ol.order_item_id = json_extract(j.value, '$.id')
  LEFT JOIN audit_entries ra ON ra.seq = json_extract(j.value, '$.seq')`;
