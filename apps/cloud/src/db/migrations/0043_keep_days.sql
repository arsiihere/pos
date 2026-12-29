-- 15 v0.4 §5 Part C (O-45): for how many days the goods of an item are enough, only for "Money in stock"; NULL = not set.
-- It changes no order and no hub gets it, so no config_version moves here.
ALTER TABLE stock_item_ordering ADD COLUMN keep_days INT CHECK (keep_days BETWEEN 1 AND 90);
