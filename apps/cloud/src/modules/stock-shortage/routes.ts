import { DomainError, notLiveState, type OwnerShortage } from '@pos/domain';
import { StockShortageQuery, StockShortageResponse, type StockShortageData, type StockShortageDay } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import { composeContext, OWNER_SYNC_SQL, type OwnerReadDeps, type SyncRow } from '../owner-view/reads.js';
import { visibleOwnerDaysSql } from '../owner-view/visibility.js';
import { assertBranchAllowed } from '../restaurant/service.js';

// 16 v0.2 K-9: the owner app's "Stock shortage". The figures are the hub's own (K-1); this route adds the state of each
// day in words (K-5) and the names. It reads the shortage, the state and the date of a document, nothing else of it.

/** K-8 */
const DATES = 14;

/** `known`: the hub of that day knows the key; its value null = no closed sheet. */
const DAYS_SQL = `
SELECT * FROM (
  SELECT v.business_day_id, v.business_date, v.open_seq, v.earlier_hub, (v.doc #>> '{meta,closed}')::boolean AS closed,
         v.doc ? 'shortage' AS known, v.doc -> 'shortage' AS shortage,
         DENSE_RANK() OVER (ORDER BY v.business_date DESC)::int AS date_rank,
         ROW_NUMBER() OVER (PARTITION BY v.business_date ORDER BY v.open_seq)::int AS session_no,
         COUNT(*) OVER (PARTITION BY v.business_date)::int AS sessions
    FROM ${visibleOwnerDaysSql('$3')} v) d
 WHERE d.date_rank <= ${DATES}
 ORDER BY d.business_date DESC, d.open_seq DESC`;

interface DayRow {
  business_day_id: string;
  business_date: string;
  earlier_hub: boolean;
  closed: boolean;
  known: boolean;
  shortage: OwnerShortage | null;
  session_no: number;
  sessions: number;
}

/** The named items, and the items to count every day (K-5b). */
const ITEMS_SQL = `
SELECT stock_item_id, name, (is_a_item AND archived_at IS NULL AND kind IN ('ingredient', 'packet')) AS daily
  FROM stock_items
 WHERE tenant_id = $1 AND (stock_item_id = ANY($2) OR (is_a_item AND archived_at IS NULL AND kind IN ('ingredient', 'packet')))`;

function stateOf(day: DayRow, laterSheet: boolean): StockShortageDay['state'] {
  if (!day.closed) return day.earlier_hub ? 'unknown' : 'open'; // a replaced hub can not say how its last day went on
  if (!day.known) return 'unknown';
  if (day.shortage !== null) return 'sheet';
  return laterSheet || day.earlier_hub ? 'no_sheet_late' : 'no_sheet';
}

// 3 statements, whatever the number of days and items.
async function readStockShortage(deps: OwnerReadDeps, tenant: TenantContext, branchId: string): Promise<StockShortageData> {
  assertBranchAllowed(tenant, branchId);
  const repo = new TenantScopedRepository(tenant, deps.pool);
  const rows = await repo.query<DayRow>(DAYS_SQL, [branchId]);
  const [row] = await repo.query<SyncRow>(OWNER_SYNC_SQL(true), [branchId]);
  const { sync } = composeContext(row, deps.clock.branchNow());
  const ids = new Set(rows.flatMap((d) => (d.shortage === null ? [] : [...d.shortage.top, ...d.shortage.unreliable].map((i) => i.stock_item_id))));
  const items = await new TenantLevelRepository(tenant, deps.pool).query<{ stock_item_id: string; name: string; daily: boolean }>(ITEMS_SQL, [[...ids]]);

  const newestSheet = rows.findIndex((d) => d.shortage !== null);
  return {
    branch_id: branchId,
    has_items: items.some((i) => i.daily),
    not_live_since: notLiveState(sync, rows.map((d) => d.business_day_id)) === null ? null : (row?.last_hub_time ?? null),
    utc_offset_ms: row?.utc_offset_ms ?? null,
    days: rows.map((d, n) => ({
      business_day_id: d.business_day_id,
      business_date: d.business_date,
      session_no: d.sessions > 1 ? d.session_no : null,
      state: stateOf(d, newestSheet !== -1 && n > newestSheet),
      shortage: d.shortage,
    })),
    names: Object.fromEntries(items.filter((i) => ids.has(i.stock_item_id)).map((i) => [i.stock_item_id, i.name])),
  };
}

export function registerStockShortageRoutes(app: FastifyInstance, deps: OwnerReadDeps): void {
  app.withTypeProvider<ZodTypeProvider>().get(
    '/v1/admin/stock-shortage',
    { config: { tenantScope: 'jwt' }, schema: { querystring: StockShortageQuery, response: { 200: StockShortageResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('GET /v1/admin/stock-shortage');
      if (request.tenant === undefined) throw new DomainError('JWT_INVALID');
      return reply.send({ data: await readStockShortage(deps, request.tenant, request.query.branch_id) });
    },
  );
}
