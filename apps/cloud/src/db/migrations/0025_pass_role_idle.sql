-- 01b v1.15 §6.3a, §6.15 (owner 2026-11-29 QA-R4, ruling R4-1): the default Pass role's idle time is 30 min (was 5).
-- A Pass person is never signed out by idle while the Pass has an open bag (the hub's hold, 03b v1.0.22 §3.4a); with
-- no open bag the role's idle time applies, and the owner can still change it (1–240 min, B13).
-- seed-tenant never updates an existing tenant (the 0020 / 0024 pattern), hence this backfill: by default_key, never
-- by name (01b §3.8); only a Pass role still at the old default (5 min) moves, so an owner's own value is kept; an
-- archived role is skipped. Idempotent: a second run finds no 5-minute Pass role. Only a tenant that changed bumps
-- directory_version, once, so its hubs download the new idle time.
WITH changed AS (
  UPDATE roles SET session_idle_ttl_ms = 1800000
   WHERE default_key = 'pass' AND archived_at IS NULL AND session_idle_ttl_ms = 300000
  RETURNING tenant_id)
UPDATE tenants SET directory_version = directory_version + 1
 WHERE tenant_id IN (SELECT tenant_id FROM changed);
