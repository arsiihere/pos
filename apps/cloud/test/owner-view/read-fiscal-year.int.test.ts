import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { clearOwnerView, doc, store } from './reads-helpers';

// ⚠️ 07 v0.9.13 FB-O1 (05 v1.0.101 FB-9, owner 2026-12-20 "totals for the lawyer"): GET /v1/admin/owner-view/fiscal-year
// sums each branch's visible days of the year from owner_days' 0037 columns (the doc's sums.money.fiscal), one statement.
// A bill sent later moves from System only to Sent; a day without the split makes that branch "—" (never a guess).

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

const year = (y: string) => cloud.app.inject({ method: 'GET', url: `/v1/admin/owner-view/fiscal-year?year=${y}`, headers: { authorization: `Bearer ${f.token}` } });
const split = (sent: number, systemOnly: number, later = 0) => ({
  authority: 'PRA',
  sent_gross_minor: sent,
  sent_tax_minor: sent / 10,
  system_only_gross_minor: systemOnly,
  system_only_tax_minor: systemOnly / 10,
  sent_later_gross_minor: later,
  sent_later_tax_minor: later / 10,
});

describe('[07 v0.9.13 FB-O1] GET /v1/admin/owner-view/fiscal-year', () => {
  it('sums the year per branch and for all; a bill sent later moves to Sent; other years and hidden rows are out; 1 statement', async () => {
    const [A, B] = [f.branches[0], f.branches[1]];
    await store(cloud, f.tenantId, doc(A, { date: '2026-03-01', id: 'A1' }, (d) => void (d.sums.money.fiscal = split(100_000, 40_000))));
    await store(cloud, f.tenantId, doc(A, { date: '2026-03-02', id: 'A2' }, (d) => void (d.sums.money.fiscal = split(50_000, 0, 10_000))));
    await store(cloud, f.tenantId, doc(A, { date: '2025-12-31', id: 'A0' }, (d) => void (d.sums.money.fiscal = split(999_000, 999_000)))); // another year
    await store(cloud, f.tenantId, doc(B, { date: '2026-05-05', id: 'B1' }, (d) => void (d.sums.money.fiscal = split(20_000, 20_000))));

    const r = await year('2026');
    expect(r.statusCode).toBe(200);
    expect(counter.count).toBe(1);
    const data = r.json().data;
    expect(data.branches.find((x: { branch_id: string }) => x.branch_id === A)).toEqual({ branch_id: A, authority: 'PRA', days: 2, sent: { gross_minor: 160_000, tax_minor: 16_000 }, system_only: { gross_minor: 30_000, tax_minor: 3_000 } });
    expect(data.all).toEqual({ sent: { gross_minor: 180_000, tax_minor: 18_000 }, system_only: { gross_minor: 50_000, tax_minor: 5_000 } });
  });

  it('a day with no split (an older hub, or no authority) → that branch and All read "—" (null)', async () => {
    const A = f.branches[0];
    await store(cloud, f.tenantId, doc(A, { date: '2026-03-01', id: 'A1' }, (d) => void (d.sums.money.fiscal = split(100_000, 40_000))));
    await store(cloud, f.tenantId, doc(A, { date: '2026-03-02', id: 'A2' })); // no fiscal
    const data = (await year('2026')).json().data;
    expect(data.branches[0]).toMatchObject({ branch_id: A, days: 2, sent: null, system_only: null });
    expect(data.all).toEqual({ sent: null, system_only: null });
  });

  it('a bad year → 400', async () => {
    expect((await year('26')).statusCode).toBe(400);
  });
});
