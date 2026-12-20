-- 07 v0.9.12 row O-2 (10 row O-2; Foundation v1.21 F-2): the latest `meta.last_backup_at { local, usb }` a branch's hub
-- sent in its heartbeat (hub-clock ms per destination, null = that destination never had a backup). The column is null
-- while the hub has never sent it (an old hub): no owner backup alert then. The number is assigned at merge (plan G-3).
ALTER TABLE branch_owner_sync ADD COLUMN last_backup_at JSONB;
