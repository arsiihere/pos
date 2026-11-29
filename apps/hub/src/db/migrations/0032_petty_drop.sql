-- ⚠️ 05 v1.0.41 DB-9 (owner 2026-11-29 R7): the petty kind `drop` (cash to the safe) and its `bag_no`. The 0023
-- CHECK on petty_cash.kind refuses 'drop', and SQLite cannot alter a CHECK, so the table is rebuilt: same columns
-- plus `bag_no`, every row copied as it is, the two indexes recreated. No other table changes; no checkpoint deleted
-- (the `shifts` fold writes the same rows as before for every older event).
-- MERGE NOTE (lane C): numbered 0032 in the merged build, after 0030_billing_desk and 0031_billing_returns.
CREATE TABLE petty_cash_new (
  entry_id TEXT PRIMARY KEY, shift_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('advance','out','in','drop')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  category_id TEXT, advance_staff_id TEXT, at INTEGER NOT NULL,
  settled_at INTEGER, settled_shift_id TEXT, spent_minor INTEGER, returned_minor INTEGER,
  bag_no TEXT                                    -- DB-9: PettyCashDropped.bag_no; NULL on every other kind
);
INSERT INTO petty_cash_new (entry_id, shift_id, kind, amount_minor, category_id, advance_staff_id, at, settled_at, settled_shift_id, spent_minor, returned_minor)
  SELECT entry_id, shift_id, kind, amount_minor, category_id, advance_staff_id, at, settled_at, settled_shift_id, spent_minor, returned_minor FROM petty_cash;
DROP TABLE petty_cash;
ALTER TABLE petty_cash_new RENAME TO petty_cash;
CREATE INDEX petty_cash_shift ON petty_cash (shift_id);
CREATE INDEX petty_cash_open  ON petty_cash (at) WHERE kind = 'advance' AND settled_at IS NULL;
