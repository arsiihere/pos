// 08 v1.4 Part D §10.2 test 19 (the cloud half), S15, §4.5 B-1; 08d plan c3. The five 08d keys through the real roles
// API (01b §6.6): all five allowed-only (`requires_approval` → 422 `grants.N.grant_type`, nothing written), scope
// `branch` only; the defaults (B-1): Owner + Manager hold all five, `allowed`, in DEFAULT_ROLES and in a seeded tenant;
// no other default role holds any; DEFAULT_ROLES pairs every recording key with `reverse-inventory-entry` (the default
// behind n-1 "Undo own entries"; the reversal itself is h5, the 0029 grant to an existing tenant cl1). The hub half (static checks, the key map, listed-only) is apps/hub/test/inventory/
// permissions.int.test.ts.
import { INVENTORY_PERMISSIONS, type DefaultKey } from '@pos/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROLES } from '../../src/modules/staff-roles/default-roles';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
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
    expect([...INVENTORY_PERMISSIONS]).toEqual([...FIVE]);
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
