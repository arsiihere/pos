import type { OwnerBoughtFrom, OwnerBuying, OwnerDay } from '@pos/domain';
import type { DeliveryPricesData } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { inventoryFixture, type InventoryFixture } from '../inventory/fixtures';
import { doc, store } from '../owner-view/reads-helpers';

// 15 v0.4 O-39 to O-43 (T-21, T-22, T-26, T-27: the cloud's half): what each supplier's goods really cost, in the answer of
// "Delivery prices". The sums are the hub's; the cloud divides, adds the names and puts them in order.
describe('[15 v0.4 O-43] the suppliers of an item beside each other', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let fx: InventoryFixture;
  let here: string;
  let beef: string;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(1_761_000_000_000);
    fx = await inventoryFixture(cloud);
    here = fx.lakeCity;
    beef = fx.ids.beef;
  });

  const supplier = async (name: string): Promise<string> => {
    const r = await cloud.app.inject({ method: 'POST', url: '/v1/admin/suppliers', headers: owner(fx.f).headers, payload: { branch_id: here, name, phone: null, cadence: 'daily', late_after_days: 1 } });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.supplier.supplier_id as string;
  };
  const from = (supplier_id: string, more: Partial<OwnerBoughtFrom> = {}): OwnerBoughtFrom => ({
    supplier_id, deliveries: 1, unpriced: 0, amount_minor: 0, came_qty: 0, good_qty: 0, bad_charged_qty: 0, back_minor: 0, let_off_minor: 0, bad_not_charged_qty: 0, last: null, orders: 0, short: 0, late: 0, no_answer: 0, ...more,
  });
  type Item = OwnerBuying['items'][number];
  const item = (suppliers: OwnerBoughtFrom[], more: Partial<Item> = {}): Item => ({ stock_item_id: beef, stock_unit: 'g', no_supplier: 0, suppliers, ...more });
  const push = async (items: Item[] | null, patch?: (d: OwnerDay) => void) => {
    await cloud.pool.query('DELETE FROM owner_days WHERE tenant_id = $1', [fx.f.tenantId]);
    await store(cloud, fx.f.tenantId, doc(here, { date: '2026-12-28', id: 'DAY' }, (d) => {
      if (items !== null) d.buying = { to: '2026-12-28', items };
      patch?.(d);
    }));
  };
  const read = async (): Promise<DeliveryPricesData> => {
    const r = await cloud.app.inject({ method: 'GET', url: `/v1/admin/delivery-prices?branch_id=${here}`, headers: owner(fx.f).headers });
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data as DeliveryPricesData;
  };

  it("[T-21, T-22] O-40's table: who brought most first, a tie by name; the last rate; one without an amount has no rate, never 0", async () => {
    const [a, b, c, d] = [await supplier('Azam Store'), await supplier('Bilal Store'), await supplier('Cheema Store'), await supplier('Dar Store')];
    await push([
      item(
        [
          from(d, { deliveries: 0, unpriced: 2, orders: 3, short: 3, no_answer: 1 }),
          from(c, { amount_minor: 680_000, came_qty: 4_000, good_qty: 3_000, bad_charged_qty: 1_000, bad_not_charged_qty: 500, last: { business_date: '2026-12-24', amount_minor: 680_000, qty: 4_000 }, orders: 3, short: 1, late: 1 }),
          from(b, { amount_minor: 800_000, came_qty: 4_000, good_qty: 4_000, back_minor: 85_000, let_off_minor: 15_000 }),
          from(a, { deliveries: 2, amount_minor: 1_800_000, came_qty: 10_000, good_qty: 10_000, last: { business_date: '2026-12-26', amount_minor: 750_000, qty: 4_000 }, orders: 2 }),
        ],
        { no_supplier: 2 },
      ),
    ]);
    const { buying } = await read();
    expect(buying).toMatchObject([{ stock_item_id: beef, name: 'Beef', stock_unit: 'g', no_supplier: 2 }]);
    expect(buying![0]!.suppliers.map((s) => [s.name, s.came_qty, s.rate_minor, s.real_rate_minor])).toEqual([
      ['Azam Store', 10_000, 180_000, 180_000], ['Bilal Store', 4_000, 200_000, 175_000], ['Cheema Store', 4_000, 170_000, 226_667], ['Dar Store', 0, null, null],
    ]);
    expect(buying![0]!.suppliers[0]!.last).toEqual({ business_date: '2026-12-26', rate_minor: 187_500 });
    expect(buying![0]!.suppliers[2]).toEqual({
      supplier_id: c, name: 'Cheema Store', deliveries: 1, unpriced: 0, came_qty: 4_000, rate_minor: 170_000, real_rate_minor: 226_667, bad_charged_qty: 1_000, bad_not_charged_qty: 500,
      last: { business_date: '2026-12-24', rate_minor: 170_000 }, orders: 3, short: 1, late: 1, no_answer: 0,
    });
    expect(buying![0]!.suppliers[3]).toMatchObject({ deliveries: 0, unpriced: 2, last: null, orders: 3, short: 3, no_answer: 1 });
  });

  it('[O-43] the item with the most money first; one put away or in another unit now is left out; pieces by the piece', async () => {
    const [a, b] = [await supplier('Azam Store'), await supplier('Bilal Store')];
    const two = (minor: number, qty: number) => [from(a, { amount_minor: minor, came_qty: qty, good_qty: qty }), from(b, { amount_minor: minor, came_qty: qty, good_qty: qty })];
    const { payeRaw, ghee } = fx.ids;
    await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'piece' WHERE stock_item_id = $1`, [ghee]);
    await push([item(two(100, 1_000)), item(two(6_000, 4), { stock_item_id: ghee, stock_unit: 'piece' }), item(two(9_000, 1), { stock_item_id: payeRaw, stock_unit: 'ml' }), item(two(9_000, 1), { stock_item_id: 'GONE' })]);
    const { buying } = await read();
    expect(buying!.map((i) => [i.name, i.suppliers[0]!.rate_minor])).toEqual([['Ghee', 1_500], ['Beef', 100]]);
    await cloud.pool.query('UPDATE stock_items SET archived_at = 1 WHERE stock_item_id = $1', [ghee]);
    expect((await read()).buying!.map((i) => i.name)).toEqual(['Beef']);
  });

  it('[T-27] names by id as they are today: a renamed one has the new name, one put away keeps his; an unknown one has none', async () => {
    const [a, b] = [await supplier('Azam Store'), await supplier('Bilal Store')];
    await push([item([from('NOT-HERE', { came_qty: 9 }), from(a, { came_qty: 5 }), from(b, { came_qty: 1 })])]);
    await cloud.pool.query(`UPDATE suppliers SET name = 'Zafar Store', archived_at = 1 WHERE supplier_id = $1`, [a]);
    expect((await read()).buying![0]!.suppliers.map((s) => s.name)).toEqual([null, 'Zafar Store', 'Bilal Store']);
  });

  it('[T-26] not sent is null, never an empty list; nothing to compare is an empty list; with and without the delivery prices', async () => {
    expect((await read()).buying).toBeNull(); // no day at all
    await push(null);
    expect((await read()).buying).toBeNull();
    await push([]);
    expect(await read()).toMatchObject({ as_of: null, buying: [] });
    await push(null, (d) => { d.deliveries = { unpriced_receipts: 0, items: [] }; });
    expect(await read()).toMatchObject({ as_of: expect.any(Number), buying: null });
  });

  it('8 statements with none and with 60 items of 3 suppliers', async () => {
    const ids = [await supplier('Azam Store'), await supplier('Bilal Store'), await supplier('Cheema Store')];
    await push(null);
    await read();
    const none = counter.count;
    await push(Array.from({ length: 60 }, (_, n) => item(ids.map((id) => from(id)), n === 0 ? {} : { stock_item_id: `X${n}` })));
    await read();
    expect([none, counter.count]).toEqual([8, 8]);
  });
});
