-- 23 v0.2 §3: every business decision is a setting with a default; a row = somebody set it, for all branches (branch_id
-- NULL) or one, for everything, a category or a dish. Foreign keys without cascade: dishes and categories are archived,
-- their rows wait.
CREATE TABLE order_rules (
  tenant_id   TEXT NOT NULL REFERENCES tenants (tenant_id),
  key         TEXT NOT NULL,
  branch_id   TEXT,
  category_id TEXT,
  item_id     TEXT,
  value       JSONB NOT NULL,
  updated_at  BIGINT NOT NULL,
  CHECK (category_id IS NULL OR item_id IS NULL),
  CONSTRAINT order_rules_one UNIQUE NULLS NOT DISTINCT (tenant_id, key, branch_id, category_id, item_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES categories (tenant_id, category_id),
  FOREIGN KEY (tenant_id, item_id) REFERENCES menu_items (tenant_id, item_id)
);

-- E-12: a branch's own "dish is late from" percent becomes its row; the column stays, unread. 125 is the default: no row.
INSERT INTO order_rules (tenant_id, key, branch_id, value, updated_at)
SELECT tenant_id, 'late.orange_pct', branch_id, to_jsonb(dish_late_pct), updated_at
  FROM branch_engine_settings WHERE dish_late_pct <> 125;

UPDATE branches b SET config_version = config_version + 1
  FROM order_rules r WHERE r.tenant_id = b.tenant_id AND r.branch_id = b.branch_id;

-- E-7: what the branch's hub can do, as it said with its last config request; NULL = it has never said (an older hub).
-- The same column, name and form as 20 §4's migration: whoever reaches `main` second drops this line.
ALTER TABLE branches ADD COLUMN hub_features TEXT[];

-- the list of 0047_forms (0048 to 0052 do not set it) + order_rule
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
  'order_rule'));
