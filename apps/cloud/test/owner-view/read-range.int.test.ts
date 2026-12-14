import { cloudComposeNow, composeOwnerView, mergeOwnerDays, type OwnerDay, type OwnerNames } from '@pos/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { ROUTE_CASES } from '../helpers/route-cases';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { clearOwnerView, doc, setSync, store } from './reads-helpers';

// 07 v0.9.3 §6.3, T19, T20: GET /v1/admin/owner-view/sales and /leaks — from, to ≤ 31 dates; statement 1 = the range's
// visible docs + per weekday the newest dates ≤ to for the baselines (as the hub's owner-sales / owner-leaks); statement 2
// = sync facts + currency.

let cloud: TestCloud;
let f: RestaurantFixture;
let counter: ReturnType<typeof pgCounter>;
let A: string;
const T = 1_761_000_000_000;
const HUB = T - 10_000_000;
const EMPTY: OwnerNames = { staff: {}, items: {}, stock_items: {}, categories: {}, tables: {}, discount_reasons: {} };

beforeAll(async () => {
  cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
  counter = pgCounter(cloud.pool);
  f = await restaurantFixture(cloud);
  A = f.branches[0];
});
afterAll(async () => {
  await cloud.close();
});
beforeEach(async () => {
  await clearOwnerView(cloud);
  cloud.clock.set(T);
});

const read = (part: 'sales' | 'leaks', q: string, token = f.token) =>
  cloud.app.inject({ method: 'GET', url: `/v1/admin/owner-view/${part}?${q}`, headers: { authorization: `Bearer ${token}` } });
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;
const dateAt = (base: string, days: number) => new Date(Date.parse(`${base}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Six weeks of closed days ending 2026-12-11, with a discount leak on each; 12-09 comes from an earlier hub. */
async function seed(): Promise<OwnerDay[]> {
  const all: OwnerDay[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = dateAt('2026-10-31', i);
    const d = doc(A, { date, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10_000 + i * 100, 20_000] }, (x) => {
      x.sums.leaks.discount = { value_minor: 1_000 + i, count: 1, by_requester: {}, by_approver: {}, by_reason: {}, unattributed_minor: 1_000 + i };
    });
    all.push(d);
    await store(cloud, f.tenantId, d, date === '2026-12-09' ? 1 : 2);
  }
  await setSync(cloud, f.tenantId, A, { generation: 2, last_push_at: T, last_hub_time: HUB });
  return all;
}

describe('[07 §6.3] GET /v1/admin/owner-view/sales and /leaks', () => {
  for (const part of ['sales', 'leaks'] as const) {
    it(`[T20] /${part}: equals compose on the same docs, names, now and earlier_hub; 2 statements`, async () => {
      const all = await seed();
      const from = '2026-12-07';
      const to = '2026-12-11';
      const response = await read(part, `branch_id=${A}&from=${from}&to=${to}`);
      expect(response.statusCode).toBe(200);
      expect(counter.count).toBe(2);
      const range = all.filter((d) => d.meta.business_date >= from && d.meta.business_date <= to);
      // Q07-7: the pool is every doc the read brings, the range's own included (compose takes only earlier dates)
      const pool = all.filter((d) => d.meta.business_date <= to);
      const sync = { cloud_now: T, last_push_at: T, last_hub_time: HUB, open_business_day_id: null, open_as_of: null, hub_last_seen_at: null, needs_reset: false, stale_hub_seen_at: null };
      const seen = (await cloud.pool.query(`SELECT hub_last_seen_at::float8 AS h FROM branches WHERE branch_id = $1`, [A])).rows[0]!.h as number | null;
      const expected = composeOwnerView(mergeOwnerDays(range), pool, EMPTY, cloudComposeNow(HUB, T, T), {
        earlier_hub: ['D20261209'],
        minor_per_unit: 100,
        sync: { ...sync, hub_last_seen_at: seen },
      })[part];
      expect(response.json()).toEqual({ data: json(expected) });
      expect(response.json().data.earlier_hub).toEqual(['D20261209']);
    });
  }

  it('[Q07-7] a 28-date range: each date\'s usual comes from the history pool, dates inside the range included (Mon 7 Dec)', async () => {
    const all = await seed();
    const response = await read('sales', `branch_id=${A}&from=2026-11-14&to=2026-12-11`);
    expect(response.statusCode).toBe(200);
    const row = (response.json().data as { by_date: Array<{ business_date: string; usual_minor: number | null; baseline: { dates: string[] } }> }).by_date.find((r) => r.business_date === '2026-12-07')!;
    const mondays = ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']; // 3 of them inside the range
    expect(row.baseline.dates).toEqual(mondays);
    const sales = (date: string) => all.find((d) => d.meta.business_date === date)!.sums.money.sales_minor;
    expect(row.usual_minor).toBe(mondays.reduce((n, d) => n + sales(d), 0) / 4);
  });

  it('a 31-date range is fine; 32 dates or from > to → 400 VALIDATION_FAILED { field: to } before any statement', async () => {
    await seed();
    expect((await read('sales', `branch_id=${A}&from=2026-11-11&to=2026-12-11`)).statusCode).toBe(200);
    for (const q of [`from=2026-11-10&to=2026-12-11`, `from=2026-12-11&to=2026-12-10`]) {
      for (const part of ['sales', 'leaks'] as const) {
        const response = await read(part, `branch_id=${A}&${q}`);
        expect(response.statusCode, `${part} ${q}`).toBe(400);
        expect(response.json().error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'to' } });
        expect(counter.count).toBe(0);
      }
    }
    expect((await read('sales', `branch_id=${A}&from=2026-12-1&to=2026-12-11`)).statusCode).toBe(400);
  });

  it('[v0.9.8 §22 Q07-77] an impossible calendar date in from or to → 400 VALIDATION_FAILED before any statement, never a 500', async () => {
    await seed();
    for (const q of ['from=2026-02-30&to=2026-03-02', 'from=2026-12-01&to=2026-12-32', 'from=2026-13-01&to=2026-13-05']) {
      for (const part of ['sales', 'leaks'] as const) {
        counter.reset();
        const response = await read(part, `branch_id=${A}&${q}`);
        expect(response.statusCode, `${part} ${q}`).toBe(400);
        expect(response.json().error.code).toBe('VALIDATION_FAILED');
        expect(counter.count).toBe(0);
      }
    }
  });

  it('a range with no visible doc → 404 BUSINESS_DAY_NOT_FOUND', async () => {
    await seed();
    const response = await read('leaks', `branch_id=${A}&from=2027-01-01&to=2027-01-05`);
    expect(response.statusCode).toBe(404);
    // v0.9.7 Q07-19: plus the branch's last push and zone (null zone: this sync row never stored one)
    expect(response.json().error).toMatchObject({ code: 'BUSINESS_DAY_NOT_FOUND', details: { business_day_id: null, from: '2027-01-01', to: '2027-01-05', last_push_at: T, utc_offset_ms: null } });
  });

  it('[T19] a branch the owner may not see → 404 BRANCH_NOT_FOUND before any statement; in ROUTE_CASES', async () => {
    for (const part of ['sales', 'leaks'] as const) {
      const response = await read(part, `branch_id=${f.other.branchId}&from=2026-12-01&to=2026-12-02`);
      expect(response.json().error.code).toBe('BRANCH_NOT_FOUND');
      expect(counter.count).toBe(0);
      expect(Object.keys(ROUTE_CASES)).toContain(`GET /v1/admin/owner-view/${part}`);
    }
  });
});
