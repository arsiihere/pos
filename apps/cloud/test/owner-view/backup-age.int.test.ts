import { OwnerPushResponse } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { body, push } from './helpers';

// 07 v0.9.12 row O-2 (10 row O-2; Foundation v1.21 F-2, D53): the hub heartbeat carries `meta.last_backup_at { local, usb }`
// (each the newest BackupCompleted's pair time, or null). An old hub that sends no `meta` keeps working.

let cloud: TestCloud;
let f: RestaurantFixture;
const T = 1_761_000_000_000;

beforeAll(async () => {
  cloud = await createTestCloud();
  f = await restaurantFixture(cloud);
});
afterAll(async () => {
  await cloud.close();
});
beforeEach(async () => {
  await cloud.pool.query('DELETE FROM owner_days');
  await cloud.pool.query('DELETE FROM branch_owner_sync');
  cloud.clock.set(T);
});

const ok = (response: { statusCode: number; json(): unknown }) => {
  expect(response.statusCode).toBe(200);
  return OwnerPushResponse.parse(response.json()).data.status;
};

describe('[07 v0.9.12 O-2] heartbeat wire: meta.last_backup_at', () => {
  it('accepts meta.last_backup_at with times or nulls', async () => {
    expect(ok(await push(cloud, f.branchKey, body(1, [], { meta: { last_backup_at: { local: T - 1_000, usb: T - 2_000 } } } as never)))).toBe('ok');
    expect(ok(await push(cloud, f.branchKey, body(1, [], { meta: { last_backup_at: { local: null, usb: null } } } as never)))).toBe('ok');
  });

  it('an old hub without meta keeps working', async () => {
    expect(ok(await push(cloud, f.branchKey, body(1, [])))).toBe('ok');
  });

  it('a malformed meta refuses the body (VALIDATION_FAILED)', async () => {
    for (const meta of [{ last_backup_at: { local: 'yesterday', usb: null } }, { last_backup_at: { local: null } }, { last_backup_at: { local: null, usb: null, cloud: 1 } }, { other: 1 }]) {
      const response = await push(cloud, f.branchKey, body(1, [], { meta } as never));
      expect(response.statusCode, JSON.stringify(meta)).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_FAILED');
    }
  });
});
