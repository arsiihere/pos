import type { MealPersonWire } from '@pos/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 08 v1.4 Part C §6.8, C11a (test 37): the owner's Meal people list. GET (1 statement), POST and PATCH by the 08a write
// pattern (withIdempotency → assertTenantWide → row → config_audit 'meal_person' → bump every branch), statements
// pinned with the meter (targeted check m-2). The phone is returned only here, never logged (§6.8 Privacy, §7).
// The snapshot half of test 37 (`meal_people` key without phone, archive → active false) is w1's.
describe('08c Meal people endpoints (C§6.8, C11a)', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;

  beforeAll(async () => {
    cloud = await createTestCloud({ captureLogs: true, testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });

  const list = (f: RestaurantFixture, headers = owner(f).headers) => cloud.app.inject({ method: 'GET', url: '/v1/admin/meal-people', headers });
  const post = (f: RestaurantFixture, payload: object, headers = owner(f).headers) =>
    cloud.app.inject({ method: 'POST', url: '/v1/admin/meal-people', headers, payload });
  const patch = (f: RestaurantFixture, id: string, payload: object, headers = owner(f).headers) =>
    cloud.app.inject({ method: 'PATCH', url: `/v1/admin/meal-people/${id}`, headers, payload });
  const created = async (f: RestaurantFixture, payload: object) => {
    const response = await post(f, payload);
    expect(response.statusCode, response.body).toBe(201);
    return response.json().data.meal_person as MealPersonWire;
  };
  const versions = async (f: RestaurantFixture) =>
    (await cloud.pool.query(`SELECT branch_id, config_version FROM branches WHERE tenant_id = $1 ORDER BY branch_id`, [f.tenantId])).rows.map(
      (row: { branch_id: string; config_version: string }) => [row.branch_id, Number(row.config_version)],
    );
  const plusOne = (rows: Array<(string | number)[]>) => rows.map(([id, v]) => [id, Number(v) + 1]);
  const audits = async (f: RestaurantFixture) =>
    (
      await cloud.pool.query(
        `SELECT entity, entity_id, action, branch_id, actor_owner_user_id, before, after FROM config_audit
          WHERE tenant_id = $1 AND entity = 'meal_person' ORDER BY audit_id`,
        [f.tenantId],
      )
    ).rows;
  const rowCount = async () => (await cloud.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM meal_people`)).rows[0]!.n;
  const narrow = async (f: RestaurantFixture) =>
    cloud.pool.query(`UPDATE owner_users SET allowed_branch_ids = $3 WHERE tenant_id = $1 AND user_id = $2`, [f.tenantId, f.userId, [f.branches[0]]]);

  it('[08c #37] owner adds "Abbu" +923001234567 → 201; row, audit meal_person / create, every branch +1; statements pinned; replay → stored 201', async () => {
    const f = await restaurantFixture(cloud);
    const before = await versions(f);
    const headers = owner(f).headers;

    counter.reset();
    const response = await post(f, { name: '  Abbu ', phone: '+92 300-1234567' }, headers);
    expect(response.statusCode, response.body).toBe(201);
    // key insert, coversEveryBranch, row insert, audit, branches FOR UPDATE, branches update, key response, prune
    expect(counter.count).toBe(8);
    const person = response.json().data.meal_person as MealPersonWire;
    expect(person).toEqual({ meal_person_id: person.meal_person_id, name: 'Abbu', phone: '+923001234567', archived: false });

    const rows = await cloud.pool.query(`SELECT * FROM meal_people WHERE tenant_id = $1`, [f.tenantId]);
    expect(rows.rows).toEqual([
      {
        tenant_id: f.tenantId,
        meal_person_id: person.meal_person_id,
        name: 'Abbu',
        phone: '+923001234567',
        archived_at: null,
        created_by: f.userId,
        created_at: String(cloud.clock.branchNow()),
        updated_at: String(cloud.clock.branchNow()),
      },
    ]);
    expect(await audits(f)).toEqual([
      {
        entity: 'meal_person',
        entity_id: person.meal_person_id,
        action: 'create',
        branch_id: null,
        actor_owner_user_id: f.userId,
        before: null,
        after: { meal_person_id: person.meal_person_id, name: 'Abbu', phone: '+923001234567', archived: false },
      },
    ]);
    expect(await versions(f)).toEqual(plusOne(before));

    // retry with the same key: the stored 201, nothing new written
    const replay = await post(f, { name: '  Abbu ', phone: '+92 300-1234567' }, headers);
    expect(replay.statusCode).toBe(201);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.json().data.meal_person).toEqual(person);
    expect(await rowCount()).toBe(1);
    expect(await versions(f)).toEqual(plusOne(before));
  });

  it('[08c #37] GET lists active first, then by name (case-insensitive), with phone; 1 statement; tenant B sees none of A', async () => {
    const f = await restaurantFixture(cloud);
    const zara = await created(f, { name: 'Zara', phone: '03001111111' });
    const abbu = await created(f, { name: 'Abbu', phone: '+923001234567' });
    const bilal = await created(f, { name: 'Bilal', phone: '03002222222' });
    const lower = await created(f, { name: 'abbu', phone: '03003333333' }); // case-insensitive: before Bilal
    expect((await patch(f, abbu.meal_person_id, { archived: true })).statusCode).toBe(200);

    counter.reset();
    const response = await list(f);
    expect(counter.count).toBe(1);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({
      data: {
        meal_people: [
          { ...lower },
          { ...bilal },
          { ...zara },
          { ...abbu, archived: true },
        ],
      },
    });

    const other = await list(f, { authorization: `Bearer ${f.other.token}` });
    expect(other.statusCode).toBe(200);
    expect(other.json()).toEqual({ data: { meal_people: [] } });
  });

  it('[08c #37] PATCH archive → archived true (audit archive), restore (audit restore), rename / phone (audit update); every branch +1; statements pinned', async () => {
    const f = await restaurantFixture(cloud);
    const abbu = await created(f, { name: 'Abbu', phone: '+923001234567' });
    const before = await versions(f);

    counter.reset();
    const archived = await patch(f, abbu.meal_person_id, { archived: true });
    expect(archived.statusCode, archived.body).toBe(200);
    // key insert, coversEveryBranch, row FOR UPDATE, update, audit, branches FOR UPDATE, branches update, key response, prune
    expect(counter.count).toBe(9);
    expect(archived.json()).toEqual({ data: { meal_person: { ...abbu, archived: true } } });
    expect(await versions(f)).toEqual(plusOne(before));
    const stored = await cloud.pool.query(`SELECT archived_at FROM meal_people WHERE tenant_id = $1`, [f.tenantId]);
    expect(stored.rows[0].archived_at).toBe(String(cloud.clock.branchNow()));

    const restored = await patch(f, abbu.meal_person_id, { archived: false });
    expect(restored.json().data.meal_person).toEqual({ ...abbu, archived: false });
    cloud.clock.set(cloud.clock.branchNow() + 1000);
    const renamed = await patch(f, abbu.meal_person_id, { name: ' Abbu ji ', phone: '0300 123-4567' });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(renamed.json().data.meal_person).toEqual({ meal_person_id: abbu.meal_person_id, name: 'Abbu ji', phone: '03001234567', archived: false });
    const row = await cloud.pool.query(`SELECT created_at, updated_at FROM meal_people WHERE tenant_id = $1`, [f.tenantId]);
    expect(Number(row.rows[0].updated_at)).toBe(Number(row.rows[0].created_at) + 1000);

    expect((await audits(f)).map((a: { action: string; before: unknown; after: unknown }) => [a.action, a.before, a.after])).toEqual([
      ['create', null, { ...abbu }],
      ['archive', { ...abbu }, { ...abbu, archived: true }],
      ['restore', { ...abbu, archived: true }, { ...abbu }],
      ['update', { ...abbu }, { ...abbu, name: 'Abbu ji', phone: '03001234567' }],
    ]);
    expect(await versions(f)).toEqual(plusOne(plusOne(plusOne(before))));

    // replay of a PATCH: the stored 200
    const headers = owner(f).headers;
    const first = await patch(f, abbu.meal_person_id, { archived: true }, headers);
    const again = await patch(f, abbu.meal_person_id, { archived: true }, headers);
    expect(again.statusCode).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.json()).toEqual(first.json());
    expect(await audits(f)).toHaveLength(5);
  });

  it('[08c #37] bad phone → 400 path phone; bad name → 400 path name; empty PATCH → 400; nothing written', async () => {
    const f = await restaurantFixture(cloud);
    const expect400 = (response: Awaited<ReturnType<typeof post>>, path: string) => {
      expect(response.statusCode, response.body).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_FAILED');
      expect(response.json().error.details.issues.map((i: { path: string }) => i.path)).toContain(path);
    };
    for (const phone of ['12345', '+92 300 12345678901234567', '0300/1234567', '++923001234567', '0300\t1234567', '']) {
      expect400(await post(f, { name: 'Abbu', phone }), 'phone');
    }
    for (const name of ['', '   ', 'x'.repeat(61)]) expect400(await post(f, { name, phone: '03001234567' }), 'name');
    expect(await rowCount()).toBe(0);

    const abbu = await created(f, { name: 'Abbu', phone: '03001234567' });
    expect400(await patch(f, abbu.meal_person_id, { phone: '12-34' }), 'phone');
    expect400(await patch(f, abbu.meal_person_id, { name: ' ' }), 'name');
    const empty = await patch(f, abbu.meal_person_id, {});
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error.code).toBe('VALIDATION_FAILED');
    expect(await audits(f)).toHaveLength(1);
  });

  it('[08c #37] unknown or foreign id → 404 MEAL_PERSON_NOT_FOUND { meal_person_id }; nothing written', async () => {
    const f = await restaurantFixture(cloud);
    await cloud.pool.query(
      `INSERT INTO meal_people (tenant_id, meal_person_id, name, phone, created_by, created_at, updated_at)
       VALUES ($1, 'B-MEAL-PERSON', 'Foreign', '+923009999999', $2, 0, 0)`,
      [f.other.tenantId, f.other.userId],
    );
    const before = await versions(f);
    for (const id of ['NO-SUCH-PERSON', 'B-MEAL-PERSON']) {
      const response = await patch(f, id, { archived: true });
      expect(response.statusCode, response.body).toBe(404);
      expect(response.json().error).toMatchObject({ code: 'MEAL_PERSON_NOT_FOUND', details: { meal_person_id: id } });
      expect(response.body).not.toContain('+923009999999');
    }
    expect(await audits(f)).toEqual([]);
    expect(await versions(f)).toEqual(before);
    const foreign = await cloud.pool.query(`SELECT archived_at FROM meal_people WHERE meal_person_id = 'B-MEAL-PERSON'`);
    expect(foreign.rows[0].archived_at).toBeNull();
  });

  it('[08c #37] not the owner (a branch key) → refused; an owner missing a branch → 403 PERMISSION_DENIED tenant_wide_write, nothing written', async () => {
    const f = await restaurantFixture(cloud);
    const abbu = await created(f, { name: 'Abbu', phone: '03001234567' });

    // a hub's branch key is not an owner credential: the JWT guard refuses it before the handler
    for (const response of [
      await list(f, { authorization: `Bearer ${f.branchKey}` }),
      await post(f, { name: 'Bilal', phone: '03002222222' }, { ...owner(f).headers, authorization: `Bearer ${f.branchKey}` }),
      await patch(f, abbu.meal_person_id, { archived: true }, { ...owner(f).headers, authorization: `Bearer ${f.branchKey}` }),
    ]) {
      expect(response.statusCode, response.body).toBe(401);
      expect(response.body).not.toContain('03001234567');
    }

    // the owner's row decides (S8), not the JWT claim
    await narrow(f);
    const before = await versions(f);
    const created403 = await post(f, { name: 'Bilal', phone: '03002222222' });
    const patched403 = await patch(f, abbu.meal_person_id, { archived: true });
    for (const response of [created403, patched403]) {
      expect(response.statusCode, response.body).toBe(403);
      expect(response.json().error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'tenant_wide_write' } });
    }
    expect(await rowCount()).toBe(1);
    const row = await cloud.pool.query(`SELECT archived_at FROM meal_people WHERE tenant_id = $1`, [f.tenantId]);
    expect(row.rows[0].archived_at).toBeNull();
    expect(await audits(f)).toHaveLength(1);
    expect(await versions(f)).toEqual(before);
  });

  it('[08c C11a, §7] the phone never reaches a log line', async () => {
    const f = await restaurantFixture(cloud);
    const abbu = await created(f, { name: 'Abbu', phone: '+923001234567' });
    await patch(f, abbu.meal_person_id, { phone: '+923007654321' });
    await post(f, { name: 'Bad', phone: '+92300765' }); // validation failure path
    expect((await list(f)).statusCode).toBe(200);
    const logs = cloud.logs();
    expect(logs).toContain(abbu.meal_person_id);
    for (const phone of ['923001234567', '923007654321', '92300765']) expect(logs).not.toContain(phone);
  });
});
