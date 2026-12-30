-- 12r v0.10 §5 migration (b2): the money tables of the door payments (0055 brought what the rider marks). Every table here
-- but the last two is a projection: `delivery` and `audit` (the new `rider_settled` rows, 04 §3.6) are folded again from
-- event 0; `payment_verifications` keeps its rows and its checkpoint, the columns are filled as its fold would.

CREATE TABLE delivery_settled_orders (         -- projection `delivery`: how each order of a rider settle was booked
  settlement_id TEXT NOT NULL,
  root_order_id TEXT NOT NULL,
  trip_id       TEXT NOT NULL,
  booked        TEXT NOT NULL CHECK (booked IN ('cash','door','none')),
  cash_minor    INTEGER NOT NULL DEFAULT 0,                     -- row 6: the cash booked for this order
  dues_json     TEXT    NOT NULL DEFAULT '{}',                  -- due per door mode and in cash: rows 6, 6b, 12-Q67
  cash_back_at  INTEGER,                                        -- row 6 once
  payment_id    TEXT,                                           -- its 05 payment: is the bill's cash still the rider's?
  PRIMARY KEY (settlement_id, root_order_id)
);
CREATE INDEX delivery_settled_orders_order ON delivery_settled_orders (root_order_id, trip_id);

CREATE TABLE delivery_extra_cash (             -- projection `delivery`: DP-16
  settlement_id  TEXT NOT NULL,                -- the settle that took it
  root_order_id  TEXT NOT NULL,
  rider_staff_id TEXT NOT NULL,
  amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
  used_minor     INTEGER NOT NULL DEFAULT 0 CHECK (used_minor BETWEEN 0 AND amount_minor),
  PRIMARY KEY (settlement_id, root_order_id)
);
CREATE INDEX delivery_extra_cash_open ON delivery_extra_cash (root_order_id) WHERE used_minor < amount_minor;

ALTER TABLE rider_settlements ADD COLUMN short_used_minor INTEGER NOT NULL DEFAULT 0;   -- row 6: each short once

-- a projection, dropped and folded again (its index goes with it)
DROP TABLE rider_receivables;
CREATE TABLE rider_receivables (
  receivable_id     TEXT PRIMARY KEY,
  kind              TEXT NOT NULL CHECK (kind IN ('short','door_payment')),
  payment_id        TEXT,                                       -- door_payment only
  rider_staff_id    TEXT NOT NULL,
  settlement_id     TEXT NOT NULL,
  amount_minor      INTEGER NOT NULL CHECK (amount_minor > 0),
  repaid_minor      INTEGER NOT NULL DEFAULT 0,
  written_off_minor INTEGER NOT NULL DEFAULT 0,
  covered_minor     INTEGER NOT NULL DEFAULT 0,                 -- short: row 6; door_payment: DP-16's extra
  lifted_at         INTEGER,                                    -- DP-12b: no longer owed
  returned_minor    INTEGER NOT NULL DEFAULT 0,                 -- lifted: repaid money given back (#17)
  extra_json        TEXT NOT NULL DEFAULT '[]',                 -- DP-16: the extra a charge used, freed again when lifted
  business_date     TEXT NOT NULL,
  CHECK ((kind = 'door_payment') = (payment_id IS NOT NULL)),
  CHECK (repaid_minor + written_off_minor + covered_minor <= amount_minor),
  CHECK (returned_minor = 0 OR (lifted_at IS NOT NULL AND returned_minor <= repaid_minor)),
  CHECK (lifted_at IS NULL OR kind = 'door_payment')
);
CREATE INDEX rider_receivables_open ON rider_receivables (rider_staff_id)
  WHERE lifted_at IS NULL AND repaid_minor + written_off_minor + covered_minor < amount_minor;
CREATE INDEX rider_receivables_owed_back ON rider_receivables (rider_staff_id) WHERE lifted_at IS NOT NULL AND returned_minor < repaid_minor;
CREATE UNIQUE INDEX rider_receivables_short ON rider_receivables (settlement_id) WHERE kind = 'short';
CREATE UNIQUE INDEX rider_receivables_payment ON rider_receivables (payment_id) WHERE payment_id IS NOT NULL AND lifted_at IS NULL;

DROP TABLE rider_receivable_moves;
CREATE TABLE rider_receivable_moves (          -- per-day / per-shift Z lines (D4-m6)
  move_id        TEXT PRIMARY KEY,              -- repayment_id, write_off_id, or the event's id + kind
  receivable_id  TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('repaid','written_off','covered','lifted','returned')),
  amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
  mode_id        TEXT,                          -- repaid, returned (cash mode)
  shift_id       TEXT,                          -- repaid, returned
  business_date  TEXT NOT NULL
);
CREATE INDEX rider_receivable_moves_shift ON rider_receivable_moves (shift_id) WHERE shift_id IS NOT NULL;
CREATE INDEX rider_receivable_moves_day   ON rider_receivable_moves (business_date);

ALTER TABLE payment_verifications ADD COLUMN charge TEXT CHECK (charge IN ('cashier','rider','restaurant'));  -- null on old rows
ALTER TABLE payment_verifications ADD COLUMN cashier_from  INTEGER;   -- DP-12b: when the shortage became the cashier's
ALTER TABLE payment_verifications ADD COLUMN cashier_until INTEGER;   -- and when it was taken off after her shift closed
UPDATE payment_verifications SET cashier_from = at WHERE outcome = 'not_received';

CREATE TABLE delivery_door_payments (          -- projection `delivery`
  door_payment_id TEXT    PRIMARY KEY,
  bill_key        TEXT    NOT NULL,
  root_order_id   TEXT    NOT NULL,
  trip_id         TEXT    NOT NULL,
  rider_staff_id  TEXT    NOT NULL,
  mode_id         TEXT    NOT NULL,
  shown_minor     INTEGER NOT NULL CHECK (shown_minor > 0),     -- the phone's price
  seen_minor      INTEGER,                                      -- the cashier's; null until a tick or a return
  state           TEXT    NOT NULL CHECK (state IN ('live','unmatched','settled','not_counted','closed')),
  reason          TEXT CHECK (reason IN ('came_back','cancelled','other_trip','settled','paid','removed')),
  owed_to         TEXT CHECK (owed_to IN ('customer','rider')),
  owed_minor      INTEGER NOT NULL DEFAULT 0 CHECK (owed_minor >= 0),   -- "too much" owed to the customer; the rest is computed (§3.7a)
  payment_id      TEXT,                                         -- its 05 payment while ticked
  source          TEXT    NOT NULL CHECK (source IN ('rider','cashier')),   -- DP-9
  recorded_at     INTEGER NOT NULL,
  returned_at     INTEGER, returned_by TEXT, returned_alert_id TEXT,   -- the approval: its number counts (DP-10)
  to_customer_minor INTEGER NOT NULL DEFAULT 0, to_rider_minor INTEGER NOT NULL DEFAULT 0,   -- cash given back
  UNIQUE (bill_key, trip_id)                                    -- DP-6; also Q2 and #8 by bill_key
);
CREATE INDEX delivery_door_payments_owed ON delivery_door_payments (rider_staff_id)
  WHERE state = 'unmatched' OR owed_minor > 0;             -- Q2, day close
CREATE UNIQUE INDEX delivery_door_payments_payment ON delivery_door_payments (payment_id) WHERE payment_id IS NOT NULL;   -- VerifyPayment, PaymentRemoved

CREATE TABLE door_payment_proofs (             -- hub state: never reset, synced or logged
  door_payment_id TEXT PRIMARY KEY,
  reference       TEXT,                        -- the rider's, then the cashier's
  reference_key   TEXT,                        -- 05 referenceKey, for DP-10
  photo_at        INTEGER,                     -- null = no picture
  note            TEXT                         -- #19
);
CREATE INDEX door_payment_proofs_key ON door_payment_proofs (reference_key) WHERE reference_key IS NOT NULL;
CREATE INDEX door_payment_proofs_photo ON door_payment_proofs (photo_at) WHERE photo_at IS NOT NULL;  -- PH-5

CREATE TABLE door_return_requests (            -- hub state: what an open #17 request is about (§3.7a)
  alert_id        TEXT PRIMARY KEY,
  door_payment_id TEXT,                        -- null for a lifted charge or extra cash
  order_id        TEXT,
  mode_id         TEXT, reference TEXT, reference_key TEXT, seen_minor INTEGER,
  asked_at        INTEGER NOT NULL
);
CREATE INDEX door_return_requests_key ON door_return_requests (reference_key) WHERE reference_key IS NOT NULL;

DELETE FROM projection_checkpoints WHERE projection IN ('delivery', 'audit');
