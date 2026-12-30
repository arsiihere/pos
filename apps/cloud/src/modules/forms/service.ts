import { DomainError, type Form } from '@pos/domain';
import { canonicalJson } from '@pos/domain/hash';
import type { BranchFormsData, PutBranchFormsBody } from '@pos/events';
import type pg from 'pg';
import type { z } from 'zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { bumpConfigVersion } from '../../lib/config-version.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { lockBranch, saveForms, selectForms } from './repository.js';

// 17 v0.4 §6: the owner makes the forms of one branch. Names, bounds and the 64 KB are checked by the body's schema.

export interface FormsDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}
type TypedForm = Omit<Form, 'rev'>;

export async function readForms(deps: FormsDeps, tenant: TenantContext, branchId: string): Promise<BranchFormsData> {
  assertBranchAllowed(tenant, branchId);
  return selectForms(new TenantLevelRepository(tenant, deps.pool), branchId);
}

/** `rev` is the cloud's own and says nothing about a change; keys in any order (jsonb sorts them). */
const same = (a: TypedForm, b: TypedForm): boolean => canonicalJson({ ...a, rev: 0 }) === canonicalJson({ ...b, rev: 0 });

/**
 * All forms of the branch at once. The branch row FOR UPDATE → the same forms as stored: 200, whatever version was sent
 * (a save whose answer was lost) → version (409) → "when" of a form that is there (400, C-2) → a new or changed form gets
 * `rev` = the new version → row, audit, only this branch's config version.
 */
export async function putForms(deps: FormsDeps, req: { tenant: TenantContext; ownerUserId: string }, branchId: string, body: z.output<typeof PutBranchFormsBody>): Promise<BranchFormsData> {
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const db = new TenantLevelRepository(req.tenant, client);
    if (!(await lockBranch(db, branchId))) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
    const stored = await selectForms(db, branchId);
    if (stored.forms.length === body.forms.length && body.forms.every((f, i) => same(f, stored.forms[i]!))) return stored;
    if (body.expected_version !== stored.version) throw new DomainError('CONFIG_STALE', { entity: 'branch_forms', id: branchId });
    const version = stored.version + 1;
    const before = new Map(stored.forms.map((f) => [f.form_id, f]));
    const forms = body.forms.map((f, i): Form => {
      const was = before.get(f.form_id);
      if (was !== undefined && was.when !== f.when) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: `forms.${i}.when`, message: 'cannot be changed' }] });
      return was !== undefined && same(f, was) ? was : { ...f, rev: version };
    });
    await saveForms(db, branchId, { forms, version }, deps.clock.branchNow());
    await writeConfigAudit(
      db,
      { actor: { kind: 'owner', ownerUserId: req.ownerUserId }, entity: 'branch_forms', entityId: branchId, branchId, action: stored.version === 0 ? 'create' : 'update', before: stored.version === 0 ? null : stored.forms, after: forms },
      deps,
    );
    await deps.testHooks?.beforeBump?.();
    await bumpConfigVersion(db, { kind: 'branch', branchId });
    return { forms, version };
  });
}
