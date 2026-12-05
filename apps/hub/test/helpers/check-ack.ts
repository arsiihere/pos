import type Database from 'better-sqlite3';

// ⚠️ 05 v1.0.65 QA10-1 (R10-1): "Check bill printed" comes only from the printer's ACK of the bill's check bill job
// (billing/check-printed.ts). Tests that append CheckBillPrinted directly (no real print) add the acked job here.
let n = 0;
export function ackCheckPrint(db: Database.Database, bill_id: string, at: number, printer_id = 'P_TEST'): string {
  n += 1;
  const job_id = `CHK_ACK_${n}_${bill_id}`;
  db.prepare(`INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, sent_at, acked_at) VALUES (?, 'document', ?, '{}', ?, ?, ?)`).run(job_id, printer_id, at, at, at);
  db.prepare(`INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, ?, 'check', NULL, ?)`).run(job_id, bill_id, at);
  return job_id;
}

/** acks every queued (unacked) print job of a bill's check bill now — what a working printer does */
export function ackCheckJobs(db: Database.Database, bill_id: string, at: number): void {
  db.prepare(
    `UPDATE print_jobs SET sent_at = COALESCE(sent_at, @at), acked_at = @at
      WHERE acked_at IS NULL AND cancelled_at IS NULL AND job_id IN (SELECT job_id FROM bill_print_jobs WHERE bill_id = @bill_id AND doc_kind = 'check')`,
  ).run({ at, bill_id });
}
