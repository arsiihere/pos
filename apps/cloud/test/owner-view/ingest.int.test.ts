import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listTenantScopes } from '../../src/plugins/tenant-scope';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { ROUTE_CASES } from '../helpers/route-cases';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { OWNER_DAYS_TYPE, body, ownerDoc, push, pushDoc, pushRaw } from './helpers';

// 07 v0.9.2 §7.3 (Y-1), T17: the ingest route's own scope — key first, one content type, an async gzip parser with an
// 8 MiB decoded cap and secure-json-parse, a 1 MiB compressed bodyLimit.

let cloud: TestCloud;
let f: RestaurantFixture;
beforeAll(async () => {
  cloud = await createTestCloud();
  f = await restaurantFixture(cloud);
});
afterAll(async () => {
  await cloud.close();
});

const bomb = () => gzipSync(Buffer.alloc(9 * 1024 * 1024, 0x20)); // 9 MiB of spaces, ~9 KB compressed

describe('[07 T17] POST /v1/sync/owner-days transport', () => {
  it('a bad key plus a gzip bomb → 401 before the body is read, and the server answers the next request', async () => {
    const bad = await pushRaw(cloud, 'not-a-key', bomb());
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('BRANCH_API_KEY_INVALID');
    const next = await push(cloud, f.branchKey, body(1, []));
    expect(next.statusCode).toBe(200);
  });

  it('a valid key plus a gzip bomb → 413 PAYLOAD_TOO_LARGE { limit_bytes: 8388608 }', async () => {
    const response = await pushRaw(cloud, f.branchKey, bomb());
    expect(response.statusCode).toBe(413);
    expect(response.json().error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', details: { limit_bytes: 8_388_608 } });
  });

  it('a compressed body over 1 MiB → 413 PAYLOAD_TOO_LARGE { limit_bytes: 1048576 }', async () => {
    const response = await pushRaw(cloud, f.branchKey, gzipSync(randomBytes(1_100_000)));
    expect(response.statusCode).toBe(413);
    expect(response.json().error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', details: { limit_bytes: 1_048_576 } });
  });

  it('application/json → 400 VALIDATION_FAILED', async () => {
    const response = await pushRaw(cloud, f.branchKey, JSON.stringify(body(1, [])), 'application/json');
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('bad gzip → 400 VALIDATION_FAILED { field: body }', async () => {
    const response = await pushRaw(cloud, f.branchKey, Buffer.from('not gzip at all'));
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'body' } });
  });

  it('bad JSON inside good gzip → 400 VALIDATION_FAILED { field: body }', async () => {
    const response = await pushRaw(cloud, f.branchKey, gzipSync('{"hub_time":'));
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'body' } });
  });

  it('a __proto__ key → 400 VALIDATION_FAILED', async () => {
    const response = await pushRaw(cloud, f.branchKey, gzipSync('{"__proto__":{"x":1},"hub_time":1}'));
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
    const ctor = await pushRaw(cloud, f.branchKey, gzipSync('{"constructor":{"prototype":{"x":1}}}'));
    expect(ctor.statusCode).toBe(400);
    expect(ctor.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('an empty body → 400 VALIDATION_FAILED (with and without the content type)', async () => {
    for (const type of [OWNER_DAYS_TYPE, null]) {
      const response = await pushRaw(cloud, f.branchKey, Buffer.alloc(0), type);
      expect(response.statusCode, String(type)).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_FAILED');
    }
  });

  it('an envelope that fails its schema (8 docs, a missing hub_time) → 400 VALIDATION_FAILED', async () => {
    const doc = pushDoc(ownerDoc(f.branches[0], 'DAY_1'));
    expect((await push(cloud, f.branchKey, body(1, Array.from({ length: 8 }, () => doc)))).statusCode).toBe(400);
    const noTime: Partial<ReturnType<typeof body>> = body(1, []);
    delete noTime.hub_time;
    expect((await push(cloud, f.branchKey, noTime)).statusCode).toBe(400);
  });

  it('the route is a branch-key route in ROUTE_CASES', async () => {
    const scopes = new Map(listTenantScopes(cloud.app).map((r) => [`${r.method} ${r.url}`, r.tenantScope]));
    expect(scopes.get('POST /v1/sync/owner-days')).toBe('branch-key');
    expect(Object.keys(ROUTE_CASES)).toContain('POST /v1/sync/owner-days');
  });
});
