import { BranchConfigSnapshotSchemaV4, TableQrDocument } from '@pos/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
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
    expect(snap.table_qr).toEqual(TableQrDocument.parse({ enabled: true, shortcuts: [WATER], note_chips: [CHIP] }));
    expect(BranchConfigSnapshotSchemaV4.safeParse(snap).success).toBe(true);
    if (f.branches[1] !== undefined) expect((await snapshotOf(f, 1)).table_qr).toBeUndefined();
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

  it('a dish that is not on the menu, the same id twice, too many: refused', async () => {
    const f = await restaurantFixture(cloud);
    const order = { shortcut_id: 'S2', kind: 'order', name_en: '4 roti', name_ur: '4 روٹی', icon: 'bread', item_id: 'NOPE', quantity: 4 };
    expect(await put(f, { enabled: true, shortcuts: [order] })).toMatchObject({ status: 422, code: 'CONFIG_REFERENCE_INVALID', details: { entity: 'menu_item', id: 'NOPE' } });
    expect(await put(f, { enabled: true, repeat_category_ids: ['NOPE'] })).toMatchObject({ status: 422, details: { entity: 'category' } });
    for (const bad of [{ shortcuts: [WATER, WATER] }, { note_chips: Array.from({ length: 13 }, (_, i) => ({ ...CHIP, chip_id: String(i) })) }, { choosing_timeout_min: 2 }, { typo: true }]) expect((await put(f, { enabled: true, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect((await get(f)).saved).toBe(false);
  });
});
