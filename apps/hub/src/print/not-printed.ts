import type Database from 'better-sqlite3';

// ⚠️ 03c v1.0.20 PQ8-3 (05 v1.0.61 QA8-9, R8-9, R4-4): THE rule for "this kitchen ticket did not print" — one place
// every screen that sent it reads (the desk's bill view, the tablet's seating orders). A kitchen job is NOT PRINTED
// while it is unacked and uncancelled and either failed at least once (`attempts > 0`) or its printer has an open
// printer_problem request. The job stays queued and prints when the printer is back (03c §3.7, unchanged); the KDS
// has the line from the fire (S6b, unchanged). One statement for any number of orders.

// ⚠️ 03c v1.0.21 PQ9-1 (05 v1.0.62 QA9 R9-17, R9-1): the rule is THE ONE for every job, kitchen and document — a
// print never fails silently. A job (alias `j`, its printer's printer_runtime as `pr`) is NOT PRINTED while it is
// unacked and uncancelled and its own send failed (`attempts > 0`), OR its printer's last send failed
// (`pr.last_error`, cleared by the printer's next ack: a job queued behind a failing head is not printed either, at
// once, never "printing"), OR its printer has an open printer_problem. The document jobs' state ('failed',
// document-jobs.ts), the Z / day report's print state (reports.ts) and the kitchen lines below all read it.
export const NOT_PRINTED_WHEN = (j: string, pr: string): string =>
  `(${j}.attempts > 0 OR ${pr}.last_error IS NOT NULL OR EXISTS (SELECT 1 FROM alerts pa WHERE pa.alert_id = ${pr}.problem_alert_id AND pa.state = 'open'))`;

// ⚠️ 03c v1.0.29 PQ17-1 (QA17-3): a kitchen / reprint job that ended without paper (cancelled with a print_fold_skips row
// named by its job id: a render failure, or a printer-only station's job with a live line left empty) is NOT PRINTED too,
// until a later kitchen / reprint job of its ticket is acked (a Reprint). `j` = the job, `alive` = the other rule.
export const KITCHEN_NOT_PRINTED = (j: string, alive: string): string =>
  `((${j}.acked_at IS NULL AND ${j}.cancelled_at IS NULL AND ${alive})
    OR (${j}.cancelled_at IS NOT NULL AND EXISTS (SELECT 1 FROM print_fold_skips nk WHERE nk.event_id = ${j}.job_id)
        AND NOT EXISTS (SELECT 1 FROM print_jobs later WHERE later.ticket_id = ${j}.ticket_id AND later.kind IN ('kitchen', 'reprint')
                          AND later.acked_at IS NOT NULL AND later.cancelled_at IS NULL AND later.created_at >= ${j}.created_at)))`;

const NOT_PRINTED = `SELECT tl.order_item_id, p.name AS printer_name
  FROM print_jobs pj
  JOIN ticket_lines tl ON tl.ticket_id = pj.ticket_id
  LEFT JOIN station_outputs so ON so.station_id = pj.station_id
  JOIN printers p ON p.printer_id = COALESCE(pj.printer_id, so.printer_id)
  LEFT JOIN printer_runtime pr ON pr.printer_id = p.printer_id
 WHERE pj.kind = 'kitchen'
   AND pj.order_id IN (SELECT value FROM json_each(@orders))
   AND ${KITCHEN_NOT_PRINTED('pj', NOT_PRINTED_WHEN('pj', 'pr'))}
 ORDER BY p.name, tl.order_item_id`;

export interface NotPrinted {
  printer_name: string;
  order_item_ids: string[];
}

/** the lines of `order_ids` whose kitchen ticket has not printed, by printer (empty when every ticket printed) */
export function notPrinted(db: Database.Database, order_ids: readonly string[]): NotPrinted[] {
  if (order_ids.length === 0) return [];
  const rows = db.prepare(NOT_PRINTED).all({ orders: JSON.stringify(order_ids) }) as Array<{ order_item_id: string; printer_name: string }>;
  const by = new Map<string, string[]>();
  for (const r of rows) by.set(r.printer_name, [...(by.get(r.printer_name) ?? []), r.order_item_id]);
  return [...by].map(([printer_name, order_item_ids]) => ({ printer_name, order_item_ids }));
}

/** order_item_id → the printer its ticket is waiting on (the tablet's per-line `not_printed_on`) */
export function notPrintedOn(rows: readonly NotPrinted[]): Map<string, string> {
  return new Map(rows.flatMap((r) => r.order_item_ids.map((id) => [id, r.printer_name] as const)));
}
