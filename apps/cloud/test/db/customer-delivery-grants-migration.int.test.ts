import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';

// ⚠️ 13 v1.0 row B-1 (01b v1.20; 12 v1.3 row B-1): a scratch database migrated to 0032 (the predecessor of 0033) with
// tenants seeded before the customer and delivery keys existed, then the folder up to 0033 (0034's Rider role and Cashier grants are 0034's test).

// ⚠️ Changed by 12 v1.3 (row B-1): up to 0033 only; 0034 adds Cashier and Rider grants of the same keys
const migrationsDir = migrationsUpTo(33);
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
const KEYS = ['edit-customer', 'blacklist-customer', 'dispatch-delivery', 'deliver-orders', 'settle-rider-cash'];
async function granted(): Promise<string[]> {
  const { rows } = await q(
    `SELECT role_id || ':' || permission AS g FROM role_permissions WHERE permission = ANY($1) AND grant_type = 'allowed' AND scope = 'branch' AND approver_role_id IS NULL ORDER BY 1`,
    [KEYS],
  );
  return rows.map((r) => r.g as string);
}

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(32));
  for (const t of ['tA', 'tB']) await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, $1, 'PKR', $2)`, [t, T]);
  await role('tA', 'rA-own', 'Owner', 'owner');
  await role('tA', 'rA-man', 'Manager', 'manager');
  await role('tA', 'rA-cash', 'Till', 'cashier');
  await role('tA', 'rA-wait', 'Waiter', 'waiter');
  await role('tB', 'rB-man', 'Old manager', 'manager', T); // archived default manager: untouched
  await role('tB', 'rB-custom', 'Manager', null); // custom role, no default_key: untouched
  before = await versions();
  await migrate(pool, migrationsDir, fixedClock(T));
}, 40_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[13 v1.0 row B-1, 12 v1.3 row B-1] cloud migration 0033_customer_delivery_grants.sql', () => {
  it('Owner gets all five, Manager all but deliver-orders, Cashier edit-customer; waiter, archived and custom roles nothing', async () => {
    expect(await granted()).toEqual([
      'rA-cash:edit-customer',
      'rA-man:blacklist-customer',
      'rA-man:dispatch-delivery',
      'rA-man:edit-customer',
      'rA-man:settle-rider-cash',
      'rA-own:blacklist-customer',
      'rA-own:deliver-orders',
      'rA-own:dispatch-delivery',
      'rA-own:edit-customer',
      'rA-own:settle-rider-cash',
    ]);
  });

  it('directory_version +1 only for a tenant that gained a row; a second run changes nothing', async () => {
    const after = await versions();
    expect(after['tA']).toBe(before['tA']! + 1);
    expect(after['tB']).toBe(before['tB']);
    await migrate(pool, migrationsDir, fixedClock(T));
    expect(await versions()).toEqual(after);
  });
});
