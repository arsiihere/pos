import type Database from 'better-sqlite3';

// ⚠️ 13 v1.1 §5: hub migration 0046_customers (the next contiguous number on module-02b-tk; renumbered at merge if
// 10's lane takes it first). The rewind tests of earlier migrations go back to a pre-0046 hub with this helper (before
// undoing 0045).

export const CUSTOMERS_MIGRATION = '0046_customers.sql';

/** Undoes 0046's schema: the five projection tables and the two hub-state tables (their indexes go with them). */
export function undoCustomers0046(db: Database.Database): void {
  db.exec(
    'DROP TABLE IF EXISTS customers; DROP TABLE IF EXISTS customer_phones; DROP TABLE IF EXISTS customer_addresses; ' +
      'DROP TABLE IF EXISTS customer_blacklist; DROP TABLE IF EXISTS customer_orders; DROP TABLE IF EXISTS customer_texts; ' +
      'DROP TABLE IF EXISTS customer_backfill;',
  );
}
