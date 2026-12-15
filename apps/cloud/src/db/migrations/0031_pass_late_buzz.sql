-- ⚠️ 03b v1.0.46 KR3-18 / KR3-20 (01a v2.17 A-4, 01b v1.19 B-3): three Pass settings.
-- dish_late_pct: a cooking dish is late on the Pass at this percent of its cooking time (150 = 1.5 ×).
-- pass_vibrate: the Pass buzzes 150 ms when something becomes late (on by default).
-- pass_sound: and plays a short sound (off by default).
-- As 0017 / 0029 (AD-9, the release bump): bump config_version of every branch, so a hub on the old version receives
-- the keys (the hub compares versions with !==). No audit row: a migration is not an owner write.
ALTER TABLE branch_engine_settings
  ADD COLUMN dish_late_pct INT NOT NULL DEFAULT 150
    CHECK (dish_late_pct BETWEEN 110 AND 400),
  ADD COLUMN pass_vibrate BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN pass_sound BOOLEAN NOT NULL DEFAULT false;

UPDATE branches SET config_version = config_version + 1;
