import type Database from 'better-sqlite3';

// ⚠️ 05 v1.0.56 L1: hub migration 0039_orders_ready_at (orders.ready_at_ms, the ready time stored at accept). The
// rewind tests of earlier migrations go back to a pre-0039 hub with this helper (before undoing 0038).

export const ORDERS_READY_AT_MIGRATION = '0039_orders_ready_at.sql';

/** Undoes 0039's schema: the column dropped. */
export function undoOrdersReadyAt0039(db: Database.Database): void {
  const has = (db.prepare(`SELECT COUNT(*) FROM pragma_table_info('orders') WHERE name = 'ready_at_ms'`).pluck().get() as number) > 0;
  if (has) db.exec('ALTER TABLE orders DROP COLUMN ready_at_ms');
}
