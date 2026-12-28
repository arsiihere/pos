-- ⚠️ 08 v1.4.9 A-3 (E6-6, E6-10): what the owner answers about a delivery's rate. Cloud only: no key of the hub's
-- snapshot changes, so no config_version is raised here. Expand only.
ALTER TABLE branch_engine_settings
  ADD COLUMN receipt_price_alert_bp INT NOT NULL DEFAULT 500 CHECK (receipt_price_alert_bp BETWEEN 0 AND 5000);

-- E6-10: "Keep my price", the last answer per branch and item. It holds only for this line, this amount and this price.
CREATE TABLE delivery_price_keeps (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, stock_item_id TEXT NOT NULL,
  receipt_event_id TEXT NOT NULL, line_no INT NOT NULL, amount_minor BIGINT NOT NULL,
  price_id TEXT,                                                 -- null = the item had no price
  recorded_by TEXT NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, stock_item_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches,
  FOREIGN KEY (tenant_id, stock_item_id) REFERENCES stock_items,
  FOREIGN KEY (tenant_id, recorded_by) REFERENCES owner_users (tenant_id, user_id));

ALTER TABLE config_audit DROP CONSTRAINT config_audit_entity_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_entity_check CHECK (entity IN (
  'floor','table','station','batch_program','tax_class','category','menu_item','item_route','branch_settings',
  'staff','role','responsibility','branch','owner_user',
  'variant_group','stock_item','stock_item_branch','modifier_group','deal','deal_branch',
  'point','zone','billing_settings',
  'stock_item_unit','item_price','yield_profile',
  'recipe','recipe_version',
  'meal_person',
  'delivery_settings','delivery_areas','delivery_charge_rules','delivery_charge_item',
  'delivery_price_keep'));
