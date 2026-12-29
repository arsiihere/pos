-- ⚠️ 14 v0.3 §5 (rows C-1, R-1, O-1): the suppliers of a branch, and the entries its hub sends up. Expand only.

-- P-1 – P-4: the owner's list. created_by NULL = made at the door, on the hub; it has no cadence until the owner completes it.
CREATE TABLE suppliers (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, supplier_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  name_key TEXT NOT NULL,                                        -- @pos/domain supplierNameKey
  phone TEXT CHECK (phone ~ '^\+?[0-9]{7,19}$'),                 -- never in a snapshot, event or log
  cadence TEXT CHECK (cadence IN ('daily', 'weekly', 'monthly')),
  late_after_days INT CHECK (late_after_days BETWEEN 1 AND 365),
  archived_at BIGINT,
  created_by TEXT, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, supplier_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES owner_users (tenant_id, user_id));
-- P-3: not unique: one made here and one at the door while the internet was away are both kept
CREATE INDEX suppliers_name ON suppliers (tenant_id, branch_id, name_key);

-- P-32: each line of the hub once, never changed. No balance is stored (P-8). A reset starts a new generation.
CREATE TABLE supplier_lines (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, generation INT NOT NULL,
  seq BIGINT NOT NULL, line_no INT NOT NULL,
  supplier_id TEXT NOT NULL,
  written_on TEXT NOT NULL,
  line JSONB NOT NULL,                                           -- SupplierPushLine, checked before it is stored
  received_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, generation, seq, line_no),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id));
CREATE INDEX supplier_lines_supplier ON supplier_lines (tenant_id, branch_id, generation, supplier_id);
CREATE INDEX supplier_lines_written ON supplier_lines (tenant_id, branch_id, generation, written_on);

-- "as of": the hub time of the last push whose newest line the cloud holds; behind_since: cloud time since it does not
ALTER TABLE branch_owner_sync
  ADD COLUMN supplier_generation INT,
  ADD COLUMN supplier_as_of BIGINT,
  ADD COLUMN supplier_behind_since BIGINT;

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
  'supplier'));

-- R-1 (01b v1.23): `manage-suppliers` for the active default Owner and Manager roles (0036's pattern: by default_key,
-- ON CONFLICT DO NOTHING, directory_version + 1 once per tenant that changed).
WITH wanted AS (
  SELECT tenant_id, role_id FROM roles WHERE default_key IN ('owner', 'manager') AND archived_at IS NULL
), granted AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, 'manage-suppliers', 'allowed', NULL, 'branch' FROM wanted
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id
)
UPDATE tenants SET directory_version = directory_version + 1
WHERE tenant_id IN (SELECT DISTINCT tenant_id FROM granted);
