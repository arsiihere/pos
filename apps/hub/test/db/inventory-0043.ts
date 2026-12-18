import type Database from 'better-sqlite3';

// 08 v1.4 Part D §5.2 (08d h1): hub migration 0043_inventory. The rewind tests of earlier migrations go back to a
// pre-0043 hub with this helper (before undoing 0042).

export const INVENTORY_MIGRATION = '0043_inventory.sql';

/** Undoes 0043's schema: the six inventory tables (their indexes go with them). */
export function undoInventory0043(db: Database.Database): void {
  db.exec(
    'DROP TABLE IF EXISTS inventory_moves; DROP TABLE IF EXISTS inventory_count_history; DROP TABLE IF EXISTS inventory_counts; ' +
      'DROP TABLE IF EXISTS inventory_day_sets; DROP TABLE IF EXISTS inventory_item_cost; DROP TABLE IF EXISTS daily_sheets;',
  );
}
