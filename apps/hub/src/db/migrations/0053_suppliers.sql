-- 14 v0.3 §5: suppliers and khata. Projection `suppliers` (registered after `inventory`), rebuildable from the events;
-- no balance is stored anywhere (P-8). `supplier_texts` and `supplier_push` are hub state, never reset by a rebuild.
CREATE TABLE supplier_lines (             -- P-6, P-7: one row per entry of a supplier's page; never changed
  seq INTEGER NOT NULL, line_no INTEGER NOT NULL,          -- the event's seq; the line's id is "seq:line_no"
  supplier_id TEXT NOT NULL, kind TEXT NOT NULL, debt_minor INTEGER NOT NULL,
  date TEXT NOT NULL,                      -- the day it is about
  recorded_at INTEGER NOT NULL,
  business_day_id TEXT,                    -- the day it was written in; NULL until the next day opens (P-46)
  actor_id TEXT, source TEXT,
  entry_id TEXT NOT NULL, undoes_entry_id TEXT, undoes_kind TEXT,
  bill_id TEXT, bill_date TEXT, settle TEXT, amount_minor INTEGER,
  picks_json TEXT NOT NULL DEFAULT '[]',
  reason TEXT,
  shift_id TEXT,                           -- the drawer it moved; NULL = none
  approved INTEGER NOT NULL DEFAULT 0,
  corrects_entry_id TEXT,
  PRIMARY KEY (seq, line_no)) STRICT;
CREATE INDEX supplier_lines_supplier ON supplier_lines (supplier_id, seq, line_no);
CREATE INDEX supplier_lines_day ON supplier_lines (business_day_id, supplier_id);
CREATE INDEX supplier_lines_entry ON supplier_lines (entry_id);

CREATE TABLE supplier_bills (              -- what a bill is now: the projection's own state, no balance
  bill_id TEXT PRIMARY KEY, supplier_id TEXT,              -- NULL = a delivery without a supplier (P-18)
  kind TEXT NOT NULL,                      -- delivery | bill | opening
  entry_id TEXT NOT NULL,                  -- the opening entry of an opening bill, else the bill itself
  receipt_event_id TEXT UNIQUE,            -- the delivery as it stands: follows the corrections (P-10)
  date TEXT NOT NULL, seq INTEGER NOT NULL,
  settle TEXT NOT NULL, to_pay INTEGER NOT NULL DEFAULT 0,
  amounts_json TEXT, bill_total_minor INTEGER,             -- 08's amounts, folded from the receipt's own events (P-9)
  amount_minor INTEGER,                    -- NULL = to follow
  first_amount_minor INTEGER,              -- the first whole amount: a correction lowered it (P-16)
  reduced_minor INTEGER NOT NULL DEFAULT 0, sent_back_minor INTEGER NOT NULL DEFAULT 0,
  moved INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE INDEX supplier_bills_supplier ON supplier_bills (supplier_id, date);
CREATE INDEX supplier_bills_entry ON supplier_bills (entry_id);

CREATE TABLE suppliers_added (supplier_id TEXT PRIMARY KEY, name TEXT NOT NULL, seq INTEGER NOT NULL) STRICT;
CREATE TABLE supplier_day (one INTEGER PRIMARY KEY CHECK (one = 1), business_day_id TEXT) STRICT;  -- the open day

CREATE TABLE supplier_texts (subject_id TEXT NOT NULL, field TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (subject_id, field)) STRICT;
CREATE TABLE supplier_push (one INTEGER PRIMARY KEY CHECK (one = 1), generation TEXT NOT NULL,
  acked_seq INTEGER NOT NULL, acked_line_no INTEGER NOT NULL) STRICT;

ALTER TABLE petty_cash ADD COLUMN supplier_id TEXT;        -- 05 row M-1
ALTER TABLE petty_cash ADD COLUMN reverses_entry_id TEXT;
