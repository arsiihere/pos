import type { OwnerDay } from '@pos/domain';
import { ownerDayHash } from '@pos/domain/hash';
import { dayDoc, type DayOpts } from '../../../../packages/domain/src/owner-view/owner-day.fixture';
import type { TestCloud } from '../helpers/test-cloud';

// 07 v0.9.3 §6.3: owner-read test helpers. Docs are written straight into owner_days (the ingest is tested on its own,
// and only branch A of the fixture has a hub key), with the cloud hash, as the ingest would store them.

export { dayDoc, type DayOpts };

export function doc(branchId: string, o: DayOpts = {}, patch?: (d: OwnerDay) => void): OwnerDay {
  const d = dayDoc(o);
  d.meta.branch_id = branchId;
  patch?.(d);
  return d;
}

export async function store(cloud: TestCloud, tenantId: string, d: OwnerDay, generation = 1, built_seq = 1): Promise<void> {
  await cloud.pool.query(
    `INSERT INTO owner_days (tenant_id, branch_id, business_day_id, business_date, open_seq, generation, schema_version, doc,
                             doc_hash, built_seq, as_of, received_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)`,
    [tenantId, d.meta.branch_id, d.meta.business_day_id, d.meta.business_date, d.meta.open_seq, generation, d.schema_version,
     JSON.stringify(d), ownerDayHash(d), built_seq, d.meta.opened_at],
  );
  // as ingest step 4 does: the branch's sync generation is never below a stored doc's (v0.9.4 Q07-48 labels against it)
  await cloud.pool.query(
    `INSERT INTO branch_owner_sync (tenant_id, branch_id, generation) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, branch_id) DO UPDATE SET generation = GREATEST(branch_owner_sync.generation, excluded.generation)`,
    [tenantId, d.meta.branch_id, generation],
  );
}

export interface SyncRow {
  generation?: number;
  last_push_at: number | null;
  last_hub_time: number | null;
  open_business_day_id?: string | null;
  open_as_of?: number | null;
}

export async function setSync(cloud: TestCloud, tenantId: string, branchId: string, s: SyncRow): Promise<void> {
  await cloud.pool.query(
    `INSERT INTO branch_owner_sync (tenant_id, branch_id, generation, last_push_at, last_hub_time, open_business_day_id, open_as_of)
     VALUES ($1, $2, COALESCE($3::int, 1), $4, $5, $6, $7)
     ON CONFLICT (tenant_id, branch_id) DO UPDATE SET generation = COALESCE($3::int, branch_owner_sync.generation), last_push_at = excluded.last_push_at,
       last_hub_time = excluded.last_hub_time, open_business_day_id = excluded.open_business_day_id, open_as_of = excluded.open_as_of`,
    [tenantId, branchId, s.generation ?? null, s.last_push_at, s.last_hub_time, s.open_business_day_id ?? null, s.open_as_of ?? null],
  );
}

export async function clearOwnerView(cloud: TestCloud): Promise<void> {
  await cloud.pool.query('DELETE FROM owner_days');
  await cloud.pool.query('DELETE FROM branch_owner_sync');
}
