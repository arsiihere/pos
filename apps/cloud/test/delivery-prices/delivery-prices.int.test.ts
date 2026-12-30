import type { OwnerDeliveries, OwnerDeliveryLine } from '@pos/domain';
import type { DeliveryPricesData, InventoryDetail } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inventoryFixture, type InventoryFixture } from '../inventory/fixtures';
import { doc, setSync, store } from '../owner-view/reads-helpers';
import { pgCounter } from '../helpers/pg-counter';
import { owner } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 08 v1.4.9 Part D §3.7 (08e Phase 6; story S-6), §10.2 tests 87 – 90, 92: the owner's read of the delivery prices, "Keep
// my price", what an every-branch price does not reach, dearer and cheaper, and the setting. Beef is in g.
const T = 1_761_000_000_000;
const HOUR = 3_600_000;
const DATE = '2026-12-28';

describe('08 v1.4.9 delivery prices', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let fx: InventoryFixture;
  let beef: string;
  let here: string;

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
    beef = fx.ids.beef;
    here = fx.lakeCity;
  });

  // ---------------------------------------------------------------------------------------------- steps

  const line = (amount_minor: number, more: Partial<OwnerDeliveryLine> = {}): OwnerDeliveryLine => ({ receipt_event_id: 'E1', line_no: 1, business_date: DATE, amount_minor, qty_stock_units: 1_000, supplier: 'Karim Meat', ...more });
  type Item = OwnerDeliveries['items'][number];
  const item = (newest: OwnerDeliveryLine, more: Partial<Item> = {}): Item => ({ stock_item_id: beef, stock_unit: 'g', newest, before: null, before_same_supplier: false, ...more });
  /** a token of now: the tests move the clock by weeks */
  const as = (token?: string) => owner(fx.f, token ?? fx.f.tokenFor([...fx.f.branches]));
  /** the hub pushed this list, in the document of `date` */
  const push = async (items: Item[] | null, o: { date?: string; id?: string; seq?: number; generation?: number; branch?: string; unpriced?: number } = {}) => {
    const id = o.id ?? 'DAY';
    await cloud.pool.query('DELETE FROM owner_days WHERE business_day_id = $1', [id]);
    await store(cloud, fx.f.tenantId, doc(o.branch ?? here, { date: o.date ?? DATE, id, ...(o.seq === undefined ? {} : { seq: o.seq }) }, (d) => {
      if (items !== null) d.deliveries = { unpriced_receipts: o.unpriced ?? 0, items };
    }), o.generation);
  };
  const get = (branch: string, token?: string) => cloud.app.inject({ method: 'GET', url: `/v1/admin/delivery-prices?branch_id=${branch}`, headers: as(token).headers });
  const read = async (branch = here, token?: string): Promise<DeliveryPricesData> => {
    const r = await get(branch, token);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data as DeliveryPricesData;
  };
  const first = async (branch?: string) => (await read(branch)).items[0]!;
  const price = async (minor: number, branch_id: string | null = null, o: { id?: string; hours?: number } = {}) => {
    const payload = { kind: branch_id === null ? 'manual' : 'market_rate', branch_id, ...(branch_id === null ? {} : { valid_for_hours: o.hours ?? 720 }), unit_name: 'kg', price_minor: minor };
    const r = await cloud.app.inject({ method: 'POST', url: `/v1/admin/stock-items/${o.id ?? beef}/prices`, ...as(), payload });
    expect(r.statusCode, r.body).toBe(201);
    return (r.json().data as { price: { price_id: string } }).price.price_id;
  };
  const tryKeep = (payload: object, token?: string) => cloud.app.inject({ method: 'PUT', url: '/v1/admin/delivery-prices/keep', headers: as(token).headers, payload });
  /** Keep what the page shows now */
  const keep = async (branch = here) => {
    const i = await first(branch);
    const body = { branch_id: branch, stock_item_id: i.stock_item_id, receipt_event_id: i.newest.receipt_event_id, line_no: i.newest.line_no, amount_minor: i.newest.amount_minor, price_id: i.set_price?.price_id ?? null };
    const r = await tryKeep(body);
    expect(r.statusCode, r.body).toBe(200);
    return body;
  };
  const later = (ms = HOUR) => cloud.clock.set(cloud.clock.branchNow() + ms);
  /** an owner of the first branch only */
  const limited = async () => {
    await cloud.pool.query('UPDATE owner_users SET allowed_branch_ids = $2 WHERE user_id = $1', [fx.f.userId, [here]]);
    return fx.f.tokenFor([here]);
  };

  // ================================================================================================ 87

  it('[08 #87] a question with its set price; as of the open day or the last push', async () => {
    const id = await price(70_000);
    await push([item(line(80_000))], { unpriced: 2 });
    const data = await read();
    expect(data).toMatchObject({ can_edit_tenant: true, branch_id: here, earlier_hub: false, alert_bp: 500, unpriced_receipts: 2, branch_rates: [] });
    expect(data.items).toEqual([
      {
        stock_item_id: beef, name: 'Beef', stock_unit: 'g',
        newest: { receipt_event_id: 'E1', line_no: 1, business_date: DATE, amount_minor: '80000', qty_stock_units: '1000', supplier: 'Karim Meat' },
        before: null, before_same_supplier: false, change_bp: null, effect_minor: null,
        set_price: { price_id: id, display_per: { unit: 'kg', minor: '70000', below_one_minor: false }, scope: 'every_branch', valid_until_at: null },
        gap_bp: 1429, ask: 'price_differs', kept: false,
      },
    ]);
    await setSync(cloud, fx.f.tenantId, here, { last_push_at: 5, last_hub_time: 5, open_business_day_id: 'DAY', open_as_of: 99 });
    expect((await read()).as_of).toBe(99);
  });

  it('[08 #87] the newest visible document: two sessions on a date, an earlier hub, one without the list, none', async () => {
    expect(await read()).toMatchObject({ as_of: null, items: [], unpriced_receipts: 0 });
    await push([item(line(80_000))], { id: 'S1', seq: 1 });
    await push([item(line(90_000))], { id: 'S2', seq: 2 });
    expect((await first()).newest.amount_minor).toBe('90000');
    await setSync(cloud, fx.f.tenantId, here, { generation: 2, last_push_at: 5, last_hub_time: 5 });
    expect(await read()).toMatchObject({ earlier_hub: true, items: [{ ask: 'no_price' }] });
    await push(null, { id: 'S3', date: '2026-12-29', generation: 2 });
    expect(await read()).toMatchObject({ as_of: null, earlier_hub: false, items: [] }); // never "all match" where nothing was compared
  });

  it('[08 #87] archived, unknown and re-united items are skipped; 8 statements for 1 and for 200', async () => {
    await push([item(line(80_000)), item(line(1), { stock_item_id: 'GONE' }), item(line(1), { stock_item_id: fx.ids.ghee, stock_unit: 'ml' }), item(line(1), { stock_item_id: fx.ids.payeRaw })]);
    await cloud.pool.query('UPDATE stock_items SET archived_at = 1 WHERE stock_item_id = $1', [fx.ids.payeRaw]);
    expect((await read()).items.map((i) => i.stock_item_id)).toEqual([beef]);
    const one = counter.count;
    await push([item(line(80_000)), ...Array.from({ length: 199 }, (_, n) => item(line(1), { stock_item_id: `X${n}` }))]);
    await read();
    expect([one, counter.count]).toEqual([8, 8]); // ⚠️ 15 v0.4 O-43: + the suppliers' names
  });

  it('[15 v0.3 O-37] the last 7 dates: how many deliveries, how many without an order before; an older hub\'s day is not known, never 0', async () => {
    const day = (date: string, id: string, seq: number, purchases?: { received: number; without_order: number }) =>
      store(cloud, fx.f.tenantId, doc(here, { date, id, seq }, (d) => {
        d.deliveries = { unpriced_receipts: 0, items: [] };
        if (purchases !== undefined) d.purchases = purchases;
      }));
    await day('2026-12-27', 'D27', 27);
    expect((await read()).purchases).toBeNull();
    await day('2026-12-21', 'D21', 21, { received: 100, without_order: 100 }); // the 8th date
    await day('2026-12-22', 'D22', 22, { received: 9, without_order: 2 });
    await day('2026-12-28', 'D28', 28, { received: 5, without_order: 1 });
    await day('2026-12-28', 'D28B', 29, { received: 1, without_order: 0 }); // two sessions on one date
    expect((await read()).purchases).toEqual({ received: 15, without_order: 3, unknown_days: 1 });
  });

  it('[08 #87] an owner of some branches sees it without the right and without the others\' rates; another branch is not theirs', async () => {
    await price(70_000);
    await price(80_000, fx.f.branches[1]);
    await push([item(line(80_000))]);
    expect((await read()).branch_rates).toHaveLength(1);
    const token = await limited();
    expect(await read(here, token)).toMatchObject({ can_edit_tenant: false, branch_rates: [], items: [{ ask: 'price_differs' }] });
    expect((await get(fx.f.branches[1], token)).statusCode).toBe(404);
    expect((await get(fx.f.other.branchId)).json().error.code).toBe('BRANCH_NOT_FOUND');
    const body = { branch_id: here, stock_item_id: beef, receipt_event_id: 'E1', line_no: 1, amount_minor: '80000', price_id: null };
    expect((await tryKeep(body, token)).statusCode).toBe(403);
  });

  // ================================================================================================ 88

  it('[08 #88] Keep is silent until something changes: a new delivery, a corrected amount, a new price', async () => {
    await price(70_000);
    await push([item(line(80_000))]);
    later();
    await keep();
    await keep(); // the same answer twice is the same row
    expect((await cloud.pool.query('SELECT count(*)::int AS n FROM delivery_price_keeps')).rows[0].n).toBe(1);
    expect(await first()).toMatchObject({ ask: 'price_differs', kept: true });
    await push([item(line(80_000, { receipt_event_id: 'E2' }))]);
    expect((await first()).kept).toBe(false);
    await push([item(line(81_000))]);
    expect((await first()).kept).toBe(false);
    await push([item(line(80_000))]);
    expect((await first()).kept).toBe(true);
    later();
    await price(71_000);
    expect(await first()).toMatchObject({ ask: 'price_differs', kept: false });
  });

  it('[08 #88] a rate that came and ended since the Keep asks again, although the old price is back', async () => {
    await price(70_000);
    await push([item(line(80_000))]);
    later();
    await keep();
    later();
    await price(79_000, here, { hours: 1 });
    expect((await first()).ask).toBeNull();
    later(2 * HOUR);
    expect(await first()).toMatchObject({ ask: 'price_differs', kept: false, set_price: { scope: 'every_branch' } });
  });

  it('[08 #88] a kept own rate stays silent after an every-branch price; when it ends the question is back; another branch is untouched', async () => {
    const other = fx.f.branches[1];
    await price(70_000);
    await price(70_000, here, { hours: 10 });
    await push([item(line(80_000))]);
    await push([item(line(80_000))], { id: 'OTHER', branch: other });
    later();
    await keep();
    expect((await first(other)).kept).toBe(false);
    later();
    await price(60_000);
    expect((await first()).kept).toBe(true);
    later(10 * HOUR);
    expect(await first()).toMatchObject({ ask: 'price_differs', kept: false });
  });

  it('[08 #88] no price kept ("Not now"), then a price: asks when it differs', async () => {
    await push([item(line(80_000))]);
    expect(await first()).toMatchObject({ ask: 'no_price', set_price: null, gap_bp: null });
    expect((await keep()).price_id).toBeNull();
    expect((await first()).kept).toBe(true);
    later();
    await price(70_000);
    expect(await first()).toMatchObject({ ask: 'price_differs', kept: false });
  });

  it('[08 #88] what a Keep refuses, and its audit row', async () => {
    const mine = await price(70_000);
    const foreign = await price(5_000, null, { id: fx.ids.ghee });
    const body = { branch_id: here, stock_item_id: beef, receipt_event_id: 'E1', line_no: 1, amount_minor: '80000', price_id: mine };
    for (const [bad, status] of [[{ stock_item_id: 'GONE' }, 404], [{ price_id: foreign }, 404], [{ branch_id: fx.f.other.branchId }, 404], [{ amount_minor: '-1' }, 400], [{ amount_minor: '9999999999999999' }, 400], [{ more: 1 }, 400]] as const)
      expect((await tryKeep({ ...body, ...bad })).statusCode, JSON.stringify(bad)).toBe(status);
    expect((await tryKeep(body)).json().data).toEqual({ branch_id: here, stock_item_id: beef });
    await tryKeep({ ...body, amount_minor: '81000' });
    const { rows } = await cloud.pool.query(`SELECT entity_id, branch_id, action, before, after FROM config_audit WHERE entity = 'delivery_price_keep' ORDER BY audit_id`);
    const wire = { stock_item_id: beef, receipt_event_id: 'E1', line_no: 1, amount_minor: '80000', price_id: mine };
    expect(rows).toEqual([
      { entity_id: beef, branch_id: here, action: 'update', before: null, after: wire },
      { entity_id: beef, branch_id: here, action: 'update', before: wire, after: { ...wire, amount_minor: '81000' } },
    ]);
  });

  // ================================================================================================ 89

  it('[08 #89] an update for one branch leaves the other, ends after 720 hours and asks again', async () => {
    const other = fx.f.branches[1];
    await price(70_000);
    await push([item(line(80_000))]);
    await push([item(line(80_000))], { id: 'OTHER', branch: other });
    await price(80_000, here);
    expect(await first()).toMatchObject({ ask: null, set_price: { scope: 'branch', valid_until_at: T + 720 * HOUR } });
    expect((await first(other)).ask).toBe('price_differs');
    later(720 * HOUR);
    expect((await first()).ask).toBe('price_differs');
  });

  it('[08 #89] an every-branch price names who does not hear it, once each: the rate in force, the latest end', async () => {
    const other = fx.f.branches[1];
    await price(75_000, other, { hours: 700 });
    later();
    await price(78_000, other, { hours: 10 });
    await price(76_000, here, { hours: 5 });
    await push([item(line(80_000))]);
    const want = [
      { branch_id: here, branch_name: 'Branch A', display_per: { unit: 'kg', minor: '76000', below_one_minor: false }, valid_until_at: T + 6 * HOUR },
      { branch_id: other, branch_name: 'Branch B', display_per: { unit: 'kg', minor: '78000', below_one_minor: false }, valid_until_at: T + 700 * HOUR },
    ];
    expect((await read()).branch_rates).toEqual(want.map((r) => ({ stock_item_id: beef, ...r })));
    const detail = async (token?: string) => {
      const r = await cloud.app.inject({ method: 'GET', url: `/v1/admin/stock-items/${beef}/inventory`, headers: as(token).headers });
      return (r.json().data as InventoryDetail).branch_rates;
    };
    expect(await detail()).toEqual(want);
    expect(await detail(await limited())).toEqual([]);
  });

  // ================================================================================================ 90

  it('[08 #90] dearer from the same supplier; another supplier has no percent; the same rate and day 31 are absent', async () => {
    const before = line(70_000, { receipt_event_id: 'E0', business_date: '2026-12-20', qty_stock_units: 1_000 });
    const shown = async (i: Item) => {
      await push([i]);
      const { before: b, before_same_supplier, change_bp, effect_minor } = await first();
      return [b?.amount_minor ?? null, before_same_supplier, change_bp, effect_minor];
    };
    const newest = line(400_000, { qty_stock_units: 5_000 });
    expect(await shown(item(newest, { before, before_same_supplier: true }))).toEqual(['70000', true, 1429, '50000']);
    expect(await shown(item(newest, { before }))).toEqual(['70000', false, null, null]);
    expect(await shown(item(line(350_000, { qty_stock_units: 5_000 }), { before, before_same_supplier: true }))).toEqual([null, false, null, null]);
    expect((await shown(item({ ...newest, business_date: '2026-11-28' }, { before, before_same_supplier: true })))[0]).toBe('70000'); // day 30
    expect((await shown(item({ ...newest, business_date: '2026-11-27' }, { before, before_same_supplier: true })))[0]).toBeNull(); // day 31
    expect((await first()).ask).toBe('no_price'); // the questions have no limit of days
  });

  // ================================================================================================ 92

  it('[08 #92] the setting: 500, then 0 asks nothing, 5 000; out of range 400; the hub\'s snapshot has no new key', async () => {
    await price(70_000);
    await push([item(line(80_000))]);
    const branch = async () => (await cloud.app.inject({ method: 'GET', url: `/v1/admin/branches/${here}/settings`, headers: as().headers })).json().data.branch as { version: string; receipt_price_alert_bp: number };
    const set = async (bp: number) => (await cloud.app.inject({ method: 'PATCH', url: `/v1/admin/branches/${here}/settings`, headers: as().headers, payload: { expected_version: (await branch()).version, receipt_price_alert_bp: bp } })).statusCode;
    expect((await branch()).receipt_price_alert_bp).toBe(500);
    expect([await set(-1), await set(5_001), await set(1.5)]).toEqual([400, 400, 400]);
    expect(await set(0)).toBe(200);
    expect(await read()).toMatchObject({ alert_bp: 0, items: [{ ask: null, gap_bp: 1429 }] });
    expect(await set(5_000)).toBe(200);
    expect(await first()).toMatchObject({ ask: null });
    const hub = await cloud.app.inject({ method: 'GET', url: '/v1/sync/config?config_version=0&directory_version=0', headers: { authorization: `Bearer ${fx.f.branchKey}` } });
    expect(hub.statusCode, hub.body).toBe(200);
    expect(hub.body).toContain('inventory_count_at_close');
    expect(hub.body).not.toContain('receipt_price_alert_bp');
  });
});
