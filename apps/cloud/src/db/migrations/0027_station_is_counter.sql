-- ⚠️ 01a v2.15 CS-2 (builds v2.14 CS-2; lead 2026-12-07): a station's counter mark. A counter station's items are done
-- at fire on the hub (03a v1.2.18 LN-5). Additive (R29): every existing row reads false, the same meaning as a
-- snapshot without the field.
ALTER TABLE stations ADD COLUMN is_counter BOOLEAN NOT NULL DEFAULT false;

-- MG-1 / MD-3 pattern (review M-2): release the updated snapshot (stations[].is_counter) for every branch.
UPDATE branches SET config_version = config_version + 1;
