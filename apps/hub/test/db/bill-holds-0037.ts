import type Database from 'better-sqlite3';

// ⚠️ 05 v1.0.50 S2: hub migration 0037_bill_holds (the bill hold, hub state). The rewind tests of earlier migrations
// go back to a pre-0037 hub with this helper.

export const BILL_HOLDS_MIGRATION = '0037_bill_holds.sql';

/** Undoes 0037's schema: the table dropped (its rows with it). */
export function undoBillHolds0037(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS bill_holds');
}
