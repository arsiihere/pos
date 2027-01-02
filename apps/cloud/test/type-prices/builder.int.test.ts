import { typePricer } from '@pos/domain';
import { BranchConfigSnapshotSchemaV4, configForType, ORDER_TYPES_PRICED, type PutTypePricesBody, type TypePricesData } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 20 §3, §4: the builder writes final prices, only those that differ. The menu is the spec's example; every name and price
// is invented.
const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };
const rs = (n: number) => n * 100;

describe('[20 §4] type_prices in the snapshot', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let f: RestaurantFixture;
  let here: string;
  let there: string;
  beforeAll(async () => {
    cloud = await createTestCloud();
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  const q = (sql: string, params: unknown[] = []) => cloud.pool.query(sql, [f.tenantId, ...params]);

  beforeEach(async () => {
    f = await restaurantFixture(cloud);
    [here, there] = f.branches;
    await q(
      `INSERT INTO categories (tenant_id, category_id, name, sort_order, created_at, updated_at)
       SELECT $1, c, c, n, 0, 0 FROM unnest(ARRAY['KARAHI','DRINKS','TANDOOR','DEALS','BBQ','FISH']) WITH ORDINALITY AS u (c, n)`,
    );
    await q(
      `INSERT INTO menu_items (tenant_id, item_id, category_id, name, price_minor, sale_unit, stock_unit, requires_weighing, serve_mode, cook_time_ms, created_at, updated_at)
       SELECT $1, i, c, i, p, u, u, u = 'g', 'immediate', 60000, 0, 0
         FROM (VALUES ('Karahi','KARAHI',120000,'piece'), ('Cola','DRINKS',15000,'piece'), ('Naan','TANDOOR',3500,'piece'), ('Roti','TANDOOR',1400,'piece'),
                      ('Tikka','BBQ',40000,'piece'), ('Fish','FISH',234500,'g')) AS v (i, c, p, u)`,
    );
    for (const branch of [here, there]) {
      await q(
        `INSERT INTO stations (tenant_id, branch_id, station_id, point_id, name, station_type, capacity, created_at, updated_at)
         VALUES ($1, $2, 'ST-' || $2, (SELECT point_id FROM points WHERE tenant_id = $1 AND branch_id = $2 AND name = 'Pass'), 'Kitchen', 'slot', 4, 0, 0)`,
        [branch],
      );
      await q(`INSERT INTO item_routes (tenant_id, branch_id, item_id, station_id, updated_at) SELECT tenant_id, $2, item_id, 'ST-' || $2, 0 FROM menu_items WHERE tenant_id = $1`, [branch]);
    }
    await q(`UPDATE item_routes SET price_minor_override = 130000 WHERE tenant_id = $1 AND branch_id = $2 AND item_id = 'Karahi'`, [there]);
    await q(`INSERT INTO modifier_groups (tenant_id, modifier_group_id, name, min_choices, max_choices, created_at, updated_at) VALUES ($1, 'EXTRAS', 'Extras', 0, 5, 0, 0)`);
    await q(
      `INSERT INTO modifier_options (tenant_id, option_id, modifier_group_id, name, price_minor, linked_item_id, sort_order)
       VALUES ($1, 'cheese', 'EXTRAS', 'Extra cheese', 5000, NULL, 1), ($1, 'x-naan', 'EXTRAS', 'Extra naan', NULL, 'Naan', 2),
              ($1, 'x-cola', 'EXTRAS', 'Extra cola', NULL, 'Cola', 3), ($1, 'no-onion', 'EXTRAS', 'No onion', 0, NULL, 4)`,
    );
    await q(`INSERT INTO modifier_group_links (tenant_id, modifier_group_id, target_kind, target_id, mode) VALUES ($1, 'EXTRAS', 'item', 'Karahi', 'attach')`);
    await q(`INSERT INTO deals (tenant_id, deal_id, category_id, name, price_minor, created_at, updated_at) VALUES ($1, 'Family', 'DEALS', 'Family', 240000, 0, 0), ($1, 'Grill', 'BBQ', 'Grill', 100000, 0, 0)`);
    await q(`INSERT INTO deal_parts (tenant_id, deal_part_id, deal_id, quantity) VALUES ($1, 'F1', 'Family', 1), ($1, 'G1', 'Grill', 1)`);
    await q(
      `INSERT INTO deal_part_choices (tenant_id, deal_part_id, item_id, extra_price_minor, sort_order)
       VALUES ($1, 'F1', 'Karahi', 0, 1), ($1, 'F1', 'Tikka', 10000, 2), ($1, 'G1', 'Tikka', 0, 1), ($1, 'G1', 'Karahi', 10000, 2)`,
    );
    await q(`INSERT INTO deal_branches (tenant_id, branch_id, deal_id, updated_at) SELECT $1, b, d, 0 FROM unnest($2::text[]) b, unnest(ARRAY['Family','Grill']) d`, [[here, there]]);
  });

  const snapshot = async (branch = here) => {
    const client = await cloud.pool.connect();
    try {
      counter.reset();
      const wire = await buildSnapshot(client, Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) }), branch, HEADER);
      return { wire, statements: counter.count, config: BranchConfigSnapshotSchemaV4.parse(wire) };
    } finally {
      client.release();
    }
  };
  const read = async (branch = here): Promise<TypePricesData> =>
    (await cloud.app.inject({ method: 'GET', url: `/v1/admin/type-prices?branch_id=${branch}`, headers: owner(f).headers })).json().data;
  const save = async (set: Pick<PutTypePricesBody, 'percents' | 'fixed'>, branch = here) => {
    const r = await cloud.app.inject({ method: 'PUT', url: '/v1/admin/type-prices', headers: owner(f).headers, payload: { branch_id: branch, version: (await read(branch)).version, ...set } });
    expect(r.statusCode, r.body).toBe(200);
  };
  const EXAMPLE: Pick<PutTypePricesBody, 'percents' | 'fixed'> = {
    percents: [
      { order_type: 'delivery', category_id: null, percent_bp: 1000 },
      { order_type: 'delivery', category_id: 'DRINKS', percent_bp: 0 },
      { order_type: 'delivery', category_id: 'BBQ', percent_bp: 1500 },
    ],
    fixed: [{ order_type: 'delivery', kind: 'deal', ref_id: 'Family', price_minor: rs(2500) }],
  };

  it("the spec's example: final prices, only those that differ, only this branch and this type", async () => {
    const before = await snapshot();
    expect('type_prices' in before.wire).toBe(false);
    await save(EXAMPLE);
    const after = await snapshot();
    expect(after.wire.type_prices).toEqual({
      delivery: {
        items: { Karahi: rs(1320), Naan: rs(39), Roti: rs(15), Tikka: rs(460), Fish: rs(2580) },
        options: { cheese: rs(55), 'x-naan': rs(39) },
        deals: { Family: rs(2500), Grill: rs(1150) },
        surcharges: { G1: { Karahi: rs(115) } }, // P-9: Family is fixed, its surcharge stays
      },
    });
    // the menu prices and everything else are untouched
    const rest = { ...after.wire };
    delete rest.type_prices;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(before.wire));
    expect(after.statements).toBe(before.statements);
    expect('type_prices' in (await snapshot(there)).wire).toBe(false);
  });

  it("another branch's own menu price is what its percentage counts on", async () => {
    await save({ percents: [{ order_type: 'takeaway', category_id: 'KARAHI', percent_bp: -1000 }], fixed: [] }, there);
    expect((await snapshot(there)).wire.type_prices).toEqual({ takeaway: { items: { Karahi: rs(1170) } } });
  });

  it('percentages that change no price leave no key; nor does what sleeps, until it is back', async () => {
    await save({ percents: [{ order_type: 'delivery', category_id: 'DRINKS', percent_bp: 0 }, { order_type: 'parking', category_id: 'DRINKS', percent_bp: 10 }], fixed: [{ order_type: 'parking', kind: 'item', ref_id: 'Roti', price_minor: rs(14) }] });
    expect('type_prices' in (await snapshot()).wire).toBe(false); // 150.15 is 150
    await save({ percents: [], fixed: [{ order_type: 'parking', kind: 'item', ref_id: 'Roti', price_minor: rs(20) }] });
    await q(`UPDATE menu_items SET archived_at = 1 WHERE tenant_id = $1 AND item_id = 'Roti'`);
    expect('type_prices' in (await snapshot()).wire).toBe(false);
    await q(`UPDATE menu_items SET archived_at = NULL WHERE tenant_id = $1`);
    expect((await snapshot()).wire.type_prices).toEqual({ parking: { items: { Roti: rs(20) } } });
  });

  it("300 things: every price the hub reads is the owner page's own number, for all four types", async () => {
    await q(
      `INSERT INTO menu_items (tenant_id, item_id, category_id, name, price_minor, serve_mode, cook_time_ms, created_at, updated_at)
       SELECT $1, 'M' || n, (ARRAY['KARAHI','DRINKS','TANDOOR','BBQ'])[1 + n % 4], 'M' || n, (n * 7919) % 300000, 'immediate', 60000, 0, 0 FROM generate_series(1, 300) AS n`,
    );
    await q(`INSERT INTO item_routes (tenant_id, branch_id, item_id, station_id, price_minor_override, updated_at) SELECT $1, $2, 'M' || n, 'ST-' || $2, CASE WHEN n % 5 = 0 THEN n * 101 END, 0 FROM generate_series(1, 300) AS n`, [here]);
    const fixed = ORDER_TYPES_PRICED.flatMap((order_type, t) => Array.from({ length: 20 }, (_, i) => ({ order_type, kind: 'item' as const, ref_id: `M${i * 13 + t + 1}`, price_minor: i * 77 })));
    await save({
      percents: [...EXAMPLE.percents, { order_type: 'parking', category_id: null, percent_bp: 530 }, { order_type: 'takeaway', category_id: 'TANDOOR', percent_bp: -2500 }, { order_type: 'dine_in', category_id: null, percent_bp: 70 }],
      fixed: [...EXAMPLE.fixed, ...fixed, { order_type: 'parking', kind: 'option', ref_id: 'x-naan', price_minor: 1_234 }],
    });
    const [page, { config, statements }] = [await read(), await snapshot()];
    expect(statements).toBe(35);
    const pricer = typePricer(page, 2);
    const things = (kind: string) => page.things.filter((t) => t.kind === kind);
    const itemOf = new Map(things('item').map((t) => [t.ref_id, { item_id: t.ref_id, category_id: t.category_id!, menu_minor: t.menu_minor }]));
    expect(itemOf.size).toBe(306);
    for (const type of ORDER_TYPES_PRICED) {
      const hub = configForType(config, type);
      expect(Object.fromEntries(hub.items.map((i) => [i.item_id, i.price_minor]))).toEqual(Object.fromEntries([...itemOf].map(([id, i]) => [id, pricer.item(type, i).price_minor])));
      expect(hub.modifier_groups[0]!.options.map((o) => [o.option_id, o.price_minor])).toEqual(
        things('option').map((t) => [t.ref_id, pricer.option(type, { option_id: t.ref_id, menu_minor: t.menu_minor }, t.follows_item_id === null ? null : itemOf.get(t.follows_item_id)!).price_minor]),
      );
      const deals = new Map(things('deal').map((t) => [t.ref_id, { deal_id: t.ref_id, category_id: t.category_id!, menu_minor: t.menu_minor }]));
      expect(Object.fromEntries(hub.deals.map((d) => [d.deal_id, d.price_minor]))).toEqual(Object.fromEntries([...deals].map(([id, d]) => [id, pricer.deal(type, d).price_minor])));
      for (const s of page.surcharges) {
        const choice = hub.deals.find((d) => d.deal_id === s.deal_id)!.parts.find((p) => p.deal_part_id === s.deal_part_id)!.choices.find((c) => c.item_id === s.item_id)!;
        expect(choice.extra_price_minor).toBe(pricer.surcharge(type, deals.get(s.deal_id)!, s.menu_minor));
      }
    }
  });
});
