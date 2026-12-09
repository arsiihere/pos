-- 08 v1.4 Part D §5.2 (08d; Dp-1: the next free hub number at PR time). The six tables of the ONE inventory projection
-- (Dp-13: one name, one checkpoint), all derived from the `inventory` stream only (apps/hub/src/inventory/projections/).
-- µ-minor values are decimal strings (TEXT); quantities INTEGER (≤ 10⁹).
CREATE TABLE inventory_moves (                    -- one row per receipt / transfer / waste line
  event_id TEXT NOT NULL, line_no INTEGER NOT NULL,
  business_day_id TEXT NOT NULL, day_seq INTEGER NOT NULL,
  stock_item_id TEXT NOT NULL,                    -- the A-item (raw) or the cooked item (waste_cooked)
  move TEXT NOT NULL CHECK (move IN ('received','transfer_in','waste_raw','waste_cooked')),
  stock_unit TEXT NOT NULL CHECK (stock_unit IN ('g','ml','piece')),  -- 08d G-7 (b): the event line's frozen unit
  qty_stock_units INTEGER NOT NULL, piece_count INTEGER,
  price_total_minor INTEGER, unit_cost_micro TEXT, unit_cost_source TEXT,
  actor_id TEXT NOT NULL,                         -- S19 own-entry rule
  reversed INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  order_seq INTEGER NOT NULL,                     -- v0.4 N-1: own seq, or the reversed event's order_seq for a replacement
  PRIMARY KEY (event_id, line_no));
CREATE INDEX inventory_moves_day ON inventory_moves (business_day_id, stock_item_id);  -- day view, close
CREATE INDEX inventory_moves_item_order ON inventory_moves (stock_item_id, order_seq, seq, line_no);  -- v0.4 N-1: recompute in fold order

CREATE TABLE inventory_count_history (            -- v0.3 M-4: every CountRecorded line, for the fold
  event_id TEXT PRIMARY KEY, business_day_id TEXT NOT NULL, day_seq INTEGER NOT NULL,
  stock_item_id TEXT NOT NULL, qty_stock_units INTEGER, seq INTEGER NOT NULL,
  stock_unit TEXT NOT NULL CHECK (stock_unit IN ('g','ml','piece')));  -- 08d G-7 (b): the count's frozen unit
CREATE INDEX inventory_count_history_item_seq ON inventory_count_history (stock_item_id, seq);   -- a count's order_seq = its seq

CREATE TABLE inventory_counts (                   -- latest count per (day, item) (S9)
  business_day_id TEXT NOT NULL, day_seq INTEGER NOT NULL, stock_item_id TEXT NOT NULL,
  qty_stock_units INTEGER,                        -- NULL = not counted
  is_estimated INTEGER NOT NULL, counted_by TEXT NOT NULL, counted_at INTEGER NOT NULL,
  event_id TEXT NOT NULL, seq INTEGER NOT NULL,
  PRIMARY KEY (business_day_id, stock_item_id));

CREATE TABLE inventory_day_sets (                 -- v0.3 M-5 / v0.4 N-2: derived from the day's first CountRecorded.required_set only
  business_day_id TEXT PRIMARY KEY, a_item_ids TEXT NOT NULL, cooked_item_ids TEXT NOT NULL,  -- JSON arrays
  frozen_seq INTEGER NOT NULL);

CREATE TABLE inventory_item_cost (                -- S6 / S7 / S19
  stock_item_id TEXT PRIMARY KEY,
  fold_state TEXT NOT NULL,                       -- JSON of stepItemCost's state
  avg_micro TEXT,                                 -- = fold_state.avg_micro; NULL = no priced receipt (or a packet)
  on_hand_stock_units INTEGER NOT NULL,           -- = derived from fold_state (v0.3 m-4)
  max_seen INTEGER,                               -- S19 guard
  stock_unit TEXT,                                -- 08d G-7 (b): = fold_state.stock_unit, the unit of every figure above
  unit_from_seq INTEGER,                          -- 08d G-7 (b): = fold_state.unit_from_seq, the fold's current unit run
  updated_seq INTEGER NOT NULL);

CREATE TABLE daily_sheets (                       -- current DailySheetClosed per business day (S14, S20)
  business_day_id TEXT PRIMARY KEY, day_seq INTEGER NOT NULL, business_date TEXT NOT NULL,
  event_id TEXT NOT NULL, supersedes TEXT,
  flag_summary TEXT NOT NULL,                     -- v0.3 m-11: JSON { over, under, unreliable, ok } (counts)
  out_of_date INTEGER NOT NULL DEFAULT 0,         -- v0.3 M-3 / S20
  closed_by TEXT NOT NULL, closed_at INTEGER NOT NULL,
  payload_json TEXT NOT NULL, seq INTEGER NOT NULL);
CREATE INDEX daily_sheets_day ON daily_sheets (day_seq);                 -- order rule, previous sheet
CREATE INDEX daily_sheets_date ON daily_sheets (business_date);          -- v0.3 m-12: list by label
