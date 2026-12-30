-- 02q v1.2 §5.4 (B-17): the photo of a dish or a deal, of the whole tenant. Expand only; a video comes later as another kind.
CREATE TABLE menu_media (
  tenant_id    TEXT NOT NULL REFERENCES tenants (tenant_id),
  target_id    TEXT NOT NULL,                                    -- an item_id or a deal_id, checked before it is stored
  kind         TEXT NOT NULL CHECK (kind IN ('photo')),
  sha256       TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg', 'image/png')),
  data         BYTEA NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 409600),
  updated_at   BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, target_id, kind));
-- GET /v1/sync/media/:sha256
CREATE INDEX menu_media_sha ON menu_media (tenant_id, sha256);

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
  'menu_photo'));
