import { canonicalJson, sha256hex } from '@pos/domain/hash';
import type { DirectoryInput } from '@pos/events';
import type { FastifyBaseLogger } from 'fastify';
import type pg from 'pg';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { inTransaction } from '../../lib/idempotency.js';
import { loadDirectory } from '../hub-registration/repository.js';
import { buildSnapshot } from './builder.js';
import type { SyncConfigQueryInput } from './schemas.js';

export type SyncConfigResult =
  | { kind: 'not_modified' }
  | {
      kind: 'ok';
      data: {
        config: { snapshot_hash: string; snapshot: Record<string, unknown> } | null;
        directory: DirectoryInput | null;
      };
    };

// §6.1: one read-only REPEATABLE READ transaction, statement (1) included, so the label matches the content;
// then step (6) records the hub's times (01b B19).
export async function syncConfig(
  pool: pg.Pool,
  clock: Clock,
  tenant: TenantContext,
  query: SyncConfigQueryInput,
  log?: Pick<FastifyBaseLogger, 'error'>, // 08b N-4: inventory_key_invalid
): Promise<SyncConfigResult> {
  const result = await readConfig(pool, tenant, query, log);
  await recordHub(pool, clock, tenant, result.kind === 'not_modified', query.features);
  return result;
}

// 01a §6.1 step (6), 01b B19: after the read, no lock held by it; 304 → both times, 200 → hub_last_seen_at only. TP-3: and
// what the hub can do, as it says now.
async function recordHub(pool: pg.Pool, clock: Clock, tenant: TenantContext, upToDate: boolean, features: string[] | undefined): Promise<void> {
  await new TenantScopedRepository(tenant, pool).query(
    `UPDATE branches SET hub_last_seen_at = $4, hub_features = $5::text[]${upToDate ? ', hub_synced_at = $4' : ''}
      WHERE tenant_id = $1 AND branch_id = ANY($2) AND branch_id = $3`,
    [tenant.branchIds[0]!, clock.branchNow(), features ?? null],
  );
}

async function readConfig(
  pool: pg.Pool,
  tenant: TenantContext,
  query: SyncConfigQueryInput,
  log: Pick<FastifyBaseLogger, 'error'> | undefined,
): Promise<SyncConfigResult> {
  const branchId = tenant.branchIds[0]!;
  return inTransaction(
    pool,
    async (client) => {
      const rows = await new TenantScopedRepository(tenant, client).query<{
        config_version: string;
        tax_enabled: boolean;
        day_stale_after_hours: number;
        day_min_gap_hours: number;
        business_day_end_local_ms: number;
        directory_version: string;
        currency_code: string;
      }>(
        `SELECT b.config_version, b.tax_enabled, b.day_stale_after_hours, b.day_min_gap_hours, b.business_day_end_local_ms,
                t.directory_version, t.currency_code
           FROM branches b
           JOIN tenants t ON t.tenant_id = b.tenant_id
          WHERE b.tenant_id = $1 AND b.branch_id = ANY($2) AND b.branch_id = $3`,
        [branchId],
      );
      const header = rows[0]!;
      const configVersion = Number(header.config_version);
      const directoryVersion = Number(header.directory_version);
      const configChanged = configVersion !== query.config_version;
      const directoryChanged = directoryVersion !== query.directory_version;
      if (!configChanged && !directoryChanged) return { kind: 'not_modified' };

      let config: { snapshot_hash: string; snapshot: Record<string, unknown> } | null = null;
      if (configChanged) {
        const wire = await buildSnapshot(client, tenant, branchId, {
          config_version: configVersion,
          currency_code: header.currency_code,
          tax_enabled: header.tax_enabled,
          day_stale_after_hours: header.day_stale_after_hours,
          day_min_gap_hours: header.day_min_gap_hours,
          business_day_end_local_ms: header.business_day_end_local_ms,
        }, log);
        config = { snapshot_hash: sha256hex(canonicalJson(wire)), snapshot: wire };
      }
      const directory = directoryChanged ? (await loadDirectory(client, tenant.tenantId, branchId)).directory : null;
      return { kind: 'ok', data: { config, directory } };
    },
    { isolation: 'REPEATABLE READ', readOnly: true },
  );
}
