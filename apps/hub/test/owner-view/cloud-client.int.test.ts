// 07 v0.9.3 §6.2 (C-14): the hub's cloud reset call — POST, branch key, no body and no content-type; only
// 200 { data: { generation } } is ok, anything else (4xx, 5xx, bad JSON, no server) is "unavailable".
// §7.2 step 3: the push call — POST the gzipped batch as application/vnd.pos.owner-days.v1+gzip; the answer is sorted
// by the §7.2 response table (ok / 401-403 unauthorized / 404, 5xx, network, bad reply offline / other 4xx http).
import { gunzipSync, gzipSync } from 'node:zlib';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { httpOwnerSyncClient } from '../../src/owner-view/cloud-client';

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = undefined;
});

async function cloud(status: number, body: string): Promise<{ url: string; seen: Array<{ method: string; url: string; headers: IncomingMessage['headers']; body: string }> }> {
  const seen: Array<{ method: string; url: string; headers: IncomingMessage['headers']; body: string }> = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: req.headers['content-encoding'] === undefined && raw[0] === 0x1f ? gunzipSync(raw).toString() : raw.toString() });
      res.writeHead(status, { 'content-type': 'application/json' }).end(body);
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen };
}

describe('[07 §6.2] httpOwnerSyncClient.reset', () => {
  it('POST /v1/sync/owner-days/reset with the branch key, no body, no content-type → { ok, generation }', async () => {
    const c = await cloud(200, JSON.stringify({ data: { generation: 3 } }));
    await expect(httpOwnerSyncClient(c.url, 'KEY_1').reset()).resolves.toEqual({ kind: 'ok', generation: 3 });
    expect(c.seen).toHaveLength(1);
    expect(c.seen[0]).toMatchObject({ method: 'POST', url: '/v1/sync/owner-days/reset', body: '' });
    expect(c.seen[0]!.headers.authorization).toBe('Bearer KEY_1');
    expect(c.seen[0]!.headers['content-type']).toBeUndefined();
  });

  it.each([
    [401, '{"error":{"code":"UNAUTHORIZED"}}'],
    [500, '{}'],
    [200, 'not json'],
    [200, '{"data":{"generation":"3"}}'],
  ])('%i %s → unavailable', async (status, body) => {
    const c = await cloud(status, body);
    await expect(httpOwnerSyncClient(c.url, 'KEY_1').reset()).resolves.toEqual({ kind: 'unavailable' });
  });

  it('no server → unavailable', async () => {
    await expect(httpOwnerSyncClient('http://127.0.0.1:9', 'KEY_1').reset()).resolves.toEqual({ kind: 'unavailable' });
  });
});

describe('[07 §7.2 step 3] httpOwnerSyncClient.push', () => {
  const batch = gzipSync(JSON.stringify({ hub_time: 1, generation: 1, open_business_day_id: null, open_as_of: null, docs: [] }));
  const ok = { data: { status: 'ok', results: [{ business_day_id: 'BD1', result: 'stored' }] } };

  it('POST /v1/sync/owner-days with the branch key and the gzip content type → { ok, data }', async () => {
    const c = await cloud(200, JSON.stringify(ok));
    await expect(httpOwnerSyncClient(c.url, 'KEY_1').push(batch)).resolves.toEqual({ kind: 'ok', data: ok.data });
    expect(c.seen[0]).toMatchObject({ method: 'POST', url: '/v1/sync/owner-days' });
    expect(c.seen[0]!.headers.authorization).toBe('Bearer KEY_1');
    expect(c.seen[0]!.headers['content-type']).toBe('application/vnd.pos.owner-days.v1+gzip');
    expect(JSON.parse(c.seen[0]!.body)).toMatchObject({ generation: 1, docs: [] });
  });

  it.each([
    [401, '{}', { kind: 'unauthorized' }],
    [403, '{}', { kind: 'unauthorized' }],
    [404, '{}', { kind: 'offline' }],
    [500, '{}', { kind: 'offline' }],
    [503, '{}', { kind: 'offline' }],
    [400, '{}', { kind: 'http', status: 400 }],
    [413, '{}', { kind: 'http', status: 413 }],
    [422, '{}', { kind: 'http', status: 422 }],
    [200, 'not json', { kind: 'offline' }],
    [200, '{"data":{"status":"ok"}}', { kind: 'offline' }],
  ])('%i %s → %j', async (status, body, expected) => {
    const c = await cloud(status, body);
    await expect(httpOwnerSyncClient(c.url, 'KEY_1').push(batch)).resolves.toEqual(expected);
  });

  it('no server → offline', async () => {
    await expect(httpOwnerSyncClient('http://127.0.0.1:9', 'KEY_1').push(batch)).resolves.toEqual({ kind: 'offline' });
  });
});
