-- ⚠️ 12 v1.3 §5, §11 task 6. Named 0048, the next contiguous number on this lane (after 0047_orders_delivery);
-- renumber at merge (README "Migration numbers"). The DDL is §5's, as written. No FKs. Projection `delivery`
-- (apps/hub/src/delivery/projection.ts) owns every table but `delivery_texts` (hub state: never reset, synced or logged).
-- projections (rebuildable from events only)
CREATE TABLE delivery_orders (                 -- every order of a delivery key (from OrderPlaced; D3-M1)
  order_id   TEXT PRIMARY KEY,
  bill_key   TEXT NOT NULL,
  is_root    INTEGER NOT NULL CHECK (is_root IN (0,1)),
  cancelled  INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0,1)),
  billed     INTEGER NOT NULL DEFAULT 0 CHECK (billed IN (0,1))
);
CREATE INDEX delivery_orders_key ON delivery_orders (bill_key);

CREATE TABLE delivery_keys (
  bill_key          TEXT PRIMARY KEY,
  root_order_id     TEXT NOT NULL UNIQUE,
  customer_id       TEXT NOT NULL,
  address_id        TEXT,
  area_id           TEXT NOT NULL,
  area_name         TEXT NOT NULL,
  pay_plan          TEXT NOT NULL CHECK (pay_plan IN ('cod','prepaid')),
  charge_line_id    TEXT NOT NULL,
  promised_at       INTEGER NOT NULL,
  state             TEXT NOT NULL CHECK (state IN ('waiting','out','delivered','came_back','settled','cancelled')),
  settled_via       TEXT CHECK (settled_via IN ('rider','prepaid','desk')),
  trip_id           TEXT,
  rider_staff_id    TEXT,
  dispatched_at     INTEGER,
  delivered_at      INTEGER,                    -- board "out since", Z average minutes
  came_back_reason  TEXT CHECK (came_back_reason IN ('customer_not_found','refused','wrong_address','customer_cancelled','other')),
  came_back_id      TEXT,
  settlement_id     TEXT,
  business_date     TEXT NOT NULL
);
CREATE INDEX delivery_keys_open  ON delivery_keys (state, promised_at) WHERE state NOT IN ('settled','cancelled');
CREATE INDEX delivery_keys_rider ON delivery_keys (rider_staff_id, state) WHERE rider_staff_id IS NOT NULL;

CREATE TABLE delivery_bills (                  -- bill_id → key, folded from BillOpened with a delivery: key (H4-m1)
  bill_id   TEXT PRIMARY KEY,
  bill_key  TEXT NOT NULL
);
CREATE INDEX delivery_bills_key ON delivery_bills (bill_key);   -- Q2 bill_id

CREATE TABLE delivery_invoices (               -- sale invoices of a key and their returns (paid-cancel rule)
  invoice_id      TEXT PRIMARY KEY,
  bill_key        TEXT NOT NULL,
  total_minor     INTEGER NOT NULL,
  returned_minor  INTEGER NOT NULL DEFAULT 0,   -- Z only
  units_total     INTEGER NOT NULL,             -- the full-return rule (H4-m3)
  units_returned  INTEGER NOT NULL DEFAULT 0,
  dead            INTEGER NOT NULL DEFAULT 0 CHECK (dead IN (0,1))   -- credited by a reopen
);
CREATE INDEX delivery_invoices_key ON delivery_invoices (bill_key);

CREATE TABLE delivery_trips (
  trip_id             TEXT PRIMARY KEY,
  rider_staff_id      TEXT NOT NULL,
  dispatched_at       INTEGER NOT NULL,
  float_minor         INTEGER NOT NULL DEFAULT 0 CHECK (float_minor >= 0),
  float_shift_id      TEXT,
  float_settlement_id TEXT
);
CREATE INDEX delivery_trips_float_open ON delivery_trips (rider_staff_id) WHERE float_minor > 0 AND float_settlement_id IS NULL;
CREATE INDEX delivery_trips_float_shift ON delivery_trips (float_shift_id) WHERE float_minor > 0;   -- Z (D3-m18)

CREATE TABLE rider_settlements (
  settlement_id      TEXT PRIMARY KEY,
  rider_staff_id     TEXT NOT NULL,
  shift_id           TEXT NOT NULL,
  at                 INTEGER NOT NULL,
  business_date      TEXT NOT NULL,
  should_minor       INTEGER NOT NULL,
  given_minor        INTEGER NOT NULL,
  float_minor        INTEGER NOT NULL,
  drawer_delta_minor INTEGER NOT NULL,
  short_minor        INTEGER NOT NULL DEFAULT 0 CHECK (short_minor >= 0),
  extra_minor        INTEGER NOT NULL DEFAULT 0 CHECK (extra_minor >= 0),
  short_reason_code  TEXT CHECK (short_reason_code IN ('counted_wrong','change_given','lost','other')),
  approval_alert_id  TEXT UNIQUE,
  booked_as_owed     INTEGER NOT NULL DEFAULT 0 CHECK (booked_as_owed IN (0,1))
);
CREATE INDEX rider_settlements_shift ON rider_settlements (shift_id);                        -- Z
CREATE INDEX rider_settlements_day   ON rider_settlements (rider_staff_id, business_date);   -- S-6 day's Σ short

CREATE TABLE rider_receivables (               -- 12's short ledger (S-8)
  receivable_id   TEXT PRIMARY KEY,
  rider_staff_id  TEXT NOT NULL,
  settlement_id   TEXT NOT NULL,
  amount_minor    INTEGER NOT NULL CHECK (amount_minor > 0),
  repaid_minor    INTEGER NOT NULL DEFAULT 0,
  written_off_minor INTEGER NOT NULL DEFAULT 0,
  business_date   TEXT NOT NULL,
  CHECK (repaid_minor + written_off_minor <= amount_minor)
);
CREATE INDEX rider_receivables_open ON rider_receivables (rider_staff_id) WHERE repaid_minor + written_off_minor < amount_minor;

CREATE TABLE rider_receivable_moves (          -- per-day / per-shift Z lines (D4-m6)
  move_id        TEXT PRIMARY KEY,              -- repayment_id or write_off_id
  receivable_id  TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('repaid','written_off')),
  amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
  mode_id        TEXT,                          -- repaid only (cash mode)
  shift_id       TEXT,                          -- repaid only
  business_date  TEXT NOT NULL
);
CREATE INDEX rider_receivable_moves_shift ON rider_receivable_moves (shift_id) WHERE shift_id IS NOT NULL;
CREATE INDEX rider_receivable_moves_day   ON rider_receivable_moves (business_date);

CREATE TABLE delivery_permits (
  alert_id      TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('blacklisted_cod','rider_short')),
  subject_id    TEXT NOT NULL,
  requester_id  TEXT NOT NULL,
  business_date TEXT NOT NULL,
  values_json   TEXT NOT NULL,
  used_by       TEXT
);

-- hub state (never reset, synced or logged; erased with the order's retention or a 13 archive of the customer — D3-m20;
-- rows keyed by attempt_id / note_id / write_off_id follow the business_date of their settlement or receivable, H4-n6)
CREATE TABLE delivery_texts (
  subject_id TEXT NOT NULL,                    -- root order_id | came_back_id | settlement attempt id | note_id | repayment / write-off id
  field      TEXT NOT NULL CHECK (field IN ('address_text','landmark','note','came_back_note','short_reason','charge_reason','write_off_note')),
  text       TEXT NOT NULL,
  PRIMARY KEY (subject_id, field)
);
