import type { OwnerDay, OwnerStock } from '@pos/domain';
import type { StockMoneyData } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { inventoryFixture, type InventoryFixture } from '../inventory/fixtures';
import { doc, setSync, store } from '../owner-view/reads-helpers';

// 15 v0.4 O-44 to O-47 (T-25 to T-27, T-29: the cloud's half): what the store holds against the owner's limits. "There" and
// "used" are the hub's, the limits and names the cloud's, the money the last delivery's rate.
const T = 1_761_000_000_000;
const MIN = 60_000;

describe('[15 v0.4 O-47] money in stock', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let fx: InventoryFixture;
  let here: string;
  /** grams */
  let mutton: string;
  /** ml */
  let oil: string;
  /** grams */
  let rice: string;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    fx = await inventoryFixture(cloud);
    here = fx.lakeCity;
    ({ beef: mutton, ghee: oil, payeRaw: rice } = fx.ids);
    const as = (id: string, name: string, unit: string) => cloud.pool.query(`UPDATE stock_items SET name = $2, stock_unit = $3, kind = 'ingredient' WHERE stock_item_id = $1`, [id, name, unit]);
    await as(mutton, 'Mutton', 'g');
    await as(oil, 'Oil', 'ml');
    await as(rice, 'Rice', 'g');
  });

  type Held = OwnerStock['items'][number];
  const held = (stock_item_id: string, there: number | null, used: number | null, more: Partial<Held> = {}): Held => ({ stock_item_id, stock_unit: 'g', there, counted: '2026-12-26', used, sale_days: 14, ...more });
  const paid = (stock_item_id: string, amount_minor: number, qty: number, business_date: string, more: { stock_unit?: 'g' | 'ml' | 'piece'; billed_qty?: number } = {}) => ({
    stock_item_id, stock_unit: more.stock_unit ?? ('g' as const), before: null, before_same_supplier: false,
    newest: { receipt_event_id: 'E', line_no: 1, business_date, amount_minor, qty_stock_units: qty, supplier: null, ...(more.billed_qty === undefined ? {} : { billed_qty: more.billed_qty }) },
  });
  const push = async (items: Held[] | null, bought: ReturnType<typeof paid>[] = [], patch?: (d: OwnerDay) => void) => {
    await cloud.pool.query('DELETE FROM owner_days WHERE tenant_id = $1', [fx.f.tenantId]);
    await store(cloud, fx.f.tenantId, doc(here, { date: '2026-12-28', id: 'DAY' }, (d) => {
      d.deliveries = { unpriced_receipts: 0, items: bought };
      if (items !== null) d.stock = { at: 77, dishes_left_out: 2, items };
      patch?.(d);
    }));
  };
  const limit = async (id: string, unit: 'g' | 'ml' | 'piece', o: { max?: number; days?: number }) => {
    const url = `/v1/admin/stock-items/${id}/branches/${here}/ordering`;
    const { version } = (await cloud.app.inject({ method: 'GET', url, headers: owner(fx.f).headers })).json().data.ordering;
    const payload = { expected_version: version, stock_unit: unit, min_qty: o.max === undefined ? null : 0, max_qty: o.max ?? null, safety_bp: null, keep_days: o.days ?? null, suppliers: [] };
    const r = await cloud.app.inject({ method: 'PUT', url, headers: owner(fx.f).headers, payload });
    expect(r.statusCode, r.body).toBe(200);
  };
  const get = (branch: string, token?: string) => cloud.app.inject({ method: 'GET', url: `/v1/admin/stock-money?branch_id=${branch}`, headers: owner(fx.f, token).headers });
  const read = async (): Promise<StockMoneyData> => {
    const r = await get(here);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data as StockMoneyData;
  };

  it("[T-25] O-46's own page: mutton 3 days, oil at most 20 l, rice without a limit; the sum is its rows", async () => {
    await limit(mutton, 'g', { days: 3 });
    await limit(oil, 'ml', { max: 20_000 });
    await push(
      [held(oil, 26_000, 28_000, { stock_unit: 'ml' }), held(rice, 100_000, 70_000), held(mutton, 60_000, 84_000)],
      [paid(mutton, 200_000, 1_000, '2026-12-26'), paid(oil, 500_000, 10_000, '2026-12-20', { stock_unit: 'ml' }), paid(rice, 30_000, 1_000, '2026-12-01')],
    );
    const data = await read();
    expect(data).toMatchObject({ branch_id: here, at: 77, not_live_since: null, dishes_left_out: 2, sum_minor: 8_700_000, sum_unpriced: 0, sum_maybe_less_minor: 0, limited: 2, not_known: [] });
    expect(data.above).toEqual([
      { stock_item_id: mutton, name: 'Mutton', stock_unit: 'g', there: 60_000, counted: '2026-12-26', use: 'known', days: 10, per_day: 6_000, more_used: false, limit: { days: 3 }, too_much: 42_000, too_much_minor: 8_400_000, all_minor: 12_000_000, rate: { business_date: '2026-12-26', rate_minor: 200_000 } },
      { stock_item_id: oil, name: 'Oil', stock_unit: 'ml', there: 26_000, counted: '2026-12-26', use: 'known', days: 13, per_day: 2_000, more_used: false, limit: { max: 20_000 }, too_much: 6_000, too_much_minor: 300_000, all_minor: 1_300_000, rate: { business_date: '2026-12-20', rate_minor: 50_000 } },
    ]);
    expect(data.no_limit).toMatchObject([{ name: 'Rice', days: 20, per_day: 5_000, all_minor: 3_000_000, limit: null }]);
  });

  it('[T-25, O-45] "At most" wins over the days; typed in another unit it is not read, and the days are', async () => {
    await limit(mutton, 'g', { max: 50_000, days: 3 });
    await push([held(mutton, 60_000, 84_000)]);
    expect((await read()).above).toMatchObject([{ limit: { max: 50_000 }, too_much: 10_000 }]);
    await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'piece' WHERE stock_item_id = $1`, [mutton]);
    await push([held(mutton, 60, 84, { stock_unit: 'piece' })]);
    expect((await read()).above).toMatchObject([{ limit: { days: 3 }, too_much: 42 }]);
    await limit(mutton, 'piece', {});
    await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'g' WHERE stock_item_id = $1`, [mutton]);
    await limit(mutton, 'g', { max: 50_000 });
    await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'piece' WHERE stock_item_id = $1`, [mutton]);
    expect(await read()).toMatchObject({ above: [], limited: 0, no_limit: [{ limit: null, there: 60 }] });
  });

  it('[T-25, O-45] a limit in days without a recipe, or with 6 sale days, stands under "No limit set" and is not counted; not used at all is all too much', async () => {
    for (const id of [mutton, oil, rice]) await limit(id, id === oil ? 'ml' : 'g', { days: 3 });
    await push([held(mutton, 60_000, 84_000, { sale_days: 6 }), held(oil, 26_000, null, { stock_unit: 'ml' }), held(rice, 100_000, 0)]);
    const data = await read();
    expect(data.no_limit.map((r) => [r.name, r.use, r.days, r.per_day])).toEqual([['Mutton', 'few_days', null, null], ['Oil', 'not_known', null, null]]);
    expect(data.above).toMatchObject([{ name: 'Rice', use: 'known', days: null, per_day: 0, too_much: 100_000 }]);
    expect(data.limited).toBe(1);
  });

  it('[P9-01, O-46] used 0 beside a dish without a complete recipe: "not known", under "No limit set", out of the sum and of the number; "At most" still counts, and may be less', async () => {
    const none = (id: string) => held(id, 8_000, 0, { more_used: true });
    await limit(mutton, 'g', { days: 3 });
    await push([none(mutton)], [paid(mutton, 250_000, 1_000, '2026-12-01')]);
    expect(await read()).toMatchObject({ above: [], sum_minor: null, limited: 0, no_limit: [{ use: 'not_known', days: null, per_day: null, more_used: true, limit: null, all_minor: 2_000_000 }] });
    await limit(mutton, 'g', { max: 5_000 });
    expect(await read()).toMatchObject({ above: [{ use: 'not_known', too_much: 3_000, more_used: true }], sum_minor: 750_000, sum_maybe_less_minor: 750_000, limited: 1 });
  });

  it('[O-46, O-47] without a rate: no rupees, never 0, last in the list and named beside the sum; the charged quantity; a rate of another unit', async () => {
    for (const id of [mutton, rice]) await limit(id, 'g', { max: 1_000 });
    await limit(oil, 'ml', { max: 1_000 });
    await push([held(mutton, 60_000, 84_000), held(rice, 2_000, 0), held(oil, 2_000, 0, { stock_unit: 'ml' })], [paid(rice, 30_000, 500, '2026-12-01', { billed_qty: 1_000 }), paid(mutton, 100, 1, '2026-12-01', { stock_unit: 'piece' })]);
    const data = await read();
    expect(data).toMatchObject({ sum_minor: 30_000, sum_unpriced: 2 });
    expect(data.above.map((r) => [r.name, r.too_much_minor, r.rate?.rate_minor ?? null])).toEqual([['Rice', 30_000, 30_000], ['Mutton', null, null], ['Oil', null, null]]);
    await push([held(mutton, 60_000, 84_000)]);
    expect(await read()).toMatchObject({ sum_minor: null, sum_unpriced: 1 });
  });

  it('[O-47] how much of the sum stands on a count whose later use is not known; more is used than the figures say', async () => {
    await limit(mutton, 'g', { max: 1_000 });
    await limit(rice, 'g', { max: 1_000 });
    await push([held(mutton, 3_000, null), held(rice, 2_000, 14_000, { more_used: true })], [paid(mutton, 100_000, 1_000, '2026-12-01'), paid(rice, 10_000, 1_000, '2026-12-01')]);
    expect(await read()).toMatchObject({ sum_minor: 210_000, sum_maybe_less_minor: 200_000, above: [{ use: 'not_known', more_used: false }, { use: 'known', more_used: true }] });
  });

  it('[O-44, O-47] not known with its reason, by name; the unit the cloud has now is another one; put away or unknown items are left out', async () => {
    await limit(rice, 'g', { max: 1 });
    await push([held(rice, null, 5, { why: 'old' }), held(mutton, null, null, { why: 'never', counted: null }), held(oil, 5, 5), held('GONE', 5, 5)]);
    const data = await read();
    expect(data.not_known).toEqual([{ stock_item_id: mutton, name: 'Mutton', why: 'never' }, { stock_item_id: oil, name: 'Oil', why: 'unit' }, { stock_item_id: rice, name: 'Rice', why: 'old' }]);
    expect(data).toMatchObject({ above: [], no_limit: [], limited: 0 });
    await cloud.pool.query('UPDATE stock_items SET archived_at = 1 WHERE stock_item_id = $1', [mutton]);
    expect((await read()).not_known.map((i) => i.name)).toEqual(['Oil', 'Rice']);
  });

  it('[T-26] not sent: no time and no lists; and when the branch last reported while it is not live', async () => {
    expect(await read()).toMatchObject({ at: null, above: [], no_limit: [], not_known: [], sum_minor: null });
    await push(null);
    expect((await read()).at).toBeNull();
    await push([], [], (d) => { d.meta.closed = false; });
    const sync = { last_push_at: T - 2 * MIN, last_hub_time: 88, open_business_day_id: 'DAY', open_as_of: 88 };
    await setSync(cloud, fx.f.tenantId, here, sync);
    expect(await read()).toMatchObject({ at: 77, not_live_since: null });
    await setSync(cloud, fx.f.tenantId, here, { ...sync, last_push_at: T - 4 * MIN });
    expect((await read()).not_live_since).toBe(88);
  });

  it("[T-27, T-29] another branch's person is refused; 3 statements with none and with 200 items; the read writes nothing", async () => {
    await push([]);
    await read();
    const none = counter.count;
    await limit(mutton, 'g', { days: 3 });
    await push([held(mutton, 60_000, 84_000), ...Array.from({ length: 199 }, (_, n) => held(`X${n}`, 1, 1))]);
    const rows = async () => (await cloud.pool.query(`SELECT (SELECT jsonb_agg(o ORDER BY o.stock_item_id) FROM stock_item_ordering o) AS o, (SELECT jsonb_agg(b.config_version ORDER BY b.branch_id) FROM branches b) AS v, (SELECT count(*) FROM config_audit) AS a`)).rows;
    const before = await rows();
    await read();
    expect([none, counter.count]).toEqual([3, 3]);
    expect(await rows()).toEqual(before);
    await cloud.pool.query('UPDATE owner_users SET allowed_branch_ids = $2 WHERE user_id = $1', [fx.f.userId, [fx.f.branches[1]]]);
    const r = await get(here, fx.f.tokenFor([fx.f.branches[1]]));
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'BRANCH_NOT_FOUND']);
    expect((await get(fx.f.other.branchId)).statusCode).toBe(404);
  });
});
