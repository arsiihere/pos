-- ⚠️ 12r v0.10 §5 (01a v2.26 S-1): where the riders are (GT-8), riders online (RL-8) and the restaurant's own point (MP-3), all
-- off / none until the owner sets them. The snapshot carries a key only when it is on or set, so nothing changes for a hub
-- here: no config_version is raised. Expand only. No position of a rider ever comes to the cloud.
ALTER TABLE delivery_settings
  ADD COLUMN rider_tracking_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN rider_online_enabled   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN branch_lat DOUBLE PRECISION CHECK (branch_lat BETWEEN -90 AND 90),
  ADD COLUMN branch_lng DOUBLE PRECISION CHECK (branch_lng BETWEEN -180 AND 180),
  ADD CHECK ((branch_lat IS NULL) = (branch_lng IS NULL)),
  ADD CHECK (NOT rider_tracking_enabled OR branch_lat IS NOT NULL);
