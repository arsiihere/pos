import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';

// ⚠️ 12 v1.5 row DR-5 (01b v1.21): cloud 0035 grants `pause-delivery-area` to the active default Owner and Manager of
// tenants seeded before the key existed; Cashier, archived and custom roles get nothing; directory_version + 1 once.
const T = 1_761_000_000_000;
let pool: pg.Pool;
let before: Record<string, number> = {};
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);
const role = (tenant: string, roleId: string, name: string, key: string | null, archived: number | null = null) =>
  q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key, archived_at) VALUES ($1, $2, $3, 900000, $4, $5)`, [tenant, roleId, name, key, archived]);
async function versions(): Promise<Record<string, number>> {
  const { rows } = await q(`SELECT tenant_id, directory_version FROM tenants ORDER BY tenant_id`);
  return Object.fromEntries(rows.map((r) => [r.tenant_id, Number(r.directory_version)]));
}

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(34));
  for (const t of ['tA', 'tB']) await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, $1, 'PKR', $2)`, [t, T]);
  await role('tA', 'rA-own', 'Owner', 'owner');
  await role('tA', 'rA-man', 'Manager', 'manager');
  await role('tA', 'rA-cash', 'Till', 'cashier');
  await role('tB', 'rB-man', 'Old manager', 'manager', T);
  await role('tB', 'rB-custom', 'Manager', null);
  before = await versions();
  await migrate(pool, migrationsUpTo(35), fixedClock(T));
}, 40_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[12 v1.5 DR-5] cloud migration 0035: pause-delivery-area grants', () => {
  it('Owner and Manager get it, allowed, branch; nobody else; version +1 for tA only', async () => {
    const { rows } = await q(`SELECT role_id, grant_type, scope FROM role_permissions WHERE permission = 'pause-delivery-area' ORDER BY role_id`);
    expect(rows).toEqual([
      { role_id: 'rA-man', grant_type: 'allowed', scope: 'branch' },
      { role_id: 'rA-own', grant_type: 'allowed', scope: 'branch' },
    ]);
    const after = await versions();
    expect(after['tA']).toBe(before['tA']! + 1);
    expect(after['tB']).toBe(before['tB']);
  });

  it('[05 v1.0.101 FB-5, FB-10] the same block grants close-bill-system-only and fiscalize-invoice-later to Owner and Manager, allowed, branch; still one bump', async () => {
    for (const permission of ['close-bill-system-only', 'fiscalize-invoice-later']) {
      const { rows } = await q(`SELECT role_id, grant_type, scope FROM role_permissions WHERE permission = $1 ORDER BY role_id`, [permission]);
      expect(rows, permission).toEqual([
        { role_id: 'rA-man', grant_type: 'allowed', scope: 'branch' },
        { role_id: 'rA-own', grant_type: 'allowed', scope: 'branch' },
      ]);
    }
    const after = await versions();
    expect(after['tA']).toBe(before['tA']! + 1);
  });
});
