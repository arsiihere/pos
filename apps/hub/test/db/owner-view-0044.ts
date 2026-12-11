import type Database from 'better-sqlite3';

// 07 v0.9.1 §5.1: hub migration 0044_owner_view. The rewind tests of earlier migrations go back to a pre-0044 hub with
// this helper (before undoing 0043).

export const OWNER_VIEW_MIGRATION = '0044_owner_view.sql';

/** Undoes 0044's schema: the two owner tables (their indexes go with them). */
export function undoOwnerView0044(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS owner_days; DROP TABLE IF EXISTS owner_sync_state;');
}
