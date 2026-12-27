-- 08 v1.4.6 Part D §5.2 (E3-3, E3-7, E3-12, E3-14). Additive; the `inventory` projection is folded again at boot
-- (the 0029 pattern), so every row gets the new columns from its event.
ALTER TABLE inventory_moves ADD COLUMN business_date TEXT;            -- the day's label (E3-12, "last delivery")
ALTER TABLE inventory_count_history ADD COLUMN is_estimated INTEGER;  -- the close reads this table (E3-6, E3-7)
ALTER TABLE inventory_count_history ADD COLUMN reach_json TEXT;       -- E3-3: NULL = not known; 'null' = count-only
CREATE INDEX inventory_count_history_day ON inventory_count_history (business_day_id, seq);
CREATE TABLE inventory_opened_days (                                  -- E3-14 b: folded from BusinessDayOpened
  business_day_id TEXT PRIMARY KEY, business_date TEXT NOT NULL, opened_seq INTEGER NOT NULL) STRICT;
ALTER TABLE inventory_day_sets ADD COLUMN cooked_reach_json TEXT;     -- E3-3: NULL = not known
DELETE FROM projection_checkpoints WHERE projection = 'inventory';
