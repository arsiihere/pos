import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// ⚠️ 12 v1.3 row B-1, R-1, test 12 (owner 12-Q23, 12-Q26): a scratch database migrated to 0034, tenants seeded with
// the defaults of that time, then the real folder (0035_rider_role.sql).

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const T = 1_761_000_000_000;

let pool: pg.Pool;
let before: Record<string, number> = {};
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);

async function role(tenant: string, roleId: string, name: string, key: string | null, archived: number | null = null): Promise<void> {
  await q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key, archived_at) VALUES ($1, $2, $3, 900000, $4, $5)`, [tenant, roleId, name, key, archived]);
}
async function versions(): Promise<Record<string, number>> {
  const { rows } = await q(`SELECT tenant_id, directory_version FROM tenants ORDER BY tenant_id`);
  return Object.fromEntries(rows.map((r) => [r.tenant_id, Number(r.directory_version)]));
}
async function riders() {
  const { rows } = await q(
    `SELECT r.tenant_id, r.name, r.session_idle_ttl_ms, array_agg(p.permission || ':' || p.grant_type || ':' || p.scope ORDER BY p.permission) AS grants
       FROM roles r LEFT JOIN role_permissions p ON p.tenant_id = r.tenant_id AND p.role_id = r.role_id
      WHERE r.default_key = 'rider' GROUP BY r.tenant_id, r.name, r.session_idle_ttl_ms ORDER BY r.tenant_id`,
  );
  return rows.map((r) => ({ tenant: r.tenant_id, name: r.name, ttl: Number(r.session_idle_ttl_ms), grants: r.grants }));
}
async function cashierGrants() {
  const { rows } = await q(`SELECT role_id || ':' || permission AS g FROM role_permissions WHERE permission IN ('dispatch-delivery', 'settle-rider-cash') AND role_id LIKE '%cash%' ORDER BY 1`);
  return rows.map((r) => r.g as string);
}

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(34));
  for (const t of ['tA', 'tB']) await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, $1, 'PKR', $2)`, [t, T]);
  await role('tA', 'rA-own', 'Owner', 'owner');
  await role('tA', 'rA-cash', 'Till', 'cashier');
  await role('tB', 'rB-cash', 'Old till', 'cashier', T); // archived default cashier: untouched
  await role('tB', 'rB-rider', 'rider', null); // a custom role already named "rider": the default becomes "Delivery rider"
  before = await versions();
  await migrate(pool, migrationsDir, fixedClock(T));
}, 40_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[12 v1.3 row B-1, test 12] cloud migration 0035_rider_role.sql', () => {
  it('one Rider role per tenant: deliver-orders only (allowed, branch), idle 4 h (passes roles_idle); a taken name → "Delivery rider"', async () => {
    expect(await riders()).toEqual([
      { tenant: 'tA', name: 'Rider', ttl: 14_400_000, grants: ['deliver-orders:allowed:branch'] },
      { tenant: 'tB', name: 'Delivery rider', ttl: 14_400_000, grants: ['deliver-orders:allowed:branch'] },
    ]);
  });

  it('the active default Cashier gains dispatch-delivery and settle-rider-cash; an archived one nothing', async () => {
    expect(await cashierGrants()).toEqual(['rA-cash:dispatch-delivery', 'rA-cash:settle-rider-cash']);
  });

  it('directory_version + 1 per changed tenant; a second run changes nothing; the CHECK accepts rider and nothing else new', async () => {
    const after = await versions();
    // ⚠️ 12 v1.5 DR-5 (01b v1.21): tA + 1 more by 0035 (pause-delivery-area on its Owner); tB has no active Owner / Manager
    // ⚠️ 14 v0.3 R-1 (01b v1.23): tA + 1 more by 0040 (manage-suppliers on its Owner)
    // 15 v0.3 R-1: + 1 more by 0041 (order-stock on the same roles; ordering-migration.int.test.ts)
    expect(after['tA']).toBe(before['tA']! + 4);
    expect(after['tB']).toBe(before['tB']! + 1);
    await migrate(pool, migrationsDir, fixedClock(T));
    expect(await versions()).toEqual(after);
    await expect(q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key) VALUES ('tA', 'x', 'Driver', 900000, 'driver')`)).rejects.toThrow(/roles_default_key_check/);
  });
});
