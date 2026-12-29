import {
  DELIVERY_CHANGE_DAYS,
  displayPer,
  DomainError,
  effectiveMenuPrice,
  pricePerStockUnit,
  priceQuestion,
  rateChange,
  realRate,
  type OwnerBoughtFrom,
  type OwnerBuying,
  type OwnerDeliveries,
  type OwnerDeliveryLine,
  type OwnerStock,
  type Rate,
} from '@pos/domain';
import type { BoughtFromWire, BoughtItemWire, DeliveryLineWire, DeliveryPricesData, DeliveryPriceWire, KeepDeliveryPriceBody } from '@pos/events';
import type pg from 'pg';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { assertTenantWide, coversEveryBranch } from '../../lib/config-version.js';
import type { IdGen } from '../../lib/ids.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { CloudTestHooks } from '../../server.js';
import { selectBranchRates, type ItemPriceRecord } from '../inventory/repository.js';
import { branchRateWires } from '../inventory/wires.js';
import { visibleOwnerDaysSql } from '../owner-view/visibility.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { selectSuppliers } from '../suppliers/repository.js';
import { itemHasPrice, lockKeep, selectPricesSince, selectSettingAndKeeps, selectStockItemsByIds, upsertKeep, type KeepRecord } from './repository.js';

// 08 v1.4.9 Part D §3.7: a delivery's rate against the owner's set price. The lines come from the hub's pushed
// documents (E6-2), the prices from this tenant's list; nothing is stored about a question, only the owner's "Keep my
// price" (E6-10, E6-11). Changing a price is the existing 08a route (E6-7).

export interface DeliveryPriceDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}

/** E6-4: the branch's newest visible document. A day that is still open is as new as the hub's last push of it. */
const newestDocSql = (keys: readonly DocKey[]) => `
SELECT v.business_day_id, v.business_date, ${keys.map((k) => `v.doc -> '${k}' AS ${k}`).join(', ')}, v.earlier_hub,
       (CASE WHEN s.open_business_day_id = v.business_day_id THEN COALESCE(s.open_as_of, v.as_of) ELSE v.as_of END)::float8 AS as_of
  FROM ${visibleOwnerDaysSql('$3')} v
  LEFT JOIN branch_owner_sync s ON s.tenant_id = v.tenant_id AND s.branch_id = v.branch_id
 ORDER BY v.business_date DESC, v.open_seq DESC
 LIMIT 1`;

/** the keys only the newest session's document has; null = not in it */
interface DocKeys {
  deliveries: OwnerDeliveries | null;
  buying: OwnerBuying | null;
  stock: OwnerStock | null;
}
type DocKey = keyof DocKeys;
type NewestDoc<K extends DocKey> = { business_day_id: string; business_date: string; earlier_hub: boolean; as_of: number } & Pick<DocKeys, K>;

/** Those keys of the newest document: "Delivery prices"; ⚠️ 15 v0.3 O-1: each supplier's last rate; ⚠️ 15 v0.4 O-47: "Money in stock". */
export async function selectNewestDoc<K extends DocKey>(pool: pg.Pool, tenant: TenantContext, branchId: string, keys: readonly K[]): Promise<NewestDoc<K> | undefined> {
  return (await new TenantScopedRepository(tenant, pool).query<NewestDoc<K>>(newestDocSql(keys), [branchId]))[0];
}

/** ⚠️ 15 v0.3 O-37: the visible documents of the 7 dates up to the newest one; a date with one unknown session is unknown. */
const PURCHASES_SQL = `
SELECT COALESCE(SUM(received), 0)::float8 AS received, COALESCE(SUM(without_order), 0)::float8 AS without_order,
       (COUNT(*) FILTER (WHERE NOT known))::int AS unknown_days, (COUNT(*) FILTER (WHERE known))::int AS known_days
  FROM (SELECT v.business_date, bool_and(jsonb_typeof(v.doc -> 'purchases') IS NOT DISTINCT FROM 'object') AS known,
               SUM((v.doc -> 'purchases' ->> 'received')::int) AS received, SUM((v.doc -> 'purchases' ->> 'without_order')::int) AS without_order
          FROM ${visibleOwnerDaysSql('$3')} v
         WHERE v.business_date BETWEEN $4 AND $5
         GROUP BY v.business_date) d`;

async function selectPurchases(pool: pg.Pool, tenant: TenantContext, branchId: string, to: string | undefined): Promise<DeliveryPricesData['purchases']> {
  const last = to ?? '1970-01-01';
  const from = new Date(Date.parse(`${last}T00:00:00Z`) - 6 * DAY_MS).toISOString().slice(0, 10);
  const row = (await new TenantScopedRepository(tenant, pool).query<{ received: number; without_order: number; unknown_days: number; known_days: number }>(PURCHASES_SQL, [branchId, from, last]))[0]!;
  return row.known_days === 0 ? null : { received: row.received, without_order: row.without_order, unknown_days: row.unknown_days };
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string): number => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
const rateOf = (l: OwnerDeliveryLine): Rate => ({ amount: BigInt(l.amount_minor), qty: BigInt(l.billed_qty ?? l.qty_stock_units) });
const lineWire = (l: OwnerDeliveryLine): DeliveryLineWire => {
  const { billed_qty, ...line } = l;
  return { ...line, amount_minor: String(l.amount_minor), qty_stock_units: String(l.qty_stock_units), ...(billed_qty === undefined ? {} : { billed_qty: String(billed_qty) }) };
};

/** E6-10: the last answer still holds: the same line and amount, the same price, and none recorded since that this branch hears. */
function stillKept(keep: KeepRecord | undefined, newest: OwnerDeliveryLine, set: ItemPriceRecord | null, prices: readonly ItemPriceRecord[]): boolean {
  if (keep === undefined) return false;
  if (keep.receipt_event_id !== newest.receipt_event_id || keep.line_no !== newest.line_no || keep.amount_minor !== BigInt(newest.amount_minor)) return false;
  if (keep.price_id !== (set?.price_id ?? null)) return false;
  const ownRateOnly = set !== null && set.branch_id !== null; // an every-branch price does not reach a branch with its own rate
  return !prices.some((p) => p.price_id !== keep.price_id && p.created_at >= keep.created_at && !(ownRateOnly && p.branch_id === null));
}

const boughtFrom = (s: OwnerBoughtFrom, name: string | null, unit: OwnerBuying['items'][number]['stock_unit']): BoughtFromWire => {
  const { supplier_id, deliveries, unpriced, came_qty, bad_charged_qty, bad_not_charged_qty, last, orders, short, late, no_answer } = s;
  const rateOfLast = last && realRate({ amount_minor: last.amount_minor, came_qty: last.qty, good_qty: 0, back_minor: 0, let_off_minor: 0 }, unit).rate_minor;
  return {
    supplier_id, name, deliveries, unpriced, came_qty, ...realRate(s, unit), bad_charged_qty, bad_not_charged_qty,
    last: last && { business_date: last.business_date, rate_minor: rateOfLast }, orders, short, late, no_answer,
  };
};

/** ⚠️ 15 v0.4 O-41, O-43: who brought most first, then by name; the item with the most money first. */
function boughtItems(buying: OwnerBuying, items: Awaited<ReturnType<typeof selectStockItemsByIds>>, names: ReadonlyMap<string, string>): BoughtItemWire[] {
  const money = (i: OwnerBuying['items'][number]) => i.suppliers.reduce((sum, s) => sum + s.amount_minor, 0);
  return buying.items
    .flatMap((i) => {
      const item = items.get(i.stock_item_id);
      return item === undefined || item.archived || item.stock_unit !== i.stock_unit ? [] : [{ i, name: item.name, money: money(i) }];
    })
    .sort((a, b) => b.money - a.money || a.name.localeCompare(b.name))
    .map(({ i, name }) => ({
      stock_item_id: i.stock_item_id,
      name,
      stock_unit: i.stock_unit,
      no_supplier: i.no_supplier,
      suppliers: i.suppliers.map((s) => boughtFrom(s, names.get(s.supplier_id) ?? null, i.stock_unit)).sort((a, b) => b.came_qty - a.came_qty || (a.name ?? '').localeCompare(b.name ?? '')),
    }));
}

// E6-4, 8 statements (⚠️ 15 v0.3 O-37: + the week's orders; ⚠️ 15 v0.4 O-43: + the suppliers' names) whatever the number of items: rights, the document, the items, the setting with the keeps, the
// prices, the branches' own rates.
export async function readDeliveryPrices(deps: DeliveryPriceDeps, tenant: TenantContext, ownerUserId: string, branchId: string): Promise<DeliveryPricesData> {
  assertBranchAllowed(tenant, branchId);
  const level = new TenantLevelRepository(tenant, deps.pool);
  const now = deps.clock.branchNow();
  const canEditTenant = await coversEveryBranch(level, ownerUserId);
  const doc = await selectNewestDoc(deps.pool, tenant, branchId, ['deliveries', 'buying']);
  const list = doc?.deliveries ?? null;
  const ids = list?.items.map((i) => i.stock_item_id) ?? [];
  const buying = doc?.buying ?? null;
  const items = await selectStockItemsByIds(level, [...ids, ...(buying?.items.map((i) => i.stock_item_id) ?? [])]);
  const suppliers = await selectSuppliers(level, branchId);
  const { alert_bp, keeps } = await selectSettingAndKeeps(level, branchId);
  const oldestKeep = Math.min(now, ...[...keeps.values()].map((k) => k.created_at));
  const prices = await selectPricesSince(level, ids, branchId, now, oldestKeep);
  const rates = await selectBranchRates(level, ids, now);
  const purchases = await selectPurchases(deps.pool, tenant, branchId, doc?.business_date);

  const wires = (list?.items ?? []).flatMap((i): DeliveryPriceWire[] => {
    const item = items.get(i.stock_item_id);
    if (item === undefined || item.archived || item.stock_unit !== i.stock_unit) return [];
    const own = prices.get(i.stock_item_id) ?? [];
    const set = effectiveMenuPrice(own, branchId, now, i.stock_unit);
    const per = set === null ? null : pricePerStockUnit(set);
    const newest = rateOf(i.newest);
    const { ask, gap_bp } = priceQuestion(newest, per, i.stock_unit, alert_bp);
    // E6-12: the same rate as before, or a line of more than 30 business days ago, is not in the list
    const change = i.before === null ? null : rateChange(newest, rateOf(i.before));
    const listed = change !== null && daysBetween(i.newest.business_date, doc!.business_date) <= DELIVERY_CHANGE_DAYS;
    return [
      {
        stock_item_id: i.stock_item_id,
        name: item.name,
        stock_unit: i.stock_unit,
        newest: lineWire(i.newest),
        before: listed ? lineWire(i.before!) : null,
        before_same_supplier: listed && i.before_same_supplier,
        change_bp: listed && i.before_same_supplier ? change.change_bp : null,
        effect_minor: listed && i.before_same_supplier ? change.effect_minor.toString() : null,
        set_price:
          set === null ? null : { price_id: set.price_id, display_per: displayPer(per!, i.stock_unit), scope: set.branch_id === null ? 'every_branch' : 'branch', valid_until_at: set.valid_until_at },
        gap_bp,
        ask,
        kept: ask !== null && stillKept(keeps.get(i.stock_item_id), i.newest, set, own),
      },
    ];
  });
  return {
    can_edit_tenant: canEditTenant,
    branch_id: branchId,
    as_of: list === null ? null : doc!.as_of,
    earlier_hub: list !== null && doc!.earlier_hub,
    alert_bp,
    unpriced_receipts: list?.unpriced_receipts ?? 0,
    purchases,
    items: wires,
    buying: buying === null ? null : boughtItems(buying, items, new Map(suppliers.map((s) => [s.supplier_id, s.name]))),
    branch_rates: !canEditTenant
      ? []
      : wires.flatMap((w) => branchRateWires(rates.filter((r) => r.stock_item_id === w.stock_item_id), w.stock_unit, now).map((r) => ({ stock_item_id: w.stock_item_id, ...r }))),
  };
}

// E6-10, 5 statements: tenant-wide (403) → the item with the price it names (404) → the last answer FOR UPDATE → upsert →
// audit. No idempotency key: the same answer twice is the same row. No config_version: the hub never sees it.
export async function keepDeliveryPrice(
  deps: DeliveryPriceDeps,
  req: { tenant: TenantContext; ownerUserId: string },
  body: KeepDeliveryPriceBody,
): Promise<{ branch_id: string; stock_item_id: string }> {
  assertBranchAllowed(req.tenant, body.branch_id);
  const { branch_id, stock_item_id } = body;
  return inTransaction(deps.pool, async (client) => {
    const level = new TenantLevelRepository(req.tenant, client);
    await assertTenantWide(level, req.ownerUserId);
    if (!(await itemHasPrice(level, stock_item_id, body.price_id))) {
      throw new DomainError('STOCK_ITEM_NOT_FOUND', { stock_item_id, ...(body.price_id === null ? {} : { price_id: body.price_id }) });
    }
    const before = await lockKeep(level, branch_id, stock_item_id);
    await upsertKeep(level, { ...body, recorded_by: req.ownerUserId, created_at: deps.clock.branchNow() });
    const wire = (k: Pick<KeepRecord, 'receipt_event_id' | 'line_no' | 'price_id'> & { amount_minor: string | bigint }) => ({
      stock_item_id,
      receipt_event_id: k.receipt_event_id,
      line_no: k.line_no,
      amount_minor: String(k.amount_minor),
      price_id: k.price_id,
    });
    await writeConfigAudit(
      level,
      {
        actor: { kind: 'owner', ownerUserId: req.ownerUserId },
        entity: 'delivery_price_keep',
        entityId: stock_item_id,
        branchId: branch_id,
        action: 'update',
        before: before === undefined ? null : wire(before),
        after: wire(body),
      },
      deps,
    );
    return { branch_id, stock_item_id };
  });
}
