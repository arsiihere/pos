import type Database from 'better-sqlite3';

// 07 v0.9.1 §5.1: hub migration 0045_owner_view (renumbered from 0044 at the module-02b-tk merge: 02b DN-B78 took 0044). The
// rewind tests of earlier migrations go back to a pre-0045 hub with this helper (before undoing 0044).

export const OWNER_VIEW_MIGRATION = '0045_owner_view.sql';

/** Undoes 0045's schema: the two owner tables (their indexes go with them). */
export function undoOwnerView0045(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS owner_days; DROP TABLE IF EXISTS owner_sync_state;');
}
