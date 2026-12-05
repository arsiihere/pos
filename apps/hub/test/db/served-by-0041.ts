import type Database from 'better-sqlite3';

// ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): hub migration 0041_order_lines_served_by (order_lines.served_by, who served the
// line). The rewind tests of earlier migrations go back to a pre-0041 hub with this helper (before undoing 0040).

export const ORDER_LINES_SERVED_BY_MIGRATION = '0041_order_lines_served_by.sql';

/** Undoes 0041's schema: the column dropped. */
export function undoOrderLinesServedBy0041(db: Database.Database): void {
  const has = (db.prepare(`SELECT COUNT(*) FROM pragma_table_info('order_lines') WHERE name = 'served_by'`).pluck().get() as number) > 0;
  if (has) db.exec('ALTER TABLE order_lines DROP COLUMN served_by');
}
