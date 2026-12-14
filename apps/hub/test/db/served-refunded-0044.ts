import type Database from 'better-sqlite3';

// ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1): hub migration 0044_order_lines_served_refunded. The rewind tests of earlier
// migrations go back to a pre-0044 hub with this helper (before undoing 0043).

export const SERVED_REFUNDED_MIGRATION = '0044_order_lines_served_refunded.sql';

/** Undoes 0044's schema: the `order_lines.served_refunded` column. */
export function undoServedRefunded0044(db: Database.Database): void {
  const has = (db.prepare(`SELECT COUNT(*) FROM pragma_table_info('order_lines') WHERE name = 'served_refunded'`).pluck().get() as number) > 0;
  if (has) db.exec('ALTER TABLE order_lines DROP COLUMN served_refunded;');
}
