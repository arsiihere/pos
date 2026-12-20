-- ⚠️ 13 v1.0 row B-1 (01b v1.20; 12 v1.3 row B-1). Named 0033, the next contiguous number on module-02b-tk; the lead reserved 0034
-- (10's lane holds 0033 unmerged): whichever merges second takes the next free number at merge (README "Migration numbers"). Expand only.
-- 0029 pattern: by default_key, active roles only, ON CONFLICT DO NOTHING, directory_version + 1 once per tenant that
-- changed; a second run changes nothing. No audit row: a migration is not an owner write. approver_role_id NULL for
-- 'allowed' (0001 CHECK). Owner holds every permission (05 #90); Manager every one but MANAGER_EXCLUDED, which now also
-- excludes `deliver-orders` (12-Q26: a manager is never offered as a rider); Cashier gets `edit-customer`. Cashier's
-- `dispatch-delivery` / `settle-rider-cash` and the Rider role land with 12's task 1b.
WITH defaults (default_key, permission) AS (
  VALUES
    ('owner',   'edit-customer'),
    ('owner',   'blacklist-customer'),
    ('owner',   'dispatch-delivery'),
    ('owner',   'deliver-orders'),
    ('owner',   'settle-rider-cash'),
    ('manager', 'edit-customer'),
    ('manager', 'blacklist-customer'),
    ('manager', 'dispatch-delivery'),
    ('manager', 'settle-rider-cash'),
    ('cashier', 'edit-customer')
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
