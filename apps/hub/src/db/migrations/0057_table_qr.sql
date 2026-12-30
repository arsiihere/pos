-- 02q §5.1: table QR ordering. Additive; no projection is folded again: no old event carries the new fields.
-- `table_qr_codes` is written by the `tables` projection; every other qr_* table is state of 02q (apps/hub/src/guest).
-- The counter of suggestions (slice B) comes with its own migration.
CREATE TABLE table_qr_codes (            -- projection of TableQrCodeSet
  table_id TEXT PRIMARY KEY,
  code     TEXT NOT NULL UNIQUE,         -- 12 Crockford base-32 characters (60 bits)
  set_at   INTEGER NOT NULL
);
CREATE TABLE qr_visits (                 -- state, not a projection
  visit_id       TEXT PRIMARY KEY,       -- ULID
  table_id       TEXT NOT NULL,          -- CHOOSING: the table; SEATED: the seating's primary table
  seating_id     TEXT,                   -- NULL while CHOOSING
  party_no       INTEGER,                -- NULL while CHOOSING
  state          TEXT NOT NULL CHECK (state IN ('CHOOSING','SEATED','ENDED')),
  end_reason     TEXT,
  party_size     INTEGER CHECK (party_size BETWEEN 1 AND 50),
  bill_mode_id   TEXT,                   -- B-3: the payment mode the guests chose last
  created_at     INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL,
  ended_at       INTEGER
);
CREATE UNIQUE INDEX qr_visits_seating ON qr_visits (seating_id) WHERE state = 'SEATED';   -- V-2; visitOfSeating
CREATE UNIQUE INDEX qr_visits_table ON qr_visits (table_id) WHERE state = 'CHOOSING';     -- V-2; join
CREATE TABLE qr_parties (                -- V-8a, V-6; a seating without a row is party 1
  seating_id     TEXT PRIMARY KEY,
  party_no       INTEGER NOT NULL
);
CREATE TABLE qr_party_joins (            -- V-6: after a join of tables the old parties also read the joined party's bills
  seating_id      TEXT NOT NULL,
  party_no        INTEGER NOT NULL,
  into_seating_id TEXT NOT NULL,
  into_party_no   INTEGER NOT NULL,
  PRIMARY KEY (seating_id, party_no)
);
CREATE TABLE qr_bills (                  -- which parties a bill belongs to (V-8b)
  bill_id         TEXT NOT NULL,
  seating_id      TEXT NOT NULL,
  party_no        INTEGER NOT NULL,
  first_closed_at INTEGER,               -- V-1 row 3
  last_closed_at  INTEGER,               -- readable until + 2 h
  PRIMARY KEY (seating_id, party_no, bill_id)
);
CREATE INDEX qr_bills_bill ON qr_bills (bill_id);
CREATE TABLE qr_pauses (                 -- V-12
  table_id TEXT PRIMARY KEY, by_staff_id TEXT NOT NULL, paused_at INTEGER NOT NULL
);
CREATE TABLE qr_members (
  member_id  TEXT PRIMARY KEY,
  visit_id   TEXT NOT NULL REFERENCES qr_visits (visit_id),
  token_hash BLOB NOT NULL UNIQUE,       -- SHA-256 of 32 random bytes; every request
  name       TEXT,                       -- NULL 30 days after the visit ended
  n          INTEGER NOT NULL,           -- join order: "Guest n"
  joined_at  INTEGER NOT NULL,
  left_at    INTEGER,                    -- V-1b: left a CHOOSING visit
  removed_at INTEGER
);
CREATE INDEX qr_members_visit ON qr_members (visit_id);
CREATE TABLE qr_carts (
  visit_id   TEXT PRIMARY KEY REFERENCES qr_visits (visit_id),
  cart_json  TEXT NOT NULL,              -- validated by Zod on load
  updated_at INTEGER NOT NULL
);
ALTER TABLE orders ADD COLUMN guest_member_id TEXT;       -- OrderPlaced.guest; name on rounds and tiles
ALTER TABLE order_lines ADD COLUMN wanted_g INTEGER;
ALTER TABLE order_lines ADD COLUMN suggested_from TEXT;
ALTER TABLE order_lines ADD COLUMN guest_units_json TEXT;  -- [{ member_id, units }]
