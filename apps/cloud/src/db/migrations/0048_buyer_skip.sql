-- 05 v1.0.114 BD-3, 01b v1.27 (owner 2026-12-31): the buyer's details of a big bill can be skipped without an approval, by
-- the people who take payments. The default Cashier's `close-without-buyer-id` was "with the Manager's approval" (0015): it
-- becomes allowed; the default Order taker, who takes payments too, gets it. By default_key, never by name (01b §3.8); an
-- archived role is skipped. A role the owner took the right from (no row on the Cashier) is left as it is.
-- One directory_version bump per tenant that changed, so its hubs download the grants.
WITH cashier AS (
  UPDATE role_permissions p
     SET grant_type = 'allowed', approver_role_id = NULL
    FROM roles r
   WHERE r.tenant_id = p.tenant_id AND r.role_id = p.role_id
     AND r.default_key = 'cashier' AND r.archived_at IS NULL
     AND p.permission = 'close-without-buyer-id' AND p.grant_type = 'requires_approval'
  RETURNING p.tenant_id, p.role_id),
approvers AS (
  DELETE FROM role_permission_approvers x
   USING cashier c
   WHERE x.tenant_id = c.tenant_id AND x.role_id = c.role_id AND x.permission = 'close-without-buyer-id'
  RETURNING x.tenant_id),
taker AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, 'close-without-buyer-id', 'allowed', NULL, 'branch'
    FROM roles
   WHERE default_key = 'order_taker' AND archived_at IS NULL
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id)
UPDATE tenants SET directory_version = directory_version + 1
 WHERE tenant_id IN (SELECT tenant_id FROM cashier UNION SELECT tenant_id FROM taker);
