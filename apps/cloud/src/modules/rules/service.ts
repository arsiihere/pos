import { DomainError, RULES, sameRuleValue, type RuleKey, type RuleRow } from '@pos/domain';
import type { PutRulesRequest, RulesData } from '@pos/events';
import type { FastifyBaseLogger } from 'fastify';
import type pg from 'pg';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import type { AuditEntry } from '../../lib/config-audit.js';
import { assertTenantWide, bumpConfigVersion, bumpEveryBranch } from '../../lib/config-version.js';
import { inTransaction, withIdempotency, type IdempotentResult } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { insertConfigAuditRows } from '../restaurant/repository.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { copySizeRules, selectKnownIds, selectRuleBranches, selectRules, writeRules } from './repository.js';
import { idOf, versionOf } from './versions.js';

// 23 v0.2 §3: the owner reads and saves the order settings, for all branches or for one.

export interface RulesDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}
export interface RulesRequest {
  tenant: TenantContext;
  ownerUserId: string;
  idempotencyKey: string | undefined;
  method: string;
  path: string;
  log: Pick<FastifyBaseLogger, 'error'>;
}
/** E-7: the hub says it with every config request */
export const ORDER_RULES_FEATURE = 'order_rules';

/** What the owner sees in the audit: one row per setting changed, its key as the id, level and ids inside. */
const auditOf = (ownerUserId: string, row: Omit<RuleRow, 'value'>, before: unknown, after: unknown): AuditEntry => {
  const side = (value: unknown) => (value === null || value === undefined ? null : { category_id: row.category_id, item_id: row.item_id, value });
  return { actor: { kind: 'owner', ownerUserId }, entity: 'order_rule', entityId: row.key, branchId: row.branch_id, action: 'update', before: side(before), after: side(after) };
};

/** 2 statements in one snapshot of the database. */
export async function readRulesOf(deps: RulesDeps, tenant: TenantContext, branchId: string | null): Promise<RulesData> {
  if (branchId !== null) assertBranchAllowed(tenant, branchId);
  return inTransaction(
    deps.pool,
    async (client) => {
      const db = new TenantLevelRepository(tenant, client);
      const branches = await selectRuleBranches(db, branchId, false);
      if (branchId !== null && branches.length === 0) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
      const rows = await selectRules(db, branchId);
      return { version: versionOf(rows), rows, old_hubs: branches.filter((b) => b.hub_features?.includes(ORDER_RULES_FEATURE) !== true).map((b) => b.branch_id) };
    },
    { isolation: 'REPEATABLE READ', readOnly: true },
  );
}

/**
 * One scope per save. The branches it touches are locked first, in branch_id order (two first saves take turns too) → 409
 * CONFIG_STALE → 422 for a dish, category or role that is not there → nothing changes: nothing written → the rows, one audit row
 * per setting in one insert, the config version of the branch or of every branch.
 */
export async function putRules(deps: RulesDeps, req: RulesRequest, body: PutRulesRequest): Promise<IdempotentResult<{ version: string }>> {
  const branchId = body.branch_id;
  if (branchId !== null) assertBranchAllowed(req.tenant, branchId);
  return withIdempotency(
    { pool: deps.pool, clock: deps.clock, tenant: req.tenant, log: req.log, ...(deps.testHooks !== undefined ? { testHooks: deps.testHooks } : {}) },
    { key: req.idempotencyKey, method: req.method, path: req.path, body },
    async (client) => {
      const db = new TenantLevelRepository(req.tenant, client);
      if (branchId === null) await assertTenantWide(db, req.ownerUserId);
      if ((await selectRuleBranches(db, branchId, true)).length === 0 && branchId !== null) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
      const stored = await selectRules(db, branchId);
      if (body.expected_version !== versionOf(stored)) throw new DomainError('CONFIG_STALE', { entity: 'order_rules', id: branchId ?? 'all' });
      const named = (pick: (c: PutRulesRequest['changes'][number]) => string | null) => [...new Set(body.changes.flatMap((c) => pick(c) ?? []))];
      const known = await selectKnownIds(db, named((c) => c.category_id), named((c) => c.item_id), [...new Set(body.changes.flatMap((c) => (Array.isArray(c.value) ? c.value : [])))]);
      body.changes.forEach((c, i) => {
        if (c.category_id !== null && !known.categories.has(c.category_id)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `changes.${i}.category_id`, reason: 'not_found' });
        if (c.item_id !== null && !known.items.has(c.item_id)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `changes.${i}.item_id`, reason: 'not_found' });
        if (Array.isArray(c.value) && !c.value.every((id) => known.roles.has(id))) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `changes.${i}.value`, reason: 'not_found' });
      });
      const now = new Map(stored.map((r) => [idOf(r), r]));
      const changed = body.changes.map((c): RuleRow => ({ ...c, branch_id: branchId })).filter((c) => !sameRuleValue(now.get(idOf(c))?.value ?? null, c.value));
      if (changed.length === 0) return { status: 200, body: { version: body.expected_version } };
      const audits = changed.map((c) => auditOf(req.ownerUserId, c, now.get(idOf(c))?.value, c.value));
      await writeRules(db, changed, deps.clock.branchNow());
      await insertConfigAuditRows(db, audits, deps);
      await deps.testHooks?.beforeBump?.();
      if (branchId === null) await bumpEveryBranch(db);
      else await bumpConfigVersion(db, { kind: 'branch', branchId });
      for (const c of changed) {
        if (c.value === null) now.delete(idOf(c));
        else now.set(idOf(c), c);
      }
      return { status: 200, body: { version: versionOf([...now.values()]) } };
    },
  );
}

/** 23 E-4, in the transaction of the dish's write (which raises every branch's config version). */
export async function newSizeTakesRules(db: TenantLevelRepository, deps: { clock: Clock; ids: IdGen }, ownerUserId: string, itemId: string, groupId: string): Promise<void> {
  const copied = await copySizeRules(db, itemId, groupId, deps.clock.branchNow());
  if (copied.length === 0) return;
  await insertConfigAuditRows(db, copied.map((c) => auditOf(ownerUserId, { key: c.key, branch_id: c.branch_id, category_id: null, item_id: itemId }, c.before, c.value)), deps);
}

const LATE_PCT: RuleKey = 'late.orange_pct';
/**
 * 23 E-12: an old page's `dish_late_pct` in the branch PATCH is the branch's row. What the branch gets without a row of its
 * own (125, unless all branches have another one) deletes it. The branch row is locked by the caller.
 */
export async function writeBranchLatePct(db: TenantLevelRepository, branchId: string, pct: number, now: number): Promise<void> {
  const everywhere = (await selectRules(db, null)).find((r) => r.key === LATE_PCT && r.category_id === null && r.item_id === null)?.value ?? RULES[LATE_PCT].default;
  await writeRules(db, [{ key: LATE_PCT, branch_id: branchId, category_id: null, item_id: null, value: pct === everywhere ? null : pct }], now);
}
