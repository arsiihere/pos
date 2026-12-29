-- 12r v0.10 §3.7a, §11.1 (phase 4): every approved return of a door payment, one row each. The door payment's own row keeps
-- only the last one, and named extra cash keeps none; the drawer lines (X, Z, shift) and the rider's phone need them all.
-- A projection of `delivery` (`DoorPaymentReturned`). No event of it exists yet, so nothing is folded again.
CREATE TABLE delivery_door_returns (
  alert_id            TEXT PRIMARY KEY,          -- the approval
  door_payment_id     TEXT, receivable_id TEXT, extra_settlement_id TEXT,   -- exactly one
  root_order_id       TEXT    NOT NULL,
  to_whom             TEXT    NOT NULL CHECK (to_whom IN ('customer','rider')),
  rider_staff_id      TEXT,                      -- to a rider
  mode_id             TEXT, seen_minor INTEGER,  -- a door payment: what was found in which account
  cash_minor          INTEGER NOT NULL CHECK (cash_minor >= 0),
  shift_id            TEXT    NOT NULL,          -- the drawer that paid
  business_date       TEXT    NOT NULL,
  at                  INTEGER NOT NULL
);
CREATE INDEX delivery_door_returns_shift ON delivery_door_returns (shift_id);
CREATE INDEX delivery_door_returns_day   ON delivery_door_returns (business_date);
CREATE INDEX delivery_door_returns_rider ON delivery_door_returns (rider_staff_id, at) WHERE rider_staff_id IS NOT NULL;
