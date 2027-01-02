import type { PutTypePricesBody, TypePricesData } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, seedMenu, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 20 §4: the owner reads and saves one branch's prices by order type.
type Set = Pick<PutTypePricesBody, 'percents' | 'fixed'>;
const delivery = (category_id: string | null, percent_bp: number) => ({ order_type: 'delivery' as const, category_id, percent_bp });
const fixedFor = (kind: 'item' | 'option' | 'deal', ref_id: string, price_minor: number, order_type: 'delivery' | 'parking' = 'delivery') => ({ order_type, kind, ref_id, price_minor });

describe('[20 §4] /v1/admin/type-prices', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let f: RestaurantFixture;
  let here: string;
  let there: string;
  let bumpFails = false;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset(), beforeBump: async () => { if (bumpFails) throw new Error('stopped before the bump'); } } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  const q = (sql: string, params: unknown[] = []) => cloud.pool.query(sql, params);
  beforeEach(async () => {
    bumpFails = false;
    f = await restaurantFixture(cloud);
    [here, there] = f.branches;
    await seedMenu(cloud.pool, f, { items: 4 });
    await q(`UPDATE item_routes SET price_minor_override = 123450 WHERE tenant_id = $1 AND branch_id = $2 AND item_id = 'IT-0001'`, [f.tenantId, here]);
    await q(`INSERT INTO modifier_groups (tenant_id, modifier_group_id, name, min_choices, max_choices, created_at, updated_at) VALUES ($1, 'MG', 'Extras', 0, 5, 0, 0)`, [f.tenantId]);
    await q(
      `INSERT INTO modifier_options (tenant_id, option_id, modifier_group_id, name, price_minor, linked_item_id, sort_order)
       VALUES ($1, 'OP-CHEESE', 'MG', 'Cheese', 5000, NULL, 1), ($1, 'OP-LINK', 'MG', 'With item 2', NULL, 'IT-0002', 2),
              ($1, 'OP-LINK-OWN', 'MG', 'Item 2, own price', 4000, 'IT-0002', 3), ($1, 'OP-ELSEWHERE', 'MG', 'Of branch B', NULL, 'IT-B', 4),
              ($1, 'OP-NOT-HERE', 'MG', 'Not offered here', 100, NULL, 5)`,
      [f.tenantId],
    );
    await q(`INSERT INTO modifier_group_links (tenant_id, modifier_group_id, target_kind, target_id, mode) VALUES ($1, 'MG', 'category', 'CT-1', 'attach')`, [f.tenantId]);
    await q(`INSERT INTO modifier_option_branches (tenant_id, branch_id, option_id, is_offered, price_minor_override, updated_at) VALUES ($1, $2, 'OP-NOT-HERE', false, NULL, 0)`, [f.tenantId, here]);
    await q(`INSERT INTO deals (tenant_id, deal_id, category_id, name, price_minor, created_at, updated_at) VALUES ($1, 'DL', 'CT-2', 'Family', 240000, 0, 0), ($1, 'DL-NO', 'CT-2', 'Of branch B', 1000, 0, 0)`, [f.tenantId]);
    await q(`INSERT INTO deal_parts (tenant_id, deal_part_id, deal_id, quantity) VALUES ($1, 'PT', 'DL', 1), ($1, 'PT-NO', 'DL-NO', 1)`, [f.tenantId]);
    await q(
      `INSERT INTO deal_part_choices (tenant_id, deal_part_id, item_id, extra_price_minor, sort_order) VALUES ($1, 'PT', 'IT-0002', 0, 1), ($1, 'PT', 'IT-0003', 10000, 2), ($1, 'PT-NO', 'IT-B', 0, 1)`,
      [f.tenantId],
    );
    await q(`INSERT INTO deal_branches (tenant_id, branch_id, deal_id, updated_at) VALUES ($1, $2, 'DL', 0), ($1, $2, 'DL-NO', 0)`, [f.tenantId, here]);
  });

  const url = '/v1/admin/type-prices';
  const get = (branch = here, token?: string) => cloud.app.inject({ method: 'GET', url: `${url}?branch_id=${branch}`, headers: owner(f, token).headers });
  const read = async (branch = here): Promise<TypePricesData> => {
    const r = await get(branch);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data;
  };
  const put = (version: string, set: Partial<Set>, o: { branch?: string; token?: string; headers?: Record<string, string> } = {}) =>
    cloud.app.inject({ method: 'PUT', url, headers: o.headers ?? owner(f, o.token).headers, payload: { branch_id: o.branch ?? here, version, percents: [], fixed: [], ...set } });
  const save = async (set: Partial<Set>, branch = here): Promise<string> => {
    const r = await put((await read(branch)).version, set, { branch });
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data.version;
  };
  const error = (r: { statusCode: number; json: () => { error: { code: string; details?: unknown } } }) => [r.statusCode, r.json().error.code, r.json().error.details];
  const configVersion = async (branch = here) => Number((await q('SELECT config_version FROM branches WHERE branch_id = $1', [branch])).rows[0].config_version);
  const audits = async () => (await q(`SELECT branch_id, entity_id, action, before, after FROM config_audit WHERE entity = 'type_prices' ORDER BY at, audit_id`)).rows;

  it('what this branch sells with its own menu prices, and nothing set', async () => {
    const d = await read();
    expect(d).toMatchObject({ branch_id: here, currency_code: 'PKR', percents: [], fixed: [], sleeping: [], hub_ready: false });
    expect(d.categories.map((c) => c.name)).toEqual(['Karahi', 'Breakfast']);
    expect(d.things.map((t) => [t.kind, t.ref_id, t.category_id, t.menu_minor, t.follows_item_id])).toEqual([
      ['item', 'IT-0000', 'CT-1', 120_000, null],
      ['item', 'IT-0001', 'CT-1', 123_450, null], // the branch's own price
      ['item', 'IT-0002', 'CT-1', 50_002, null],
      ['item', 'IT-0003', 'CT-1', 50_003, null],
      ['deal', 'DL', 'CT-2', 240_000, null],
      ['option', 'OP-CHEESE', null, 5_000, null],
      ['option', 'OP-LINK', null, 50_002, 'IT-0002'],
      ['option', 'OP-LINK-OWN', null, 4_000, null],
    ]);
    expect(d.surcharges).toEqual([{ deal_id: 'DL', deal_part_id: 'PT', item_id: 'IT-0003', menu_minor: 10_000 }]);
  });

  it('a save is one branch: it comes back, one audit row with before and after, one step of the config version', async () => {
    const [v, other] = [await configVersion(), await configVersion(there)];
    const set: Set = { percents: [delivery(null, 1000), delivery('CT-2', 0)], fixed: [fixedFor('deal', 'DL', 250_000), fixedFor('option', 'OP-CHEESE', 4_550, 'parking')] };
    const version = await save(set);
    const d = await read();
    expect([d.version, d.percents, d.fixed]).toEqual([version, set.percents, set.fixed]);
    expect([await configVersion(), await configVersion(there)]).toEqual([v + 1, other]);
    expect(await audits()).toEqual([{ branch_id: here, entity_id: here, action: 'update', before: { percents: [], fixed: [] }, after: set }]);
    expect((await read(there)).percents).toEqual([]);
    // the same set again, in another order: nothing is written
    expect(await save({ percents: [...set.percents].reverse(), fixed: [...set.fixed].reverse() })).toBe(version);
    expect([await configVersion(), (await audits()).length]).toEqual([v + 1, 1]);
    // and everything taken away again
    await save({});
    expect(await read()).toMatchObject({ percents: [], fixed: [] });
    expect((await audits())[1]).toMatchObject({ before: set, after: { percents: [], fixed: [] } });
  });

  it("a type's 0 % is not stored, a category's is", async () => {
    await save({ percents: [delivery(null, 0), delivery('CT-1', 0)] });
    expect((await q('SELECT category_id, percent_bp FROM branch_type_percents')).rows).toEqual([{ category_id: 'CT-1', percent_bp: 0 }]);
    const v = await configVersion();
    await save({ percents: [delivery(null, 0), delivery('CT-1', 0)] });
    expect(await configVersion()).toBe(v);
  });

  it('409 CONFIG_STALE: the second of two owners; also at the same moment', async () => {
    const { version } = await read();
    const [a, b] = await Promise.all([put(version, { percents: [delivery(null, 1000)] }), put(version, { percents: [delivery(null, 2000)] })]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(error(a.statusCode === 409 ? a : b)).toEqual([409, 'CONFIG_STALE', { entity: 'type_prices', id: here }]);
    expect(await audits()).toHaveLength(1);
  });

  it('a thing that is archived or no longer sold here sleeps: listed, never touched by a save, back with the thing', async () => {
    const all: Set = { percents: [delivery('CT-1', 1000), delivery('CT-2', 500)], fixed: [fixedFor('deal', 'DL', 1), fixedFor('item', 'IT-0002', 2), fixedFor('item', 'IT-0003', 3), fixedFor('option', 'OP-CHEESE', 4)] };
    await save(all);
    const before = await read();
    await q(`UPDATE menu_items SET archived_at = 1 WHERE item_id = 'IT-0002'`);
    await q(`DELETE FROM item_routes WHERE item_id = 'IT-0003' AND branch_id = $1`, [here]); // with both gone the deal keeps no choice
    await q(`UPDATE modifier_options SET archived_at = 1 WHERE option_id = 'OP-CHEESE'`);
    await q(`UPDATE categories SET archived_at = 1 WHERE category_id = 'CT-2'`);
    const d = await read();
    expect(d.sleeping).toEqual([{ kind: 'category', ref_id: 'CT-2' }, { kind: 'deal', ref_id: 'DL' }, { kind: 'item', ref_id: 'IT-0002' }, { kind: 'item', ref_id: 'IT-0003' }, { kind: 'option', ref_id: 'OP-CHEESE' }]);
    expect([d.percents, d.fixed]).toEqual([[delivery('CT-1', 1000)], []]);
    // the page from before does not know that they sleep
    expect(error(await put(before.version, all))).toEqual([409, 'CONFIG_STALE', { entity: 'type_prices', id: here }]);
    // nor can a sleeping entry be typed
    expect(error(await put(d.version, { fixed: [fixedFor('item', 'IT-0002', 9)] }))).toEqual([422, 'CONFIG_REFERENCE_INVALID', { field: 'fixed.0.ref_id', reason: 'not_found' }]);
    await save({});
    expect((await q('SELECT count(*)::int AS n FROM branch_type_fixed_prices')).rows).toEqual([{ n: 4 }]);
    await q(`UPDATE menu_items SET archived_at = NULL`);
    expect((await read()).fixed).toEqual([fixedFor('deal', 'DL', 1), fixedFor('item', 'IT-0002', 2)]);
  });

  it('a category with nothing sold here, and extras that no dish here offers, sleep too: a save from the page never loses them', async () => {
    const set: Set = { percents: [delivery('CT-1', 1000), delivery('CT-2', 1500)], fixed: [fixedFor('option', 'OP-CHEESE', 4)] };
    await save(set);
    await q(`DELETE FROM deal_branches WHERE branch_id = $1`, [here]); // the only thing of Breakfast
    for (const item of ['IT-0000', 'IT-0001', 'IT-0002', 'IT-0003']) await q(`INSERT INTO modifier_group_links (tenant_id, modifier_group_id, target_kind, target_id, mode) VALUES ($1, 'MG', 'item', $2, 'detach')`, [f.tenantId, item]);
    const d = await read();
    expect([d.categories.map((c) => c.category_id), d.sleeping, d.percents, d.fixed]).toEqual([['CT-1'], [{ kind: 'category', ref_id: 'CT-2' }, { kind: 'option', ref_id: 'OP-CHEESE' }], [delivery('CT-1', 1000)], []]);
    expect(d.things.filter((x) => x.kind === 'option')).toEqual([]);
    await save({});
    await q(`DELETE FROM modifier_group_links WHERE target_kind = 'item'`);
    await q(`INSERT INTO deal_branches (tenant_id, branch_id, deal_id, updated_at) VALUES ($1, $2, 'DL', 0)`, [f.tenantId, here]);
    expect(await read()).toMatchObject({ percents: [delivery('CT-2', 1500)], fixed: set.fixed, sleeping: [] });
  });

  it('422 for what this branch does not sell, and for ids of another tenant; nothing is written', async () => {
    const { version } = await read();
    await q(`INSERT INTO categories (tenant_id, category_id, name, sort_order, created_at, updated_at) VALUES ($1, 'CT-X', 'Theirs', 1, 0, 0)`, [f.other.tenantId]);
    const invalid = (field: string) => [422, 'CONFIG_REFERENCE_INVALID', { field, reason: 'not_found' }];
    expect(error(await put(version, { percents: [delivery(null, 100), delivery('CT-X', 100)] }))).toEqual(invalid('percents.1.category_id'));
    for (const [kind, id] of [['item', 'IT-B'], ['item', 'DL'], ['option', 'OP-ELSEWHERE'], ['option', 'OP-NOT-HERE'], ['deal', 'DL-NO'], ['deal', 'nothing']] as const) {
      expect(error(await put(version, { fixed: [fixedFor(kind, id, 1)] })), id).toEqual(invalid('fixed.0.ref_id'));
    }
    expect((await read()).version).toBe(version);
    expect(await audits()).toEqual([]);
  });

  it("another tenant's branch, or one the owner may not see: 404 for both routes", async () => {
    expect((await get(f.other.branchId)).statusCode).toBe(404);
    expect((await put('v', {}, { branch: f.other.branchId })).statusCode).toBe(404);
    const onlyHere = f.tokenFor([here]);
    expect((await get(there, onlyHere)).statusCode).toBe(404);
    expect((await put('v', {}, { branch: there, token: onlyHere })).statusCode).toBe(404);
    expect((await get(here, onlyHere)).statusCode).toBe(200);
  });

  it('400 for a range, a second decimal, the same entry twice and more than 4 000 fixed prices', async () => {
    const { version } = await read();
    const many = Array.from({ length: 4_001 }, (_, i) => fixedFor('item', `I${i}`, 1));
    for (const bad of [
      { percents: [delivery(null, -9_010)] }, { percents: [delivery(null, 20_010)] }, { percents: [delivery(null, 1_005)] },
      { percents: [delivery(null, 10), delivery(null, 20)] }, { percents: [delivery('CT-1', 10), delivery('CT-1', 20)] },
      { fixed: [fixedFor('item', 'IT-0000', -1)] }, { fixed: [fixedFor('item', 'IT-0000', 1_000_000_001)] },
      { fixed: [fixedFor('item', 'IT-0000', 1), fixedFor('item', 'IT-0000', 2)] }, { fixed: many },
    ]) {
      const r = await put(version, bad);
      expect([r.statusCode, r.json().error.code], JSON.stringify(bad).slice(0, 80)).toEqual([400, 'VALIDATION_FAILED']);
    }
  });

  it('the Idempotency-Key: a lost answer may be asked for again, no key is refused', async () => {
    const { version } = await read();
    const headers = owner(f).headers;
    const [a, b] = [await put(version, { percents: [delivery(null, 1000)] }, { headers }), await put(version, { percents: [delivery(null, 1000)] }, { headers })];
    expect([a.statusCode, b.statusCode, b.headers['idempotent-replay']]).toEqual([200, 200, 'true']);
    expect(b.json()).toEqual(a.json());
    expect(await audits()).toHaveLength(1);
    expect((await put(version, {}, { headers: { authorization: headers.authorization! } })).statusCode).toBe(400);
  });

  it('all or nothing', async () => {
    const before = await read();
    bumpFails = true;
    expect((await put(before.version, { percents: [delivery(null, 1000)], fixed: [fixedFor('deal', 'DL', 1)] })).statusCode).toBe(500);
    expect(await read()).toEqual(before);
    expect(await audits()).toEqual([]);
  });

  it('300 more things, every type: the number of statements does not move, 7 to read and 16 to save at most', async () => {
    const counts = async () => {
      const d = await read();
      const reads = counter.count;
      const fixed = d.things.flatMap((t) => (['delivery', 'parking'] as const).map((type) => fixedFor(t.kind, t.ref_id, t.menu_minor + 100, type)));
      expect((await put(d.version, { percents: [delivery(null, 1000)], fixed })).statusCode).toBe(200);
      return [reads, counter.count, d.things.length];
    };
    const [reads, writes] = await counts();
    await save({});
    await q(
      `INSERT INTO menu_items (tenant_id, item_id, category_id, name, price_minor, serve_mode, cook_time_ms, created_at, updated_at)
       SELECT $1, 'MANY-' || n, 'CT-1', 'Many ' || n, 1000 * n, 'immediate', 60000, 0, 0 FROM generate_series(1, 300) AS n`,
      [f.tenantId],
    );
    await q(`INSERT INTO item_routes (tenant_id, branch_id, item_id, station_id, updated_at) SELECT $1, $2, 'MANY-' || n, 'ST-1', 0 FROM generate_series(1, 300) AS n`, [f.tenantId, here]);
    expect(await counts()).toEqual([reads, writes, 308]);
    expect(reads).toBe(7);
    expect(writes).toBeLessThanOrEqual(16);
  });
});
