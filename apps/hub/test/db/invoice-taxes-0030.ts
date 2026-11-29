import type Database from 'better-sqlite3';

// ⚠️ 05 v1.0.41 DB-26, DB-27: hub migration 0030_invoice_taxes_by_mode (lane A2; 0033 at merge). The rewind tests of
// earlier migrations that keep the billing tables go back to a pre-0030 hub with this helper.

export const INVOICE_TAXES_MIGRATION = '0030_invoice_taxes_by_mode.sql';

/** invoice_taxes as 0023 created it (keyed by payment class). */
export const INVOICE_TAXES_0023 = `CREATE TABLE invoice_taxes (
  invoice_id TEXT NOT NULL, tax_profile_id TEXT NOT NULL, tax_code TEXT NOT NULL, payment_class TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK (seq BETWEEN 1 AND 4), compound INTEGER NOT NULL CHECK (compound IN (0,1)), label TEXT NOT NULL,
  rate_bp INTEGER NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000), base_minor INTEGER NOT NULL, tax_minor INTEGER NOT NULL CHECK (tax_minor >= 0), rate_ref TEXT,
  PRIMARY KEY (invoice_id, tax_profile_id, tax_code, payment_class)
)`;

/** Undoes 0030's schema (its rows: invoice_taxes back to the 0023 key, summed as the old fold did; the payment rate dropped). */
export function undoInvoiceTaxes0030(db: Database.Database): void {
  db.exec(`CREATE TABLE invoice_taxes_old AS SELECT * FROM invoice_taxes; DROP TABLE invoice_taxes; ${INVOICE_TAXES_0023};
    INSERT INTO invoice_taxes (invoice_id, tax_profile_id, tax_code, payment_class, seq, compound, label, rate_bp, base_minor, tax_minor, rate_ref)
      SELECT invoice_id, tax_profile_id, tax_code, payment_class, MIN(seq), MIN(compound), MIN(label), MIN(rate_bp), SUM(base_minor), SUM(tax_minor), MIN(rate_ref)
      FROM invoice_taxes_old GROUP BY invoice_id, tax_profile_id, tax_code, payment_class;
    DROP TABLE invoice_taxes_old;
    ALTER TABLE bill_payments DROP COLUMN tax_rate_bp;`);
}
