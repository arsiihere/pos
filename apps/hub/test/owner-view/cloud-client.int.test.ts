// 07 v0.9.3 §6.2 (C-14): the hub's cloud reset call — POST, branch key, no body and no content-type; only
// 200 { data: { generation } } is ok, anything else (4xx, 5xx, bad JSON, no server) is "unavailable".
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
    let data = '';
    req.on('data', (c: Buffer) => (data += c.toString()));
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: data });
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
