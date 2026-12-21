-- ⚠️ 07 v0.9.13 FB-O1 (05 v1.0.101 FB-9): the owner view's "Sent to {AUTHORITY}" / "System only" per day, kept as
-- columns of owner_days for the year panel's one grouped read. STORED generated columns read the pushed doc's
-- sums.money.fiscal, so ingest is unchanged and a doc without the split (no authority, or an older hub) stays NULL
-- ("—", never a guessed split). Number: the next after lane-10 / 12's 0036_delivery_config. Expand only.
ALTER TABLE owner_days
  ADD COLUMN sent_gross_minor BIGINT GENERATED ALWAYS AS ((doc #>> '{sums,money,fiscal,sent_gross_minor}')::bigint) STORED,
  ADD COLUMN sent_tax_minor BIGINT GENERATED ALWAYS AS ((doc #>> '{sums,money,fiscal,sent_tax_minor}')::bigint) STORED,
  ADD COLUMN system_only_gross_minor BIGINT GENERATED ALWAYS AS ((doc #>> '{sums,money,fiscal,system_only_gross_minor}')::bigint) STORED,
  ADD COLUMN system_only_tax_minor BIGINT GENERATED ALWAYS AS ((doc #>> '{sums,money,fiscal,system_only_tax_minor}')::bigint) STORED,
  ADD COLUMN sent_later_gross_minor BIGINT GENERATED ALWAYS AS ((doc #>> '{sums,money,fiscal,sent_later_gross_minor}')::bigint) STORED,
  ADD COLUMN sent_later_tax_minor BIGINT GENERATED ALWAYS AS ((doc #>> '{sums,money,fiscal,sent_later_tax_minor}')::bigint) STORED;
