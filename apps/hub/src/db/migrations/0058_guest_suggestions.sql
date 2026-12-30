-- 02q §5.1, G-4: how often a suggestion stood on a phone, per day and pair. "Taken" is read from order_lines.suggested_from.
CREATE TABLE qr_suggestion_shown (
  business_date TEXT NOT NULL,
  from_item_id  TEXT NOT NULL,
  item_id       TEXT NOT NULL,
  shown         INTEGER NOT NULL,
  PRIMARY KEY (business_date, from_item_id, item_id)
);
