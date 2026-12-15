import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import type { CloudTestHooks } from '../../server.js';

// 07 v0.9.2 §6.2 (C-13, C-14): POST /v1/sync/owner-days/reset. The default plugin scope (outside the ingest scope),
// sent with no body and no content type; the key guard runs in onRequest. 1 statement; the first reset returns 1. v0.9.4 Q07-47: the new generation starts max_hub_seq again and clears needs_reset. Not
// idempotent by design: a retry after a lost answer increments again and the hub keeps the last value it receives.

export function registerOwnerSyncReset(app: FastifyInstance, deps: { pool: pg.Pool; testHooks?: CloudTestHooks }): void {
  app.post(
    '/v1/sync/owner-days/reset',
    { config: { tenantScope: 'branch-key', tenantGuardHook: 'onRequest' } },
    async (request): Promise<{ data: { generation: number } }> => {
      deps.testHooks?.handlerStart?.('POST /v1/sync/owner-days/reset');
      if (request.tenant === undefined) throw new DomainError('BRANCH_API_KEY_INVALID');
      return { data: { generation: await resetOwnerSync(deps.pool, request.tenant) } };
    },
  );
}

export async function resetOwnerSync(pool: pg.Pool, tenant: TenantContext): Promise<number> {
  const [row] = await new TenantScopedRepository(tenant, pool).query<{ generation: number }>(
    `INSERT INTO branch_owner_sync (tenant_id, branch_id, generation) SELECT $1, $3, 1 WHERE $3 = ANY($2)
     ON CONFLICT (tenant_id, branch_id) DO UPDATE SET generation = branch_owner_sync.generation + 1, max_hub_seq = NULL, needs_reset = false
     RETURNING generation`,
    [tenant.branchIds[0]!],
  );
  if (row === undefined) throw new DomainError('BRANCH_API_KEY_INVALID');
  return row.generation;
}
