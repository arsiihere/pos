import { createHash } from 'node:crypto';
import { MENU_PHOTO_MAX_BYTES, type SnapshotTableQr } from '@pos/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { owner, restaurantFixture, seedMenu, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };
const png = (text: string, size = 0): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(text), Buffer.alloc(size)]);

describe('02q §5.4 (B-17): the photo of a dish', () => {
  let cloud: TestCloud;
  beforeAll(async () => {
    cloud = await createTestCloud();
    await cloud.app.ready();
  });
  afterAll(async () => cloud.close());

  const fixture = async () => {
    const f = await restaurantFixture(cloud);
    const menu = await seedMenu(cloud.pool, f, { items: 2 });
    const put = (id: string, data: Buffer, content_type = 'image/png') => cloud.app.inject({ method: 'PUT', url: `/v1/admin/menu-photos/${id}`, headers: owner(f).headers, payload: { content_type, data_base64: data.toString('base64') } });
    return { f, menu, put, id: menu.itemIds[0]! };
  };
  const media = async (f: RestaurantFixture) => {
    const client = await cloud.pool.connect();
    try {
      return ((await buildSnapshot(client, Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) }), f.branches[0]!, HEADER)).table_qr as SnapshotTableQr | undefined)?.media;
    } finally {
      client.release();
    }
  };
  const versions = async (f: RestaurantFixture) => (await cloud.pool.query(`SELECT config_version FROM branches WHERE tenant_id = $1 ORDER BY branch_id`, [f.tenantId])).rows.map((r) => Number(r.config_version));
  const setOn = (f: RestaurantFixture) => cloud.pool.query(`INSERT INTO table_qr_settings (tenant_id, branch_id, document, updated_at) VALUES ($1, $2, '{"enabled": true}', 1)`, [f.tenantId, f.branches[0]]);
  const sync = (f: RestaurantFixture, sha: string) => cloud.app.inject({ url: `/v1/sync/media/${sha}`, headers: { authorization: `Bearer ${f.branchKey}` } });

  it('kept, looked at, replaced, taken away; every branch gets a new version; the same again writes nothing', async () => {
    const { f, put, id } = await fixture();
    await setOn(f);
    const before = await versions(f);
    const res = await put(id, png('one'));
    const sha = createHash('sha256').update(png('one')).digest('hex');
    expect(res.json().data.photo).toEqual({ sha256: sha, content_type: 'image/png', bytes: 11 });
    expect(await versions(f)).toEqual(before.map((v) => v + 1));
    await put(id, png('one'));
    expect(await versions(f)).toEqual(before.map((v) => v + 1));
    expect(await media(f)).toEqual([{ target_id: id, kind: 'photo', sha256: sha, content_type: 'image/png', bytes: 11 }]);
    const seen = await cloud.app.inject({ url: `/v1/admin/menu-photos/${id}`, headers: owner(f).headers });
    expect([seen.headers['content-type'], seen.rawPayload]).toEqual(['image/png', png('one')]);
    await put(id, png('two'));
    expect((await media(f))![0]!.sha256).not.toBe(sha);
    const gone = await cloud.app.inject({ method: 'DELETE', url: `/v1/admin/menu-photos/${id}`, headers: owner(f).headers });
    expect(gone.json().data.photo).toBeNull();
    expect(await media(f)).toEqual([]);
    expect((await cloud.pool.query(`SELECT action FROM config_audit WHERE tenant_id = $1 AND entity = 'menu_photo' ORDER BY audit_id`, [f.tenantId])).rows.map((r) => r.action).sort()).toEqual(['archive', 'create', 'update']);
  });

  it('a hub gets the files of its own restaurant only', async () => {
    const { f, put, id } = await fixture();
    const { sha256 } = (await put(id, png('mine'))).json().data.photo;
    const own = await sync(f, sha256);
    expect([own.statusCode, own.rawPayload]).toEqual([200, png('mine')]);
    const theirs = 'c'.repeat(64);
    await cloud.pool.query(`INSERT INTO menu_media (tenant_id, target_id, kind, sha256, content_type, data, updated_at) VALUES ($1, 'X', 'photo', $2, 'image/png', $3, 1)`, [f.other.tenantId, theirs, png('theirs')]);
    expect((await sync(f, theirs)).statusCode).toBe(404);
  });

  it('too big, not what it says it is, an unknown dish: refused, nothing kept', async () => {
    const { f, put, id } = await fixture();
    expect((await put(id, png('x', MENU_PHOTO_MAX_BYTES))).statusCode).toBe(413);
    expect((await put(id, png('x'), 'image/webp')).statusCode).toBe(400);
    expect((await put(id, Buffer.from('<svg onload=alert(1)>'))).statusCode).toBe(400);
    expect((await put('NOPE', png('x'))).statusCode).toBe(404);
    expect(Number((await cloud.pool.query(`SELECT COUNT(*) AS n FROM menu_media WHERE tenant_id = $1`, [f.tenantId])).rows[0].n)).toBe(0);
  });
});
