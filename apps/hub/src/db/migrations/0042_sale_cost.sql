-- 08 v1.4 Part C §5.1 (08c; 02b rows O-3, O-1 (6)). The next free hub number at PR time (08c AD-13).
-- 08c C1/C4/C4a: one row per costed sale line, from OrderCosted only. bill_close / day_close: INSERT OR IGNORE (first wins);
-- weight_change: ON CONFLICT (order_item_id) DO UPDATE (C4a).
CREATE TABLE sale_line_costs (
  order_item_id      TEXT PRIMARY KEY,               -- served by every read (join on the day's lines)
  order_id           TEXT NOT NULL,
  quantity           INTEGER,                        -- sale-unit quantity costed; NULL: no weight known (C6, C16)
  recipe_ids_json    TEXT NOT NULL,                  -- { item, options: [{ option_id, recipe_version_id, quantity }], linked: [...] }
  line_cost_minor    INTEGER,                        -- NULL with quantity NULL
  cost_status        TEXT NOT NULL CHECK (cost_status IN ('costed','partial','no_recipe')),
  costed_seq         INTEGER NOT NULL,               -- the OrderCosted seq
  trigger            TEXT NOT NULL CHECK (trigger IN ('bill_close','day_close','weight_change'))
);

-- 02b row O-3: the first ItemAdded seq per line; filled by applyAdded's existing INSERT; refold below.
ALTER TABLE order_lines ADD COLUMN added_seq INTEGER;
CREATE INDEX order_lines_added_seq ON order_lines (added_seq);              -- §6.4 read 1: the day's lines
DELETE FROM projection_checkpoints WHERE projection = 'orders';             -- refold (the 0021 pattern)

-- 08c §6.2 (02b row O-1 (6)): the day-close sweep's candidate orders. orders_open excludes billed orders, and a
-- billed order of today still has day_closed_at NULL until this close; without this index the sweep scans all of orders.
CREATE INDEX orders_not_day_closed ON orders (order_id) WHERE day_closed_at IS NULL;
