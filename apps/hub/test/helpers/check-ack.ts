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

/**
 * ⚠️ 02b v1.0.64 DN-B89: the order's bill (an open one for its seating or bill key, made here when none) and a check bill
 * print of it made (the tap) at `madeAt`, acked half a second later unless `acked` is false. Returns the bill id.
 */
let made = 0;
export function printedCheck(db: Database.Database, order_id: string, madeAt: number, acked = true): string {
  const o = db.prepare('SELECT order_type, bill_key FROM orders WHERE order_id = ?').get(order_id) as { order_type: string; bill_key: string | null };
  const seating = (db.prepare('SELECT seating_id FROM seating_orders WHERE order_id = ?').pluck().get(order_id) as string | undefined) ?? null;
  let bill_id = (db.prepare(`SELECT bill_id FROM bills WHERE (seating_id = ? OR table_key = ?) AND state <> 'closed'`).pluck().get(seating, o.bill_key) as string | undefined) ?? null;
  if (bill_id === null) {
    made += 1;
    bill_id = `B_CHK${made}`;
    db.prepare(
      `INSERT INTO bills (bill_id, scope, seating_id, table_key, order_type, state, opened_at, prices_include_tax, rounding_json) VALUES (?, ?, ?, ?, ?, 'open', ?, 0, ?)`,
    ).run(bill_id, seating === null ? 'key' : 'seating', seating, seating === null ? o.bill_key : null, o.order_type, madeAt, JSON.stringify({ step_minor: null, mode: 'nearest', applies_to: 'all' }));
    db.prepare(`INSERT INTO bill_splits (bill_id, split_no, plan_json, state, invoice_id) VALUES (?, 1, NULL, 'open', NULL)`).run(bill_id);
  }
  made += 1;
  const job_id = `J_CHK${made}`;
  db.prepare(`INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, sent_at, acked_at) VALUES (?, 'document', 'P_TEST', '{}', ?, ?, ?)`).run(job_id, madeAt, madeAt, acked ? madeAt + 500 : null);
  db.prepare(`INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, ?, 'check', NULL, ?)`).run(job_id, bill_id, madeAt);
  return bill_id;
}
