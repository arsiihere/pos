-- ⚠️ 12 v1.3 row B-1, R-1 (01b v1.20; owner 12-Q23, 12-Q26). Named 0034, the next contiguous number on this lane after
-- 13's 0033; the lead reserved 13's 0034 / 12's next (10's lane holds an unmerged 0033): renumber to the next free
-- number at merge (README "Migration numbers"). Expand only; a second run changes nothing.
-- (1) roles_default_key_check gains 'rider' (0022 pattern).
-- (2) One Rider role per tenant that has none: deliver-orders only (allowed, branch), idle 4 h = the roles_idle cap
--     (0005). A rider = holds deliver-orders and not dispatch-delivery (R-1). A tenant whose active roles already use
--     the name "Rider" gets "Delivery rider" (roles_active_name is case-insensitive); if both are taken, fix by hand.
-- (3) Cashier gains dispatch-delivery and settle-rider-cash (owner 12-Q26), by default_key, active roles only.
-- directory_version + 1 once per tenant that changed. No audit row: a migration is not an owner write.
ALTER TABLE roles DROP CONSTRAINT roles_default_key_check;
ALTER TABLE roles ADD CONSTRAINT roles_default_key_check
  CHECK (default_key IN ('owner','manager','cashier','order_taker','waiter','cook','pass','rider'));

DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(t.tenant_id, ', ' ORDER BY t.tenant_id) INTO bad
    FROM tenants t
   WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.default_key = 'rider')
     AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.archived_at IS NULL AND lower(r.name) = 'rider')
     AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.archived_at IS NULL AND lower(r.name) = 'delivery rider');
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'rider_role: tenants % have active roles named both "Rider" and "Delivery rider"; rename one by hand, then re-run', bad;
  END IF;
END $$;

-- role_id: an opaque string (0022's named departure): ULIDs are minted by app code and SQL has none.
WITH new_roles AS (
  INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key)
  SELECT t.tenant_id, gen_random_uuid()::text,
         CASE WHEN EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.archived_at IS NULL
                                                   AND lower(r.name) = 'rider')
              THEN 'Delivery rider' ELSE 'Rider' END,
         14400000, 'rider'
    FROM tenants t
   WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.default_key = 'rider')
  RETURNING tenant_id, role_id),
rider_grants AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, 'deliver-orders', 'allowed', NULL, 'branch' FROM new_roles
  RETURNING tenant_id),
cashier_grants AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT r.tenant_id, r.role_id, p.permission, 'allowed', NULL, 'branch'
    FROM roles r CROSS JOIN (VALUES ('dispatch-delivery'), ('settle-rider-cash')) AS p(permission)
   WHERE r.default_key = 'cashier' AND r.archived_at IS NULL
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id)
UPDATE tenants SET directory_version = directory_version + 1
 WHERE tenant_id IN (SELECT tenant_id FROM rider_grants UNION SELECT tenant_id FROM cashier_grants);
