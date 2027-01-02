import { DomainError } from '@pos/domain';
import { canonicalJson, sha256hex } from '@pos/domain/hash';
import type { PutTypePricesBody, TypeFixedPrice, TypePercent, TypePricesData } from '@pos/events';
import type { FastifyBaseLogger } from 'fastify';
import type pg from 'pg';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { bumpConfigVersion } from '../../lib/config-version.js';
import { inTransaction, withIdempotency, type IdempotentResult } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { replaceTypePrices, selectBranch, selectSoldMenu, selectTypePrices, type SoldMenu, type TypePriceRows } from './repository.js';

// 20 §4: the owner reads and saves one branch's prices by order type. The prices themselves are worked out by
// `typePricer` (@pos/domain), here for the snapshot and on the owner's page alike.

export interface TypePriceDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}
export interface TypePriceRequest {
  tenant: TenantContext;
  ownerUserId: string;
  idempotencyKey: string | undefined;
  method: string;
  path: string;
  log: Pick<FastifyBaseLogger, 'error'>;
}
/** 20 §4: the hub says it with every config request */
export const TYPE_PRICES_FEATURE = 'type_prices';

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const percentKey = (p: TypePercent) => `${p.order_type}|${p.category_id ?? ''}`;
const fixedKey = (f: TypeFixedPrice) => `${f.order_type}|${f.kind}|${f.ref_id}`;
/** One order for the stored and the typed set, so that they can be compared. */
const sorted = (set: TypePriceRows): TypePriceRows => ({
  percents: [...set.percents].sort((a, b) => compare(percentKey(a), percentKey(b))),
  fixed: [...set.fixed].sort((a, b) => compare(fixedKey(a), fixedKey(b))),
});

interface Split {
  live: TypePriceRows;
  asleep: TypePriceRows;
  /** ids only: what sleeps is part of the version (§4) */
  sleeping: TypePricesData['sleeping'];
  isLive: { percent(p: TypePercent): boolean; fixed(f: TypeFixedPrice): boolean };
}
// P-2, §4: an entry of a thing that is archived or not sold here sleeps: it does nothing and no save touches it.
function split(stored: TypePriceRows, menu: SoldMenu): Split {
  const categories = new Set(menu.categories.map((c) => c.category_id));
  const sold = new Set([...menu.items.map((i) => `item|${i.item_id}`), ...menu.options.map((o) => `option|${o.option_id}`), ...menu.deals.map((d) => `deal|${d.deal_id}`)]);
  const isLive = {
    percent: (p: TypePercent) => p.category_id === null || categories.has(p.category_id),
    fixed: (f: TypeFixedPrice) => sold.has(`${f.kind}|${f.ref_id}`),
  };
  const set = sorted(stored);
  const asleep = { percents: set.percents.filter((p) => !isLive.percent(p)), fixed: set.fixed.filter((f) => !isLive.fixed(f)) };
  const ids = new Map<string, TypePricesData['sleeping'][number]>();
  for (const p of asleep.percents) ids.set(`category|${p.category_id}`, { kind: 'category', ref_id: p.category_id! });
  for (const f of asleep.fixed) ids.set(`${f.kind}|${f.ref_id}`, { kind: f.kind, ref_id: f.ref_id });
  return {
    live: { percents: set.percents.filter(isLive.percent), fixed: set.fixed.filter(isLive.fixed) },
    asleep,
    sleeping: [...ids].sort(([a], [b]) => compare(a, b)).map(([, s]) => s),
    isLive,
  };
}
const versionOf = (branchId: string, s: Pick<Split, 'live' | 'sleeping'>): string => sha256hex(canonicalJson([branchId, s.live, s.sleeping])).slice(0, 32);

/** 6 statements, whatever the menu's size (§4 allows 8), in one snapshot of the database. */
export async function readTypePrices(deps: TypePriceDeps, tenant: TenantContext, branchId: string): Promise<TypePricesData> {
  assertBranchAllowed(tenant, branchId);
  return inTransaction(
    deps.pool,
    async (client) => {
      const db = new TenantLevelRepository(tenant, client);
      const branch = await selectBranch(db, branchId, false);
      if (branch === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
      const menu = await selectSoldMenu(db, branchId);
      const s = split(await selectTypePrices(db, branchId), menu);
      const used = new Set([...menu.items, ...menu.deals].map((t) => t.category_id));
      return {
        branch_id: branchId,
        version: versionOf(branchId, s),
        currency_code: branch.currency_code,
        categories: menu.categories.filter((c) => used.has(c.category_id)),
        ...s.live,
        things: [
          ...menu.items.map((i) => ({ kind: 'item' as const, ref_id: i.item_id, category_id: i.category_id, name: i.name, size: i.size, per: i.sale_unit, menu_minor: i.menu_minor, follows_item_id: null })),
          ...menu.deals.map((d) => ({ kind: 'deal' as const, ref_id: d.deal_id, category_id: d.category_id, name: d.name, size: null, per: 'piece' as const, menu_minor: d.menu_minor, follows_item_id: null })),
          ...menu.options.map((o) => ({ kind: 'option' as const, ref_id: o.option_id, category_id: null, name: o.name, size: null, per: 'piece' as const, menu_minor: o.menu_minor, follows_item_id: o.follows_item_id })),
        ],
        surcharges: menu.deals.flatMap((d) => d.surcharges.map((c) => ({ deal_id: d.deal_id, ...c }))),
        sleeping: s.sleeping,
        hub_ready: branch.hub_features?.includes(TYPE_PRICES_FEATURE) ?? false,
      };
    },
    { isolation: 'REPEATABLE READ', readOnly: true },
  );
}

/**
 * The branch's set, whole. The branch row FOR UPDATE → 409 CONFIG_STALE (another save, or another thing fell asleep) → 422
 * for a thing this branch does not sell → the same set as stored: nothing written → both tables, one audit row (P-18), the
 * branch's config version. A type's percentage of 0 is not stored; a category's 0 is (P-3).
 */
export async function putTypePrices(deps: TypePriceDeps, req: TypePriceRequest, body: PutTypePricesBody): Promise<IdempotentResult<{ branch_id: string; version: string }>> {
  const branchId = body.branch_id;
  assertBranchAllowed(req.tenant, branchId);
  return withIdempotency(
    { pool: deps.pool, clock: deps.clock, tenant: req.tenant, log: req.log, ...(deps.testHooks !== undefined ? { testHooks: deps.testHooks } : {}) },
    { key: req.idempotencyKey, method: req.method, path: req.path, body },
    async (client) => {
      const db = new TenantLevelRepository(req.tenant, client);
      if ((await selectBranch(db, branchId, true)) === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
      const s = split(await selectTypePrices(db, branchId), await selectSoldMenu(db, branchId));
      if (body.version !== versionOf(branchId, s)) throw new DomainError('CONFIG_STALE', { entity: 'type_prices', id: branchId });
      body.percents.forEach((p, i) => {
        if (!s.isLive.percent(p)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `percents.${i}.category_id`, reason: 'not_found' });
      });
      body.fixed.forEach((f, i) => {
        if (!s.isLive.fixed(f)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `fixed.${i}.ref_id`, reason: 'not_found' });
      });
      const next = sorted({ percents: body.percents.filter((p) => p.category_id !== null || p.percent_bp !== 0), fixed: body.fixed });
      const version = versionOf(branchId, { live: next, sleeping: s.sleeping });
      if (version === body.version) return { status: 200, body: { branch_id: branchId, version } };
      await replaceTypePrices(db, branchId, { percents: [...next.percents, ...s.asleep.percents], fixed: [...next.fixed, ...s.asleep.fixed] });
      await writeConfigAudit(db, { actor: { kind: 'owner', ownerUserId: req.ownerUserId }, entity: 'type_prices', entityId: branchId, branchId, action: 'update', before: s.live, after: next }, deps);
      await deps.testHooks?.beforeBump?.();
      await bumpConfigVersion(db, { kind: 'branch', branchId });
      return { status: 200, body: { branch_id: branchId, version } };
    },
  );
}
