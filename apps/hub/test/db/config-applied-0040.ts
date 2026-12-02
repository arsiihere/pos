import type Database from 'better-sqlite3';

// ⚠️ 05 v1.0.57 P1: hub migration 0040_config_applied (the applied-config history a bill's pricing reads). The rewind
// tests of earlier migrations go back to a pre-0040 hub with this helper (before undoing 0039).

export const CONFIG_APPLIED_MIGRATION = '0040_config_applied.sql';

/** Undoes 0040's schema: the table dropped. */
export function undoConfigApplied0040(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS config_applied');
}
