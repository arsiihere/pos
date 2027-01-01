-- migrate:foreign-keys-off
-- 12r v0.9 §5 migration (a), rows A-1 and H-3. The runner turns foreign keys off and runs foreign_key_check before commit.

-- 1. devices: device_type + 'rider'. Every other column, CHECK and row unchanged (0027). No index or trigger on it.
CREATE TABLE devices_v3 (
  device_id      TEXT    PRIMARY KEY,
  branch_id      TEXT    NOT NULL,
  token_hash     TEXT    NOT NULL UNIQUE,
  device_name    TEXT    NOT NULL,
  device_type    TEXT    NOT NULL CHECK (device_type IN ('tablet','cashier_kiosk','kds','phone','rider')),
  station_id     TEXT,
  owner_staff_id TEXT,
  paired_at      INTEGER NOT NULL,
  paired_by      TEXT    NOT NULL,
  last_seen_at   INTEGER,
  revoked_at     INTEGER,
  revoked_by     TEXT,
  point_id       TEXT,
  lane_label     TEXT,
  CHECK ((device_type = 'kds') = (station_id IS NOT NULL))
);
INSERT INTO devices_v3 (device_id, branch_id, token_hash, device_name, device_type, station_id, owner_staff_id,
                        paired_at, paired_by, last_seen_at, revoked_at, revoked_by, point_id, lane_label)
SELECT device_id, branch_id, token_hash, device_name, device_type, station_id, owner_staff_id,
       paired_at, paired_by, last_seen_at, revoked_at, revoked_by, point_id, lane_label
FROM devices;
DROP TABLE devices;
ALTER TABLE devices_v3 RENAME TO devices;

-- 2. pair_requests: hardware_hint + 'rider'
CREATE TABLE pair_requests_v2 (
  request_id       TEXT    PRIMARY KEY,
  branch_id        TEXT    NOT NULL,
  poll_secret_hash TEXT    NOT NULL,
  display_code     TEXT    NOT NULL,
  device_name      TEXT    NOT NULL,
  requester_ip     TEXT    NOT NULL,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  approved_at      INTEGER,
  approved_by      TEXT,
  device_id        TEXT,
  delivery_token   TEXT,
  hardware_hint    TEXT CHECK (hardware_hint IN ('tablet','cashier_kiosk','kds','phone','rider'))
);
INSERT INTO pair_requests_v2 (request_id, branch_id, poll_secret_hash, display_code, device_name, requester_ip, created_at,
                              expires_at, approved_at, approved_by, device_id, delivery_token, hardware_hint)
SELECT request_id, branch_id, poll_secret_hash, display_code, device_name, requester_ip, created_at,
       expires_at, approved_at, approved_by, device_id, delivery_token, hardware_hint
FROM pair_requests;
DROP TABLE pair_requests;
ALTER TABLE pair_requests_v2 RENAME TO pair_requests;
CREATE INDEX pair_requests_pending ON pair_requests (branch_id, expires_at)
  WHERE approved_at IS NULL;

-- 3. app_releases per app; every existing row is the staff app's
CREATE TABLE app_releases_v2 (
  app              TEXT    NOT NULL CHECK (app IN ('staff','rider')),
  version_code     INTEGER NOT NULL,
  version_name     TEXT    NOT NULL,
  sha256           TEXT    NOT NULL,
  staged_device_id TEXT,                      -- null = marked good, released to every device of that app
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (app, version_code)
);
INSERT INTO app_releases_v2 (app, version_code, version_name, sha256, staged_device_id, added_at)
SELECT 'staff', version_code, version_name, sha256, staged_device_id, added_at FROM app_releases;
DROP TABLE app_releases;
ALTER TABLE app_releases_v2 RENAME TO app_releases;
