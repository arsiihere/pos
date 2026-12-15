-- 07 v0.9.2 §5.4: the owner day documents a hub pushes (POST /v1/sync/owner-days) and the branch's owner-sync row
-- (generation, freshness). The number is assigned at merge (plan G-3). Visibility (R3-M-7) is a read rule, never a delete.
CREATE TABLE owner_days (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, business_day_id TEXT NOT NULL,
  business_date TEXT NOT NULL, open_seq BIGINT NOT NULL, generation INT NOT NULL,
  schema_version INT NOT NULL, doc JSONB NOT NULL, doc_hash TEXT NOT NULL,
  built_seq BIGINT NOT NULL, as_of BIGINT NOT NULL, received_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, business_day_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE INDEX owner_days_date ON owner_days (tenant_id, branch_id, business_date, generation);  -- reads + visibility
CREATE TABLE branch_owner_sync (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  generation INT NOT NULL DEFAULT 0,
  last_push_at BIGINT, last_hub_time BIGINT, open_business_day_id TEXT, open_as_of BIGINT,
  max_hub_seq BIGINT,                         -- v0.9.4 Q07-47: highest hub_seq seen in this generation
  needs_reset BOOLEAN NOT NULL DEFAULT false, -- sticky: a restored hub pushed; cleared by the next generation
  stale_hub_seen_at BIGINT,                   -- v0.9.6 Q-2: cloud time of the last push from a lower generation
  utc_offset_ms INTEGER,                      -- v0.9.7 Q07-19: the hub clock's UTC offset of the last accepted push
  PRIMARY KEY (tenant_id, branch_id), FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
