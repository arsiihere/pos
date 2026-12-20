-- ⚠️ 12 v1.3 row Q-1 (a), (b) (02b v1.0.69), §11 task 5. Named 0047, the next contiguous number on this lane (after 13's
-- 0046_customers); the lead reserved numbers after 13's: renumber to the next free one at merge (README "Migration
-- numbers"). SQLite cannot change a CHECK in place, so `orders` is rebuilt: the same columns, in the same order, as
-- 0013 + every later ALTER (0021, 0029, 0038, 0039, 0042 — read from a migrated database), the CHECK gains 'delivery',
-- every index is recreated, plus the two per-type token indexes `nextToken` reads (D6-M2: tokens are counted per type,
-- so takeaway #12 and delivery D12 can share a number). The `orders` checkpoint is deleted, so the next boot resets
-- `orders` and refolds it from seq 0 (00 v1.10 H-2; the 0021 / 0029 pattern); the copy keeps the rows until then.
CREATE TABLE orders_new (
  order_id        TEXT PRIMARY KEY,
  order_type      TEXT NOT NULL CHECK (order_type IN ('dine_in','takeaway','parking','delivery')),
  table_key       TEXT NOT NULL,
  business_date   TEXT NOT NULL,
  token           INTEGER,                               -- takeaway and delivery (each type its own count)
  car_number      TEXT, car_type TEXT CHECK (car_type IN ('sedan','mini','large')),
  customer_name   TEXT, phone TEXT,                      -- OrderContactSet (O17)
  order_note      TEXT,
  placed_by       TEXT NOT NULL,                         -- envelope actor_id
  placed_at       INTEGER NOT NULL,                      -- recorded_at
  follow_up       INTEGER NOT NULL CHECK (follow_up IN (0,1)),
  cancelled_at    INTEGER,
  billed_at       INTEGER,                               -- OrdersBilled (every bill, §3.3)
  day_closed_at   INTEGER,                               -- BusinessDayClosed: cancelled, billed or finished orders
  sent_after_reconnect INTEGER NOT NULL DEFAULT 0 CHECK (sent_after_reconnect IN (0,1)),
  bill_key TEXT,                                         -- 0021
  carried_over INTEGER NOT NULL DEFAULT 0 CHECK (carried_over IN (0,1)),
  pickup_at_ms INTEGER,                                  -- 0029
  pickup_boosted INTEGER NOT NULL DEFAULT 0 CHECK (pickup_boosted IN (0,1)),
  phone_key TEXT,
  unpaid_handover_approved_at INTEGER,
  unpaid_handover_approved_due_minor INTEGER,
  tracking_close_cutoff_ms INTEGER,
  held INTEGER NOT NULL DEFAULT 0 CHECK (held IN (0,1)), -- 0038
  ready_at_ms INTEGER                                    -- 0039
);
INSERT INTO orders_new (order_id, order_type, table_key, business_date, token, car_number, car_type, customer_name, phone,
  order_note, placed_by, placed_at, follow_up, cancelled_at, billed_at, day_closed_at, sent_after_reconnect, bill_key,
  carried_over, pickup_at_ms, pickup_boosted, phone_key, unpaid_handover_approved_at, unpaid_handover_approved_due_minor,
  tracking_close_cutoff_ms, held, ready_at_ms)
SELECT order_id, order_type, table_key, business_date, token, car_number, car_type, customer_name, phone,
  order_note, placed_by, placed_at, follow_up, cancelled_at, billed_at, day_closed_at, sent_after_reconnect, bill_key,
  carried_over, pickup_at_ms, pickup_boosted, phone_key, unpaid_handover_approved_at, unpaid_handover_approved_due_minor,
  tracking_close_cutoff_ms, held, ready_at_ms
  FROM orders;
DROP TABLE orders;
ALTER TABLE orders_new RENAME TO orders;

CREATE INDEX orders_open ON orders (order_type, placed_at)
  WHERE billed_at IS NULL AND cancelled_at IS NULL AND day_closed_at IS NULL;
CREATE INDEX orders_bill_key ON orders (bill_key);
CREATE INDEX orders_token_day ON orders (business_date, token) WHERE token IS NOT NULL;
CREATE INDEX orders_open_takeaway_paid ON orders (placed_at)
  WHERE order_type = 'takeaway' AND billed_at IS NOT NULL AND cancelled_at IS NULL AND day_closed_at IS NULL;
CREATE INDEX orders_phone ON orders (phone_key, placed_at) WHERE phone_key IS NOT NULL;
CREATE INDEX orders_placed ON orders (placed_at);
CREATE INDEX orders_not_day_closed ON orders (order_id) WHERE day_closed_at IS NULL;
-- Q-1 (a), (b): nextToken's MAX per type
CREATE INDEX orders_token_delivery ON orders (business_date, token) WHERE order_type = 'delivery';
CREATE INDEX orders_token_other ON orders (business_date, token) WHERE order_type <> 'delivery';

DELETE FROM projection_checkpoints WHERE projection = 'orders';
