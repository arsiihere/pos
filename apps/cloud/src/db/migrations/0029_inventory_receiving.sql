-- 08 v1.4 Part D §5.1 (08d; 01c row C-1, 01a row A-1, 01b rows B-1, B-2). The next free cloud number at PR time (Dp-1).
-- Expand only. Re-read first (01b D-5): 0015_billing_defaults_backfill.sql (role_permissions, conflict target,
-- RETURNING shape) and the live branch_engine_settings (0007, 0009, 0012, 0016, 0017, 0021, 0028). One release bump.
-- No audit row: a migration is not an owner write.
ALTER TABLE stock_items
  ADD COLUMN must_weigh_on_receipt BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN track_piece_count BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT stock_items_weigh_unit CHECK (NOT must_weigh_on_receipt OR stock_unit = 'g'),
  ADD CONSTRAINT stock_items_piece_count CHECK (NOT track_piece_count OR (stock_unit IN ('g','ml') AND kind <> 'packet'));
ALTER TABLE branch_engine_settings                               -- audit entity 'branch_settings' (0012 pattern)
  ADD COLUMN inventory_variance_pct_bp INT NOT NULL DEFAULT 300 CHECK (inventory_variance_pct_bp BETWEEN 1 AND 10000),
  ADD COLUMN inventory_variance_value_minor BIGINT NOT NULL DEFAULT 50000
    CHECK (inventory_variance_value_minor BETWEEN 0 AND 100000000);
-- 01b row B-1 backfill, 0015 pattern: by default_key, active roles only, ON CONFLICT DO NOTHING, directory_version + 1
-- once per tenant that changed; a second run changes nothing. One `wanted` arm (Owner + Manager): the recording keys are
-- new in this release, so no other role holds them yet; custom roles get "Undo own entries" from the roles editor,
-- ticked with the first recording key (S15). approver_role_id NULL for 'allowed' (0001 CHECK).
WITH defaults (default_key, permission, grant_type, scope) AS (
  VALUES
    ('owner',   'receive-stock',           'allowed', 'branch'),
    ('owner',   'record-waste',            'allowed', 'branch'),
    ('owner',   'count-inventory',         'allowed', 'branch'),
    ('owner',   'close-daily-sheet',       'allowed', 'branch'),
    ('owner',   'reverse-inventory-entry', 'allowed', 'branch'),
    ('manager', 'receive-stock',           'allowed', 'branch'),
    ('manager', 'record-waste',            'allowed', 'branch'),
    ('manager', 'count-inventory',         'allowed', 'branch'),
    ('manager', 'close-daily-sheet',       'allowed', 'branch'),
    ('manager', 'reverse-inventory-entry', 'allowed', 'branch')
), wanted AS (
  SELECT r.tenant_id, r.role_id, d.permission, d.grant_type, d.scope
    FROM defaults d JOIN roles r ON r.default_key = d.default_key AND r.archived_at IS NULL
), granted AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, permission, grant_type, NULL, scope FROM wanted
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id
)
UPDATE tenants SET directory_version = directory_version + 1
WHERE tenant_id IN (SELECT DISTINCT tenant_id FROM granted);
-- release delivery (0017 pattern, MD-3 / AD-9): the builder now emits two item fields and two engine_settings keys,
-- so every branch's body changes; bump once so hubs fetch it.
UPDATE branches SET config_version = config_version + 1;
