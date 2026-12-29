import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { owner } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { inventoryFixture, stockItem, type InventoryFixture } from './fixtures';

// 15 v0.3 O-2 (01a row C-1): an item counted once a week. Beef is a g ingredient that is not on the daily list, ghee is.
const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };

describe('[15 v0.3 O-2] count_weekday', () => {
  let cloud: TestCloud;
  let fx: InventoryFixture;
  beforeAll(async () => {
    cloud = await createTestCloud();
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(1_761_000_000_000);
    fx = await inventoryFixture(cloud);
  }, 60_000);

  const post = (payload: object) => cloud.app.inject({ method: 'POST', url: '/v1/admin/stock-items', ...owner(fx.f), payload });
  const patch = async (id: string, changes: object) =>
    cloud.app.inject({ method: 'PATCH', url: `/v1/admin/stock-items/${id}`, ...owner(fx.f), payload: { expected_version: (await stockItem(cloud, fx.f, id)).version, ...changes } });
  const versions = async () => (await cloud.pool.query('SELECT config_version::int AS v FROM branches WHERE tenant_id = $1 ORDER BY branch_id', [fx.f.tenantId])).rows.map((r) => r.v as number);
  const snapshotItem = async (id: string) => {
    const client = await cloud.pool.connect();
    try {
      const s = await buildSnapshot(client, Object.freeze({ tenantId: fx.f.tenantId, branchIds: Object.freeze([...fx.f.branches]) }), fx.f.branches[0], HEADER);
      return (s as { inventory: { items: Array<{ stock_item_id: string }> } }).inventory.items.find((i) => i.stock_item_id === id)!;
    } finally {
      client.release();
    }
  };
  const refusal = { code: 'VALIDATION_FAILED', details: { issues: [expect.objectContaining({ path: 'count_weekday' })] } };

  it('create, change and clear: in the answer, the version, the audit and the snapshot; without a day the key is absent', async () => {
    const made = await post({ name: 'Weekly spice', stock_unit: 'g', kind: 'ingredient', count_weekday: 1 });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json().data.stock_item.count_weekday).toBe(1);

    const before = await stockItem(cloud, fx.f, fx.ids.beef);
    expect(before.count_weekday).toBeNull();
    expect(await snapshotItem(fx.ids.beef)).not.toHaveProperty('count_weekday');
    const v = await versions();
    const set = await patch(fx.ids.beef, { count_weekday: 7 });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json().data.stock_item).toMatchObject({ count_weekday: 7, is_a_item: false });
    expect(set.json().data.stock_item.version).not.toBe(before.version);
    expect(await versions()).toEqual(v.map((x) => x + 1));
    expect(await snapshotItem(fx.ids.beef)).toMatchObject({ count_weekday: 7 });
    const audit = await cloud.pool.query(`SELECT before, after FROM config_audit WHERE entity_id = $1 ORDER BY audit_id DESC LIMIT 1`, [fx.ids.beef]);
    expect(audit.rows[0]).toMatchObject({ before: { count_weekday: null }, after: { count_weekday: 7 } });

    const cleared = await patch(fx.ids.beef, { count_weekday: null });
    expect(cleared.json().data.stock_item).toMatchObject({ count_weekday: null, version: before.version });
    expect(await snapshotItem(fx.ids.beef)).not.toHaveProperty('count_weekday');
  });

  it('never with the daily list, never on a prepared item, only 1 – 7: 400 and nothing written', async () => {
    const v = await versions();
    for (const bad of [
      () => post({ name: 'X1', stock_unit: 'g', kind: 'ingredient', is_a_item: true, count_weekday: 1 }),
      () => post({ name: 'X2', stock_unit: 'g', count_weekday: 1 }), // prepared
      () => patch(fx.ids.ghee, { count_weekday: 1 }), // on the daily list
    ]) {
      const r = await bad();
      expect(r.statusCode, r.body).toBe(400);
      expect(r.json().error).toMatchObject(refusal);
    }
    for (const day of [0, 8, 1.5, '1']) expect((await patch(fx.ids.beef, { count_weekday: day })).statusCode).toBe(400);
    expect(await versions()).toEqual(v);
  });

  it('a stored day counts: "every day" is refused until the day is cleared in the same PATCH, and so is a move to prepared', async () => {
    await patch(fx.ids.beef, { count_weekday: 3 });
    expect((await patch(fx.ids.beef, { is_a_item: true })).json().error).toMatchObject(refusal);
    const daily = await patch(fx.ids.beef, { is_a_item: true, count_weekday: null });
    expect(daily.json().data.stock_item).toMatchObject({ is_a_item: true, count_weekday: null });
    const weekly = await patch(fx.ids.beef, { is_a_item: false, count_weekday: 2 });
    expect(weekly.json().data.stock_item).toMatchObject({ is_a_item: false, count_weekday: 2 });
    expect((await patch(fx.ids.beef, { kind: 'prepared' })).json().error).toMatchObject(refusal);
  });
});
