import type { DefaultKey } from '@pos/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

const T = 1_761_000_000_000;

// Q07-2 (QA round 1, owner ruling 2026-12-13; foundation §3.3 "the JWT's allowed branches"): the owner app's People page.
// An owner whose token allows some of the tenant's branches ("owner-a") sees only the staff of those branches, and of
// each person only the assignments in them; Reset PIN is refused (404, nothing written) for staff outside them. The
// version stays the full record's, so a PATCH from either owner checks the same version.
describe('[Q07-2] staff reads and Reset PIN follow the token\'s allowed branches', () => {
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

  type Wire = { staff_id: string; display_name: string; branch_ids: string[]; reports_to: Array<{ branch_id: string }>; floors: Array<{ branch_id: string }>; assignments: Array<{ branch_id: string }>; version: string };
  const roleId = async (key: DefaultKey) =>
    (await cloud.pool.query<{ role_id: string }>(`SELECT role_id FROM roles WHERE tenant_id = $1 AND default_key = $2`, [f.tenantId, key])).rows[0]!.role_id;
  const create = async (display_name: string, branch_ids: string[]): Promise<Wire> => {
    const response = await cloud.app.inject({ method: 'POST', url: '/v1/admin/staff', ...owner(f), payload: { display_name, role_ids: [await roleId('waiter')], branch_ids } });
    expect(response.statusCode, response.body).toBe(200);
    return response.json().data.staff as Wire;
  };
  const list = async (token: string, query = ''): Promise<{ status: number; staff: Wire[]; body: string }> => {
    const response = await cloud.app.inject({ method: 'GET', url: `/v1/admin/staff${query}`, headers: { authorization: `Bearer ${token}` } });
    return { status: response.statusCode, staff: response.statusCode === 200 ? (response.json().data.staff as Wire[]) : [], body: response.body };
  };
  const setPin = (staffId: string, token: string) =>
    cloud.app.inject({ method: 'PUT', url: `/v1/admin/staff/${staffId}/pin`, headers: { authorization: `Bearer ${token}` }, payload: { pin: '4321' } });
  const pinSetAt = async (staffId: string) =>
    (await cloud.pool.query<{ pin_set_at: string | null }>(`SELECT pin_set_at FROM staff WHERE tenant_id = $1 AND staff_id = $2`, [f.tenantId, staffId])).rows[0]!.pin_set_at;

  it('GET /staff: owner-a sees only the staff of its branches, each with only those branches\' assignments; the full owner sees everyone', async () => {
    const [b0, b1] = [f.branches[0]!, f.branches[1]!];
    const a = await create('Ali (b0)', [b0]);
    const b = await create('Bilal (b1)', [b1]);
    const c = await create('Chand (both)', [b0, b1]);
    const ownerA = f.tokenFor([b0]);

    const scoped = await list(ownerA);
    expect(scoped.status, scoped.body).toBe(200);
    const mine = scoped.staff.filter((s) => [a.staff_id, b.staff_id, c.staff_id].includes(s.staff_id));
    expect(mine.map((s) => s.staff_id).sort()).toEqual([a.staff_id, c.staff_id].sort());
    for (const s of scoped.staff) {
      expect(s.branch_ids.every((id) => id === b0), s.display_name).toBe(true);
      for (const row of [...s.reports_to, ...s.floors, ...s.assignments]) expect(row.branch_id, s.display_name).toBe(b0);
    }
    const scopedC = mine.find((s) => s.staff_id === c.staff_id)!;
    expect(scopedC.branch_ids).toEqual([b0]);

    const full = await list(f.token);
    const fullC = full.staff.find((s) => s.staff_id === c.staff_id)!;
    expect(fullC.branch_ids.sort()).toEqual([b0, b1].sort());
    expect(full.staff.map((s) => s.staff_id)).toContain(b.staff_id);
    expect(scopedC.version).toBe(fullC.version); // the record's version, not the cut view's

    // a branch outside the token → 404, as every branch path (§3.3)
    expect((await list(ownerA, `?branch_id=${b1}`)).status).toBe(404);
  });

  it('PUT /staff/:id/pin: owner-a cannot reset the PIN of staff outside its branches (404, nothing written); inside → 200', async () => {
    const [b0, b1] = [f.branches[0]!, f.branches[1]!];
    const a = await create('Ali (b0)', [b0]);
    const b = await create('Bilal (b1)', [b1]);
    const c = await create('Chand (both)', [b0, b1]);
    const ownerA = f.tokenFor([b0]);

    const outside = await setPin(b.staff_id, ownerA);
    expect(outside.statusCode, outside.body).toBe(404);
    expect(outside.json().error).toMatchObject({ code: 'STAFF_NOT_FOUND', details: { staff_id: b.staff_id } });
    expect(await pinSetAt(b.staff_id)).toBeNull();

    for (const s of [a, c]) expect((await setPin(s.staff_id, ownerA)).statusCode, s.display_name).toBe(200);
    expect((await setPin(b.staff_id, f.token)).statusCode).toBe(200); // the full owner still can
  });

  it('[Q07-2 owner 2026-12-13] a person in no branch: hidden from owner-a (list and PIN, 404); only the full-tenant owner sees them', async () => {
    const [b0] = [f.branches[0]!];
    const n = await create('Nadia (no branch)', [b0]);
    await cloud.pool.query(`DELETE FROM staff_branches WHERE tenant_id = $1 AND staff_id = $2`, [f.tenantId, n.staff_id]);
    const ownerA = f.tokenFor([b0]);

    const scoped = await list(ownerA);
    expect(scoped.status, scoped.body).toBe(200);
    expect(scoped.staff.map((s) => s.staff_id)).not.toContain(n.staff_id);
    expect(scoped.staff.every((s) => s.branch_ids.length > 0)).toBe(true);
    const full = await list(f.token);
    expect(full.staff.find((s) => s.staff_id === n.staff_id)?.branch_ids).toEqual([]);

    const outside = await setPin(n.staff_id, ownerA);
    expect(outside.statusCode, outside.body).toBe(404);
    expect(outside.json().error).toMatchObject({ code: 'STAFF_NOT_FOUND', details: { staff_id: n.staff_id } });
    expect(await pinSetAt(n.staff_id)).toBeNull();
    expect((await setPin(n.staff_id, f.token)).statusCode).toBe(200);
  });
});
