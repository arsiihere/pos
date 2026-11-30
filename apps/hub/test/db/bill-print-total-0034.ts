import type Database from 'better-sqlite3';

// ⚠️ 05 v1.0.49 QC-5: hub migration 0034_bill_print_jobs_total (bill_print_jobs.total_minor). The rewind tests of
// earlier migrations that keep the billing tables go back to a pre-0034 hub with this helper.

export const BILL_PRINT_TOTAL_MIGRATION = '0034_bill_print_jobs_total.sql';

/** Undoes 0034's schema: the column dropped (its values with it). */
export function undoBillPrintTotal0034(db: Database.Database): void {
  db.exec('ALTER TABLE bill_print_jobs DROP COLUMN total_minor');
}
