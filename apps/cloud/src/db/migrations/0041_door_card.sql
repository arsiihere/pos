-- ⚠️ 12r v0.10 §5, DP-1 (01a v2.25 S-1): card at the door, off until the owner switches it on. The snapshot carries its key
-- only while it is on, so nothing changes for a hub here: no config_version is raised. Expand only.
ALTER TABLE delivery_settings ADD COLUMN door_card_enabled BOOLEAN NOT NULL DEFAULT false;
