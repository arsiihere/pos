import { DomainError } from '@pos/domain';
import type { CreateMealPersonBody, MealPeopleListData, MealPersonData, PatchMealPersonBody } from '@pos/events';
import type pg from 'pg';
import type { z } from 'zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { auditActionFor, writeConfigAudit } from '../../lib/config-audit.js';
import { assertTenantWide, bumpEveryBranch } from '../../lib/config-version.js';
import type { IdGen } from '../../lib/ids.js';
import { withIdempotency, type IdempotentResult } from '../../lib/idempotency.js';
import type { CloudTestHooks } from '../../server.js';
import type { OwnerRequest } from '../restaurant/service.js';
import { insertMealPerson, lockMealPerson, mealPersonWire, selectMealPeople, updateMealPerson } from './repository.js';

// 08 v1.4 Part C §6.8 (C11a): the owner's Meal people list, per tenant. Writes follow the 08a write pattern
// (modules/inventory/service.ts): withIdempotency → assertTenantWide (403 tenant_wide_write before all) → row →
// config_audit 'meal_person' → bumpEveryBranch (the branch rows last, S8). The phone is returned only by these owner
// routes; it is never logged (§7: ids and outcomes only).

export interface MealPeopleDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}

type CreateBody = z.output<typeof CreateMealPersonBody>;
type PatchBody = z.output<typeof PatchMealPersonBody>;

function hooks(deps: MealPeopleDeps): { testHooks?: CloudTestHooks } {
  return deps.testHooks !== undefined ? { testHooks: deps.testHooks } : {};
}

// GET: 1 statement, owner-level read.
export async function listMealPeople(deps: MealPeopleDeps, tenant: TenantContext): Promise<MealPeopleListData> {
  const rows = await selectMealPeople(new TenantLevelRepository(tenant, deps.pool));
  return { meal_people: rows.map(mealPersonWire) };
}

// POST, 8 statements (pinned, test 37): key insert → coversEveryBranch (403) → insert → audit create →
// branches FOR UPDATE → update → key response → prune.
export async function createMealPerson(deps: MealPeopleDeps, req: OwnerRequest, body: CreateBody): Promise<IdempotentResult<MealPersonData>> {
  return withIdempotency(
    { pool: deps.pool, clock: deps.clock, tenant: req.tenant, log: req.log, ...hooks(deps) },
    { key: req.idempotencyKey, method: req.method, path: req.path, body },
    async (client) => {
      const level = new TenantLevelRepository(req.tenant, client);
      await assertTenantWide(level, req.ownerUserId);
      const row = await insertMealPerson(level, {
        meal_person_id: deps.ids.next(),
        name: body.name,
        phone: body.phone,
        created_by: req.ownerUserId,
        now: deps.clock.branchNow(),
      });
      const wire = mealPersonWire(row);
      await writeConfigAudit(
        level,
        {
          actor: { kind: 'owner', ownerUserId: req.ownerUserId },
          entity: 'meal_person',
          entityId: row.meal_person_id,
          branchId: null,
          action: 'create',
          before: null,
          after: wire,
        },
        deps,
      );
      await bumpEveryBranch(level);
      return { status: 201, body: { meal_person: wire } };
    },
  );
}

// PATCH, 9 statements (pinned, test 37): key insert → coversEveryBranch (403) → row FOR UPDATE (404) → update →
// audit update / archive / restore → branches FOR UPDATE → update → key response → prune. archived: true keeps an
// existing archived_at.
export async function patchMealPerson(
  deps: MealPeopleDeps,
  req: OwnerRequest,
  mealPersonId: string,
  body: PatchBody,
): Promise<IdempotentResult<MealPersonData>> {
  return withIdempotency(
    { pool: deps.pool, clock: deps.clock, tenant: req.tenant, log: req.log, ...hooks(deps) },
    { key: req.idempotencyKey, method: req.method, path: req.path, body },
    async (client) => {
      const level = new TenantLevelRepository(req.tenant, client);
      await assertTenantWide(level, req.ownerUserId);
      const before = await lockMealPerson(level, mealPersonId);
      if (before === undefined) throw new DomainError('MEAL_PERSON_NOT_FOUND', { meal_person_id: mealPersonId });
      const now = deps.clock.branchNow();
      const archivedAt = body.archived === undefined ? before.archived_at : body.archived ? (before.archived_at ?? now) : null;
      const after = await updateMealPerson(level, {
        meal_person_id: mealPersonId,
        name: body.name ?? before.name,
        phone: body.phone ?? before.phone,
        archived_at: archivedAt,
        now,
      });
      const wire = mealPersonWire(after);
      await writeConfigAudit(
        level,
        {
          actor: { kind: 'owner', ownerUserId: req.ownerUserId },
          entity: 'meal_person',
          entityId: mealPersonId,
          branchId: null,
          action: auditActionFor(before, after),
          before: mealPersonWire(before),
          after: wire,
        },
        deps,
      );
      await bumpEveryBranch(level);
      return { status: 200, body: { meal_person: wire } };
    },
  );
}
