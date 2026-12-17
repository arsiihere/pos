-- ⚠️ 01a v2.19 CR-1 (QA28-3; QA27 #47, owner ruling 14 of 17 Dec 2026): the comp reasons are the owner app's list,
-- everywhere. The default chips become the owner app's own reasons, each with its own kind: "Guest (free)",
-- "Remake / quality", "Staff meal", "Owner meal" (the staff screens add the fixed "Other", 02b Q-19). Was 0028's
-- 'Late', 'Wrong item', 'Quality', 'Guest', words the owner app never showed as reasons.
ALTER TABLE branch_engine_settings
  ALTER COLUMN comp_reason_chips SET DEFAULT ARRAY['Guest (free)','Remake / quality','Staff meal','Owner meal'],
  ALTER COLUMN comp_reason_chip_kinds SET DEFAULT ARRAY['guest_comp','remake_quality','staff_meal','owner_meal'];
-- A branch still on 0028's untouched default (both arrays exactly as 0028 left them) takes the new default; a list the
-- owner edited is the owner's list and stays as it is.
UPDATE branch_engine_settings
   SET comp_reason_chips = ARRAY['Guest (free)','Remake / quality','Staff meal','Owner meal'],
       comp_reason_chip_kinds = ARRAY['guest_comp','remake_quality','staff_meal','owner_meal']
 WHERE comp_reason_chips = ARRAY['Late','Wrong item','Quality','Guest']
   AND comp_reason_chip_kinds = ARRAY['guest_comp','remake_quality','remake_quality','guest_comp'];
-- As 0017 / 0029 / 0031 (AD-9, the release bump): every branch's config_version + 1, so a hub receives the new list.
-- No audit row: a migration is not an owner write.
UPDATE branches SET config_version = config_version + 1;
