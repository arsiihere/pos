-- ⚠️ 05 v1.0.50 S2 (owner 2026-11-30, DESK simplify: one bill, one counter): the bill hold. Hub state written by plain
-- statements (StartPaying / StopPaying / TakeOverBill, the implicit start of AddPayment / CloseSplit, the release on a
-- close, a reopen or the holder's sign-out), never by a projection and never refolded; heartbeats write no event. A
-- row whose `last_seen` is more than 60 s old is read as no hold (expiry is read-time). Additive: no row changes, no
-- checkpoint deleted. Earlier migrations are never edited.
-- MERGE NOTE (lane-05/simplify-s2): numbered 0035 on its lane; 0037 after S1 0035_card_method_settlements and S5 0036_payment_not_received.
CREATE TABLE bill_holds (
  bill_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  since INTEGER NOT NULL,                         -- when this device took the hold (hub clock)
  last_seen INTEGER NOT NULL                      -- the last StartPaying (heartbeat) / pay command from it
);
CREATE INDEX bill_holds_device ON bill_holds (device_id, staff_id);
