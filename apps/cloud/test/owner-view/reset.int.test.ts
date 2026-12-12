import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { listTenantScopes } from '../../src/plugins/tenant-scope';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { ROUTE_CASES } from '../helpers/route-cases';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { body, ownerDoc, push, pushDoc, reset } from './helpers';

// 07 v0.9.2 §6.2 (C-13, C-14), T18 (C-12), T18b (cloud part): POST /v1/sync/owner-days/reset — the default plugin scope,
// branch key in onRequest, no body and no content type, 1 statement; the first reset returns 1.

let cloud: TestCloud;
let f: RestaurantFixture;
let counter: ReturnType<typeof pgCounter>;
beforeAll(async () => {
  cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
  counter = pgCounter(cloud.pool);
  f = await restaurantFixture(cloud);
});
afterAll(async () => {
  await cloud.close();
});
beforeEach(async () => {
  await cloud.pool.query('DELETE FROM owner_days');
  await cloud.pool.query('DELETE FROM branch_owner_sync');
});

describe('[07 §6.2] POST /v1/sync/owner-days/reset', () => {
  it('the first reset returns 1, the next 2; 1 statement each; no body and no content type', async () => {
    const first = await reset(cloud, f.branchKey);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ data: { generation: 1 } });
    expect(counter.count).toBe(1);
    const second = await reset(cloud, f.branchKey);
    expect(second.json()).toEqual({ data: { generation: 2 } });
    expect(counter.count).toBe(1);
  });

  it('a bad key → 401 BRANCH_API_KEY_INVALID, nothing written', async () => {
    const response = await reset(cloud, 'not-a-key');
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('BRANCH_API_KEY_INVALID');
    expect((await cloud.pool.query(`SELECT count(*)::int AS n FROM branch_owner_sync`)).rows[0]).toEqual({ n: 0 });
  });

  it('[T18b 3] a hub still on the old generation after another hub reset → reset_required', async () => {
    expect((await reset(cloud, f.branchKey)).json().data.generation).toBe(1);
    await push(cloud, f.branchKey, body(1, [pushDoc(ownerDoc(f.branches[0], 'DAY_1'))]));
    expect((await reset(cloud, f.branchKey)).json().data.generation).toBe(2); // the second (replacement) hub resets
    const old = await push(cloud, f.branchKey, body(1, [pushDoc(ownerDoc(f.branches[0], 'DAY_2'))]));
    expect(old.json()).toEqual({ data: { status: 'reset_required', results: [] } });
    const fresh = await push(cloud, f.branchKey, body(2, [pushDoc(ownerDoc(f.branches[0], 'DAY_2'))]));
    expect(fresh.json().data.results).toEqual([{ business_day_id: 'DAY_2', result: 'stored' }]);
  });

  it('[T18 C-12] a cloud restored behind the hub: the push raises the generation, and the next reset is unique', async () => {
    await push(cloud, f.branchKey, body(5, [])); // the hub is on 5; the restored cloud had no row (or a lower one)
    expect((await reset(cloud, f.branchKey)).json().data.generation).toBe(6);
  });

  it('is a branch-key route in the default scope, in ROUTE_CASES', async () => {
    const scopes = new Map(listTenantScopes(cloud.app).map((r) => [`${r.method} ${r.url}`, r.tenantScope]));
    expect(scopes.get('POST /v1/sync/owner-days/reset')).toBe('branch-key');
    expect(Object.keys(ROUTE_CASES)).toContain('POST /v1/sync/owner-days/reset');
  });
});
