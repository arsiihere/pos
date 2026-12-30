-- 02q v1.2 §5.3, §6.6 (01a row X-7): a branch's table QR ordering, one document. No row = off. Expand only.
CREATE TABLE table_qr_settings (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  document JSONB NOT NULL,                                       -- TableQrDocument, checked before it is stored
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id));

-- P-3: for how many people a dish is, { "min", "max" }; NULL = not said
ALTER TABLE menu_items ADD COLUMN serves JSONB
  CHECK ((serves->>'min')::int BETWEEN 1 AND 20 AND (serves->>'max')::int BETWEEN (serves->>'min')::int AND 20);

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
  'table_qr'));
