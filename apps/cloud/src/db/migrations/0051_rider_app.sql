-- ⚠️ 12r v0.12 §3.1a SW-1 (12-Q71): the rider app's own switch, off until the owner turns it on. The snapshot carries the key only
-- while it is on, and card at the door, positions and online only with it, so nothing changes for a hub here: no config_version
-- is raised. Expand only.
ALTER TABLE delivery_settings
  ADD COLUMN rider_app_enabled BOOLEAN NOT NULL DEFAULT false;
