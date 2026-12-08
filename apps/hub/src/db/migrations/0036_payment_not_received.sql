-- ⚠️ 05 v1.0.50 S5 (owner 2026-11-30, DESK simplify): "Not received" never reopens a bill. The manager's answer
-- `PaymentVerified` v2 { outcome: 'not_received' } marks the wallet payment; the payment stays (the bill stays closed)
-- and its amount is a shortage on the shift that took it. `payment_verifications.outcome` gains 'not_received'.
-- SQLite cannot alter a CHECK: the table is rebuilt with its rows (the latest answer per payment, hub fold state).
-- Earlier migrations are never edited.
CREATE TABLE payment_verifications_0036 (
  payment_id  TEXT PRIMARY KEY,
  outcome     TEXT NOT NULL CHECK (outcome IN ('verified','flagged','not_received')),
  by_staff_id TEXT NOT NULL,
  at          INTEGER NOT NULL,
  note_id     TEXT
);
INSERT INTO payment_verifications_0036 (payment_id, outcome, by_staff_id, at, note_id)
  SELECT payment_id, outcome, by_staff_id, at, note_id FROM payment_verifications;
DROP TABLE payment_verifications;
ALTER TABLE payment_verifications_0036 RENAME TO payment_verifications;
