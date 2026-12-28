-- 08 v1.4.8 Part D §5.2 (E5-1, E5-6, E5-9): the bill of a delivery. Additive; the `inventory` projection is folded again
-- at boot (the 0051 pattern), so every receipt gets its row and every item its unpriced stock from the events.
CREATE TABLE inventory_receipts (                 -- one row per GoodsReceived; the amounts stay on inventory_moves
  event_id TEXT PRIMARY KEY, business_day_id TEXT NOT NULL, business_date TEXT NOT NULL,
  day_seq INTEGER NOT NULL, seq INTEGER NOT NULL,
  actor_id TEXT NOT NULL, recorded_at INTEGER NOT NULL, supplier TEXT,
  already_counted INTEGER NOT NULL,               -- E5-12: the goods were in that day's count
  bill_total_minor INTEGER, rounded INTEGER NOT NULL,
  price_event_id TEXT, priced_by TEXT, priced_at INTEGER,  -- the last ReceiptPriced
  reversed INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE INDEX inventory_receipts_day ON inventory_receipts (day_seq, seq);
ALTER TABLE inventory_item_cost ADD COLUMN unpriced_qty INTEGER NOT NULL DEFAULT 0;
DELETE FROM projection_checkpoints WHERE projection = 'inventory';
