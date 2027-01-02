-- 21 v0.5 §4: changing an order. Dishes go to a new order and keep their id; these columns say where they came from.
-- orders: when the first round was placed (minutes on screens), where an emptied order went, and the order a round made by
-- a change came from (the dishes' earlier events stand on its stream).
ALTER TABLE orders ADD COLUMN first_placed_at INTEGER;
ALTER TABLE orders ADD COLUMN moved_to_order_id TEXT;
ALTER TABLE orders ADD COLUMN moved_from_order_id TEXT;
-- order_lines: the order and line its ItemAdded stands under (set once), pack (R-2), the type it was served as (set once),
-- and the price in force (the ItemAdded copy keeps the first one). option_prices_json: [{ option_id, price_minor, charge_minor }].
ALTER TABLE order_lines ADD COLUMN added_order_id TEXT;
ALTER TABLE order_lines ADD COLUMN added_order_item_id TEXT;
ALTER TABLE order_lines ADD COLUMN pack INTEGER NOT NULL DEFAULT 0 CHECK (pack IN (0, 1));
ALTER TABLE order_lines ADD COLUMN served_as TEXT;
ALTER TABLE order_lines ADD COLUMN price_minor INTEGER;
ALTER TABLE order_lines ADD COLUMN extra_price_minor INTEGER;
ALTER TABLE order_lines ADD COLUMN allocated_price_minor INTEGER;
ALTER TABLE order_lines ADD COLUMN option_prices_json TEXT;
ALTER TABLE delivery_orders ADD COLUMN moved_to_order_id TEXT;
-- R-23a: what a form holds (a name, a phone, an address) while a manager decides. Hub state: never in an event, never reset
-- by a rebuild; the row goes with the answer.
CREATE TABLE order_change_drafts (
  alert_id   TEXT PRIMARY KEY,
  draft_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
DELETE FROM projection_checkpoints WHERE projection = 'orders';             -- refold (the 0021 / 0042 pattern): the lines from before this build
