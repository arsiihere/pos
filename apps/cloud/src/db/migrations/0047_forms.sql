-- 17 v0.4 §3 (C-1 to C-6): the forms of a branch, one JSON value, always read and written whole. No row = no forms, version 0.
-- Expand only: nothing here changes what a hub does until the owner saves a form, and that save bumps config_version.
CREATE TABLE branch_forms (
  tenant_id  TEXT NOT NULL,
  branch_id  TEXT NOT NULL,
  forms      JSONB NOT NULL CHECK (jsonb_typeof(forms) = 'array' AND jsonb_array_length(forms) <= 20),
  version    INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id)
);

-- the list of 0044_menu_media (0045 and 0046 do not set it) + branch_forms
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
  'branch_forms'));
