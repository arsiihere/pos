import type Database from 'better-sqlite3';

// 05 v1.0.97 row B-1: hub migration 0046_invoice_number_floors (the `billing` floors table). The rewind tests of earlier
// migrations go back to a pre-0046 hub with this helper (before undoing 0045).

export const INVOICE_FLOORS_MIGRATION = '0046_invoice_number_floors.sql';

/** Undoes 0046's schema: the floors table. */
export function undoInvoiceFloors0046(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS invoice_number_floors;');
}
