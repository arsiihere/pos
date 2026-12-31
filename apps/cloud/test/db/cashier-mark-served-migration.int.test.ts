import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// 01b v1.8.1 §6.15 (owner Q-23, Q-34): a scratch database migrated to 0019 (the predecessor of 0020) with tenants seeded before the Cashier
// default gained mark-served, then the real folder (with 0020_cashier_mark_served.sql).

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const backfill = fileURLToPath(new URL('../../src/db/migrations/0020_cashier_mark_served.sql', import.meta.url));
const T = 1_761_000_000_000;

let pool: pg.Pool;
let before: Record<string, number> = {};
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);

async function role(tenant: string, roleId: string, name: string, key: string | null, archived: number | null = null): Promise<void> {
  await q(
    `INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key, archived_at) VALUES ($1, $2, $3, 900000, $4, $5)`,
    [tenant, roleId, name, key, archived],
  );
}
async function grant(tenant: string, roleId: string, permission: string, grantType: string, approver: string | null, scope: string): Promise<void> {
  await q(
    `INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope) VALUES ($1, $2, $3, $4, $5, $6)`,
    [tenant, roleId, permission, grantType, approver, scope],
  );
}
async function versions(): Promise<Record<string, number>> {
  const { rows } = await q(`SELECT tenant_id, directory_version FROM tenants ORDER BY tenant_id`);
  return Object.fromEntries(rows.map((r) => [r.tenant_id, Number(r.directory_version)]));
}
async function markServed(): Promise<unknown[]> {
  const { rows } = await q(
    // ⚠️ 01b v1.12 §5.1c: the real folder also runs 0022, whose Pass roles hold mark-served; they are left out here.
    `SELECT tenant_id, role_id, grant_type, approver_role_id, scope FROM role_permissions
      WHERE permission = 'mark-served' AND role_id NOT IN (SELECT role_id FROM roles WHERE default_key = 'pass') ORDER BY tenant_id, role_id`,
  );
  return rows;
}
async function allGrants(): Promise<unknown[]> {
  return (await q(`SELECT * FROM role_permissions ORDER BY tenant_id, role_id, permission`)).rows;
}

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(19));
  for (const t of ['tA', 'tB', 'tC']) {
    await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, $1, 'PKR', $2)`, [t, T]);
  }
  // tA: an active default cashier without mark-served, plus an order taker that already has it.
  await role('tA', 'rA-man', 'Manager', 'manager');
  await role('tA', 'rA-cash', 'Till', 'cashier'); // renamed: found by default_key, not by name
  await role('tA', 'rA-ot', 'Order taker', 'order_taker');
  await grant('tA', 'rA-cash', 'take-order', 'allowed', null, 'branch');
  await grant('tA', 'rA-ot', 'mark-served', 'allowed', null, 'branch');
  // tB: the cashier already holds mark-served as the owner set it (requires approval, own_tables).
  await role('tB', 'rB-man', 'Manager', 'manager');
  await role('tB', 'rB-cash', 'Cashier', 'cashier');
  await grant('tB', 'rB-cash', 'mark-served', 'requires_approval', 'rB-man', 'own_tables');
  // tC: the default cashier is archived; an active custom role named "Cashier" has no default_key.
  await role('tC', 'rC-cash-old', 'Cashier', 'cashier', T);
  await role('tC', 'rC-custom', 'Cashier', null);
  before = await versions();
  await migrate(pool, migrationsDir, fixedClock(T));
}, 40_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[01b v1.8.1 §6.15] cloud migration 0020_cashier_mark_served.sql', () => {
  it("[01b v1.8.1 Q-34] 0020: an existing tenant's active cashier role gets mark-served allowed at branch; directory_version +1 once", async () => {
    expect((await markServed()).filter((r) => (r as { tenant_id: string }).tenant_id === 'tA')).toEqual([
      { tenant_id: 'tA', role_id: 'rA-cash', grant_type: 'allowed', approver_role_id: null, scope: 'branch' },
      { tenant_id: 'tA', role_id: 'rA-ot', grant_type: 'allowed', approver_role_id: null, scope: 'branch' },
    ]);
    // +1 by 0020; ⚠️ 01b v1.12 §5.1c: + 1 by 0022 (the same run adds every tenant's Pass role); ⚠️ 01b v1.13 (Q7): + 1 by
    // 0024 (its own test: cashier-boost-order-migration.int.test.ts); ⚠️ 01b v1.15 (R4-1): + 1 by 0025 (0022's 5-minute
    // Pass role moves to 30 min; its own test: pass-role-idle-migration.int.test.ts).
    // ⚠️ 08d D§5.1: + 1 by 0029 (the inventory keys on the active Manager; its own test: receiving-migration.int.test.ts).
    // ⚠️ 13 v1.0 B-1: + 1 by 0033 (customer / delivery keys; its own test: customer-delivery-grants-migration.int.test.ts).
    // ⚠️ 12 v1.3 B-1: + 1 by 0034 (the Rider role and the cashier's delivery keys; its own test: rider-role-migration.int.test.ts).
    // ⚠️ 12 v1.5 DR-5 (01b v1.21): + 1 by 0035 on each tenant with an active Owner or Manager (pause-delivery-area; its own test:
    // delivery-settings migration test)
    // ⚠️ 14 v0.3 R-1 (01b v1.23): + 1 by 0040 on each tenant with an active Owner or Manager (manage-suppliers; its own test:
    // suppliers-migration.int.test.ts)
    // 15 v0.3 R-1: + 1 more by 0041 (order-stock on the same roles; ordering-migration.int.test.ts)
    // ⚠️ 05 v1.0.114 BD-3: + 1 by 0048 on tA (buyer-skip-migration.int.test.ts)
    expect((await versions()).tA).toBe(before.tA! + 11);
    // 0020 adds only mark-served; boost-order is 0024's, on the active default cashiers only
    expect((await q(`SELECT role_id FROM role_permissions WHERE permission = 'boost-order' ORDER BY role_id`)).rows).toEqual([{ role_id: 'rA-cash' }, { role_id: 'rB-cash' }]);
    // ⚠️ 01b v1.12 §5.1c: 0022's hand-over-unpaid row on the manager is left out.
    // ⚠️ 08d D§5.1: 0029's five inventory keys on the manager are left out too.
    expect((await q(`SELECT count(*)::int AS n FROM role_permissions WHERE role_id = 'rA-man' AND permission <> 'hand-over-unpaid'
      AND permission NOT IN ('receive-stock', 'record-waste', 'count-inventory', 'close-daily-sheet', 'reverse-inventory-entry',
        'edit-customer', 'blacklist-customer', 'dispatch-delivery', 'settle-rider-cash', 'pause-delivery-area',
        'close-bill-system-only', 'fiscalize-invoice-later', 'manage-suppliers', 'order-stock')`)).rows[0]).toEqual({ n: 0 }); // ⚠️ 13 v1.0 B-1: 0033's four; ⚠️ 12 v1.5 DR-5: 0035's pause-delivery-area; ⚠️ 05 v1.0.101 FB-5, FB-10: 0035's two (same block, no extra bump)
    // a migration is not an owner write
    expect((await q(`SELECT count(*)::int AS n FROM config_audit`)).rows[0]).toEqual({ n: 0 });
  });

  it('[01b v1.8.1 Q-34] an existing mark-served grant (any grant_type / scope) is kept; an archived cashier role is skipped; a second run changes nothing and bumps nothing', async () => {
    const rows = await markServed();
    expect(rows.filter((r) => (r as { tenant_id: string }).tenant_id !== 'tA')).toEqual([
      { tenant_id: 'tB', role_id: 'rB-cash', grant_type: 'requires_approval', approver_role_id: 'rB-man', scope: 'own_tables' },
    ]);
    const after = await versions();
    // ⚠️ 01b v1.12 §5.1c: + 1 by 0022 (its Pass role), ⚠️ 01b v1.13 Q7: + 1 by 0024 (tB's cashier); 0020 bumps neither.
    // ⚠️ 01b v1.15 (R4-1): + 1 by 0025 (the new Pass role's 30 min)
    // ⚠️ 08d D§5.1: + 1 by 0029 (the inventory keys on tB's active Manager)
    // ⚠️ 13 v1.0 B-1: + 1 by 0033 (customer / delivery keys on tB's Manager and Cashier)
    // ⚠️ 12 v1.3 B-1: + 1 each by 0034 (every tenant's Rider role)
    // ⚠️ 12 v1.5 DR-5: + 1 by 0035 (pause-delivery-area on tB's active Manager)
    // ⚠️ 14 v0.3 R-1: + 1 by 0040 (manage-suppliers on tB's active Manager)
    // 15 v0.3 R-1: + 1 more by 0041 (order-stock on the same roles; ordering-migration.int.test.ts)
    expect(after.tB).toBe(before.tB! + 9);
    expect(after.tC).toBe(before.tC! + 3); // archived default cashier and the key-less "Cashier" both skipped by 0020

    const grantsBefore = await allGrants();
    await q(readFileSync(backfill, 'utf8'));
    expect(await allGrants()).toEqual(grantsBefore);
    expect(await versions()).toEqual(after);
  });
});
