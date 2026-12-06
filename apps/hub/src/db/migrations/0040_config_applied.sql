-- ⚠️ 05 v1.0.57 P1 (lead 2026-12-02, DESK QA6 R6-1 BLOCKER): a bill keeps the service charge and the tax rates it was
-- OPENED with. The history of the branch configs the hub applied, in event order (projection of BranchConfigApplied,
-- rebuildable): a bill's pricing is the config applied last before its first OrderPlaced (billing/pricing.ts). The
-- bodies stay in config_snapshots (insert-only, S5). Backfilled from the event store. Additive; earlier migrations are
-- never edited.
CREATE TABLE config_applied (
  seq           INTEGER PRIMARY KEY,           -- the BranchConfigApplied event's seq
  snapshot_hash TEXT    NOT NULL
);
INSERT INTO config_applied (seq, snapshot_hash)
  SELECT seq, json_extract(payload, '$.snapshot_hash') FROM events WHERE event_type = 'BranchConfigApplied';
