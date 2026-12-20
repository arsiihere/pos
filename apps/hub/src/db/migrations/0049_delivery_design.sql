-- ⚠️ 12 v1.5 §5, §11 task 11a (design round). Named 0049, the next contiguous number on this lane; renumber at merge.
-- DR-3 tender at intake; DR-1 the came-back time Q1 shows (G-B2); DR-5 area pauses; DR-15 rider attendance.
-- All three folded by the `delivery` projection (rebuildable from events only). No FKs.
ALTER TABLE delivery_keys ADD COLUMN pays_with_minor INTEGER NULL;
ALTER TABLE delivery_keys ADD COLUMN came_back_at INTEGER NULL;

CREATE TABLE delivery_area_pauses (            -- a lift deletes the row; a pause ends by time (no event)
  area_id  TEXT PRIMARY KEY,
  until_ms INTEGER NOT NULL,
  set_by   TEXT NOT NULL,
  set_at   INTEGER NOT NULL
);

CREATE TABLE rider_attendance (                -- a new business day starts with nobody in
  business_date TEXT NOT NULL,
  staff_id      TEXT NOT NULL,
  in_since      INTEGER NOT NULL,
  out_at        INTEGER NULL,
  PRIMARY KEY (business_date, staff_id)
);
