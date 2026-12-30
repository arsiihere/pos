-- 15 v0.3 §5 (8B): goods against orders. Projections `purchase` and `inventory`, rebuildable from the events.
CREATE TABLE purchase_fills (
  receipt_event_id TEXT NOT NULL, line_no INTEGER NOT NULL,
  order_id TEXT NOT NULL, order_line_id TEXT,      -- NULL = an item that is in none of the picked orders (O-21)
  qty INTEGER NOT NULL,
  root_event_id TEXT NOT NULL,                     -- the delivery its bill began with (14 P-10), through corrections
  undone INTEGER NOT NULL DEFAULT 0) STRICT;       -- undone, corrected, or gone to another supplier (O-29)
CREATE INDEX purchase_fills_receipt ON purchase_fills (receipt_event_id);
CREATE INDEX purchase_fills_order ON purchase_fills (order_id);
CREATE INDEX purchase_fills_root ON purchase_fills (root_event_id);
ALTER TABLE purchase_order_lines ADD COLUMN arrived INTEGER NOT NULL DEFAULT 0;   -- the sum of its standing fills

ALTER TABLE inventory_moves ADD COLUMN charged_qty INTEGER;                       -- O-27: good + bad they charged for; NULL = the same as came
ALTER TABLE inventory_receipts ADD COLUMN for_order INTEGER NOT NULL DEFAULT 0;   -- O-12: 0 from before 8B, 1 none was picked, 2 picked
