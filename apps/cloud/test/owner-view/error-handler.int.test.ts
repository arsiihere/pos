import type { FastifyRequest } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { restaurantFixture } from '../helpers/restaurant';
import { createTestCloud } from '../helpers/test-cloud';

// 07 v0.9.2 §9 (C-7): any FST_ERR_CTP_* error with a 4xx status maps to PAYLOAD_TOO_LARGE (413) or VALIDATION_FAILED
// (400) on every cloud route, never 500. §7.3: the route option tenantGuardHook 'onRequest' runs the key guard before the
// body is buffered or parsed.

describe('[07 §9, §7.3] cloud body-parser errors and the onRequest key guard', () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  async function setup() {
    const cloud = await createTestCloud();
    cleanups.push(() => cloud.close());
    const f = await restaurantFixture(cloud);
    return { cloud, f };
  }

  it('[07 §9 C-7] a malformed JSON body on an existing route → 400 VALIDATION_FAILED, not 500', async () => {
    const { cloud, f } = await setup();
    const response = await cloud.app.inject({
      method: 'POST',
      url: '/v1/hubs/confirm',
      headers: { authorization: `Bearer ${f.branchKey}`, 'content-type': 'application/json' },
      payload: '{"hub_version":',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('[07 §9 C-7] an unsupported content type → 400 VALIDATION_FAILED (415 is mapped)', async () => {
    const { cloud, f } = await setup();
    const response = await cloud.app.inject({
      method: 'POST',
      url: '/v1/hubs/confirm',
      headers: { authorization: `Bearer ${f.branchKey}`, 'content-type': 'application/xml' },
      payload: '<x/>',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('[07 §9] a body over the 1 MiB bodyLimit → 413 PAYLOAD_TOO_LARGE { limit_bytes: 1048576 }', async () => {
    const { cloud, f } = await setup();
    const response = await cloud.app.inject({
      method: 'POST',
      url: '/v1/hubs/confirm',
      headers: { authorization: `Bearer ${f.branchKey}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ hub_version: '1.0.0', pad: 'x'.repeat(1_100_000) }),
    });
    expect(response.statusCode).toBe(413);
    expect(response.json().error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', details: { limit_bytes: 1_048_576 } });
  });

  it("[07 §7.3] tenantGuardHook 'onRequest': a bad key → 401 before the body parser runs; a good key parses and sets the tenant", async () => {
    const cloud = await createTestCloud();
    cleanups.push(() => cloud.close());
    const parsed: string[] = [];
    await cloud.app.register(async (scope) => {
      scope.removeAllContentTypeParsers();
      scope.addContentTypeParser('application/x-probe', { parseAs: 'buffer' }, async (request: FastifyRequest) => {
        parsed.push(request.url);
        return {};
      });
      scope.post('/v1/test/on-request', { config: { tenantScope: 'branch-key', tenantGuardHook: 'onRequest' } }, async (request) => ({
        tenant: request.tenant?.tenantId ?? null,
      }));
      scope.post('/v1/test/pre-handler', { config: { tenantScope: 'branch-key' } }, async () => ({}));
    });
    const f = await restaurantFixture(cloud);
    const send = (url: string, key: string) =>
      cloud.app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-probe' }, payload: 'x' });

    const bad = await send('/v1/test/on-request', 'not-a-key');
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('BRANCH_API_KEY_INVALID');
    expect(parsed).toEqual([]);

    const good = await send('/v1/test/on-request', f.branchKey);
    expect(good.statusCode).toBe(200);
    expect(good.json()).toEqual({ tenant: f.tenantId });
    expect(parsed).toEqual(['/v1/test/on-request']);

    // without the option the guard stays a preHandler: the body is parsed first (unchanged behaviour)
    const old = await send('/v1/test/pre-handler', 'not-a-key');
    expect(old.statusCode).toBe(401);
    expect(parsed).toEqual(['/v1/test/on-request', '/v1/test/pre-handler']);
  });
});
