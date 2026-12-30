-- 15 v0.3 §5: purchase orders. Projection `purchase` (registered after `suppliers`), rebuildable from the events. An order
-- moves no stock, no cost, no debt (O-14).
CREATE TABLE purchase_orders (
  order_id TEXT PRIMARY KEY, order_no INTEGER NOT NULL,
  supplier_id TEXT NOT NULL,
  due_date TEXT NOT NULL, first_due_date TEXT NOT NULL,    -- O-12: the first day stays in the record
  version INTEGER NOT NULL,
  waits INTEGER NOT NULL,                  -- O-10: for approval; nobody has told the supplier
  sent_by TEXT NOT NULL, sent_at INTEGER NOT NULL, actor_id TEXT,   -- the version as it stands
  first_sent_at INTEGER, first_sent_seq INTEGER,           -- the supplier was first told; NULL while it waits (O-12)
  last_seq INTEGER NOT NULL) STRICT;       -- its last change: what `seen_seq` is compared with
CREATE INDEX purchase_orders_due ON purchase_orders (due_date);
CREATE INDEX purchase_orders_supplier ON purchase_orders (supplier_id, due_date);

CREATE TABLE purchase_order_lines (
  order_id TEXT NOT NULL, order_line_id TEXT NOT NULL, position INTEGER NOT NULL,
  stock_item_id TEXT NOT NULL, name TEXT NOT NULL, stock_unit TEXT NOT NULL,   -- as they were
  proposed_qty INTEGER, qty INTEGER NOT NULL,
  rate_minor INTEGER, rate_per TEXT,       -- NULL = no rate yet
  closed_reason TEXT, closed_seq INTEGER,
  PRIMARY KEY (order_id, order_line_id)) STRICT;
CREATE INDEX purchase_order_lines_open ON purchase_order_lines (stock_item_id) WHERE closed_reason IS NULL;

CREATE TABLE purchase_number (one INTEGER PRIMARY KEY CHECK (one = 1), last_no INTEGER NOT NULL) STRICT;  -- never lowered (O-14)
