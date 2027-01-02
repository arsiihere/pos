import { BranchConfigSnapshotSchemaV4, HUB_ENGINE_SETTING_DEFAULTS } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { toStockItemWire } from '../../src/modules/menu-variants/versions';
import { pgCounter } from '../helpers/pg-counter';
import { owner } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { inventoryFixture, stockItem, type InventoryFixture } from './fixtures';

// 08 v1.4 Part D §10.4 tests 29, 30, 32 (01c rows C-1, C-2 (Dp-20, widened by owner ruling G-7), 01b row B-2, 01a row
// A-1, 08b row R-b; S4, S16, S17). The fixture (08a §10.3): ghee and paye raw are g ingredients marked A-items, beef a
// g ingredient, PAYE-COOKED a prepared piece item (drawn by the active Paye Half), TP-1 a packet in g.

const T = 1_761_000_000_000;
const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };

describe('[08d cl2] stock-item receiving fields, A-item unit lock, variance settings wire', () => {
  let cloud: TestCloud;
  let fx: InventoryFixture;
  let counter: ReturnType<typeof pgCounter>;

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
  }, 60_000);

  const post = (payload: object) => cloud.app.inject({ method: 'POST', url: '/v1/admin/stock-items', ...owner(fx.f), payload });
  const patch = (stockItemId: string, payload: object) =>
    cloud.app.inject({ method: 'PATCH', url: `/v1/admin/stock-items/${stockItemId}`, ...owner(fx.f), payload });
  const patchCurrent = async (stockItemId: string, changes: object) =>
    patch(stockItemId, { expected_version: (await stockItem(cloud, fx.f, stockItemId)).version, ...changes });
  const configVersions = async () =>
    (await cloud.pool.query(`SELECT config_version FROM branches WHERE tenant_id = $1 ORDER BY branch_id`, [fx.f.tenantId])).rows.map((r) =>
      Number(r.config_version),
    );
  const state = async () => ({
    items: (await cloud.pool.query(`SELECT * FROM stock_items WHERE tenant_id = $1 ORDER BY stock_item_id`, [fx.f.tenantId])).rows,
    audit: (await cloud.pool.query(`SELECT count(*)::int AS n FROM config_audit WHERE tenant_id = $1`, [fx.f.tenantId])).rows,
    versions: await configVersions(),
  });
  const refused = async (call: () => Promise<{ statusCode: number; body: string; json(): unknown }>, status: number) => {
    const before = await state();
    const response = await call();
    expect(response.statusCode, response.body).toBe(status);
    expect(await state()).toEqual(before);
    return (response.json() as { error: { code: string; details: unknown } }).error;
  };
  const invalid = (path: string) => ({ code: 'VALIDATION_FAILED', details: { issues: [expect.objectContaining({ path })] } });
  const aItemUnit = { code: 'CONFIG_REFERENCE_INVALID', details: { field: 'stock_unit', reason: 'a_item_unit' } };
  const stored = async (id: string) =>
    (
      await cloud.pool.query(`SELECT stock_unit, kind, is_a_item, must_weigh_on_receipt, track_piece_count FROM stock_items WHERE stock_item_id = $1`, [id])
    ).rows[0];

  // ------------------------------------------------------------------------------------------------- test 29

  it('[08d #29] POST takes both fields (default false); weigh on a non-g item, piece count on a packet / piece item → 400 before the DB; 8 statements', async () => {
    const plain = await post({ name: 'Onion', stock_unit: 'g', kind: 'ingredient' });
    expect(plain.statusCode, plain.body).toBe(201);
    expect(plain.json().data.stock_item).toMatchObject({ must_weigh_on_receipt: false, track_piece_count: false });

    const paye = await post({ name: 'Paye bulk', stock_unit: 'g', kind: 'ingredient', must_weigh_on_receipt: true, track_piece_count: true });
    expect(paye.statusCode, paye.body).toBe(201);
    expect(counter.count).toBe(8); // unchanged: key, tenant-wide, insert, audit, 2 bump, key response, prune
    const wire = paye.json().data.stock_item;
    expect(wire).toMatchObject({ must_weigh_on_receipt: true, track_piece_count: true });
    expect(await stored(wire.stock_item_id)).toMatchObject({ must_weigh_on_receipt: true, track_piece_count: true });

    const milk = await post({ name: 'Milk', stock_unit: 'ml', kind: 'ingredient', track_piece_count: true });
    expect(milk.statusCode, milk.body).toBe(201);

    expect(await refused(() => post({ name: 'Milk 2', stock_unit: 'ml', kind: 'ingredient', must_weigh_on_receipt: true }), 400)).toMatchObject(
      invalid('must_weigh_on_receipt'),
    );
    expect(await refused(() => post({ name: 'Egg', stock_unit: 'piece', kind: 'ingredient', must_weigh_on_receipt: true }), 400)).toMatchObject(
      invalid('must_weigh_on_receipt'),
    );
    expect(await refused(() => post({ name: 'Egg', stock_unit: 'piece', kind: 'ingredient', track_piece_count: true }), 400)).toMatchObject(
      invalid('track_piece_count'),
    );
    expect(await refused(() => post({ name: 'Tikka pack', stock_unit: 'g', kind: 'packet', track_piece_count: true }), 400)).toMatchObject(
      invalid('track_piece_count'),
    );
    // a packet in g may be weighed on receipt (the CHECK only asks for g)
    expect((await post({ name: 'Tikka pack', stock_unit: 'g', kind: 'packet', must_weigh_on_receipt: true })).statusCode).toBe(201);
  });

  it('[08d #29] PATCH sets the fields (6 statements, bump); the merged row is checked: the flag sent, or the stored flag made invalid by stock_unit / kind → 400', async () => {
    const before = await configVersions();
    const set = await patchCurrent(fx.ids.beef, { must_weigh_on_receipt: true, track_piece_count: true });
    expect(set.statusCode, set.body).toBe(200);
    expect(counter.count).toBe(6); // unchanged: tenant-wide, lock, update, audit, 2 bump
    expect(set.json().data.stock_item).toMatchObject({ must_weigh_on_receipt: true, track_piece_count: true });
    expect(await stored(fx.ids.beef)).toMatchObject({ must_weigh_on_receipt: true, track_piece_count: true });
    expect(await configVersions()).toEqual(before.map((v) => v + 1));

    // the stored flags make the merged row invalid
    const beef = await stockItem(cloud, fx.f, fx.ids.beef);
    expect(await refused(() => patch(fx.ids.beef, { expected_version: beef.version, stock_unit: 'ml' }), 400)).toMatchObject(invalid('must_weigh_on_receipt'));
    expect(await refused(() => patch(fx.ids.beef, { expected_version: beef.version, stock_unit: 'piece', must_weigh_on_receipt: false }), 400)).toMatchObject(
      invalid('track_piece_count'),
    );
    expect(await refused(() => patch(fx.ids.beef, { expected_version: beef.version, kind: 'packet' }), 400)).toMatchObject(invalid('track_piece_count'));
    // clearing the flag in the same PATCH makes it valid
    const toMl = await patch(fx.ids.beef, { expected_version: beef.version, stock_unit: 'ml', must_weigh_on_receipt: false });
    expect(toMl.statusCode, toMl.body).toBe(200);
    expect(toMl.json().data.stock_item).toMatchObject({ stock_unit: 'ml', must_weigh_on_receipt: false, track_piece_count: true });

    // the flag sent on an item that cannot carry it
    expect(await refused(async () => patchCurrent(fx.ids.tp1, { track_piece_count: true }), 400)).toMatchObject(invalid('track_piece_count'));
    expect(await refused(async () => patchCurrent(fx.ids.payeCooked, { must_weigh_on_receipt: true }), 400)).toMatchObject(invalid('must_weigh_on_receipt'));
    expect(await refused(async () => patchCurrent(fx.ids.payeCooked, { track_piece_count: true }), 400)).toMatchObject(invalid('track_piece_count'));
  });

  it('[08d #29] both fields are in the version input', async () => {
    const row = {
      stock_item_id: 'si_1',
      name: 'Paye raw',
      stock_unit: 'g' as const,
      carries_over: false,
      archived_at: null,
      kind: 'ingredient' as const,
      code: null,
      cost_category: 'food' as const,
      is_a_item: true,
      must_weigh_on_receipt: false,
      track_piece_count: false,
      count_weekday: null, // 15 v0.3 O-2
    };
    const plain = toStockItemWire(row).version;
    const weigh = toStockItemWire({ ...row, must_weigh_on_receipt: true }).version;
    const pieces = toStockItemWire({ ...row, track_piece_count: true }).version;
    expect(new Set([plain, weigh, pieces]).size).toBe(3);
    // and a PATCH of one of them changes the wire version
    const old = await stockItem(cloud, fx.f, fx.ids.payeRaw);
    const changed = await patch(fx.ids.payeRaw, { expected_version: old.version, track_piece_count: true });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().data.stock_item.version).not.toBe(old.version);
    expect((await patch(fx.ids.payeRaw, { expected_version: old.version, must_weigh_on_receipt: true })).statusCode).toBe(409);
  });

  it('[08d #29] is_a_item is editable on a prepared item ("Count daily")', async () => {
    const ticked = await patchCurrent(fx.ids.payeCooked, { is_a_item: true });
    expect(ticked.statusCode, ticked.body).toBe(200);
    expect(ticked.json().data.stock_item).toMatchObject({ kind: 'prepared', is_a_item: true });
    expect(await stored(fx.ids.payeCooked)).toMatchObject({ kind: 'prepared', is_a_item: true });
    const created = await post({ name: 'Pulao cooked', stock_unit: 'piece', kind: 'prepared', is_a_item: true });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().data.stock_item).toMatchObject({ kind: 'prepared', is_a_item: true });
  });

  it('[08d #29] Dp-20 / 01c C-2 (G-7): a stock_unit change of an A-item (before or after the PATCH) → 422 a_item_unit, +0 statements; not an A-item → allowed', async () => {
    // not an A-item before or after: allowed — tenant-wide, lock, drawers, recipes, update, audit, 2 bump
    const free = await patchCurrent(fx.ids.beef, { stock_unit: 'ml' });
    expect(free.statusCode, free.body).toBe(200);
    expect(counter.count).toBe(8);

    // already an A-item
    const ghee = await stockItem(cloud, fx.f, fx.ids.ghee);
    const locked = await patch(fx.ids.ghee, { expected_version: ghee.version, stock_unit: 'piece' });
    expect(counter.count).toBe(4); // tenant-wide, lock, drawers, recipes: the check reads nothing
    expect(locked.statusCode, locked.body).toBe(422);
    expect(locked.json().error).toMatchObject(aItemUnit);
    expect(await refused(async () => patchCurrent(fx.ids.ghee, { stock_unit: 'piece' }), 422)).toMatchObject(aItemUnit);
    // already an A-item, unticked in the same PATCH: still refused (before OR after)
    expect(await refused(async () => patchCurrent(fx.ids.ghee, { stock_unit: 'ml', is_a_item: false }), 422)).toMatchObject(aItemUnit);
    // becoming one in the same PATCH
    expect(await refused(async () => patchCurrent(fx.ids.beef, { stock_unit: 'g', is_a_item: true }), 422)).toMatchObject(aItemUnit);
    // an A-item ingredient in ml → packet in g: a_item_unit (before the packet rule)
    const oil = await post({ name: 'Oil', stock_unit: 'ml', kind: 'ingredient', is_a_item: true });
    expect(oil.statusCode, oil.body).toBe(201);
    expect(await refused(async () => patchCurrent(oil.json().data.stock_item.stock_item_id, { kind: 'packet', stock_unit: 'g' }), 422)).toMatchObject(aItemUnit);
    // after the 409s: archiving PAYE-COOKED (drawn by the active Paye Half) as an A-item with a unit change → 409
    expect((await patchCurrent(fx.ids.payeCooked, { is_a_item: true })).statusCode).toBe(200);
    expect(await refused(async () => patchCurrent(fx.ids.payeCooked, { stock_unit: 'g', archived: true }), 409)).toMatchObject({
      code: 'CONFIG_IN_USE',
      details: { used_by: { entity: 'menu_item' } },
    });
    // other A-item fields stay editable
    const renamed = await patchCurrent(fx.ids.ghee, { name: 'Desi ghee', must_weigh_on_receipt: true });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(await stored(fx.ids.ghee)).toMatchObject({ stock_unit: 'g', is_a_item: true, must_weigh_on_receipt: true });
  });

  it('[08d #29] an A-item with a published recipe line and a stock_unit change → 08b C-11 409 recipe, not 422 (C-11 runs before Dp-20)', async () => {
    const recipeId = 'RCP08DCL2000000000000000A1';
    const versionId = `${recipeId}V1`;
    const q = (sql: string, params: unknown[]) => cloud.pool.query(sql, [fx.f.tenantId, ...params]);
    await q(`INSERT INTO recipes (tenant_id, recipe_id, owner_type, owner_id, created_at, updated_at) VALUES ($1, $2, 'menu_item', $3, 1, 1)`, [
      recipeId,
      fx.payeHalfItemId,
    ]);
    await q(
      `INSERT INTO recipe_versions (tenant_id, recipe_version_id, recipe_id, version_no, status, basis, base_qty, batch_yield_qty,
         batch_stock_unit, measure_unit, created_by, created_at, updated_at, published_by, published_at)
       VALUES ($1, $2, $3, 1, 'published', 'per_unit', NULL, NULL, NULL, NULL, $4, 1, 1, $4, 1000)`,
      [versionId, recipeId, fx.f.userId],
    );
    await q(
      `INSERT INTO recipe_lines (tenant_id, recipe_version_id, line_no, stock_item_id, unit_name, entered_num, entered_den,
         stock_qty_num, stock_qty_den, stock_unit, qty_basis)
       VALUES ($1, $2, 1, $3, 'g', 100, 1, 100, 1, 'g', 'AP')`,
      [versionId, fx.ids.ghee],
    );
    expect(await stored(fx.ids.ghee)).toMatchObject({ stock_unit: 'g', is_a_item: true });
    const ghee = await stockItem(cloud, fx.f, fx.ids.ghee);
    const response = await patch(fx.ids.ghee, { expected_version: ghee.version, stock_unit: 'ml' });
    expect(counter.count).toBe(4); // tenant-wide, lock, drawers, recipes: the 409 comes from the recipes read
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json().error).toMatchObject({ code: 'CONFIG_IN_USE', details: { used_by: { entity: 'recipe', ids: [recipeId] } } });
    expect(await refused(async () => patchCurrent(fx.ids.ghee, { stock_unit: 'piece' }), 409)).toMatchObject({
      code: 'CONFIG_IN_USE',
      details: { used_by: { entity: 'recipe', ids: [recipeId] } },
    });
  });

  // ------------------------------------------------------------------------------------------------- test 30

  it('[08d #30] branch settings via the 01b §6.10 wire: ranges 400; GET returns them; the snapshot engine_settings carries them; hub default when absent', async () => {
    const lakeCity = fx.lakeCity;
    const url = `/v1/admin/branches/${lakeCity}/settings`;
    const auth = { authorization: `Bearer ${fx.f.token}` };
    const get = async () => (await cloud.app.inject({ method: 'GET', url, headers: auth })).json().data.branch;
    const initial = await get();
    expect(initial).toMatchObject({ inventory_variance_pct_bp: 300, inventory_variance_value_minor: 50_000 });
    for (const [key, value] of [
      ['inventory_variance_pct_bp', 0],
      ['inventory_variance_pct_bp', 10_001],
      ['inventory_variance_pct_bp', 2.5],
      ['inventory_variance_value_minor', -1],
      ['inventory_variance_value_minor', 100_000_001],
      ['inventory_variance_value_minor', '50000'],
    ] as const) {
      const response = await cloud.app.inject({ method: 'PATCH', url, headers: auth, payload: { expected_version: initial.version, [key]: value } });
      expect(response.statusCode, `${key}=${value}`).toBe(400);
      expect(response.json().error).toMatchObject(invalid(key));
    }
    expect(await get()).toEqual(initial);
    const saved = await cloud.app.inject({
      method: 'PATCH',
      url,
      headers: auth,
      payload: { expected_version: initial.version, inventory_variance_pct_bp: 10_000, inventory_variance_value_minor: 100_000_000 },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(await get()).toMatchObject({ inventory_variance_pct_bp: 10_000, inventory_variance_value_minor: 100_000_000 });

    const client = await cloud.pool.connect();
    try {
      const snapshot = BranchConfigSnapshotSchemaV4.parse(
        await buildSnapshot(client, Object.freeze({ tenantId: fx.f.tenantId, branchIds: Object.freeze([...fx.f.branches]) }), lakeCity, HEADER),
      );
      expect(snapshot.engine_settings).toMatchObject({ inventory_variance_pct_bp: 10_000, inventory_variance_value_minor: 100_000_000 });
      // hub default when absent (an older cloud's snapshot): the schema accepts it, the reader falls back to 300 / 50 000
      const older: Record<string, unknown> = { ...snapshot.engine_settings };
      delete older.inventory_variance_pct_bp;
      delete older.inventory_variance_value_minor;
      const parsed = BranchConfigSnapshotSchemaV4.parse({ ...snapshot, engine_settings: older }).engine_settings;
      expect(parsed.inventory_variance_pct_bp ?? HUB_ENGINE_SETTING_DEFAULTS.inventory_variance_pct_bp).toBe(300);
      expect(parsed.inventory_variance_value_minor ?? HUB_ENGINE_SETTING_DEFAULTS.inventory_variance_value_minor).toBe(50_000);
    } finally {
      client.release();
    }
  });

  // ------------------------------------------------------------------------------------------------- test 32

  it('[08d #32] inventory.items[] carries the two fields; builder statement count unchanged; a hub on the old version receives the new body', async () => {
    const build = async () => {
      const client = await cloud.pool.connect();
      try {
        counter.reset();
        const snapshot = await buildSnapshot(client, Object.freeze({ tenantId: fx.f.tenantId, branchIds: Object.freeze([...fx.f.branches]) }), fx.lakeCity, HEADER);
        return { snapshot: snapshot as { inventory: { items: Array<Record<string, unknown>> } }, statements: counter.count };
      } finally {
        client.release();
      }
    };
    const plain = await build();
    expect(plain.snapshot.inventory.items.every((i) => i.must_weigh_on_receipt === false && i.track_piece_count === false)).toBe(true);

    const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [fx.f.tenantId])).rows[0].directory_version);
    const branchVersion = async () =>
      Number((await cloud.pool.query(`SELECT config_version FROM branches WHERE branch_id = $1`, [fx.lakeCity])).rows[0].config_version);
    const old = await branchVersion();
    expect((await patchCurrent(fx.ids.payeRaw, { must_weigh_on_receipt: true, track_piece_count: true })).statusCode).toBe(200);
    expect(await branchVersion()).toBe(old + 1);

    const flagged = await build();
    expect(flagged.statements).toBe(plain.statements); // R-b: the two fields ride the items read, no statement added
    expect(flagged.statements).toBe(36); // 23 v0.2 §3: + 1 order_rules; 20 §4: + 1 type prices; 17 v0.4 §3: + 1 forms; 02q §5.3: + 1 table_qr; 15 v0.3 C-1: + 1 ordering; ⚠️ 14 v0.3 C-1: + 1 suppliers; ⚠️ 12 v1.3 A-1: + 1 delivery read
    const payeRaw = flagged.snapshot.inventory.items.find((i) => i.stock_item_id === fx.ids.payeRaw);
    expect(payeRaw).toMatchObject({ must_weigh_on_receipt: true, track_piece_count: true });

    const synced = await cloud.app.inject({
      method: 'GET',
      url: `/v1/sync/config?config_version=${old}&directory_version=${directory}`,
      headers: { authorization: `Bearer ${fx.f.branchKey}` },
    });
    expect(synced.statusCode, synced.body).toBe(200);
    const body = synced.json().data;
    expect(body.config).not.toBeNull();
    const items = (body.config.snapshot as { inventory: { items: Array<Record<string, unknown>> } }).inventory.items;
    expect(items.find((i) => i.stock_item_id === fx.ids.payeRaw)).toMatchObject({ must_weigh_on_receipt: true, track_piece_count: true });
  });
});
