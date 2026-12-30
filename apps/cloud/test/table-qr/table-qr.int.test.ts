import { BranchConfigSnapshotSchemaV4, TableQrDocument } from '@pos/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { owner, restaurantFixture, seedMenu, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };

describe('02q §5.3, §6.6: the owner’s settings of table QR ordering', () => {
  let cloud: TestCloud;
  beforeAll(async () => {
    cloud = await createTestCloud();
    await cloud.app.ready();
  });
  afterAll(async () => cloud.close());

  const url = (f: RestaurantFixture, i = 0) => `/v1/admin/branches/${f.branches[i]}/table-qr`;
  const get = async (f: RestaurantFixture, i = 0) => (await cloud.app.inject({ url: url(f, i), headers: owner(f).headers })).json().data.table_qr;
  const put = async (f: RestaurantFixture, body: object, version?: string) => {
    const res = await cloud.app.inject({ method: 'PUT', url: url(f), headers: owner(f).headers, payload: { ...body, expected_version: version ?? (await get(f)).version } });
    return { status: res.statusCode, table_qr: res.json().data?.table_qr, code: res.json().error?.code, details: res.json().error?.details };
  };
  const snapshotOf = async (f: RestaurantFixture, i = 0) => {
    const client = await cloud.pool.connect();
    try {
      return await buildSnapshot(client, Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) }), f.branches[i]!, HEADER);
    } finally {
      client.release();
    }
  };
  const count = async (f: RestaurantFixture, sql: string) => Number((await cloud.pool.query(sql, [f.tenantId])).rows[0].n);
  const WATER = { shortcut_id: 'S1', kind: 'call', name_en: 'Water', name_ur: 'پانی', icon: 'water' };
  const CHIP = { chip_id: 'C1', en: 'Less spicy', ur: 'کم مرچ', allergy: false };

  it('off until it is saved; then the hub’s snapshot carries it, for that branch only', async () => {
    const f = await restaurantFixture(cloud);
    expect(await get(f)).toMatchObject({ enabled: false, confirm_popup: true, show_bill: true, show_item_time: false, saved: false });
    expect((await snapshotOf(f)).table_qr).toBeUndefined();
    const saved = await put(f, { enabled: true, shortcuts: [WATER], note_chips: [CHIP] });
    expect(saved).toMatchObject({ status: 200, table_qr: { enabled: true, saved: true, shortcuts: [WATER] } });
    const snap = await snapshotOf(f);
    expect(snap.table_qr).toEqual({ ...TableQrDocument.parse({ enabled: true, shortcuts: [WATER], note_chips: [CHIP] }), media: [] });
    expect(BranchConfigSnapshotSchemaV4.safeParse(snap).success).toBe(true);
    if (f.branches[1] !== undefined) expect((await snapshotOf(f, 1)).table_qr).toBeUndefined();
  });

  it('[02q P-3] for how many people a dish is: kept, changed, taken away; in the snapshot only when it is said', async () => {
    const f = await restaurantFixture(cloud);
    const menu = await seedMenu(cloud.pool, f, { items: 1 });
    const id = menu.itemIds[0]!;
    const patch = async (serves: unknown) => cloud.app.inject({ method: 'PATCH', url: `/v1/admin/menu-items/${id}`, headers: owner(f).headers, payload: { serves } });
    const sent = async () => ((await snapshotOf(f)).items as Array<Record<string, unknown>>).find((i) => i['item_id'] === id)!;
    expect('serves' in (await sent())).toBe(false);
    const res = await patch({ min: 4, max: 6 });
    expect(res.json().data.item.serves).toEqual({ min: 4, max: 6 });
    expect((await sent())['serves']).toEqual({ min: 4, max: 6 });
    expect(BranchConfigSnapshotSchemaV4.parse(await snapshotOf(f)).items[0]).toMatchObject({ serves: { min: 4, max: 6 } });
    for (const bad of [{ min: 0, max: 2 }, { min: 3, max: 2 }, { min: 1, max: 21 }, { min: 2 }]) expect((await patch(bad)).statusCode, JSON.stringify(bad)).toBe(400);
    expect((await patch(null)).json().data.item.serves).toBeNull();
    const made = await cloud.app.inject({ method: 'POST', url: '/v1/admin/menu-items', headers: owner(f).headers, payload: { category_id: menu.categoryIds[0], tax_class_id: null, name: 'Karahi', price_minor: 216000, serve_mode: 'sync', cook_time_ms: 1_200_000, serves: { min: 2, max: 2 } } });
    expect(made.json().data.item.serves).toEqual({ min: 2, max: 2 });
  });

  it('[01a CP-1 – CP-4; 02q G-1] what goes beside a dish: kept in order, changed, cleared; the snapshot leaves out what cannot be taken', async () => {
    const f = await restaurantFixture(cloud);
    const menu = await seedMenu(cloud.pool, f, { items: 4 });
    const [a, b, c, d] = menu.itemIds as [string, string, string, string];
    const patch = (payload: object, id = a) => cloud.app.inject({ method: 'PATCH', url: `/v1/admin/menu-items/${id}`, headers: owner(f).headers, payload });
    const sent = async () => ((await snapshotOf(f)).items as Array<{ item_id: string; companions?: unknown }>).find((i) => i.item_id === a)!.companions;
    const versions = async () => count(f, `SELECT SUM(config_version) AS n FROM branches WHERE tenant_id = $1`);
    const list = [{ item_id: c, quantity: 4 }, { item_id: b, quantity: 1 }];
    expect(await sent()).toBeUndefined();
    expect((await patch({ companions: list })).json().data.item.companions).toEqual(list);
    expect(await sent()).toEqual(list);
    const at = await versions();
    expect((await patch({ companions: list })).statusCode).toBe(200);
    expect(await versions(), 'the same again writes nothing').toBe(at);
    expect((await patch({ name: 'Other name' })).json().data.item.companions, 'not sent = kept').toEqual(list);
    const read = await cloud.app.inject({ url: '/v1/admin/menu?limit=200', headers: owner(f).headers });
    expect(read.json().data.items.find((i: { item_id: string }) => i.item_id === a).companions).toEqual(list);
    // an archived one leaves the guests' menu, and does not stop the next save
    await cloud.pool.query(`UPDATE menu_items SET archived_at = 1 WHERE item_id = $1`, [c]);
    expect(await sent()).toEqual([{ item_id: b, quantity: 1 }]);
    expect((await patch({ companions: [...list, { item_id: d, quantity: 2 }] })).statusCode).toBe(200);
    for (const [bad, status] of [[[{ item_id: a, quantity: 1 }], 400], [[{ item_id: b, quantity: 21 }], 400], [[...list, ...list], 400], [[{ item_id: 'NOPE', quantity: 1 }], 422]] as const) expect((await patch({ companions: bad })).statusCode, JSON.stringify(bad)).toBe(status);
    expect((await patch({ companions: [{ item_id: c, quantity: 1 }] }, d)).json().error.details).toEqual({ field: 'companions.0.item_id', reason: 'archived' });
    expect((await patch({ companions: [] })).json().data.item.companions).toEqual([]);
    const made = await cloud.app.inject({ method: 'POST', url: '/v1/admin/menu-items', headers: owner(f).headers, payload: { category_id: menu.categoryIds[0], tax_class_id: null, name: 'Karahi new', price_minor: 1, serve_mode: 'sync', cook_time_ms: 1_200_000, companions: [{ item_id: b, quantity: 3 }] } });
    expect(made.json().data.item.companions).toEqual([{ item_id: b, quantity: 3 }]);
  });

  it('one audit row and one new version per change; the same again writes nothing; an old version is refused', async () => {
    const f = await restaurantFixture(cloud);
    const rows = () => count(f, `SELECT COUNT(*) AS n FROM config_audit WHERE tenant_id = $1 AND entity = 'table_qr'`);
    const first = (await get(f)).version;
    await put(f, { enabled: true });
    await put(f, { enabled: true });
    expect(await rows()).toBe(1);
    expect(await put(f, { enabled: false }, first)).toMatchObject({ status: 409, code: 'CONFIG_STALE' });
    await put(f, { enabled: false });
    expect(await rows()).toBe(2);
  });

  it('QA P6-12 (the lead, 30 Dec): a dish or category archived since the last save stops no save, orders off least of all; a new one that is archived does', async () => {
    const f = await restaurantFixture(cloud);
    await seedMenu(cloud.pool, f);
    const itemId = 'IT-0001';
    const order = { shortcut_id: 'S2', kind: 'order', name_en: '4 roti', name_ur: '4 روٹی', icon: 'bread', item_id: itemId, quantity: 4 };
    expect((await put(f, { enabled: true, shortcuts: [order] })).status).toBe(200);
    await cloud.pool.query('UPDATE menu_items SET archived_at = 1 WHERE tenant_id = $1 AND item_id = $2', [f.tenantId, itemId]);
    expect(await put(f, { enabled: false, shortcuts: [order] })).toMatchObject({ status: 200, table_qr: { enabled: false, shortcuts: [order] } });
    expect((await snapshotOf(f)).table_qr).toMatchObject({ shortcuts: [] });
    expect(await put(f, { enabled: false, shortcuts: [order], after_meal_item_id: 'NOPE' })).toMatchObject({ status: 422, code: 'CONFIG_REFERENCE_INVALID' });
  });

  it('a dish that is not on the menu, the same id twice, too many: refused', async () => {
    const f = await restaurantFixture(cloud);
    const order = { shortcut_id: 'S2', kind: 'order', name_en: '4 roti', name_ur: '4 روٹی', icon: 'bread', item_id: 'NOPE', quantity: 4 };
    expect(await put(f, { enabled: true, shortcuts: [order] })).toMatchObject({ status: 422, code: 'CONFIG_REFERENCE_INVALID', details: { entity: 'menu_item', id: 'NOPE' } });
    expect(await put(f, { enabled: true, repeat_category_ids: ['NOPE'] })).toMatchObject({ status: 422, details: { entity: 'category' } });
    for (const bad of [{ shortcuts: [WATER, WATER] }, { note_chips: Array.from({ length: 13 }, (_, i) => ({ ...CHIP, chip_id: String(i) })) }, { choosing_timeout_min: 2 }, { typo: true }]) expect((await put(f, { enabled: true, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect((await get(f)).saved).toBe(false);
  });
});
