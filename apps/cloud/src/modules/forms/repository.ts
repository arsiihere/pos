import type { Form } from '@pos/domain';
import type { TenantSql } from '../../lib/config-version.js';

// 17 v0.4 §3: the SQL of `branch_forms` (0044). Tenant SQL goes through TenantLevelRepository (`tenant_id = $1`); the
// branch was checked by the caller.

export interface StoredForms {
  forms: Form[];
  version: number;
}

/** No row = no forms, version 0. */
export async function selectForms(db: TenantSql, branchId: string): Promise<StoredForms> {
  const [row] = await db.query<{ forms: Form[]; version: number }>(`SELECT forms, version FROM branch_forms WHERE tenant_id = $1 AND branch_id = $2`, [branchId]);
  return row ?? { forms: [], version: 0 };
}

/** Two saves of one branch take turns, also when there is no row of forms yet. false = no such branch. */
export async function lockBranch(db: TenantSql, branchId: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM branches WHERE tenant_id = $1 AND branch_id = $2 FOR UPDATE`, [branchId])).length === 1;
}

export async function saveForms(db: TenantSql, branchId: string, next: StoredForms, now: number): Promise<void> {
  await db.query(
    `INSERT INTO branch_forms (tenant_id, branch_id, forms, version, updated_at)
     SELECT tenant_id, $2, $3::jsonb, $4, $5 FROM tenants WHERE tenant_id = $1
     ON CONFLICT (tenant_id, branch_id) DO UPDATE SET forms = excluded.forms, version = excluded.version, updated_at = excluded.updated_at`,
    [branchId, JSON.stringify(next.forms), next.version, now],
  );
}
