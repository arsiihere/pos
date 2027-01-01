-- ⚠️ 03b v1.0.55 KR4-3 (owner 2027-01-01): a dish is late from 125 % of its own time in the menu, at least 2 minutes past
-- it (was 150). A branch still on the old default moves with it; a percent the owner typed stays.
-- As 0031: bump config_version of every branch, so a hub receives the new percent. No audit row: a migration is not an
-- owner write.
ALTER TABLE branch_engine_settings ALTER COLUMN dish_late_pct SET DEFAULT 125;

UPDATE branch_engine_settings SET dish_late_pct = 125 WHERE dish_late_pct = 150;

UPDATE branches SET config_version = config_version + 1;
