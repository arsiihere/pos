/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';

// 05 v1.0.7 §5, plan §2B.5 task 6: hub migration 0023_billing. The rewind tests of earlier migrations go back to a
// pre-0023 hub with this helper; the table list is read from the migration itself, so it cannot drift from it.

export const BILLING_MIGRATION = '0023_billing.sql';
export const billingMigrationPath = fileURLToPath(new URL(`../../src/db/migrations/${BILLING_MIGRATION}`, import.meta.url));

/** Every table 0023 creates, in file order (dropping a table drops its indexes). */
export function billingTables(): string[] {
  const sql = readFileSync(billingMigrationPath, 'utf8').replace(/--[^\n]*/g, '');
  return [...sql.matchAll(/CREATE TABLE (\w+) \(/g)].map((m) => m[1]!);
}

/** Drops 0023's tables (the rewind tests then delete its checksum row and lower user_version themselves). */
export function dropBilling0023(db: Database.Database): void {
  // ⚠️ 05 v1.0.41 DB-23: 0030 runs after it (its bill_payments columns and index go with the table)
  // ⚠️ 05 v1.0.50 S2: 0037 runs after it (bill_holds, hub state)
  db.exec('DROP TABLE IF EXISTS bill_holds');
  dropBillingDesk0030Tables(db);
  for (const table of billingTables()) db.exec(`DROP TABLE ${table}`);
}

/** ⚠️ 05 v1.0.41 DB-23: the two tables 0030_billing_desk creates. */
export function dropBillingDesk0030Tables(db: Database.Database): void {
  db.exec('DROP TABLE payment_verifications; DROP TABLE card_settlements');
  db.exec('DROP TABLE IF EXISTS card_method_settlements'); // ⚠️ 05 v1.0.50 S1: 0035 runs after it (its billing-desk table)
}

/** ⚠️ 05 v1.0.41 DB-23: every 0030_billing_desk object (a rewind to before 0030 that keeps 0023's tables). */
export function dropBillingDesk0030(db: Database.Database): void {
  dropBillingDesk0030Tables(db);
  db.exec('DROP INDEX bill_payments_to_verify; ALTER TABLE bill_payments DROP COLUMN card_machine_id; ALTER TABLE bill_payments DROP COLUMN verify_state');
}
