-- 20 §4 (01a v2.30 TP-1, TP-3): prices by order type, per branch. Expand only: no row = every type has the menu price, and
-- nothing a hub reads changes until the owner saves; that save bumps the branch's config_version.
CREATE TABLE branch_type_percents (
  tenant_id   TEXT NOT NULL,
  branch_id   TEXT NOT NULL,
  order_type  TEXT NOT NULL CHECK (order_type IN ('dine_in','takeaway','delivery','parking')),
  category_id TEXT NOT NULL DEFAULT '',          -- '' = the whole type
  percent_bp  INT NOT NULL CHECK (percent_bp BETWEEN -9000 AND 20000 AND percent_bp % 10 = 0),
  PRIMARY KEY (tenant_id, branch_id, order_type, category_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id)
);
CREATE TABLE branch_type_fixed_prices (
  tenant_id   TEXT NOT NULL,
  branch_id   TEXT NOT NULL,
  order_type  TEXT NOT NULL CHECK (order_type IN ('dine_in','takeaway','delivery','parking')),
  kind        TEXT NOT NULL CHECK (kind IN ('item','option','deal')),
  ref_id      TEXT NOT NULL,
  price_minor BIGINT NOT NULL CHECK (price_minor BETWEEN 0 AND 1000000000),
  PRIMARY KEY (tenant_id, branch_id, order_type, kind, ref_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id)
);

-- What the branch's hub can do, as it said with its last config request; NULL = it has never said (an older hub).
ALTER TABLE branches ADD COLUMN hub_features TEXT[];

-- the list of 0047_forms (0048 to 0052 do not set it) + type_prices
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
  'delivery_price_keep',
  'supplier',
  'stock_item_ordering',
  'table_qr',
  'menu_photo',
  'branch_forms',
  'type_prices'));
