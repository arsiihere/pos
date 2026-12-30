-- 15 v0.3 §5 (O-30 to O-35): petty cash said to have paid deliveries. The two tables and `petty_minor` belong to 14's
-- projection `suppliers`, rebuildable from the events; no drawer, shift or petty cash row is touched. `petty_since` is hub
-- state, never reset by a rebuild.
CREATE TABLE petty_joins (
  join_id TEXT PRIMARY KEY, entry_id TEXT NOT NULL,        -- the petty cash entry
  entry_date TEXT NOT NULL, spent_minor INTEGER NOT NULL,  -- as they were when it was joined: `petty_cash` is another projection's
  rest_other INTEGER NOT NULL DEFAULT 0,                   -- "The rest is not goods": what was left then
  at INTEGER NOT NULL, actor_id TEXT,
  undone INTEGER NOT NULL DEFAULT 0, undone_at INTEGER, undone_by TEXT, undo_entry_id TEXT) STRICT;
CREATE INDEX petty_joins_entry ON petty_joins (entry_id);

CREATE TABLE petty_join_parts (join_id TEXT NOT NULL, bill_id TEXT NOT NULL, amount_minor INTEGER NOT NULL,
  PRIMARY KEY (join_id, bill_id)) STRICT;
CREATE INDEX petty_join_parts_bill ON petty_join_parts (bill_id);

ALTER TABLE supplier_bills ADD COLUMN petty_minor INTEGER NOT NULL DEFAULT 0;  -- the standing parts of the bill

-- O-35: "Deliveries, payment not known" lists what came from this update on
CREATE TABLE petty_since (one INTEGER PRIMARY KEY CHECK (one = 1), seq INTEGER NOT NULL) STRICT;
INSERT INTO petty_since (one, seq) SELECT 1, COALESCE(MAX(seq), 0) FROM events;
