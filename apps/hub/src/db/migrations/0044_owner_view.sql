-- 07 v0.9.2 §5.1 (Owner View): hub state, not projections (no registry entry, no checkpoint); the owner sync worker
-- (§7) writes them. No backfill.
CREATE TABLE owner_days (                   -- hub state, not a projection
  business_day_id TEXT PRIMARY KEY,
  business_date   TEXT NOT NULL,
  open_seq        INTEGER NOT NULL,
  opened_at       INTEGER NOT NULL,
  closed          INTEGER NOT NULL CHECK (closed IN (0,1)),
  schema_version  INTEGER NOT NULL,
  doc_json        TEXT NOT NULL,
  doc_hash        TEXT NOT NULL,           -- sha256hex(canonicalJson(doc)); figures only
  built_seq       INTEGER NOT NULL,        -- read 0 of the build's snapshot
  built_at        INTEGER NOT NULL,        -- every build updates it, even with an equal hash
  pushed_hash     TEXT, pushed_at INTEGER,
  push_error      TEXT, push_error_at INTEGER
);
CREATE INDEX owner_days_order ON owner_days (open_seq);     -- worker picks + push order
CREATE INDEX owner_days_date  ON owner_days (business_date); -- hub range reads
CREATE TABLE owner_sync_state (             -- one row; created by the worker after its first reset
  k INTEGER PRIMARY KEY CHECK (k = 1),
  generation    INTEGER NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('ok','reset_required','unauthorized','offline')),   -- no hub_schema column (C-11)
  status_at     INTEGER NOT NULL,          -- when `status` last CHANGED ("Offline since …")
  last_ok_at    INTEGER                    -- every `ok` answer, heartbeats too ("up to date · 2 min ago"); A1
);

