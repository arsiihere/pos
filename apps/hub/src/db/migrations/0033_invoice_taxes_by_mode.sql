-- ⚠️ 05 v1.0.41 DB-26, DB-27 (lead answers 2 and 3, owner 2026-11-29 DESK-BUILD): hub migration "0033_invoice_taxes_by_mode"
-- (built as 0030 on lane A2's branch; renumbered 0033 by the lead at merge). Earlier migrations are never edited.
--
-- DB-26: the invoice-tax projection is keyed per payment MODE group — mode_group = the row's sorted `mode_ids` joined
-- by ',' (InvoiceIssued / InvoiceCredited, DB-2 (3)), or the row's payment class for a row with none (a pre-v1.0.41
-- row, or a one-rate invoice) — with its rate_bp; rows are never summed (two digital modes at 5 % and 4 % on one bill
-- are two rows). The key also carries rate_bp: one mode paid before and after a rate change (DB-27) gives two groups
-- of the same mode at two rates. SQLite cannot change a primary key, so the table is rebuilt (the 0025 pattern); the
-- rows are copied (mode_group = payment_class) and then refolded from the events below.
CREATE TABLE invoice_taxes_v2 (
  invoice_id TEXT NOT NULL, tax_profile_id TEXT NOT NULL, tax_code TEXT NOT NULL, payment_class TEXT NOT NULL,
  mode_group TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK (seq BETWEEN 1 AND 4), compound INTEGER NOT NULL CHECK (compound IN (0,1)), label TEXT NOT NULL,
  rate_bp INTEGER NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000), base_minor INTEGER NOT NULL, tax_minor INTEGER NOT NULL CHECK (tax_minor >= 0), rate_ref TEXT,
  PRIMARY KEY (invoice_id, tax_profile_id, tax_code, mode_group, rate_bp)
);
INSERT INTO invoice_taxes_v2 (invoice_id, tax_profile_id, tax_code, payment_class, mode_group, seq, compound, label, rate_bp, base_minor, tax_minor, rate_ref)
  SELECT invoice_id, tax_profile_id, tax_code, payment_class, payment_class, seq, compound, label, rate_bp, base_minor, tax_minor, rate_ref FROM invoice_taxes;
DROP TABLE invoice_taxes;
ALTER TABLE invoice_taxes_v2 RENAME TO invoice_taxes;

-- DB-27: PaymentAdded.tax_rate_bp, the mode's rate when the payment was taken; NULL = an older payment (the mode's
-- current rate prices it)
ALTER TABLE bill_payments ADD COLUMN tax_rate_bp INTEGER CHECK (tax_rate_bp IS NULL OR tax_rate_bp BETWEEN 0 AND 10000);

-- The `billing` checkpoint is deleted, so the next boot resets `billing` and refolds it from seq 0 (00 v1.10 H-2; the
-- 0029 pattern): invoice_taxes from InvoiceIssued / InvoiceCredited (their rows already carry mode_ids), and
-- bill_payments.tax_rate_bp from PaymentAdded. No data UPDATE.
DELETE FROM projection_checkpoints WHERE projection = 'billing';
