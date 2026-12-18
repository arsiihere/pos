import type Database from 'better-sqlite3';

// 08 v1.4 Part C §5.1 (08c; 02b rows O-3, O-1 (6)): hub migration 0042_sale_cost. The rewind tests of earlier migrations
// go back to a pre-0042 hub with this helper (before undoing 0041).

export const SALE_COST_MIGRATION = '0042_sale_cost.sql';

/** Undoes 0042's schema: sale_line_costs, order_lines.added_seq and the two indexes dropped. */
export function undoSaleCost0042(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS sale_line_costs; DROP INDEX IF EXISTS order_lines_added_seq; DROP INDEX IF EXISTS orders_not_day_closed;');
  const has = (db.prepare(`SELECT COUNT(*) FROM pragma_table_info('order_lines') WHERE name = 'added_seq'`).pluck().get() as number) > 0;
  if (has) db.exec('ALTER TABLE order_lines DROP COLUMN added_seq');
}
