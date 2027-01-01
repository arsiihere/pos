-- 12r v0.10 §5.2 (the rest of migration (c)), §3.10: where a rider was during his trip. Hub state: never in events, never sent
-- to the cloud, deleted after 30 days (auth/session-sweeper.ts). The next free number on this branch; the lead renumbers
-- at merge (README "Migration numbers").
CREATE TABLE rider_track_chunks (
  chunk_id       TEXT    PRIMARY KEY,           -- minted on the phone
  trip_id        TEXT    NOT NULL,
  rider_staff_id TEXT    NOT NULL,
  from_ms        INTEGER NOT NULL,
  to_ms          INTEGER NOT NULL,
  points_json    TEXT    NOT NULL,              -- { points, gaps }: at most 100 of each
  received_at    INTEGER NOT NULL
);
CREATE INDEX rider_track_trip ON rider_track_chunks (trip_id, from_ms);   -- trail, live
CREATE INDEX rider_track_age  ON rider_track_chunks (to_ms);              -- 30-day sweep
