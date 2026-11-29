-- 05 v1.0.41 §5 rows DB-4, DB-5, DB-23 (owner 2026-11-29 DESK-BUILD, R2, R3): the To verify and card settlement folds
-- of the `billing` projection, and two PaymentAdded columns (R29 additive fields: absent on every older event, so the
-- new columns are NULL for them and no refold is needed; the new tables have no history before this migration).

-- PaymentAdded.card_machine_id (a `card`-kind payment's counter machine, DB-5); NULL on other kinds and older events
ALTER TABLE bill_payments ADD COLUMN card_machine_id TEXT;
-- PaymentAdded.verify_state (an `in` on a `static_qr` mode, DB-4); NULL = not to verify
ALTER TABLE bill_payments ADD COLUMN verify_state TEXT CHECK (verify_state IS NULL OR verify_state = 'unverified');
-- the To verify list and the shift / X / Z `unverified` counts: only the payments to verify
CREATE INDEX bill_payments_to_verify ON bill_payments (added_at) WHERE verify_state IS NOT NULL;

-- PaymentVerified: the latest answer per payment (a later one replaces it, DB-4)
CREATE TABLE payment_verifications (
  payment_id  TEXT PRIMARY KEY,
  outcome     TEXT NOT NULL CHECK (outcome IN ('verified','flagged')),
  by_staff_id TEXT NOT NULL,
  at          INTEGER NOT NULL,
  note_id     TEXT
);

-- CardSettlementRecorded: one row per (business day, machine); re-recording replaces it (DB-5)
CREATE TABLE card_settlements (
  business_date       TEXT NOT NULL,
  machine_id          TEXT NOT NULL,
  pos_total_minor     INTEGER NOT NULL,
  machine_total_minor INTEGER NOT NULL CHECK (machine_total_minor >= 0),
  difference_minor    INTEGER NOT NULL,
  by_staff_id         TEXT NOT NULL,
  at                  INTEGER NOT NULL,
  note_id             TEXT,
  PRIMARY KEY (business_date, machine_id)
);
