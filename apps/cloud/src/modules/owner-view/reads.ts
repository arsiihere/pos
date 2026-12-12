import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type pg from 'pg';
import { z } from 'zod';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { visibleOwnerDaysSql } from './visibility.js';

// 07 v0.9.3 §6.3: the cloud owner reads (owner JWT). assertBranchAllowed runs before any statement; every read embeds the
// visibility rule (§5.4, R3-M-7) in its own statement and composes with the same pure functions as the hub (R5).
//
// `days`  1. the newest 62 visible sessions (doc fields, earlier_hub)

export const OWNER_DAYS_LIMIT = 62; // §6.3, as the hub's owner-days

export interface OwnerReadDeps {
  pool: pg.Pool;
  clock: Clock;
  testHooks?: CloudTestHooks;
}

const BranchId = z.string().min(1);
const DaysQuery = z.object({ branch_id: BranchId });

function tenantOf(tenant: TenantContext | undefined): TenantContext {
  if (tenant === undefined) throw new DomainError('JWT_INVALID');
  return tenant;
}

/** `days` statement 1. Generations of different hubs have unrelated open_seq, so dates order first. */
export const OWNER_DAYS_SQL = `
SELECT v.business_day_id, v.business_date, (v.doc #>> '{meta,z_no}')::int AS z_no, (v.doc #>> '{meta,closed}')::boolean AS closed,
       (v.doc #>> '{sums,money,sales_minor}')::float8 AS sales_minor, (v.doc #>> '{sums,money,bills}')::int AS bills, v.earlier_hub
  FROM ${visibleOwnerDaysSql('$3')} v
 ORDER BY v.business_date DESC, v.open_seq DESC
 LIMIT ${OWNER_DAYS_LIMIT}`;

export interface OwnerDayRow {
  business_day_id: string;
  business_date: string;
  z_no: number | null;
  closed: boolean;
  sales_minor: number | null;
  bills: number | null;
  earlier_hub: boolean;
}

export async function ownerDays(deps: OwnerReadDeps, tenant: TenantContext, branchId: string): Promise<{ branch_id: string; sessions: OwnerDayRow[] }> {
  assertBranchAllowed(tenant, branchId); // C2, before any statement (T19)
  const sessions = await new TenantScopedRepository(tenant, deps.pool).query<OwnerDayRow>(OWNER_DAYS_SQL, [branchId]);
  return { branch_id: branchId, sessions };
}

export function registerOwnerViewReads(app: FastifyInstance, deps: OwnerReadDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  routes.get('/v1/admin/owner-view/days', { config: { tenantScope: 'jwt' }, schema: { querystring: DaysQuery } }, async (request) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/owner-view/days');
    return { data: await ownerDays(deps, tenantOf(request.tenant), request.query.branch_id) };
  });
}
