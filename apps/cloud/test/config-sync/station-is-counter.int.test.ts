import { BranchConfigSnapshotSchemaV4 } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshotBody, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { restaurantFixture, seedMenu, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// ⚠️ 01a v2.15 CS-3: the builder sends stations[].is_counter (read in the existing stations statement, +0 queries);
// an old row (written before 0027) is false; the V4 parse keeps it.
const HEADER: SnapshotHeader = {
  config_version: 42,
  currency_code: 'PKR',
  tax_enabled: false,
  day_stale_after_hours: 16,
  day_min_gap_hours: 4,
  business_day_end_local_ms: 14_400_000,
};

describe('[01a v2.15 CS-3] snapshot stations[].is_counter', () => {
  let cloud: TestCloud;
  let f: RestaurantFixture;

  beforeAll(async () => {
    cloud = await createTestCloud();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    f = await restaurantFixture(cloud);
    await seedMenu(cloud.pool, f, {});
  });

  const build = async () => {
    const client = await cloud.pool.connect();
    try {
      return await buildSnapshotBody(client, Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) }), f.branches[0], HEADER);
    } finally {
      client.release();
    }
  };

  it('a marked station sends true, an old (unmarked) row false; the V4 parse keeps it', async () => {
    await cloud.pool.query(`UPDATE stations SET is_counter = true WHERE tenant_id = $1 AND station_id = 'ST-2'`, [f.tenantId]);
    const raw = (await build()) as unknown as { stations: Array<{ station_id: string; is_counter?: unknown }> };
    expect(raw.stations.map((s) => [s.station_id, s.is_counter])).toEqual([
      ['ST-2', true],
      ['ST-1', false],
    ]);
    const parsed = BranchConfigSnapshotSchemaV4.parse(raw);
    expect(parsed.stations.find((s) => s.station_id === 'ST-2')!.is_counter).toBe(true);
    expect(parsed.stations.find((s) => s.station_id === 'ST-1')!.is_counter).toBe(false);
  });
});
