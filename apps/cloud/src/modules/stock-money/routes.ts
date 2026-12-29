import { DomainError, notLiveState, realRate, stockMoney, type OwnerDeliveries, type OwnerStock } from '@pos/domain';
import { StockMoneyQuery, StockMoneyResponse, type StockMoneyData, type StockMoneyRow } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import { selectNewestDoc } from '../delivery-prices/service.js';
import { composeContext, OWNER_SYNC_SQL, type OwnerReadDeps, type SyncRow } from '../owner-view/reads.js';
import { assertBranchAllowed } from '../restaurant/service.js';

// 15 v0.4 O-45 to O-47: "Money in stock". What is there and what was used is the hub's (O-44), the limits are the owner's
// (O-3, O-45), the money the last delivery's rate; `stockMoney` puts them together. Nothing is stored.

interface ItemRow {
  stock_item_id: string;
  name: string;
  stock_unit: string;
  max_qty: number | null;
  /** the unit `max_qty` was typed in */
  typed_unit: string | null;
  keep_days: number | null;
}
const ITEMS_SQL = `
SELECT s.stock_item_id, s.name, s.stock_unit, o.max_qty, o.stock_unit AS typed_unit, o.keep_days
  FROM stock_items s
  LEFT JOIN stock_item_ordering o ON o.tenant_id = s.tenant_id AND o.branch_id = $3 AND o.stock_item_id = s.stock_item_id
 WHERE s.tenant_id = $1 AND s.stock_item_id = ANY($2) AND s.archived_at IS NULL`;

/** O-45: "At most" typed in the item's unit of now, else the days, else none. */
const limitOf = (i: ItemRow): StockMoneyRow['limit'] => (i.max_qty !== null && i.typed_unit === i.stock_unit ? { max: i.max_qty } : i.keep_days !== null ? { days: i.keep_days } : null);

function rowOf(item: ItemRow, h: OwnerStock['items'][number], there: number, line: OwnerDeliveries['items'][number]['newest'] | undefined): { row: StockMoneyRow; limited: boolean } {
  const last = line === undefined ? null : { amount_minor: line.amount_minor, qty: line.billed_qty ?? line.qty_stock_units };
  const rate_minor = last && realRate({ amount_minor: last.amount_minor, came_qty: last.qty, good_qty: 0, back_minor: 0, let_off_minor: 0 }, h.stock_unit).rate_minor;
  const { enough, ...money } = stockMoney({ stock_unit: h.stock_unit, there, used: h.used, sale_days: h.sale_days, limit: limitOf(item), last });
  return {
    limited: enough !== null,
    row: {
      stock_item_id: h.stock_item_id,
      name: item.name,
      stock_unit: h.stock_unit,
      there,
      counted: h.counted,
      use: h.used === null ? 'not_known' : money.per_day === null ? 'few_days' : 'known',
      more_used: h.more_used ?? false,
      limit: enough === null ? null : limitOf(item),
      ...money,
      rate: line === undefined || rate_minor === null ? null : { business_date: line.business_date, rate_minor },
    },
  };
}

const byMoney = (minor: (r: StockMoneyRow) => number | null) => (a: StockMoneyRow, b: StockMoneyRow) => (minor(b) ?? -1) - (minor(a) ?? -1) || a.name.localeCompare(b.name);
const sum = (rows: readonly StockMoneyRow[]) => rows.reduce((n, r) => n + (r.too_much_minor ?? 0), 0);

// 3 statements, whatever the number of items: the newest document, the branch's state, the items with their limits.
async function readStockMoney(deps: OwnerReadDeps, tenant: TenantContext, branchId: string): Promise<StockMoneyData> {
  assertBranchAllowed(tenant, branchId);
  const doc = await selectNewestDoc(deps.pool, tenant, branchId, ['deliveries', 'stock']);
  const [sync] = await new TenantScopedRepository(tenant, deps.pool).query<SyncRow>(OWNER_SYNC_SQL(true), [branchId]);
  const held = doc?.stock?.items ?? [];
  const items = new Map((await new TenantLevelRepository(tenant, deps.pool).query<ItemRow>(ITEMS_SQL, [held.map((h) => h.stock_item_id), branchId])).map((i) => [i.stock_item_id, i]));
  const newest = new Map((doc?.deliveries?.items ?? []).map((d) => [d.stock_item_id, d]));

  const rows: Array<ReturnType<typeof rowOf>> = [];
  const not_known: StockMoneyData['not_known'] = [];
  for (const h of held) {
    const item = items.get(h.stock_item_id);
    if (item === undefined) continue;
    const otherUnit = item.stock_unit !== h.stock_unit;
    if (h.there === null || otherUnit) {
      not_known.push({ stock_item_id: h.stock_item_id, name: item.name, why: otherUnit ? 'unit' : (h.why ?? 'never') });
      continue;
    }
    const line = newest.get(h.stock_item_id);
    rows.push(rowOf(item, h, h.there, line?.stock_unit === h.stock_unit ? line.newest : undefined));
  }
  const above = rows.map((r) => r.row).filter((r) => r.too_much > 0);
  const priced = above.filter((r) => r.too_much_minor !== null);
  return {
    branch_id: branchId,
    at: doc?.stock?.at ?? null,
    utc_offset_ms: sync?.utc_offset_ms ?? null,
    not_live_since: notLiveState(composeContext(sync, deps.clock.branchNow()).sync, doc === undefined ? [] : [doc.business_day_id]) === null ? null : (sync?.last_hub_time ?? null),
    dishes_left_out: doc?.stock?.dishes_left_out ?? 0,
    sum_minor: priced.length === 0 ? null : sum(priced),
    sum_unpriced: above.length - priced.length,
    sum_maybe_less_minor: sum(priced.filter((r) => r.use === 'not_known')),
    limited: rows.filter((r) => r.limited).length,
    above: above.sort(byMoney((r) => r.too_much_minor)),
    no_limit: rows.filter((r) => !r.limited).map((r) => r.row).sort(byMoney((r) => r.all_minor)),
    not_known: not_known.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function registerStockMoneyRoutes(app: FastifyInstance, deps: OwnerReadDeps): void {
  app.withTypeProvider<ZodTypeProvider>().get(
    '/v1/admin/stock-money',
    { config: { tenantScope: 'jwt' }, schema: { querystring: StockMoneyQuery, response: { 200: StockMoneyResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('GET /v1/admin/stock-money');
      if (request.tenant === undefined) throw new DomainError('JWT_INVALID');
      return reply.send({ data: await readStockMoney(deps, request.tenant, request.query.branch_id) });
    },
  );
}
