-- 12r v0.10 §5.2 (part of migration (c)), RL-3: the relay keys of the rider phones. Hub state: never in events, never reset.
-- At most two per device: the newest and the last one used (rider-relay/keys.ts). The next free number on this branch;
-- the lead renumbers at merge (README "Migration numbers").
CREATE TABLE rider_relay_keys (
  device_id  TEXT NOT NULL,
  key_id     TEXT NOT NULL,
  key        BLOB NOT NULL,
  token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, key_id)
);
