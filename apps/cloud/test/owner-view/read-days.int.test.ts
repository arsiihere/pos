import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { ROUTE_CASES } from '../helpers/route-cases';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { clearOwnerView, doc, store } from './reads-helpers';

// 07 v0.9.3 §6.3, G-9, T19: GET /v1/admin/owner-view/days — the newest 62 visible sessions with Sales and bills from the
// doc and the earlier_hub label; assertBranchAllowed before any statement; 1 statement.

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
  await clearOwnerView(cloud);
});

const days = (branchId: string, token = f.token) =>
  cloud.app.inject({ method: 'GET', url: `/v1/admin/owner-view/days?branch_id=${branchId}`, headers: { authorization: `Bearer ${token}` } });

describe('[07 §6.3 G-9] GET /v1/admin/owner-view/days', () => {
  it('visible sessions newest first with z_no, closed, sales_minor, bills and earlier_hub; 1 statement', async () => {
    const A = f.branches[0];
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-08', id: 'OLD8' }), 1); // hidden by generation 2's 12-08
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-07', id: 'E7' }), 1); // earlier hub, still visible
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-08', id: 'N8', seq: 5 }), 2);
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-09', id: 'N9a', seq: 6 }), 2);
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-09', id: 'N9b', seq: 7, closed: false, hours: [5_000], bills: 3 }), 2);
    await store(cloud, f.tenantId, doc(f.branches[1], { date: '2026-12-10', id: 'OTHER' }), 1); // another branch

    const response = await days(A);
    expect(response.statusCode).toBe(200);
    expect(counter.count).toBe(1);
    expect(response.json()).toEqual({
      data: {
        branch_id: A,
        sessions: [
          { business_day_id: 'N9b', business_date: '2026-12-09', z_no: null, closed: false, sales_minor: 5_000, bills: 3, earlier_hub: false },
          { business_day_id: 'N9a', business_date: '2026-12-09', z_no: 1, closed: true, sales_minor: 30_000, bills: 2, earlier_hub: false },
          { business_day_id: 'N8', business_date: '2026-12-08', z_no: 1, closed: true, sales_minor: 30_000, bills: 2, earlier_hub: false },
          { business_day_id: 'E7', business_date: '2026-12-07', z_no: 1, closed: true, sales_minor: 30_000, bills: 2, earlier_hub: true },
        ],
      },
    });
  });

  it('caps the list at the newest 62 sessions', async () => {
    const A = f.branches[0];
    const start = Date.parse('2026-09-01T00:00:00Z');
    for (let i = 0; i < 64; i += 1) {
      const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      await store(cloud, f.tenantId, doc(A, { date, id: `S${i}`, seq: i + 1 }));
    }
    const sessions = (await days(A)).json().data.sessions as Array<{ business_day_id: string }>;
    expect(sessions).toHaveLength(62);
    expect(sessions[0]!.business_day_id).toBe('S63');
    expect(sessions.at(-1)!.business_day_id).toBe('S2');
  });

  it('[T19] a branch the owner may not see → 404 BRANCH_NOT_FOUND before any statement; no branch → 400', async () => {
    const limited = f.tokenFor([f.branches[0]]);
    for (const [branch, token] of [
      [f.branches[1], limited],
      [f.other.branchId, f.token],
    ] as const) {
      const response = await days(branch, token);
      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe('BRANCH_NOT_FOUND');
      expect(counter.count).toBe(0);
    }
    const missing = await cloud.app.inject({ method: 'GET', url: '/v1/admin/owner-view/days', ...owner(f) });
    expect(missing.statusCode).toBe(400);
  });

  it('is in ROUTE_CASES', () => {
    expect(Object.keys(ROUTE_CASES)).toContain('GET /v1/admin/owner-view/days');
  });
});
