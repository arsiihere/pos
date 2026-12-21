-- ⚠️ 12 v1.3 row A-1 (01a v2.21, D3-M22), §11 task 2a. Named 0035, the next contiguous number on this lane (after
-- 13's 0033 and 12's 0034_rider_role); renumber to the next free number at merge (README "Migration numbers").
-- Money is stored in minor units (the owner app enters major units × 10^exponent; test 47). Expand only.

-- One row per branch once the owner saves it; no row = the defaults (delivery off). Owner confirms the defaults on
-- first enable (A-1). ⚠️ 12 v1.4 (owner 12-Q35, 2026-12-19): no per-trip order limit, so no max_orders_per_trip; every rider short goes
-- to a manager (12-Q37), so no short_threshold_minor.
CREATE TABLE delivery_settings (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT false,
  default_charge_minor BIGINT NOT NULL DEFAULT 0 CHECK (default_charge_minor BETWEEN 0 AND 1000000000),
  float_max_minor BIGINT NOT NULL CHECK (float_max_minor BETWEEN 0 AND 1000000000),
  -- ⚠️ 12 v1.5 DR-14 (01a v2.22): "longer than usual" kitchen time and the delivery rush threshold
  slow_kitchen_ms INT NOT NULL DEFAULT 1500000 CHECK (slow_kitchen_ms BETWEEN 0 AND 7200000),
  rush_open_orders INT NOT NULL DEFAULT 10 CHECK (rush_open_orders BETWEEN 1 AND 300),
  created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id));

-- Areas are never deleted (an order keeps its area_id); an area taken off the list is is_active = false.
CREATE TABLE delivery_areas (
  tenant_id TEXT NOT NULL, area_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  travel_ms INT NOT NULL CHECK (travel_ms BETWEEN 0 AND 7200000),
  min_order_minor BIGINT CHECK (min_order_minor BETWEEN 0 AND 1000000000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort INT NOT NULL DEFAULT 0,
  aliases TEXT[] NOT NULL DEFAULT '{}',      -- ⚠️ 12 v1.5 DR-4: ≤ 5 other names (the API checks length and case)
  created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, area_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id));
-- the branch's list in its order (the GET, the snapshot)
CREATE INDEX delivery_areas_branch ON delivery_areas (tenant_id, branch_id, sort, area_id);
-- one active name per branch, case-insensitive
CREATE UNIQUE INDEX delivery_areas_active_name ON delivery_areas (tenant_id, branch_id, lower(name)) WHERE is_active;

-- The branch's ordered list (CR-1, CR-2: first match); a save replaces the whole list.
CREATE TABLE delivery_charge_rules (
  tenant_id TEXT NOT NULL, rule_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  position INT NOT NULL CHECK (position >= 0),
  area_id TEXT,
  min_amount_minor BIGINT CHECK (min_amount_minor BETWEEN 0 AND 1000000000),
  max_amount_minor BIGINT CHECK (max_amount_minor BETWEEN 1 AND 1000000000),
  charge_minor BIGINT NOT NULL CHECK (charge_minor BETWEEN 0 AND 1000000000),
  CHECK (min_amount_minor IS NULL OR max_amount_minor IS NULL OR min_amount_minor < max_amount_minor),
  PRIMARY KEY (tenant_id, rule_id),
  UNIQUE (tenant_id, branch_id, position),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, area_id) REFERENCES delivery_areas (tenant_id, area_id));

-- Per tenant (CH-1): the charge line's item, outside menu_items; category_id = the tenant's system category
-- 'delivery_charge' (hidden from menus and from item-sales reports).
CREATE TABLE delivery_charge_item (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants,
  item_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  tax_class_id TEXT NOT NULL,
  category_id TEXT NOT NULL DEFAULT 'delivery_charge',
  created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  FOREIGN KEY (tenant_id, tax_class_id) REFERENCES tax_classes (tenant_id, tax_class_id));

ALTER TABLE config_audit DROP CONSTRAINT config_audit_entity_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_entity_check CHECK (entity IN (
  'floor','table','station','batch_program','tax_class','category','menu_item','item_route','branch_settings',
  'staff','role','responsibility','branch','owner_user',
  'variant_group','stock_item','stock_item_branch','modifier_group','deal','deal_branch',
  'point','zone','billing_settings',
  'stock_item_unit','item_price','yield_profile',
  'recipe','recipe_version',
  'meal_person',
  'delivery_settings','delivery_areas','delivery_charge_rules','delivery_charge_item'));

-- ⚠️ 12 v1.5 row DR-5 (01b v1.21): `pause-delivery-area` (+ 05 v1.0.101: `close-bill-system-only`, `fiscalize-invoice-later`) for the active default Owner and Manager roles (0033 pattern:
-- by default_key, ON CONFLICT DO NOTHING, directory_version + 1 once per tenant that changed).
WITH defaults (default_key, permission) AS (
  VALUES ('owner', 'pause-delivery-area'), ('manager', 'pause-delivery-area'),
         -- ⚠️ 05 v1.0.101 FB-5, FB-10 (01b v1.22 FB-P1, FB-P2): Final bill and send-later, same block (one bump)
         ('owner', 'close-bill-system-only'), ('manager', 'close-bill-system-only'),
         ('owner', 'fiscalize-invoice-later'), ('manager', 'fiscalize-invoice-later')
), wanted AS (
  SELECT r.tenant_id, r.role_id, d.permission
    FROM defaults d JOIN roles r ON r.default_key = d.default_key AND r.archived_at IS NULL
), granted AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, permission, 'allowed', NULL, 'branch' FROM wanted
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id
)
UPDATE tenants SET directory_version = directory_version + 1
WHERE tenant_id IN (SELECT DISTINCT tenant_id FROM granted);
