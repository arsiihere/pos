import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BranchConfigSnapshotSchemaV4 } from '@pos/events';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

const HEADER: SnapshotHeader = {
  config_version: 42,
  currency_code: 'PKR',
  tax_enabled: false,
  day_stale_after_hours: 16,
  day_min_gap_hours: 4,
  business_day_end_local_ms: 14_400_000,
};

// ⚠️ 12 v1.3 row A-1 (01a v2.21), §10 test 47, §11 task 2a: the delivery config owner routes and the snapshot key.
describe('[12 row A-1] delivery config', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let statements = -1;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });

  const call = (f: RestaurantFixture, method: 'GET' | 'PUT', url: string, payload?: object) =>
    cloud.app.inject({ method, url, headers: owner(f).headers, ...(payload === undefined ? {} : { payload }) });
  const branchUrl = (f: RestaurantFixture, part: string, i = 0) => `/v1/admin/branches/${f.branches[i]}/${part}`;
  const versions = async (f: RestaurantFixture) =>
    (await cloud.pool.query(`SELECT branch_id, config_version FROM branches WHERE tenant_id = $1 ORDER BY branch_id`, [f.tenantId])).rows.map((r: { branch_id: string; config_version: string }) => [
      r.branch_id,
      Number(r.config_version),
    ]);
  const audits = async (f: RestaurantFixture) =>
    (await cloud.pool.query(`SELECT entity, entity_id, action, branch_id FROM config_audit WHERE tenant_id = $1 AND entity LIKE 'delivery_%' ORDER BY audit_id`, [f.tenantId])).rows;
  const taxClass = async (f: RestaurantFixture) => {
    const id = `tc-${f.tenantId.slice(-6)}`;
    await cloud.pool.query(`INSERT INTO tax_classes (tenant_id, tax_class_id, name, rate_bp, created_at, updated_at) VALUES ($1, $2, 'Service', 1600, 0, 0)`, [f.tenantId, id]);
    return id;
  };
  const noId = (rules: Array<Record<string, unknown>>) => rules.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'rule_id')));
  const SETTINGS = { enabled: true, default_charge_minor: 10_000, float_max_minor: 300_000 };
  const APP_ON = { rider_app_enabled: true }; // ⚠️ 12r v0.12 SW-1: card, positions and online count only while it is on
  const NO_MAP = { rider_tracking_enabled: false, rider_online_enabled: false, branch_lat: null, branch_lng: null }; // ⚠️ 12r v0.10 S-1
  const snapshotOf = async (f: RestaurantFixture, i = 0) => {
    const client = await cloud.pool.connect();
    try {
      const tenant = Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) });
      counter.reset();
      const snap = (await buildSnapshot(client, tenant, f.branches[i]!, HEADER)) as unknown as { delivery?: Record<string, unknown> };
      statements = counter.count;
      return snap;
    } finally {
      client.release();
    }
  };

  it('[12 #47] no row → the defaults (off; float max 2 000 × 10^exponent: PKR 200 000, a 3-decimal tenant 2 000 000); no snapshot key', async () => {
    const f = await restaurantFixture(cloud);
    const pk = await call(f, 'GET', branchUrl(f, 'delivery-settings'));
    expect(pk.statusCode, pk.body).toBe(200);
    // ⚠️ Changed by 12 v1.5 DR-14 (test 74): + the two settings' defaults, 25 min and 10
    expect(pk.json().data.settings).toEqual({ branch_id: f.branches[0], saved: false, enabled: false, default_charge_minor: 0, float_max_minor: 200_000, slow_kitchen_ms: 1_500_000, rush_open_orders: 10, rider_app_enabled: false, door_card_enabled: false, ...NO_MAP }); // ⚠️ 12r DP-1: + card at the door, off; S-1: + the map's
    await cloud.pool.query(`UPDATE tenants SET currency_code = 'KWD' WHERE tenant_id = $1`, [f.tenantId]);
    expect((await call(f, 'GET', branchUrl(f, 'delivery-settings'))).json().data.settings.float_max_minor).toBe(2_000_000);
    expect((await snapshotOf(f)).delivery).toBeUndefined();
  });

  it('enabling without a charge item → 422 DELIVERY_CHARGE_TAX_CLASS_REQUIRED; a charge item with an unknown tax class → the same 422; with one → saved, audited, every branch bumps; the item id is kept on a rename', async () => {
    const f = await restaurantFixture(cloud);
    const refused = await call(f, 'PUT', branchUrl(f, 'delivery-settings'), SETTINGS);
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.code).toBe('DELIVERY_CHARGE_TAX_CLASS_REQUIRED');
    expect((await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: 'nope' })).json().error.code).toBe('DELIVERY_CHARGE_TAX_CLASS_REQUIRED');
    const tc = await taxClass(f);
    const before = await versions(f);
    const item = await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: tc });
    expect(item.statusCode, item.body).toBe(200);
    const wire = item.json().data.charge_item;
    expect(wire).toEqual({ item_id: wire.item_id, name: 'Delivery charge', tax_class_id: tc, category_id: 'delivery_charge' });
    expect(await versions(f)).toEqual(before.map(([b, v]) => [b, Number(v) + 1]));
    const renamed = (await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery', tax_class_id: tc })).json().data.charge_item;
    expect(renamed.item_id).toBe(wire.item_id);
    const saved = await call(f, 'PUT', branchUrl(f, 'delivery-settings'), SETTINGS);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data.settings).toEqual({ ...SETTINGS, slow_kitchen_ms: 1_500_000, rush_open_orders: 10, rider_app_enabled: false, door_card_enabled: false, ...NO_MAP, branch_id: f.branches[0], saved: true }); // ⚠️ 12 v1.5 DR-14, 12r DP-1: the defaults filled
    const v = await versions(f);
    expect((await call(f, 'PUT', branchUrl(f, 'delivery-settings'), SETTINGS)).statusCode).toBe(200); // the same → no write
    expect(await versions(f)).toEqual(v);
    expect(await audits(f)).toEqual([
      { entity: 'delivery_charge_item', entity_id: wire.item_id, action: 'create', branch_id: null },
      { entity: 'delivery_charge_item', entity_id: wire.item_id, action: 'update', branch_id: null },
      { entity: 'delivery_settings', entity_id: f.branches[0], action: 'create', branch_id: f.branches[0] },
    ]);
  });

  it('areas: the whole list, ids minted, order = sort; one left out stays inactive; two active names alike → 400; another branch area → 422', async () => {
    const f = await restaurantFixture(cloud);
    const first = await call(f, 'PUT', branchUrl(f, 'delivery-areas'), {
      areas: [
        { name: 'Lake City M-1', travel_ms: 900_000, min_order_minor: null, is_active: true },
        { name: 'DHA 9', travel_ms: 1_500_000, min_order_minor: 150_000, is_active: true },
      ],
    });
    expect(first.statusCode, first.body).toBe(200);
    const [a, b] = first.json().data.areas as Array<{ area_id: string; sort: number }>;
    expect([a!.sort, b!.sort]).toEqual([0, 1]);
    const second = await call(f, 'PUT', branchUrl(f, 'delivery-areas'), { areas: [{ area_id: b!.area_id, name: 'DHA 9', travel_ms: 1_200_000, min_order_minor: 150_000, is_active: true }] });
    expect(second.json().data.areas).toEqual([
      { area_id: b!.area_id, name: 'DHA 9', travel_ms: 1_200_000, min_order_minor: 150_000, is_active: true, sort: 0, aliases: [] }, // ⚠️ 12 v1.5 DR-4
      { area_id: a!.area_id, name: 'Lake City M-1', travel_ms: 900_000, min_order_minor: null, is_active: false, sort: 1, aliases: [] },
    ]);
    const dup = await call(f, 'PUT', branchUrl(f, 'delivery-areas'), { areas: [{ name: 'X', travel_ms: 0, min_order_minor: null, is_active: true }, { name: 'x', travel_ms: 0, min_order_minor: null, is_active: true }] });
    expect(dup.statusCode).toBe(400);
    const foreign = await call(f, 'PUT', branchUrl(f, 'delivery-areas', 1), { areas: [{ area_id: a!.area_id, name: 'Lake City M-1', travel_ms: 0, min_order_minor: null, is_active: true }] });
    expect(foreign.statusCode).toBe(422);
    expect(foreign.json().error.code).toBe('CONFIG_REFERENCE_INVALID');
    expect((await call(f, 'PUT', branchUrl(f, 'delivery-areas'), { areas: [{ name: 'Far', travel_ms: 7_200_001, min_order_minor: null, is_active: true }] })).statusCode).toBe(400);
  });

  it('charge rules: the ordered list replaced; min ≥ max → 400 at the path; an area of another branch → 422; the snapshot key carries settings, areas, rules and the item in one statement', async () => {
    const f = await restaurantFixture(cloud);
    const areas = (await call(f, 'PUT', branchUrl(f, 'delivery-areas'), { areas: [{ name: 'A', travel_ms: 600_000, min_order_minor: null, is_active: true }] })).json().data.areas as Array<{ area_id: string }>;
    const A = areas[0]!.area_id;
    const bad = await call(f, 'PUT', branchUrl(f, 'delivery-charge-rules'), { rules: [{ area_id: null, min_amount_minor: 150_000, max_amount_minor: 150_000, charge_minor: 0 }] });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('max_amount_minor');
    expect((await call(f, 'PUT', branchUrl(f, 'delivery-charge-rules', 1), { rules: [{ area_id: A, min_amount_minor: null, max_amount_minor: null, charge_minor: 0 }] })).statusCode).toBe(422);
    const rules = [
      { area_id: A, min_amount_minor: null, max_amount_minor: null, charge_minor: 15_000 },
      { area_id: null, min_amount_minor: null, max_amount_minor: 150_000, charge_minor: 10_000 },
      { area_id: null, min_amount_minor: 150_000, max_amount_minor: null, charge_minor: 0 },
    ];
    const saved = await call(f, 'PUT', branchUrl(f, 'delivery-charge-rules'), { rules });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(noId(saved.json().data.rules as Array<Record<string, unknown>>)).toEqual(rules);
    const tc = await taxClass(f);
    const item = (await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: tc })).json().data.charge_item;
    await call(f, 'PUT', branchUrl(f, 'delivery-settings'), SETTINGS);
    const full = await snapshotOf(f);
    expect(statements).toBe(36); // 23 v0.2 §3: + 1 order_rules; 20 §4: + 1 type prices; 17 v0.4 §3: + 1 forms; 02q §5.3: + 1 table_qr; 15 v0.3 C-1: + 1 ordering; ⚠️ 14 v0.3 C-1: + 1 suppliers; ⚠️ 12 v1.3 A-1: the builder's 29 + 1 delivery read
    expect(BranchConfigSnapshotSchemaV4.safeParse(full).success).toBe(true);
    const snap = full.delivery!;
    expect(snap).toMatchObject({ ...SETTINGS, slow_kitchen_ms: 1_500_000, rush_open_orders: 10, charge_item: item, areas: [{ area_id: A, name: 'A', travel_ms: 600_000, min_order_minor: null, is_active: true, sort: 0, aliases: [] }] });
    expect(noId(snap['charge_rules'] as Array<Record<string, unknown>>)).toEqual(rules);
    // another branch of the tenant: the item only → the key with the defaults (delivery off)
    expect((await snapshotOf(f, 1)).delivery).toMatchObject({ enabled: false, areas: [], charge_rules: [], charge_item: item });
  });

  // ⚠️ 12 v1.5 DR-4, DR-14 (tests 64, 74; 01a v2.22)
  it('[64] aliases: saved and in the snapshot; ≤ 5, 1 – 40 chars, unique in any case → else 400; an older body without aliases keeps them', async () => {
    const f = await restaurantFixture(cloud);
    const put = (areas: object[]) => call(f, 'PUT', branchUrl(f, 'delivery-areas'), { areas });
    const one = await put([{ name: 'Old Town', travel_ms: 900_000, min_order_minor: null, is_active: true, aliases: ['Clock Tower', 'Ghanta Ghar'] }]);
    expect(one.statusCode, one.body).toBe(200);
    const area = (one.json().data.areas as Array<{ area_id: string; aliases: string[] }>)[0]!;
    expect(area.aliases).toEqual(['Clock Tower', 'Ghanta Ghar']);
    const kept = await put([{ area_id: area.area_id, name: 'Old Town', travel_ms: 600_000, min_order_minor: null, is_active: true }]);
    expect((kept.json().data.areas as Array<{ aliases: string[] }>)[0]!.aliases).toEqual(['Clock Tower', 'Ghanta Ghar']);
    for (const aliases of [['a', 'b', 'c', 'd', 'e', 'f'], [''], ['x'.repeat(41)], ['Clock', 'clock']]) {
      expect((await put([{ name: 'Old Town', travel_ms: 0, min_order_minor: null, is_active: true, aliases }])).statusCode, JSON.stringify(aliases)).toBe(400);
    }
    const tc = await taxClass(f);
    await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: tc });
    expect(((await snapshotOf(f)).delivery!['areas'] as Array<{ aliases: string[] }>)[0]!.aliases).toEqual(['Clock Tower', 'Ghanta Ghar']);
  });

  it('[74] settings: slow_kitchen_ms and rush_open_orders saved; absent in a later body → kept; out of range → 400; in the snapshot', async () => {
    const f = await restaurantFixture(cloud);
    const tc = await taxClass(f);
    await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: tc });
    const saved = await call(f, 'PUT', branchUrl(f, 'delivery-settings'), { ...SETTINGS, slow_kitchen_ms: 1_800_000, rush_open_orders: 12 });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data.settings).toMatchObject({ slow_kitchen_ms: 1_800_000, rush_open_orders: 12 });
    expect((await call(f, 'PUT', branchUrl(f, 'delivery-settings'), SETTINGS)).json().data.settings).toMatchObject({ slow_kitchen_ms: 1_800_000, rush_open_orders: 12 });
    expect((await call(f, 'PUT', branchUrl(f, 'delivery-settings'), { ...SETTINGS, rush_open_orders: 0 })).statusCode).toBe(400);
    expect((await call(f, 'PUT', branchUrl(f, 'delivery-settings'), { ...SETTINGS, slow_kitchen_ms: 7_200_001 })).statusCode).toBe(400);
    expect((await snapshotOf(f)).delivery).toMatchObject({ slow_kitchen_ms: 1_800_000, rush_open_orders: 12 });
  });

  // ⚠️ 12r v0.10 DP-1 (R9; 01a v2.28 S-1)
  it('[12r R9] card at the door: off unless switched on; an older body keeps it; the snapshot has the key only while it is on', async () => {
    const f = await restaurantFixture(cloud);
    const tc = await taxClass(f);
    await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: tc });
    const put = async (more: object) => {
      const r = await call(f, 'PUT', branchUrl(f, 'delivery-settings'), { ...SETTINGS, ...APP_ON, ...more });
      expect(r.statusCode, r.body).toBe(200);
      return (r.json().data.settings as { door_card_enabled: boolean }).door_card_enabled;
    };
    const inSnapshot = async () => {
      const snap = await snapshotOf(f);
      expect(BranchConfigSnapshotSchemaV4.safeParse(snap).success).toBe(true);
      return 'door_card_enabled' in snap.delivery! ? snap.delivery!['door_card_enabled'] : 'absent';
    };
    expect(await inSnapshot()).toBe('absent'); // no settings row
    expect(await put({})).toBe(false);
    expect(await inSnapshot()).toBe('absent');
    const before = await versions(f);
    expect(await put({ door_card_enabled: true })).toBe(true);
    expect(await inSnapshot()).toBe(true);
    expect((await versions(f)).find(([b]) => b === f.branches[0])![1]).toBe(Number(before.find(([b]) => b === f.branches[0])![1]) + 1);
    expect(await put({})).toBe(true);
    expect((await call(f, 'GET', branchUrl(f, 'delivery-settings'))).json().data.settings.door_card_enabled).toBe(true);
    expect(await put({ door_card_enabled: false })).toBe(false);
    expect(await inSnapshot()).toBe('absent');
    expect((await call(f, 'PUT', branchUrl(f, 'delivery-settings'), { ...SETTINGS, door_card_enabled: 'yes' })).statusCode).toBe(400);
  });

  // ⚠️ 12r v0.12 §3.1a SW-1 (12-Q71)
  it('[12r SW-1] the rider app: off unless switched on; an older body keeps it; card, positions and online are in the snapshot only while it is on, and are kept while it is off', async () => {
    const f = await restaurantFixture(cloud);
    await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: await taxClass(f) });
    const url = branchUrl(f, 'delivery-settings');
    const put = async (more: object) => {
      const r = await call(f, 'PUT', url, { ...SETTINGS, ...more });
      expect(r.statusCode, r.body).toBe(200);
      return r.json().data.settings as Record<string, unknown>;
    };
    const inSnapshot = async () => {
      const s = await snapshotOf(f);
      expect(BranchConfigSnapshotSchemaV4.safeParse(s).success).toBe(true);
      return Object.keys(s.delivery!).filter((k) => /^(rider_|door_card|branch_l)/.test(k)).sort();
    };
    const UNDER = { door_card_enabled: true, rider_tracking_enabled: true, rider_online_enabled: true, branch_lat: 31.36984, branch_lng: 74.18512 };
    expect(await inSnapshot()).toEqual([]); // no settings row
    expect((await put({}))['rider_app_enabled']).toBe(false);
    await put(UNDER); // all three on, the app itself off: a hub hears of none of it
    expect(await inSnapshot()).toEqual([]);
    expect(await put({ rider_app_enabled: true })).toMatchObject({ rider_app_enabled: true, ...UNDER });
    const all = ['branch_lat', 'branch_lng', 'door_card_enabled', 'rider_app_enabled', 'rider_online_enabled', 'rider_tracking_enabled'];
    expect(await inSnapshot()).toEqual(all);
    expect((await put({}))['rider_app_enabled']).toBe(true); // an older owner page
    const v = await versions(f);
    expect(await put({ rider_app_enabled: false })).toMatchObject({ rider_app_enabled: false, ...UNDER });
    expect((await versions(f)).find(([b]) => b === f.branches[0])![1]).toBe(Number(v.find(([b]) => b === f.branches[0])![1]) + 1);
    expect(await inSnapshot()).toEqual([]);
    expect((await call(f, 'PUT', url, { ...SETTINGS, rider_app_enabled: 'yes' })).statusCode).toBe(400);
  });

  it('[12r v0.10 GT-8, MP-3, RL-8; 01a v2.29 S-1; R21] tracking needs the restaurant\'s point; the point is both numbers or none; each key is in the snapshot only when on, or set', async () => {
    const f = await restaurantFixture(cloud);
    await call(f, 'PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: await taxClass(f) });
    const url = branchUrl(f, 'delivery-settings');
    const put = (more: object) => call(f, 'PUT', url, { ...SETTINGS, ...APP_ON, ...more });
    const mapOf = (o: object) => Object.fromEntries(Object.entries(o).filter(([k]) => k in NO_MAP));
    const saved = async () => mapOf((await call(f, 'GET', url)).json().data.settings as object);
    const snap = async () => {
      const s = await snapshotOf(f);
      expect(BranchConfigSnapshotSchemaV4.safeParse(s).success).toBe(true);
      return mapOf(s.delivery!);
    };
    const refused = async (more: object) => {
      const before = [await saved(), await versions(f)];
      const r = await put(more);
      expect(r.statusCode, r.body).toBe(400);
      expect(r.json().error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'branch_lat' }] } });
      expect([await saved(), await versions(f)]).toEqual(before);
    };
    const PLACE = { branch_lat: 31.36984, branch_lng: 74.18512 };
    await put({});
    expect(await snap()).toEqual({});

    await refused({ rider_tracking_enabled: true });
    await refused({ branch_lat: 31.4 });
    await refused({ branch_lat: 31.4, branch_lng: null });
    expect((await put({ branch_lat: 90.1, branch_lng: 74 })).statusCode).toBe(400);
    expect((await put({ branch_lat: 31, branch_lng: '74' })).statusCode).toBe(400);

    expect((await put({ ...PLACE, rider_tracking_enabled: true })).statusCode).toBe(200);
    expect(await saved()).toEqual({ ...PLACE, rider_tracking_enabled: true, rider_online_enabled: false });
    expect(await snap()).toEqual({ ...PLACE, rider_tracking_enabled: true });
    await refused({ branch_lat: null, branch_lng: null }); // tracking is still on
    // an older owner page sends none of them: kept, and nothing is written
    const v = await versions(f);
    expect((await put({})).statusCode).toBe(200);
    expect(await versions(f)).toEqual(v);

    // online stands alone; the point stays without tracking
    expect((await put({ rider_tracking_enabled: false, rider_online_enabled: true })).statusCode).toBe(200);
    expect(await snap()).toEqual({ ...PLACE, rider_online_enabled: true });
    expect((await put({ rider_online_enabled: false, branch_lat: null, branch_lng: null })).statusCode).toBe(200);
    expect(await snap()).toEqual({});
    // the table holds the rule too
    await expect(cloud.pool.query(`UPDATE delivery_settings SET rider_tracking_enabled = true WHERE tenant_id = $1`, [f.tenantId])).rejects.toThrow(/check constraint/);
    await expect(cloud.pool.query(`UPDATE delivery_settings SET branch_lat = 1 WHERE tenant_id = $1`, [f.tenantId])).rejects.toThrow(/check constraint/);
  });
});
