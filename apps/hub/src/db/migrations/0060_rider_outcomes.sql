-- 12r v0.9 §5 migration (b1): what the rider marks. The money tables come with their own phase (docs/plans/12r-plan.md §2).
CREATE TABLE delivery_trip_orders (            -- projection `delivery`; the key keeps only its latest trip
  trip_id       TEXT NOT NULL,
  root_order_id TEXT NOT NULL,
  PRIMARY KEY (trip_id, root_order_id)
);
CREATE INDEX delivery_trip_orders_root ON delivery_trip_orders (root_order_id);   -- my-trips `sent_again`

ALTER TABLE delivery_keys ADD COLUMN rider_said TEXT CHECK (rider_said IN ('cash','already_paid'));   -- RC-7; cleared by TripDispatched
ALTER TABLE delivery_keys ADD COLUMN bag TEXT CHECK (bag IN ('waiting','here','missing'));   -- RC-8; cleared by TripDispatched and RC-9

-- delivery_texts (hub state): every row kept; field + 'bag_note' (subject = the root order_id)
CREATE TABLE delivery_texts_v2 (
  subject_id TEXT NOT NULL,
  field      TEXT NOT NULL CHECK (field IN ('address_text','landmark','note','came_back_note','short_reason','charge_reason','write_off_note','bag_note')),
  text       TEXT NOT NULL,
  PRIMARY KEY (subject_id, field)
);
INSERT INTO delivery_texts_v2 (subject_id, field, text) SELECT subject_id, field, text FROM delivery_texts;
DROP TABLE delivery_texts;
ALTER TABLE delivery_texts_v2 RENAME TO delivery_texts;

-- the projection is folded again from event 0, so trips sent before this build have their rows
DELETE FROM projection_checkpoints WHERE projection = 'delivery';
