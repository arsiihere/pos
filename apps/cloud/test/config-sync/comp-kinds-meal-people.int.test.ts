import { canonicalJson, sha256hex } from '@pos/domain/hash';
import { BranchConfigSnapshotSchemaV4 } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 08 v1.4 Part C §4.5 rows A-1, A-2 (01a v2.16), C9, C11a; §10.3 tests #32 (delivery half) and #38 (cloud half).
// meal_people rows are inserted in SQL here (the owner endpoints are 08c task w2).

const T = 1_761_000_000_000;
const HEADER: SnapshotHeader = {
  config_version: 42,
  currency_code: 'PKR',
  tax_enabled: false,
  day_stale_after_hours: 16,
  day_min_gap_hours: 4,
  business_day_end_local_ms: 14_400_000,
};
// Phone digits that must never appear anywhere in a snapshot (C11a).
const PHONES = ['+923001234567', '03219876543', '923335550001'];

describe('[08c A-1, A-2] snapshot: engine_settings.comp_reason_chip_kinds and tenant meal_people', () => {
  let cloud: TestCloud;
  let f: RestaurantFixture;
  let counter: ReturnType<typeof pgCounter>;

  beforeAll(async () => {
    cloud = await createTestCloud();
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    f = await restaurantFixture(cloud);
  });

  const tenant = () => Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) });
  const build = async () => {
    const client = await cloud.pool.connect();
    try {
      counter.reset();
      return await buildSnapshot(client, tenant(), f.branches[0], HEADER);
    } finally {
      client.release();
    }
  };
  const poll = async () => {
    const response = await cloud.app.inject({
      method: 'GET',
      url: `/v1/sync/config?config_version=0&directory_version=0`,
      headers: { authorization: `Bearer ${f.branchKey}` },
    });
    expect(response.statusCode, response.body).toBe(200);
    return response;
  };
  const insertPerson = async (tenantId: string, userId: string, id: string, name: string, phone: string, archivedAt: number | null = null) =>
    cloud.pool.query(
      `INSERT INTO meal_people (tenant_id, meal_person_id, name, phone, archived_at, created_by, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [tenantId, id, name, phone, archivedAt, userId, T],
    );

  it('[08c #32 delivery half; A-1] chips + kinds PATCHed through the settings route are delivered in engine_settings', async () => {
    const url = `/v1/admin/branches/${f.branches[0]}/settings`;
    const headers = { authorization: `Bearer ${f.token}` };
    const branch = (await cloud.app.inject({ method: 'GET', url, headers })).json().data.branch as { version: string };
    const patched = await cloud.app.inject({
      method: 'PATCH',
      url,
      headers,
      payload: { expected_version: branch.version, comp_reason_chips: ['Late', 'Staff khana', 'Sahib'], comp_reason_chip_kinds: ['guest_comp', 'staff_meal', 'owner_meal'] },
    });
    expect(patched.statusCode, patched.body).toBe(200);

    const { snapshot, snapshot_hash } = (await poll()).json().data.config;
    expect(snapshot_hash).toBe(sha256hex(canonicalJson(snapshot)));
    expect(BranchConfigSnapshotSchemaV4.parse(snapshot).engine_settings).toMatchObject({
      comp_reason_chips: ['Late', 'Staff khana', 'Sahib'],
      comp_reason_chip_kinds: ['guest_comp', 'staff_meal', 'owner_meal'],
    });
  });

  it('[08c A-1; 01a v2.19 CR-1] the default kinds (0032: the owner app\'s reasons) are delivered index-aligned with the default chips', async () => {
    expect((await build()).engine_settings).toMatchObject({
      comp_reason_chips: ['Guest (free)', 'Remake / quality', 'Staff meal', 'Owner meal'], // ⚠️ 01a v2.19 CR-1 (QA28-3): the owner app's reasons
      comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'staff_meal', 'owner_meal'],
    });
  });

  it('[08c #38 cloud half; A-2, C11a] meal_people carries { meal_person_id, name, active } only; archived → active: false; no phone anywhere', async () => {
    await insertPerson(f.tenantId, f.userId, 'MP-02', 'Sahib', PHONES[0]!);
    await insertPerson(f.tenantId, f.userId, 'MP-01', 'Begum Sahiba', PHONES[1]!, T - 1);
    // another tenant's person is never delivered
    await insertPerson(f.other.tenantId, f.other.userId, 'MP-99', 'Elsewhere', PHONES[2]!);

    const snapshot = await build();
    expect(snapshot.meal_people).toEqual([
      { meal_person_id: 'MP-01', name: 'Begum Sahiba', active: false },
      { meal_person_id: 'MP-02', name: 'Sahib', active: true },
    ]);
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain('phone');
    for (const phone of PHONES) expect(text).not.toContain(phone.replace('+', ''));

    // the same through the sync route (the delivered, hashed body)
    const response = await poll();
    expect(response.body).not.toContain('phone');
    for (const phone of PHONES) expect(response.body).not.toContain(phone.replace('+', ''));
    const { snapshot: delivered, snapshot_hash } = response.json().data.config;
    expect(snapshot_hash).toBe(sha256hex(canonicalJson(delivered)));
    expect(BranchConfigSnapshotSchemaV4.parse(delivered).meal_people).toEqual(snapshot.meal_people);
  });

  it('[08c #38 cloud half; A-2] a tenant with no meal people → meal_people: [] (always sent; a hub reads absent as empty too)', async () => {
    expect((await build()).meal_people).toEqual([]);
  });

  it('[08c A-2] the builder reads meal_people in one statement: 29 (was 28), independent of the number of people', async () => {
    const none = (await build(), counter.count);
    for (let i = 0; i < 25; i += 1) await insertPerson(f.tenantId, f.userId, `MP-${String(i).padStart(2, '0')}`, `Person ${i}`, '03001234567', i % 3 === 0 ? T : null);
    const many = (await build(), counter.count);
    expect(none).toBe(36); // 23 v0.2 §3: + 1 order_rules; 20 §4: + 1 type prices; 17 v0.4 §3: + 1 forms; 02q §5.3: + 1 table_qr; 15 v0.3 C-1: + 1 ordering; ⚠️ 14 v0.3 C-1: + 1 suppliers; ⚠️ 12 v1.3 A-1: + 1 delivery read; [08c A-2] + 1 meal_people read (28 → 29)
    expect(many).toBe(none);
  });
});
