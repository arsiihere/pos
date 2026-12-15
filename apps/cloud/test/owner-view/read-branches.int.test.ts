import { branchCard, cloudComposeNow, composeBranches, composeOwnerView, mergeOwnerDays, type OwnerDay, type OwnerNames, type OwnerSyncFacts } from '@pos/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { ROUTE_CASES } from '../helpers/route-cases';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { clearOwnerView, doc, setSync, store } from './reads-helpers';

// 07 v0.9.3 §6.3 (D22), T19, T22: GET /v1/admin/owner-view/branches — one card per allowed branch (Sales vs usual, total
// leakage, Needs-your-eye count, Not live) plus a combined total; no ranking. Statement 1: every allowed branch's visible
// docs on the date + its same-weekday baseline docs; statement 2: every allowed branch's sync facts + currency, by name.

let cloud: TestCloud;
let f: RestaurantFixture;
let counter: ReturnType<typeof pgCounter>;
const T = 1_761_000_000_000;
const HUB = T - 10_000_000;
const DATE = '2026-12-11'; // a Friday
const FRIDAYS = ['2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04'];
const EMPTY: OwnerNames = { staff: {}, items: {}, stock_items: {}, categories: {}, tables: {}, discount_reasons: {} };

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
  cloud.clock.set(T);
});

const read = (q = '', token = f.token) =>
  cloud.app.inject({ method: 'GET', url: `/v1/admin/owner-view/branches${q}`, headers: { authorization: `Bearer ${token}` } });
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Branch 0: a closed day with 4 Fridays of history. Branch 1: an open day, its hub silent for 10 min, no history.
 *  Branch 2: nothing at all. Tenant B's branch has a doc that never shows. */
async function seed(): Promise<{ a: { day: OwnerDay; history: OwnerDay[] }; b: OwnerDay; syncB: OwnerSyncFacts; syncA: OwnerSyncFacts }> {
  const [A, B] = f.branches;
  const history = FRIDAYS.map((date) => doc(A, { date }));
  const day = doc(A, { date: DATE, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50_000] }, (d) => {
    d.sums.leaks.discount = { value_minor: 3_000, count: 1, by_requester: {}, by_approver: {}, by_reason: {}, unattributed_minor: 3_000 };
  });
  for (const d of [...history, day]) await store(cloud, f.tenantId, d);
  const b = doc(B, { date: DATE, id: 'B_OPEN', closed: false, opened_at: HUB - 3_600_000 }, (d) => {
    d.meta.utc_offset_ms = -3.5 * 3_600_000; // a −03:30 hub: each card keeps its own zone (D-3)
  });
  await store(cloud, f.tenantId, b);
  await store(cloud, f.other.tenantId, doc(f.other.branchId, { date: DATE, id: 'OTHER_TENANT' }));
  await setSync(cloud, f.tenantId, A, { last_push_at: T - 30_000, last_hub_time: HUB });
  await setSync(cloud, f.tenantId, B, { last_push_at: T - 10 * 60_000, last_hub_time: HUB, open_business_day_id: 'B_OPEN', open_as_of: HUB });
  const seen = async (id: string) =>
    (await cloud.pool.query(`SELECT hub_last_seen_at::float8 AS h FROM branches WHERE branch_id = $1`, [id])).rows[0]!.h as number | null;
  const syncA = { cloud_now: T, last_push_at: T - 30_000, last_hub_time: HUB, open_business_day_id: null, open_as_of: null, hub_last_seen_at: await seen(A), needs_reset: false, stale_hub_seen_at: null };
  const syncB = { cloud_now: T, last_push_at: T - 10 * 60_000, last_hub_time: HUB, open_business_day_id: 'B_OPEN', open_as_of: HUB, hub_last_seen_at: await seen(B), needs_reset: false, stale_hub_seen_at: null };
  return { a: { day, history }, b, syncA, syncB };
}

async function byName(ids: readonly string[]): Promise<string[]> {
  const { rows } = await cloud.pool.query<{ branch_id: string }>(`SELECT branch_id FROM branches WHERE branch_id = ANY($1) ORDER BY name, branch_id`, [ids]);
  return rows.map((r) => r.branch_id);
}

describe('[07 §6.3 D22] GET /v1/admin/owner-view/branches', () => {
  it('[T22] a card per allowed branch + the combined total: one branch Not live, one with no history, one with nothing; 2 statements', async () => {
    const { a, b, syncA, syncB } = await seed();
    const [A, B, C] = f.branches;
    const response = await read(`?business_date=${DATE}`);
    expect(response.statusCode).toBe(200);
    expect(counter.count).toBe(2);

    const homeA = composeOwnerView(mergeOwnerDays([a.day]), a.history, EMPTY, cloudComposeNow(HUB, T - 30_000, T), { earlier_hub: [], minor_per_unit: 100, sync: syncA }).home;
    // Q07-44: B is not live, so its now stops at last_hub_time and its as_of is its open_as_of
    const homeB = composeOwnerView(mergeOwnerDays([b]), [], EMPTY, HUB, { earlier_hub: [], minor_per_unit: 100, sync: syncB, open_as_of: HUB }).home;
    const cards = new Map([
      [A, { ...branchCard(A, DATE, homeA, weekday(DATE), true), last_push_at: T - 30_000 }],
      [B, { ...branchCard(B, DATE, homeB, weekday(DATE), true), last_push_at: T - 10 * 60_000 }],
      [C, { ...branchCard(C, DATE, null, weekday(DATE), false), utc_offset_ms: null, last_push_at: null }],
    ]);
    const expected = composeBranches(DATE, (await byName(f.branches)).map((id) => cards.get(id)!));
    expect(response.json()).toEqual({ data: json(expected) });

    const data = response.json().data as { cards: Array<{ branch_id: string; as_of: number | null; not_live_since: number | null; utc_offset_ms: number | null; not_live: string | null; sales_usual: { usual_minor: number | null }; business_day_id: string | null }>; total: { sales_minor: number } };
    const card = (id: string) => data.cards.find((c) => c.branch_id === id)!;
    expect(card(A).sales_usual.usual_minor).not.toBeNull(); // 4 Fridays of history
    expect(card(A).not_live).toBeNull();
    expect(card(B).not_live).not.toBeNull(); // E15′: 10 min since its last push
    expect(card(B)).toMatchObject({ as_of: HUB, not_live_since: T - 10 * 60_000 });
    expect(card(B).sales_usual.usual_minor).toBeNull(); // no history yet
    expect(card(C).business_day_id).toBeNull();
    // v0.9.7 Q07-19: last_push_at on every card (cloud clock); a card without a session takes its zone from the sync row
    expect([A, B, C].map((id) => (card(id) as { last_push_at?: number | null }).last_push_at)).toEqual([T - 30_000, T - 10 * 60_000, null]);
    // Q07-19 (v0.9.6): C never pushed → synced false ("Not synced yet"); A and B pushed
    expect([A, B, C].map((id) => (card(id) as { synced?: boolean }).synced)).toEqual([true, true, false]);
    // D-3: each card carries its doc's meta.utc_offset_ms; the client never assumes a zone. No session → null.
    expect(card(A).utc_offset_ms).toBe(a.day.meta.utc_offset_ms);
    expect(card(A).utc_offset_ms).toBe(5 * 3_600_000);
    expect(card(B).utc_offset_ms).toBe(-3.5 * 3_600_000);
    expect(card(C).utc_offset_ms).toBeNull();
    expect(data.total.sales_minor).toBe(50_000 + 30_000);
    expect(JSON.stringify(data)).not.toContain('OTHER_TENANT');
  });

  it('without business_date and the cards on one date: that date', async () => {
    await seed();
    const data = (await read()).json().data;
    expect(data.business_date).toBe(DATE);
    expect(data.cards).toHaveLength(3);
    // v0.9.8 Q07-19: the third branch has no day at all → no invented date; the page date ignores it
    expect(data.cards.map((c: { business_date: string | null }) => c.business_date)).toEqual([DATE, DATE, null]);
  });

  it('[v0.9.7 §21 Q07-65] without business_date each card is on its own current date: B opens 14 Dec while A\'s 13 Dec is open → A stays live with its figures; total = Σ cards; previous = each branch\'s previous date; 2 statements', async () => {
    const [A, B, C] = f.branches;
    const h = (sales: number) => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, sales];
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-12', id: 'A12', hours: h(11_000) }));
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-13', id: 'A13', closed: false, hours: h(40_000), opened_at: HUB - 3_600_000 }));
    await store(cloud, f.tenantId, doc(B, { date: '2026-12-13', id: 'B13', hours: h(20_000) }));
    await store(cloud, f.tenantId, doc(B, { date: '2026-12-14', id: 'B14', closed: false, hours: h(7_000), opened_at: HUB - 600_000 }));
    await setSync(cloud, f.tenantId, A, { last_push_at: T - 30_000, last_hub_time: HUB, open_business_day_id: 'A13', open_as_of: HUB });
    await setSync(cloud, f.tenantId, B, { last_push_at: T - 30_000, last_hub_time: HUB, open_business_day_id: 'B14', open_as_of: HUB });
    type Card = { branch_id: string; business_date: string; business_day_id: string | null; sales_minor: number | null; open: boolean; not_live: string | null };
    const cardsOf = (data: { cards: Card[] }) => Object.fromEntries(data.cards.map((c) => [c.branch_id, c]));

    const now = await read();
    expect(now.statusCode).toBe(200);
    expect(counter.count).toBe(2);
    const cur = cardsOf(now.json().data);
    expect(cur[A]).toMatchObject({ business_date: '2026-12-13', business_day_id: 'A13', sales_minor: 40_000, open: true, not_live: null });
    expect(cur[B]).toMatchObject({ business_date: '2026-12-14', business_day_id: 'B14', sales_minor: 7_000, open: true });
    expect(cur[C]).toMatchObject({ business_day_id: null, business_date: null, baseline: { weekday: null } }); // v0.9.8 Q07-19: no invented date
    expect(now.json().data.business_date).toBeNull(); // the cards differ: each card names its date
    expect(now.json().data.total.sales_minor).toBe(47_000);

    const prev = await read('?previous=true');
    expect(counter.count).toBe(2);
    const yesterday = cardsOf(prev.json().data);
    expect(yesterday[A]).toMatchObject({ business_date: '2026-12-12', business_day_id: 'A12', sales_minor: 11_000, open: false });
    expect(yesterday[B]).toMatchObject({ business_date: '2026-12-13', business_day_id: 'B13', sales_minor: 20_000, open: false });
    expect(yesterday[C]).toMatchObject({ business_day_id: null, business_date: null, baseline: { weekday: null } });
    expect(prev.json().data.total.sales_minor).toBe(31_000);

    // with business_date every card uses it (as before)
    const picked = cardsOf((await read('?business_date=2026-12-13')).json().data);
    expect([picked[A]!.business_day_id, picked[B]!.business_day_id]).toEqual(['A13', 'B13']);
  });

  it('[T19] a branch-limited owner sees only its branches; tenant B never; in ROUTE_CASES', async () => {
    await seed();
    const data = (await read(`?business_date=${DATE}`, f.tokenFor([f.branches[1]]))).json().data;
    expect(data.cards.map((c: { branch_id: string }) => c.branch_id)).toEqual([f.branches[1]]);
    expect(data.total.sales_minor).toBe(30_000);
    expect(Object.keys(ROUTE_CASES)).toContain('GET /v1/admin/owner-view/branches');
  });

  it('[v0.9.7 §21 Q07-19] a synced branch with no day yet: its card has last_push_at and the push\'s zone', async () => {
    const [, , C] = f.branches;
    await setSync(cloud, f.tenantId, C, { last_push_at: T - 45_000, last_hub_time: HUB });
    await cloud.pool.query('UPDATE branch_owner_sync SET utc_offset_ms = $3 WHERE tenant_id = $1 AND branch_id = $2', [f.tenantId, C, 18_000_000]);
    const card = (await read()).json().data.cards.find((c: { branch_id: string }) => c.branch_id === C);
    expect(card).toMatchObject({ business_day_id: null, synced: true, last_push_at: T - 45_000, utc_offset_ms: 18_000_000 });
  });

  it('[v0.9.8 §22 Q07-19] no invented date: a branch with days but none before its current one gets business_date null on previous=true; with ?business_date every card still names it', async () => {
    const [A, B] = f.branches;
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-12', id: 'A12' }));
    await store(cloud, f.tenantId, doc(A, { date: '2026-12-13', id: 'A13' }));
    await store(cloud, f.tenantId, doc(B, { date: '2026-12-13', id: 'B13' })); // B's first day
    const prev = (await read('?previous=true')).json().data as { business_date: string | null; cards: Array<{ branch_id: string; business_date: string | null }> };
    expect(Object.fromEntries(prev.cards.map((c) => [c.branch_id, c.business_date]))).toMatchObject({ [A]: '2026-12-12', [B]: null });
    expect(prev.business_date).toBe('2026-12-12'); // the only card with a date
    const picked = (await read('?business_date=2026-12-10')).json().data as { business_date: string; cards: Array<{ business_date: string }> };
    expect(picked.business_date).toBe('2026-12-10');
    expect(new Set(picked.cards.map((c) => c.business_date))).toEqual(new Set(['2026-12-10']));
  });

  it('[v0.9.8 §22 Q-18, Q07-77] business_date with previous → 400; an impossible calendar date → 400 VALIDATION_FAILED, before any statement, never a 500', async () => {
    await seed();
    for (const q of ['?business_date=2026-12-11&previous=true', '?business_date=2026-12-11&previous=false', '?business_date=2026-02-30', '?business_date=2026-12-32', '?business_date=2026-13-40', '?business_date=2025-02-29']) {
      counter.reset();
      const response = await read(q);
      expect(response.statusCode, q).toBe(400);
      expect(response.json().error.code, q).toBe('VALIDATION_FAILED');
      expect(counter.count, q).toBe(0);
    }
    expect((await read('?business_date=2028-02-29')).statusCode).toBe(200); // a leap day is a date
  });

  it('a date with no session anywhere: every card empty, total 0; a bad date → 400', async () => {
    await seed();
    const data = (await read('?business_date=2027-01-01')).json().data;
    expect(data.cards.map((c: { business_day_id: string | null }) => c.business_day_id)).toEqual([null, null, null]);
    expect(data.total).toEqual({ sales_minor: 0, sales_usual_minor: null, leak_total_minor: 0, rules_n: 0 });
    expect((await read('?business_date=11-12-2026')).statusCode).toBe(400);
  });
});
