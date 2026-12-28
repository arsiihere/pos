// 08 v1.4 Part D §10.2 test 19 (the cloud half), S15, §4.5 B-1; 08d plan c3. The five 08d keys through the real roles
// API (01b §6.6): all five allowed-only (`requires_approval` → 422 `grants.N.grant_type`, nothing written), scope
// `branch` only; the defaults (B-1): Owner + Manager hold all five, `allowed`, in DEFAULT_ROLES and in a seeded tenant;
// no other default role holds any; DEFAULT_ROLES pairs every recording key with `reverse-inventory-entry` (the default
// behind n-1 "Undo own entries"; the reversal itself is h5). The 0029 grant (cl1, B-1, §5.1) to a tenant seeded before
// 0029: a scratch database at 0028, then the real folder. The hub half (static checks, the key map, listed-only, the
// 08d-2 commands and queries) is apps/hub/test/inventory/permissions.int.test.ts.
import { fileURLToPath } from 'node:url';
import { INVENTORY_PERMISSIONS, type DefaultKey } from '@pos/domain';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedTenant } from '../../src/cli/seed-tenant';
import { SystemContext } from '../../src/cli/system-context';
import { migrate } from '../../src/db/migrate';
import { assertTenantContext } from '../../src/db/tenant-scoped-repository';
import { fixedClock } from '../../src/lib/clock';
import { testIdGen } from '../../src/lib/ids';
import { syncConfig } from '../../src/modules/config-sync/service';
import { DEFAULT_ROLES } from '../../src/modules/staff-roles/default-roles';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

const T = 1_761_000_000_000;
const FIVE = ['receive-stock', 'record-waste', 'count-inventory', 'close-daily-sheet', 'reverse-inventory-entry'] as const;
const RECORDING = ['receive-stock', 'record-waste', 'count-inventory'] as const;

describe('[08d #19] the five 08d keys in the roles API and the defaults (S15, B-1)', () => {
  let cloud: TestCloud;
  let f: RestaurantFixture;

  beforeAll(async () => {
    cloud = await createTestCloud();
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    f = await restaurantFixture(cloud);
  });

  const roleId = async (key: DefaultKey) =>
    (await cloud.pool.query<{ role_id: string }>(`SELECT role_id FROM roles WHERE tenant_id = $1 AND default_key = $2`, [f.tenantId, key])).rows[0]!
      .role_id;
  const create = (payload: object) => cloud.app.inject({ method: 'POST', url: '/v1/admin/roles', ...owner(f), payload });
  const patch = (id: string, payload: object) =>
    cloud.app.inject({ method: 'PATCH', url: `/v1/admin/roles/${id}`, headers: { authorization: `Bearer ${f.token}` }, payload });
  const state = async () =>
    (
      await cloud.pool.query(
        `SELECT (SELECT count(*) FROM roles WHERE tenant_id = $1)::int AS roles,
                (SELECT count(*) FROM role_permissions WHERE tenant_id = $1)::int AS grants,
                (SELECT count(*) FROM role_permission_approvers WHERE tenant_id = $1)::int AS approvers,
                (SELECT directory_version FROM tenants WHERE tenant_id = $1)::text AS directory_version`,
        [f.tenantId],
      )
    ).rows[0];
  const expect422 = (response: { statusCode: number; body: string; json: () => { error: unknown } }, field: string, what: string) => {
    expect(response.statusCode, `${what}: ${response.body}`).toBe(422);
    expect(response.json().error, what).toMatchObject({ code: 'CONFIG_REFERENCE_INVALID', details: { field } });
  };

  it('[08d #19] the five are the inventory keys (05a D-1 list), in the B-1 order', () => {
    // 15 v0.3 R-1 (O-36): and order-stock, given by the same screen; its grants: test/db/ordering-migration.int.test.ts
    expect([...INVENTORY_PERMISSIONS]).toEqual([...FIVE, 'order-stock']);
  });

  it('[08d #19] POST /roles: requires_approval for each of the five → 422 grants.N.grant_type (with approvers and with none); scope my_floors → 422 scope_not_allowed; nothing written', async () => {
    const manager = await roleId('manager');
    const before = await state();
    for (const permission of FIVE) {
      for (const approver_role_ids of [[manager], []]) {
        const response = await create({
          name: 'Store keeper',
          idle_minutes: 15,
          grants: [
            { permission: 'reprint-ticket', grant_type: 'allowed', approver_role_ids: [] },
            { permission, grant_type: 'requires_approval', approver_role_ids },
          ],
        });
        expect422(response, 'grants.1.grant_type', permission);
      }
      const scoped = await create({
        name: 'Store keeper',
        idle_minutes: 15,
        grants: [{ permission, grant_type: 'allowed', approver_role_ids: [], scope: 'my_floors' }],
      });
      expect422(scoped, 'grants.0.scope', `${permission} scope`);
      expect(scoped.json().error).toMatchObject({ details: { reason: 'scope_not_allowed' } });
    }
    expect(await state()).toEqual(before);
  });

  it('[08d #19] PATCH /roles/:id: requires_approval for each of the five → 422, nothing written; the Store keeper\'s four keys allowed at branch → 200 (no close-daily-sheet)', async () => {
    const manager = await roleId('manager');
    const created = await create({ name: 'Store keeper', idle_minutes: 15, grants: [] });
    expect(created.statusCode, created.body).toBe(200);
    const role = created.json().data.role as { role_id: string; version: string };
    const before = await state();
    for (const permission of FIVE) {
      const response = await patch(role.role_id, {
        expected_version: role.version,
        grants: [{ permission, grant_type: 'requires_approval', approver_role_ids: [manager] }],
      });
      expect422(response, 'grants.0.grant_type', permission);
    }
    expect(await state()).toEqual(before);

    const keeper = FIVE.filter((p) => p !== 'close-daily-sheet');
    const allowed = await patch(role.role_id, {
      expected_version: role.version,
      grants: keeper.map((permission) => ({ permission, grant_type: 'allowed', approver_role_ids: [] })),
    });
    expect(allowed.statusCode, allowed.body).toBe(200);
    const grants = allowed.json().data.role.grants as Array<{ permission: string }>;
    expect([...grants].sort((a, b) => a.permission.localeCompare(b.permission))).toEqual(
      [...keeper].sort().map((permission) => ({ permission, grant_type: 'allowed', approver_role_ids: [], scope: 'branch' })),
    );
  });

  it('[08d #19] defaults (B-1): Owner + Manager hold all five, allowed, in DEFAULT_ROLES and in a seeded tenant; no other default role holds any', async () => {
    for (const key of FIVE) {
      const holders = DEFAULT_ROLES.filter((r) => r.grants.some((g) => g.permission === key)).map((r) => r.default_key);
      expect(holders, key).toEqual(['owner', 'manager']);
      for (const r of DEFAULT_ROLES.filter((x) => holders.includes(x.default_key))) {
        expect(r.grants.find((g) => g.permission === key), `${r.default_key} ${key}`).toMatchObject({ grant_type: 'allowed' });
      }
    }
    const seeded = await cloud.pool.query<{ default_key: string; permission: string; grant_type: string; scope: string }>(
      `SELECT r.default_key, p.permission, p.grant_type, p.scope
         FROM role_permissions p JOIN roles r ON r.tenant_id = p.tenant_id AND r.role_id = p.role_id
        WHERE p.tenant_id = $1 AND p.permission = ANY($2::text[])
        ORDER BY r.default_key, p.permission`,
      [f.tenantId, [...FIVE]],
    );
    const expected = (['manager', 'owner'] as const).flatMap((default_key) =>
      [...FIVE].sort().map((permission) => ({ default_key, permission, grant_type: 'allowed', scope: 'branch' })),
    );
    expect(seeded.rows).toEqual(expected);
  });

  it('[08d #19] DEFAULT_ROLES (n-1 default): every default role holding a recording key also holds reverse-inventory-entry', () => {
    const recorders = DEFAULT_ROLES.filter((r) => r.grants.some((g) => (RECORDING as readonly string[]).includes(g.permission)));
    expect(recorders.map((r) => r.default_key)).toEqual(['owner', 'manager']);
    for (const r of recorders) expect(r.grants.map((g) => g.permission), r.default_key).toContain('reverse-inventory-entry');
  });
});

describe('[08d #19] the 0029 grant (cl1, B-1, §5.1): a tenant seeded before 0029 — Owner and Manager (by default_key) gain the five keys, no other role does', () => {
  const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
  let pool: pg.Pool;
  let tenantId = '';
  let before: { grants: string[]; directory_version: number };
  const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);

  /** Every role of the tenant (active, with or without default_key) and the 08d keys it holds, as `<default_key or name>:<permission>:<grant_type>:<scope>`. */
  const fiveGrants = async (): Promise<string[]> =>
    (
      await q(
        `SELECT concat_ws(':', coalesce(r.default_key, r.name), rp.permission, rp.grant_type, rp.scope) AS line
           FROM role_permissions rp JOIN roles r ON r.tenant_id = rp.tenant_id AND r.role_id = rp.role_id
          WHERE rp.tenant_id = $1 AND rp.permission = ANY($2)`,
        [tenantId, [...FIVE]],
      )
    ).rows
      .map((r) => r.line as string)
      .sort();
  const directoryVersion = async (): Promise<number> => Number((await q(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [tenantId])).rows[0].directory_version);

  beforeAll(async () => {
    ({ pool } = await scratchDatabaseAt(28));
    // ⚠️ 12 v1.3 B-1 (0034): seed-tenant writes the Rider role; widen the default_key CHECK as 0034 does, so the seed
    // runs on this 0028 database (the Rider role holds none of the keys tested here)
    await pool.query(`ALTER TABLE roles DROP CONSTRAINT roles_default_key_check; ALTER TABLE roles ADD CONSTRAINT roles_default_key_check CHECK (default_key IN ('owner','manager','cashier','order_taker','waiter','cook','pass','rider'))`);
    const ctx = new SystemContext(pool);
    const seeded = await seedTenant(
      ctx,
      { name: 'Pilot', currency: 'PKR', ownerEmail: 'o@example.test', ownerName: 'Ada', password: 'password-1', pin: '1234' },
      { clock: fixedClock(T), ids: testIdGen() },
    );
    tenantId = seeded.tenant_id;
    // Before 0029 no role held the 08d keys (this release's seed grants them: remove them again), and a custom role
    // that already records stock in another way.
    await q(`DELETE FROM role_permissions WHERE permission = ANY($1)`, [[...FIVE]]);
    await q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms) VALUES ($1, 'r_keeper', 'Store keeper', 900000)`, [tenantId]);
    await q(`INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, scope) VALUES ($1, 'r_keeper', 'manage-stock', 'allowed', 'branch')`, [tenantId]);
    await q(`INSERT INTO branches (tenant_id, branch_id, name, status, created_at) VALUES ($1, 'b_1', 'b_1', 'pending_hub', $2)`, [tenantId, T]);
    await q(`INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at) VALUES ($1, 'b_1', $2, $2)`, [tenantId, T]);
    // the Owner works at b_1 and holds every role, so the branch directory carries each role (loadDirectory: the roles of
    // the branch's staff)
    await q(`INSERT INTO staff_branches (tenant_id, branch_id, staff_id) VALUES ($1, 'b_1', $2)`, [tenantId, seeded.staff_id]);
    await q(`INSERT INTO staff_roles (tenant_id, staff_id, role_id) SELECT tenant_id, $2, role_id FROM roles WHERE tenant_id = $1 ON CONFLICT DO NOTHING`, [tenantId, seeded.staff_id]);
    before = { grants: await fiveGrants(), directory_version: await directoryVersion() };
    await migrate(pool, migrationsDir, fixedClock(T));
  }, 60_000);

  afterAll(async () => {
    await dropScratchDatabases();
  }, 40_000);

  it('[08d #19] before 0029 no role holds any of the five; after it Owner and Manager hold all five (allowed, branch) and no other role holds any', async () => {
    expect(before.grants).toEqual([]);
    const others = (await q(`SELECT coalesce(default_key, name) AS k FROM roles WHERE tenant_id = $1 AND coalesce(default_key, '') NOT IN ('owner', 'manager') ORDER BY 1`, [tenantId])).rows.map(
      (r) => r.k as string,
    );
    expect(others).toEqual(expect.arrayContaining(['Store keeper', 'cashier', 'order_taker', 'waiter', 'cook']));
    expect(await fiveGrants()).toEqual((['manager', 'owner'] as const).flatMap((k) => [...FIVE].sort().map((p) => `${k}:${p}:allowed:branch`)));
    expect(await directoryVersion()).toBe(before.directory_version + 1);
  });

  it('[08d #19] the directory a hub on the pre-0029 directory version receives: the Owner and Manager roles carry the five keys, the other roles none', async () => {
    const result = await syncConfig(pool, fixedClock(T), assertTenantContext(Object.freeze({ tenantId, branchIds: Object.freeze(['b_1']) })), {
      config_version: 0,
      directory_version: before.directory_version,
    });
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    const keyOf = new Map(
      (await q(`SELECT role_id, coalesce(default_key, name) AS k FROM roles WHERE tenant_id = $1`, [tenantId])).rows.map((r) => [r.role_id as string, r.k as string]),
    );
    const held = Object.fromEntries(
      result.data.directory!.roles.map((r) => [
        keyOf.get(r.role_id) ?? r.role_id,
        r.permissions
          .filter((p) => (FIVE as readonly string[]).includes(p.permission))
          .map((p) => `${p.permission}:${p.grant_type}`)
          .sort(),
      ]),
    );
    const all = [...FIVE].sort().map((p) => `${p}:allowed`);
    expect(held['owner']).toEqual(all);
    expect(held['manager']).toEqual(all);
    for (const [k, keys] of Object.entries(held)) if (k !== 'owner' && k !== 'manager') expect(keys, k).toEqual([]);
    expect(Object.keys(held).sort()).toEqual(
      (await q(`SELECT coalesce(default_key, name) AS k FROM roles WHERE tenant_id = $1 AND archived_at IS NULL`, [tenantId])).rows.map((r) => r.k as string).sort(),
    );
  });
});
