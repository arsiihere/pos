import { displayPer, DomainError, supplierKey, supplierShown, type OwnerDeliveryLine } from '@pos/domain';
import { canonicalJson } from '@pos/domain/hash';
import type { LastRateWire, PutStockOrderingInput, StockOrderingWire } from '@pos/events';
import type pg from 'pg';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { bumpConfigVersion } from '../../lib/config-version.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { selectNewestDoc } from '../delivery-prices/service.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { selectSuppliers } from '../suppliers/repository.js';
import { deleteOrdering, replaceSuppliers, selectOrdering, upsertOrdering, type OrderingRecord, type StockUnit } from './repository.js';
import { orderingVersion } from './versions.js';

// 15 v0.3 O-1, O-3, O-37 (S-7): how one item is ordered at one branch. The settings are the owner's; what a supplier last
// asked is read from the deliveries the hub sent (08 E6-2), never stored.

export interface StockOrderingDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}

/** what an order goes by; 15 v0.4 §5: `keep_days` is beside it */
const ordersNothing = (o: OrderingRecord): boolean => o.min_qty === null && o.safety_bp === null && o.suppliers.length === 0;
const isEmpty = (o: OrderingRecord): boolean => ordersNothing(o) && o.keep_days === null;

/**
 * R16: each supplier's own last priced delivery of the item, by the name's key: the hub sends the newest line and the one
 * before it, with the supplier's name and no id. A name two suppliers of the branch share says nothing about either.
 */
function lastRates(lines: ReadonlyArray<OwnerDeliveryLine | null>, unit: StockUnit, names: readonly string[]): (name: string) => LastRateWire {
  const keyOf = (name: string | null) => supplierKey(supplierShown(name));
  const count = new Map<string | null, number>();
  for (const n of names) count.set(keyOf(n), (count.get(keyOf(n)) ?? 0) + 1);
  const rates = new Map<string, LastRateWire>();
  for (const l of lines) {
    const key = l === null ? null : keyOf(l.supplier);
    if (l === null || key === null || count.get(key) !== 1 || rates.has(key)) continue;
    rates.set(key, { business_date: l.business_date, display_per: displayPer({ num: BigInt(l.amount_minor), den: BigInt(l.billed_qty ?? l.qty_stock_units) }, unit) });
  }
  return (name) => rates.get(keyOf(name) ?? '') ?? null;
}

/** 3 statements, whatever the number of suppliers: the item with what is stored, the branch's suppliers, the newest deliveries. */
export async function readOrdering(deps: StockOrderingDeps, tenant: TenantContext, stockItemId: string, branchId: string): Promise<StockOrderingWire> {
  assertBranchAllowed(tenant, branchId);
  const db = new TenantLevelRepository(tenant, deps.pool);
  const found = await selectOrdering(db, stockItemId, branchId);
  if (found === undefined) throw new DomainError('STOCK_ITEM_NOT_FOUND', { stock_item_id: stockItemId });
  const { item, stored } = found;
  const all = await selectSuppliers(db, branchId);
  const pushed = (await selectNewestDoc(deps.pool, tenant, branchId, ['deliveries']))?.deliveries?.items.find((i) => i.stock_item_id === stockItemId && i.stock_unit === item.stock_unit);
  const rateOf = lastRates([pushed?.newest ?? null, pushed?.before ?? null], item.stock_unit, all.map((s) => s.name));
  const byId = new Map(all.map((s) => [s.supplier_id, s]));
  const listed = stored?.suppliers ?? [];
  const on = new Set(listed.map((s) => s.supplier_id));
  const others = all.filter((s) => s.active && !on.has(s.supplier_id)).map((s) => ({ supplier_id: s.supplier_id, name: s.name, last_rate: rateOf(s.name) }));
  return {
    stock_item_id: stockItemId,
    branch_id: branchId,
    stock_unit: item.stock_unit,
    typed_unit: stored?.stock_unit ?? null,
    unit_changed: stored !== null && !ordersNothing(stored) && stored.stock_unit !== item.stock_unit,
    min_qty: stored?.min_qty ?? null,
    max_qty: stored?.max_qty ?? null,
    safety_bp: stored?.safety_bp ?? null,
    keep_days: stored?.keep_days ?? null,
    suppliers: listed.map((s) => {
      const { name, active } = byId.get(s.supplier_id)!; // 0041's foreign key: a supplier is never deleted
      return { supplier_id: s.supplier_id, name, active, pack_qty: s.pack_qty, lead_days: s.lead_days, last_rate: rateOf(name) };
    }),
    not_listed: others.map((s) => ({ ...s, brought: s.last_rate !== null })).sort((a, b) => Number(b.brought) - Number(a.brought)), // stable: then by name
    version: orderingVersion(stockItemId, branchId, stored),
  };
}

/**
 * The whole row at once. The item FOR UPDATE (404; two PUTs of a row that is not there yet take turns) → version, and the
 * unit the numbers were typed in (409 CONFIG_STALE, a stale no-op too) → the item active and bought (422 archived /
 * wrong_kind; clearing is always allowed) → each supplier one of this branch (404), and in use when he is new to the list
 * (409 SUPPLIER_INACTIVE; one who is on it stays, 14 P-4) → no-op (nothing written) → write → audit → only this branch.
 */
export async function putOrdering(deps: StockOrderingDeps, req: { tenant: TenantContext; ownerUserId: string }, stockItemId: string, branchId: string, body: PutStockOrderingInput): Promise<StockOrderingWire> {
  assertBranchAllowed(req.tenant, branchId);
  await inTransaction(deps.pool, async (client) => {
    const db = new TenantLevelRepository(req.tenant, client);
    const found = await selectOrdering(db, stockItemId, branchId, true);
    if (found === undefined) throw new DomainError('STOCK_ITEM_NOT_FOUND', { stock_item_id: stockItemId });
    const { item, stored } = found;
    if (body.expected_version !== orderingVersion(stockItemId, branchId, stored) || body.stock_unit !== item.stock_unit) {
      throw new DomainError('CONFIG_STALE', { entity: 'stock_item_ordering', id: stockItemId });
    }
    const next: OrderingRecord = {
      stock_unit: body.stock_unit,
      min_qty: body.min_qty,
      max_qty: body.max_qty,
      safety_bp: body.safety_bp,
      keep_days: body.keep_days,
      suppliers: body.suppliers.map((s) => ({ supplier_id: s.supplier_id, pack_qty: s.pack_qty, lead_days: s.lead_days })),
    };
    const after = isEmpty(next) ? null : next;
    if (after !== null) {
      const reason = item.archived ? 'archived' : item.kind === 'prepared' ? 'wrong_kind' : null;
      if (reason !== null) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'stock_item_id', reason });
      const known = new Map((await selectSuppliers(db, branchId)).map((s) => [s.supplier_id, s]));
      const already = new Set(stored?.suppliers.map((s) => s.supplier_id));
      for (const { supplier_id } of after.suppliers) {
        const supplier = known.get(supplier_id);
        if (supplier === undefined) throw new DomainError('SUPPLIER_NOT_FOUND', { supplier_id });
        if (!supplier.active && !already.has(supplier_id)) throw new DomainError('SUPPLIER_INACTIVE', { supplier_id });
      }
    }
    if (canonicalJson(stored) === canonicalJson(after)) return;
    if (after === null) await deleteOrdering(db, stockItemId, branchId);
    else {
      await upsertOrdering(db, stockItemId, branchId, after, deps.clock.branchNow());
      await replaceSuppliers(db, stockItemId, branchId, after.suppliers);
    }
    await writeConfigAudit(
      db,
      { actor: { kind: 'owner', ownerUserId: req.ownerUserId }, entity: 'stock_item_ordering', entityId: stockItemId, branchId, action: after === null ? 'branch_removed' : 'branch_set', before: stored, after },
      deps,
    );
    await deps.testHooks?.beforeBump?.();
    await bumpConfigVersion(db, { kind: 'branch', branchId });
  });
  return readOrdering(deps, req.tenant, stockItemId, branchId);
}
