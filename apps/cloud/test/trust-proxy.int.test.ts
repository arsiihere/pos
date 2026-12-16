import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestCloud, truncateAll, type TestCloud } from './helpers/test-cloud';

// 09 §6.1 C-1 (T1): behind Caddy (HOST=127.0.0.1) the client IP comes from X-Forwarded-For; without HOST
// the header is ignored (spec §1.5 S3: trustProxy 'loopback' only when HOST is loopback).
const cleanups: Array<() => Promise<void>> = [];
const seenIps: string[] = [];

describe('trustProxy [09 §6.1]', () => {
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
    seenIps.length = 0;
  });

  it('[09 T1 #1] HOST=127.0.0.1: the owner-login IP limiter counts two forwarded clients separately', { timeout: 30_000 }, async () => {
    const cloud = await open({ HOST: '127.0.0.1' });
    for (let i = 0; i < 30; i += 1) {
      const res = await login(cloud.app, '203.0.113.5');
      expect(res.statusCode).toBe(401);
    }
    const limited = await login(cloud.app, '203.0.113.5');
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe('IP_LOCKED_OUT');
    const other = await login(cloud.app, '198.51.100.7');
    expect(other.statusCode).toBe(401);
    expect(other.json().error.code).toBe('LOGIN_INVALID');
  });

  it('[09 T1 #2] HOST=127.0.0.1: request.ip is the right-most forwarded address (a spoofed left entry is ignored)', async () => {
    const cloud = await open({ HOST: '127.0.0.1' });
    await health(cloud.app, '1.2.3.4, 203.0.113.5');
    expect(seenIps).toEqual(['203.0.113.5']);
  });

  it('[09 T1 #3] HOST unset: X-Forwarded-For from a loopback peer is ignored', async () => {
    const cloud = await open();
    await health(cloud.app, '203.0.113.5');
    expect(seenIps).toEqual(['127.0.0.1']);
  });
});

async function open(env?: Record<string, string>): Promise<TestCloud> {
  const cloud = await createTestCloud(env !== undefined ? { env } : undefined);
  // A test-only hook records request.ip (a test route would need a tenantScope; the health route is allowlisted).
  cloud.app.addHook('onRequest', async (request) => {
    seenIps.push(request.ip);
  });
  cleanups.push(async () => {
    await truncateAll(cloud.pool);
    await cloud.close();
  });
  await truncateAll(cloud.pool);
  return cloud;
}

function login(app: FastifyInstance, forwardedFor: string) {
  return app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    payload: { email: 'nobody@example.com', password: 'password-1' },
    remoteAddress: '127.0.0.1',
    headers: { 'x-forwarded-for': forwardedFor },
  });
}

function health(app: FastifyInstance, forwardedFor: string) {
  return app.inject({
    method: 'GET',
    url: '/v1/health',
    remoteAddress: '127.0.0.1',
    headers: { 'x-forwarded-for': forwardedFor },
  });
}
