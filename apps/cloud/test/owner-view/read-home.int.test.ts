import { cloudComposeNow, composeOwnerView, mergeOwnerDays, type OwnerDay, type OwnerNames, type OwnerSyncFacts } from '@pos/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { ROUTE_CASES } from '../helpers/route-cases';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { clearOwnerView, doc, setSync, store } from './reads-helpers';

// 07 v0.9.3 §6.3, G-8, N-4, T19, T20, T21: GET /v1/admin/owner-view/home — the doc, the previous visible closed session's
// doc and both weekdays' baseline docs in one statement, the sync facts + currency in the second; compose at the cloud's
// hub-clock now (last_hub_time + (cloud now − last_push_at)), minor_per_unit from the tenant currency.

let cloud: TestCloud;
let f: RestaurantFixture;
let counter: ReturnType<typeof pgCounter>;
let A: string;
const T = 1_761_000_000_000; // the fixture clock (its owner tokens are valid around it)
const HUB = T - 10_000_000; // the hub clock at its last push (behind the cloud)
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
  await cloud.pool.query(`UPDATE tenants SET currency_code = 'PKR' WHERE tenant_id = $1`, [f.tenantId]);
  cloud.clock.set(T + 30_000);
});

const home = (q: string, token = f.token) =>
  cloud.app.inject({ method: 'GET', url: `/v1/admin/owner-view/home?${q}`, headers: { authorization: `Bearer ${token}` } });

const FRIDAYS = ['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04'];
const THURSDAYS = ['2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03'];
const shortShift = (d: OwnerDay) => {
  d.sums.cash.shifts = [
    { shift_id: 'SH1', staff_id: 'ST1', opened_at: null, closed_at: null, expected_minor: 160_000, counted_minor: 100_000, variance_minor: -60_000, state: 'signed', reason_code: null, not_received_minor: 0 },
  ];
};

/** Fridays and Thursdays of history, the previous closed session (Thu 12-10) and the target (Fri 12-11). */
async function seedWeek(target?: OwnerDay): Promise<{ target: OwnerDay; prev: OwnerDay; others: OwnerDay[] }> {
  const others = [...FRIDAYS, ...THURSDAYS].map((date, i) => doc(A, { date, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10_000 + i * 1_000, 20_000] }));
  const prev = doc(A, { date: '2026-12-10' });
  const t = target ?? doc(A, { date: '2026-12-11' }, shortShift);
  for (const d of [...others, prev, t]) await store(cloud, f.tenantId, d);
  return { target: t, prev, others: [...others, prev] };
}

async function facts(sync: { last_push_at: number; last_hub_time: number; open_business_day_id?: string | null; open_as_of?: number | null }): Promise<OwnerSyncFacts> {
  await setSync(cloud, f.tenantId, A, sync);
  const seen = await cloud.pool.query<{ hub_last_seen_at: string | null }>(`SELECT hub_last_seen_at FROM branches WHERE tenant_id = $1 AND branch_id = $2`, [f.tenantId, A]);
  const raw = seen.rows[0]!.hub_last_seen_at;
  return {
    cloud_now: cloud.clock.branchNow(),
    last_push_at: sync.last_push_at,
    last_hub_time: sync.last_hub_time,
    open_business_day_id: sync.open_business_day_id ?? null,
    open_as_of: sync.open_as_of ?? null,
    hub_last_seen_at: raw === null ? null : Number(raw),
    needs_reset: false, stale_hub_seen_at: null,
  };
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

describe('[07 §6.3] GET /v1/admin/owner-view/home', () => {
  it('[T20] equals compose on the same docs, names, now and earlier_hub; 2 statements; previous closed session (G-8)', async () => {
    const { target, prev, others } = await seedWeek();
    const sync = await facts({ last_push_at: T, last_hub_time: HUB });
    const response = await home(`branch_id=${A}&business_day_id=${target.meta.business_day_id}`);
    expect(response.statusCode).toBe(200);
    expect(counter.count).toBe(2);
    const now = cloudComposeNow(HUB, T, T + 30_000);
    const expected = composeOwnerView(mergeOwnerDays([target]), others, EMPTY, now, { earlier_hub: [], minor_per_unit: 100, sync, previous_date: [prev], session_only: { date_sessions: 1 } }).home;
    expect(response.json()).toEqual({ data: json(expected) });
    expect(response.json().data.now).toBe(HUB + 30_000); // N-4: hub-clock now
    expect(response.json().data.baseline.dates).toEqual(FRIDAYS.slice(1)); // A7: the newest 4 Fridays
    expect(response.json().data.rules.rows.map((r: { id: string }) => r.id)).toContain('E1'); // Rs 600 short (PKR)
  });

  it('[D-3] carries the doc meta utc_offset_ms, so the client never assumes a zone (a −03:30 hub)', async () => {
    const t = doc(A, { date: '2026-12-11' }, (d) => {
      d.meta.utc_offset_ms = -3.5 * 3_600_000;
    });
    await seedWeek(t);
    await facts({ last_push_at: T, last_hub_time: HUB });
    const response = await home(`branch_id=${A}&business_day_id=${t.meta.business_day_id}`);
    expect(response.statusCode).toBe(200);
    expect(response.json().data.utc_offset_ms).toBe(-3.5 * 3_600_000);
  });

  it('without business_day_id: the newest visible session', async () => {
    const { target } = await seedWeek();
    await facts({ last_push_at: T, last_hub_time: HUB });
    const response = await home(`branch_id=${A}`);
    expect(response.json().data.sessions.map((s: { business_day_id: string }) => s.business_day_id)).toEqual([target.meta.business_day_id]);
  });

  it('[Q07-5, Q07-26, Q07-50] the whole date merged by default; a picked session alone (no usual: 2 sessions); Yesterday = the previous date merged; 2 statements', async () => {
    const { others } = await seedWeek(doc(A, { date: '2026-12-11', id: 'DR29', seq: 900 }));
    const day2 = doc(A, { date: '2026-12-11', id: 'DR30', seq: 901 });
    const y2 = doc(A, { date: '2026-12-10', id: 'Y2', seq: 899 });
    for (const d of [day2, y2]) await store(cloud, f.tenantId, d);
    const sync = await facts({ last_push_at: T, last_hub_time: HUB });
    const now = cloudComposeNow(HUB, T, T + 30_000);
    const dr29 = (await cloud.pool.query(`SELECT doc FROM owner_days WHERE business_day_id = 'DR29'`)).rows[0]!.doc as OwnerDay;
    const yesterday = (await cloud.pool.query(`SELECT doc FROM owner_days WHERE business_date = '2026-12-10' ORDER BY open_seq`)).rows.map((r) => r.doc as OwnerDay);

    const whole = await home(`branch_id=${A}`);
    expect(counter.count).toBe(2);
    const expected = composeOwnerView(mergeOwnerDays([dr29, day2]), others, EMPTY, now, { earlier_hub: [], minor_per_unit: 100, sync, previous_date: yesterday }).home;
    expect(whole.json()).toEqual({ data: json(expected) });
    expect(whole.json().data).toMatchObject({ scope: 'date', sessions: [{ business_day_id: 'DR30' }, { business_day_id: 'DR29' }] });

    const picked = await home(`branch_id=${A}&business_day_id=DR30`);
    expect(counter.count).toBe(2);
    expect(picked.json().data).toMatchObject({ scope: 'session', sessions: [{ business_day_id: 'DR30' }], sales_usual: { usual_minor: null }, leak_usual_minor: null });
  });

  it('[Q07-50] Yesterday names the previous business date merged, with its own weekday', async () => {
    const today = doc(A, { date: '2026-12-11', id: 'TODAY', closed: false, opened_at: HUB - 60_000, bills: 1 });
    await seedWeek(today);
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-10', id: 'Y2', seq: 20261210 + 1 }));
    await facts({ last_push_at: T, last_hub_time: HUB, open_business_day_id: 'TODAY', open_as_of: HUB });
    const y = (await home(`branch_id=${A}`)).json().data.yesterday;
    expect(y).toMatchObject({ business_date: '2026-12-10', weekday: 4, baseline: { weekday: 4, n: 4 } });
    expect(y.sessions.map((s: { business_day_id: string }) => s.business_day_id)).toHaveLength(2);
  });

  it('minor_per_unit comes from the tenant currency (KWD: 1000 minor per unit, so a 60-unit short does not fire E1)', async () => {
    const { target, prev, others } = await seedWeek();
    await cloud.pool.query(`UPDATE tenants SET currency_code = 'KWD' WHERE tenant_id = $1`, [f.tenantId]);
    const sync = await facts({ last_push_at: T, last_hub_time: HUB });
    const response = await home(`branch_id=${A}&business_day_id=${target.meta.business_day_id}`);
    const expected = composeOwnerView(mergeOwnerDays([target]), others, EMPTY, HUB + 30_000, { earlier_hub: [], minor_per_unit: 1_000, sync, previous_date: [prev], session_only: { date_sessions: 1 } }).home;
    expect(response.json()).toEqual({ data: json(expected) });
    expect(response.json().data.rules.rows.map((r: { id: string }) => r.id)).not.toContain('E1');
  });

  it('[T20 E15′, Q07-44] an open session whose hub stopped pushing is Not live; compose now stops at last_hub_time (ages stop), as_of = open_as_of', async () => {
    const open = doc(A, { date: '2026-12-11', closed: false, opened_at: HUB - 3_600_000 }, (d) => {
      d.live!.open_bills = [{ kind: 'bill', ref: 'bill:B1', label: 'T4', opened_at: HUB - 50 * 60_000, due_minor: 4_500 }];
    });
    const { prev, others } = await seedWeek(open);
    cloud.clock.set(T + 10 * 60_000); // 10 min since the last push
    const sync = await facts({ last_push_at: T, last_hub_time: HUB, open_business_day_id: open.meta.business_day_id, open_as_of: HUB });
    const response = await home(`branch_id=${A}`);
    const expected = composeOwnerView(mergeOwnerDays([open]), others, EMPTY, HUB, { earlier_hub: [], minor_per_unit: 100, sync, previous_date: [prev], open_as_of: HUB }).home;
    expect(response.json()).toEqual({ data: json(expected) });
    expect(response.json().data.open).toBe(true);
    expect(response.json().data.not_live).not.toBeNull();
    expect(response.json().data.open_bills[0].minutes).toBe(50); // the age at the last push; it does not grow while not live
    expect(response.json().data).toMatchObject({ now: HUB, as_of: HUB, not_live_since: T });
  });

  it('[T21, v0.9.7 Q07-69] an earlier-hub open session is shown without live and labelled, now = last_hub_time; a hidden session is 404', async () => {
    cloud.clock.set(T + 2 * 60_000); // the cloud is past the hub's last push
    const lost = doc(A, { date: '2026-12-09', id: 'LOST', closed: false }, (d) => {
      d.live!.open_bills = [{ kind: 'bill', ref: 'bill:B1', label: 'T4', opened_at: HUB, due_minor: 4_500 }];
    });
    await store(cloud, f.tenantId, lost, 1);
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-08', id: 'OLD8' }), 1);
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-08', id: 'NEW8', seq: 3 }), 2);
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-10', id: 'NEW10', seq: 4 }), 2);
    await facts({ last_push_at: T, last_hub_time: HUB });
    const data = (await home(`branch_id=${A}&business_day_id=LOST`)).json().data;
    expect(data.earlier_hub).toEqual(['LOST']);
    expect(data.not_closed_earlier_hub).toEqual(['LOST']);
    expect(data.open).toBe(false);
    expect(data.open_now).toBeNull();
    expect(data.open_bills).toEqual([]);
    // v0.9.7 §21 Q07-69: an earlier-hub open session is not live: compose now stops at last_hub_time (never cloud now)
    expect(data.now).toBe(HUB);
    const hidden = await home(`branch_id=${A}&business_day_id=OLD8`);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json().error.code).toBe('BUSINESS_DAY_NOT_FOUND');
  });

  it('404 BUSINESS_DAY_NOT_FOUND for an unknown id and for a branch with no doc yet', async () => {
    await seedWeek();
    expect((await home(`branch_id=${A}&business_day_id=NOPE`)).json().error.code).toBe('BUSINESS_DAY_NOT_FOUND');
    const empty = await home(`branch_id=${f.branches[1]}`);
    expect(empty.statusCode).toBe(404);
    expect(empty.json().error).toMatchObject({ code: 'BUSINESS_DAY_NOT_FOUND', details: { business_day_id: null, last_push_at: null, utc_offset_ms: null } });
    // v0.9.7 Q07-19: a synced branch with no day yet → its last push and zone ("No days yet · hub connected, last heard h:mm")
    await cloud.pool.query(
      `INSERT INTO branch_owner_sync (tenant_id, branch_id, generation, last_push_at, last_hub_time, utc_offset_ms) VALUES ($1, $2, 1, $3, $3, 18000000)`,
      [f.tenantId, f.branches[1], T - 45_000],
    );
    expect((await home(`branch_id=${f.branches[1]}`)).json().error.details).toEqual({ business_day_id: null, last_push_at: T - 45_000, utc_offset_ms: 18_000_000 });
    // an unknown id names only the id
    expect((await home(`branch_id=${A}&business_day_id=NOPE`)).json().error.details).toEqual({ business_day_id: 'NOPE' });
  });

  it('[T19] a branch the owner may not see → 404 BRANCH_NOT_FOUND before any statement', async () => {
    const response = await home(`branch_id=${f.branches[1]}`, f.tokenFor([A]));
    expect(response.json().error.code).toBe('BRANCH_NOT_FOUND');
    expect(counter.count).toBe(0);
    expect((await cloud.app.inject({ method: 'GET', url: '/v1/admin/owner-view/home', ...owner(f) })).statusCode).toBe(400);
    expect(Object.keys(ROUTE_CASES)).toContain('GET /v1/admin/owner-view/home');
  });
});
