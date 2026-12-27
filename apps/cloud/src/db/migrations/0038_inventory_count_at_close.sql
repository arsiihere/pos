-- ⚠️ 08 v1.4.7 E4-1 (01a v2.23 A-5, 01b v1.24 B-4): closing the day reminds that the stock is not counted, per branch.
-- 'warn' (the default) or 'off'; it never stops the day, so there is no third value.
-- As 0029 / 0031 (the release bump): bump config_version of every branch, so a hub on the old version receives the key
-- (the hub compares versions with !==). No audit row: a migration is not an owner write.
ALTER TABLE branch_engine_settings
  ADD COLUMN inventory_count_at_close TEXT NOT NULL DEFAULT 'warn'
    CHECK (inventory_count_at_close IN ('off', 'warn'));

UPDATE branches SET config_version = config_version + 1;
