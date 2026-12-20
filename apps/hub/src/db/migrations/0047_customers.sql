-- ⚠️ 13 v1.1 §5 (Customers; §11 task 3). Named 0046, the next contiguous hub number on module-02b-tk: the lead reserved
-- 0047 because 10's lane holds 0046 unmerged; hub user_version is contiguous, so whichever lane merges second takes the
-- next free number at merge (C2-m12). Projection `customers` (registered after `orders`), rebuildable from the
-- `customer` stream; no foreign keys (§2). `customer_texts` and `customer_backfill` are hub state, never reset.
-- projections (rebuildable from the `customer` stream)
CREATE TABLE customers (
  customer_id       TEXT PRIMARY KEY,
  name              TEXT,
  primary_phone_key TEXT,                        -- NULL only once archived (L)
  created_at        INTEGER NOT NULL,
  blacklist_open    INTEGER NOT NULL DEFAULT 0 CHECK (blacklist_open >= 0),
  archived_at       INTEGER                      -- L
);
CREATE INDEX customers_name ON customers (name COLLATE NOCASE, customer_id) WHERE name IS NOT NULL;   -- Q3 name keyset

CREATE TABLE customer_phones (
  phone_key   TEXT PRIMARY KEY,                  -- C-3; also the Q3 digit keyset
  customer_id TEXT NOT NULL,
  phone       TEXT NOT NULL,
  added_at    INTEGER NOT NULL
);
CREATE INDEX customer_phones_customer ON customer_phones (customer_id);

CREATE TABLE customer_addresses (
  address_id   TEXT PRIMARY KEY,
  customer_id  TEXT NOT NULL,
  label        TEXT NOT NULL CHECK (label IN ('home','office','other')),
  area_id      TEXT,
  area_name    TEXT,
  has_landmark INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER NOT NULL                  -- text and landmark: customer_texts
);
CREATE INDEX customer_addresses_recent ON customer_addresses (customer_id, last_used_at DESC);

CREATE TABLE customer_blacklist (
  entry_id    TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('refused','not_found','wrong_address','fake_order','other')),
  has_note    INTEGER NOT NULL DEFAULT 0,        -- note: customer_texts (entry_id, 'entry_note')
  order_id    TEXT,
  by_staff_id TEXT,
  at          INTEGER NOT NULL,
  lift_id     TEXT,                              -- lift note: customer_texts (lift_id, 'lift_note')
  lifted_at   INTEGER,
  lifted_by   TEXT
);
CREATE INDEX customer_blacklist_customer ON customer_blacklist (customer_id, at DESC);
CREATE UNIQUE INDEX customer_blacklist_open_order ON customer_blacklist (customer_id, order_id)
  WHERE lifted_at IS NULL AND order_id IS NOT NULL;

CREATE TABLE customer_orders (
  order_id    TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  linked_at   INTEGER NOT NULL
);
CREATE INDEX customer_orders_customer ON customer_orders (customer_id);

-- hub state (NOT a projection: never reset by a rebuild, never synced, never logged; the 05 bill_texts pattern)
CREATE TABLE customer_texts (
  subject_id TEXT NOT NULL,                      -- address_id, entry_id, lift_id, or customer_id (customer_note, L)
  field      TEXT NOT NULL CHECK (field IN ('address_text','landmark','entry_note','lift_note','customer_note')),
  text       TEXT NOT NULL,
  PRIMARY KEY (subject_id, field)
);
CREATE TABLE customer_backfill (cursor_ms INTEGER NOT NULL);   -- hub state, one row (§6.1a)
INSERT INTO customer_backfill (cursor_ms) VALUES (0);           -- seeded by the migration (H4-n11)
