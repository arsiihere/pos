import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// 05 v1.0.114 BD-3 (01b v1.27): a database at 0047 with tenants that hold the old default, then the real folder (0048).

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const T = 1_767_000_000_000;
const KEY = 'close-without-buyer-id';

let pool: pg.Pool;
let before: Record<string, number> = {};
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);
async function role(tenant: string, roleId: string, key: string | null, archived: number | null = null): Promise<void> {
  await q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key, archived_at) VALUES ($1, $2, $2, 900000, $3, $4)`, [tenant, roleId, key, archived]);
}
async function asks(tenant: string, roleId: string, permission: string, approver: string): Promise<void> {
  await q(`INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope) VALUES ($1, $2, $3, 'requires_approval', $4, 'branch')`, [tenant, roleId, permission, approver]);
  await q(`INSERT INTO role_permission_approvers (tenant_id, role_id, permission, approver_role_id) VALUES ($1, $2, $3, $4)`, [tenant, roleId, permission, approver]);
}
const versions = async (): Promise<Record<string, number>> => Object.fromEntries((await q(`SELECT tenant_id, directory_version FROM tenants`)).rows.map((r) => [r.tenant_id, Number(r.directory_version)]));

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(47));
  for (const t of ['tA', 'tB', 'tC']) await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, $1, 'PKR', $2)`, [t, T]);
  // tA: the old default, with another approval of the same role; an order taker; a custom role that asks
  await role('tA', 'a-man', 'manager');
  await role('tA', 'a-cash', 'cashier');
  await role('tA', 'a-ot', 'order_taker');
  await role('tA', 'a-own', null);
  await asks('tA', 'a-cash', KEY, 'a-man');
  await asks('tA', 'a-cash', 'reopen-bill', 'a-man');
  await asks('tA', 'a-own', KEY, 'a-man');
  // tB: the owner took the right from the cashier (no row)
  await role('tB', 'b-cash', 'cashier');
  // tC: archived default roles
  await role('tC', 'c-man', 'manager');
  await role('tC', 'c-cash', 'cashier', T);
  await role('tC', 'c-ot', 'order_taker', T);
  await asks('tC', 'c-cash', KEY, 'c-man');
  before = await versions();
  await migrate(pool, migrationsDir, fixedClock(T));
}, 40_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[05 v1.0.114 BD-3] cloud migration 0048_buyer_skip.sql', () => {
  it('the default Cashier skips without an approval, the default Order taker gets the right; custom, archived and taken-away stay', async () => {
    const { rows } = await q(`SELECT role_id, grant_type, approver_role_id, scope FROM role_permissions WHERE permission = $1 ORDER BY role_id`, [KEY]);
    expect(rows).toEqual([
      { role_id: 'a-cash', grant_type: 'allowed', approver_role_id: null, scope: 'branch' },
      { role_id: 'a-ot', grant_type: 'allowed', approver_role_id: null, scope: 'branch' },
      { role_id: 'a-own', grant_type: 'requires_approval', approver_role_id: 'a-man', scope: 'branch' },
      { role_id: 'c-cash', grant_type: 'requires_approval', approver_role_id: 'c-man', scope: 'branch' },
    ]);
  });

  it('only that right loses its approvers', async () => {
    const { rows } = await q(`SELECT role_id, permission FROM role_permission_approvers ORDER BY role_id, permission`);
    expect(rows).toEqual([
      { role_id: 'a-cash', permission: 'reopen-bill' },
      { role_id: 'a-own', permission: KEY },
      { role_id: 'c-cash', permission: KEY },
    ]);
  });

  it('directory_version +1 once, only for a tenant that changed', async () => {
    expect(await versions()).toEqual({ ...before, tA: before['tA']! + 1 });
  });
});
