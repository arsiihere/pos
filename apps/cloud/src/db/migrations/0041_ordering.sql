-- ⚠️ 15 v0.3 §5 "Cloud 8A" (O-1 to O-3, O-10; 01a row C-1): what an item is ordered by. Expand only. Nothing here changes
-- what a hub does until the owner writes something, and that write bumps config_version; so no bump here (as 0040).

-- O-2: once a week on this weekday, 1 = Monday. The daily list is is_a_item: never both, and never a prepared item.
ALTER TABLE stock_items
  ADD COLUMN count_weekday INT
    CONSTRAINT stock_items_count_weekday_check CHECK (count_weekday BETWEEN 1 AND 7),
  ADD CONSTRAINT stock_items_count_weekday_kind_check CHECK (count_weekday IS NULL OR (NOT is_a_item AND kind <> 'prepared'));

-- O-1, O-3: one row per branch and item that has limits, a safety or a supplier. stock_unit = the unit every number of the
-- item here was typed in, its packs too: after a unit change the hub ignores the row and the owner app asks again.
CREATE TABLE stock_item_ordering (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, stock_item_id TEXT NOT NULL,
  stock_unit TEXT NOT NULL CHECK (stock_unit IN ('g', 'ml', 'piece')),
  min_qty INT CHECK (min_qty BETWEEN 0 AND 1000000000),
  max_qty INT CHECK (max_qty BETWEEN 1 AND 1000000000),
  safety_bp INT CHECK (safety_bp BETWEEN 0 AND 5000),            -- NULL = 1000, the hub's preset
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, stock_item_id),             -- snapshot: one branch's items
  CHECK ((min_qty IS NULL) = (max_qty IS NULL)),
  CHECK (max_qty > min_qty),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, stock_item_id) REFERENCES stock_items);

-- O-1: the owner's own order, never changed by the system. pack_qty in stock units, NULL = no pack.
CREATE TABLE stock_item_suppliers (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, stock_item_id TEXT NOT NULL, supplier_id TEXT NOT NULL,
  rank INT NOT NULL CHECK (rank BETWEEN 1 AND 10),
  pack_qty INT CHECK (pack_qty BETWEEN 1 AND 1000000000),
  lead_days INT NOT NULL DEFAULT 1 CHECK (lead_days BETWEEN 0 AND 14),
  PRIMARY KEY (tenant_id, branch_id, stock_item_id, supplier_id),
  UNIQUE (tenant_id, branch_id, stock_item_id, rank),
  FOREIGN KEY (tenant_id, branch_id, stock_item_id) REFERENCES stock_item_ordering ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, branch_id, supplier_id) REFERENCES suppliers (tenant_id, branch_id, supplier_id));

-- O-10: an order above this waits for approval; NULL = off (in minor units, at most Rs 10,000,000)
ALTER TABLE branch_engine_settings
  ADD COLUMN order_approval_over_minor INT CHECK (order_approval_over_minor BETWEEN 1 AND 1000000000);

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
  'stock_item_ordering'));

-- R-1 (01b, O-36): `order-stock` for the active default Owner and Manager roles (0040's pattern: by default_key,
-- ON CONFLICT DO NOTHING, directory_version + 1 once per tenant that changed).
WITH wanted AS (
  SELECT tenant_id, role_id FROM roles WHERE default_key IN ('owner', 'manager') AND archived_at IS NULL
), granted AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, 'order-stock', 'allowed', NULL, 'branch' FROM wanted
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id
)
UPDATE tenants SET directory_version = directory_version + 1
WHERE tenant_id IN (SELECT DISTINCT tenant_id FROM granted);
