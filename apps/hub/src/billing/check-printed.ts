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
