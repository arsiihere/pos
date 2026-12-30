-- 12r v0.12 second round, §5, §6.4 #17 (QA R-29): the customer can pay a second time on one trip after the first payment
-- counted or was closed, so "one row per order and trip" is no key any more: one OPEN row is the commands' rule. The table is
-- 0056's without UNIQUE (bill_key, trip_id), with an index in its place. A projection: dropped and folded again from the events.
DROP TABLE delivery_door_payments;
CREATE TABLE delivery_door_payments (          -- projection `delivery`
  door_payment_id TEXT    PRIMARY KEY,
  bill_key        TEXT    NOT NULL,
  root_order_id   TEXT    NOT NULL,
  trip_id         TEXT    NOT NULL,
  rider_staff_id  TEXT    NOT NULL,
  mode_id         TEXT    NOT NULL,
  shown_minor     INTEGER NOT NULL CHECK (shown_minor > 0),
  seen_minor      INTEGER,
  state           TEXT    NOT NULL CHECK (state IN ('live','unmatched','settled','not_counted','closed')),
  reason          TEXT CHECK (reason IN ('came_back','cancelled','other_trip','settled','paid','removed')),
  owed_to         TEXT CHECK (owed_to IN ('customer','rider')),
  owed_minor      INTEGER NOT NULL DEFAULT 0 CHECK (owed_minor >= 0),
  payment_id      TEXT,
  source          TEXT    NOT NULL CHECK (source IN ('rider','cashier')),
  recorded_at     INTEGER NOT NULL,
  returned_at     INTEGER, returned_by TEXT, returned_alert_id TEXT,
  to_customer_minor INTEGER NOT NULL DEFAULT 0, to_rider_minor INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX delivery_door_payments_key ON delivery_door_payments (bill_key, trip_id);
CREATE INDEX delivery_door_payments_owed ON delivery_door_payments (rider_staff_id)
  WHERE state = 'unmatched' OR owed_minor > 0;
CREATE UNIQUE INDEX delivery_door_payments_payment ON delivery_door_payments (payment_id) WHERE payment_id IS NOT NULL;

DELETE FROM projection_checkpoints WHERE projection = 'delivery';
