import type Database from 'better-sqlite3';

// ⚠️ 02b v1.0.38 S6b: hub migration 0038_orders_held (orders.held). The rewind tests of earlier migrations go back to a
// pre-0038 hub with this helper (before undoing 0037).

export const ORDERS_HELD_MIGRATION = '0038_orders_held.sql';

/** Undoes 0038's schema: the column dropped. */
export function undoOrdersHeld0038(db: Database.Database): void {
  const has = (db.prepare(`SELECT COUNT(*) FROM pragma_table_info('orders') WHERE name = 'held'`).pluck().get() as number) > 0;
  if (has) db.exec('ALTER TABLE orders DROP COLUMN held');
}
