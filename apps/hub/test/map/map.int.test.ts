/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { listRouteGuards } from '../../src/auth/guards';
import { writeHubConfigAtomic } from '../../src/config/write';
import { runMap } from '../../src/map/cli';
import { mapPath } from '../../src/map/file';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 12r v0.10 MP-1, MP-2, rows W-1 and T-1; R27 (the hub's side): `map install <file>` and GET /staff/map/city.pmtiles.

const URL_ = '/staff/map/city.pmtiles';
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** Not a real map: the 7 magic bytes, the version, then bytes that say where they are. */
function fixture(size = 1000, version = 3): Buffer {
  const bytes = Buffer.from(Array.from({ length: size }, (_, i) => i % 251));
  bytes.write('PMTiles', 0, 'latin1');
  bytes[7] = version;
  return bytes;
}

async function open(config?: Record<string, unknown>) {
  const hub = await createTestHub(config === undefined ? {} : { config });
  cleanups.push(() => hub.close());
  await hub.app.ready();
  const dir = mkdtempSync(join(tmpdir(), 'map-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const configPath = join(dir, 'config.json');
  writeHubConfigAtomic(configPath, hub.deps.config);
  let printed = '';
  const out = new Writable({ write: (chunk, _e, done) => { printed += String(chunk); done(); } });
  const install = async (bytes: Buffer, name = 'lahore.pmtiles') => {
    writeFileSync(join(dir, name), bytes);
    await runMap({ configPath, args: ['install', join(dir, name)], out });
  };
  return { hub, dir, configPath, out, install, printed: () => printed, dataDir: hub.deps.config.data_dir };
}

const get = (hub: TestHub, range?: string) =>
  hub.app.inject({ method: 'GET', url: URL_, headers: range === undefined ? {} : { range } });

describe('[12r MP-2] map install <file>', () => {
  it('copies the file beside the database; the running hub serves it at once; a second install replaces it', async () => {
    const t = await open();
    expect((await get(t.hub)).statusCode).toBe(404);
    await t.install(fixture());
    expect(mapPath(t.dataDir)).toBe(join(t.dataDir, 'map', 'city.pmtiles'));
    expect(readFileSync(mapPath(t.dataDir)).equals(fixture())).toBe(true);
    expect(t.printed()).toContain('1000 bytes');
    const first = await get(t.hub);
    expect(first.rawPayload.equals(fixture())).toBe(true);

    await t.install(fixture(1200));
    const second = await get(t.hub);
    expect(second.rawPayload).toHaveLength(1200);
    expect(second.headers.etag).not.toBe(first.headers.etag); // the page sees that the file under it changed
    expect(readdirSync(join(t.dataDir, 'map'))).toEqual(['city.pmtiles']);
  });

  it('not a PMTiles version 3 file, no such file, a wrong form → an error; the installed map stays and no temp file is left', async () => {
    const t = await open();
    await t.install(fixture());
    await expect(t.install(Buffer.from('<html>not a map</html>'), 'page.pmtiles')).rejects.toThrow(/PMTiles/);
    await expect(t.install(fixture(1000, 2), 'v2.pmtiles')).rejects.toThrow(/version 3/);
    await expect(t.install(Buffer.from('PMT'), 'short.pmtiles')).rejects.toThrow(/PMTiles/);
    await expect(runMap({ configPath: t.configPath, args: ['install', join(t.dir, 'none')], out: t.out })).rejects.toThrow(/ENOENT/);
    mkdirSync(join(t.dir, 'folder'));
    await expect(runMap({ configPath: t.configPath, args: ['install', join(t.dir, 'folder')], out: t.out })).rejects.toThrow();
    for (const args of [[], ['install'], ['remove', 'x'], ['install', 'a', 'b']]) {
      await expect(runMap({ configPath: t.configPath, args, out: t.out })).rejects.toThrow(/usage: map install <file>/);
    }
    expect(readdirSync(join(t.dataDir, 'map'))).toEqual(['city.pmtiles']);
    expect(readFileSync(mapPath(t.dataDir)).equals(fixture())).toBe(true);
  });

  it('is reached through the one dispatcher (10 A3e)', async () => {
    const t = await open();
    writeFileSync(join(t.dir, 'city'), fixture());
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'map', 'install', join(t.dir, 'city')], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)),
      env: { ...process.env, POS_HUB_CONFIG: t.configPath },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: '' });
    expect(existsSync(mapPath(t.dataDir))).toBe(true);
  });
});

describe('[12r W-1; R27] GET /staff/map/city.pmtiles', () => {
  it('no Range → 200, the whole file; one range → 206 with exactly those bytes', async () => {
    const t = await open();
    await t.install(fixture());
    const whole = await get(t.hub);
    expect(whole.statusCode).toBe(200);
    expect(whole.headers).toMatchObject({ 'content-length': '1000', 'accept-ranges': 'bytes', 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });

    for (const [range, from, to] of [
      ['bytes=0-6', 0, 6],
      ['bytes=100-299', 100, 299],
      ['bytes=999-999', 999, 999],
      ['bytes=900-', 900, 999],
      ['bytes=-10', 990, 999],
      ['bytes=-5000', 0, 999],
      ['bytes=0-16383', 0, 999], // pmtiles asks for 16 KB first, whatever the size
    ] as const) {
      const part = await get(t.hub, range);
      expect(part.statusCode, range).toBe(206);
      expect(part.headers['content-range'], range).toBe(`bytes ${from}-${to}/1000`);
      expect(part.headers['content-length'], range).toBe(String(to - from + 1));
      expect(part.rawPayload.equals(fixture().subarray(from, to + 1)), range).toBe(true);
      expect(part.headers.etag, range).toBe(whole.headers.etag);
    }
  });

  it('a bad range → 416 with the size and no body', async () => {
    const t = await open();
    await t.install(fixture());
    for (const range of ['bytes=1000-', 'bytes=5-2', 'bytes=-0', 'bytes=-', 'bytes=a-b', 'items=0-5', 'bytes=0-1,5-6', '']) {
      const bad = await get(t.hub, range);
      expect(bad.statusCode, range).toBe(416);
      expect(bad.headers['content-range'], range).toBe('bytes */1000');
      expect(bad.body, range).toBe('');
    }
  });

  it('streams: a reader who leaves in the middle of a big file harms nobody', async () => {
    const t = await open();
    const big = fixture(20 * 1024 * 1024);
    await t.install(big);
    await t.hub.app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = t.hub.app.server.address() as AddressInfo;
    await new Promise<void>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: URL_, headers: { host: `127.0.0.1:${t.hub.deps.config.http_port}` } }, (res) => {
        expect(res.statusCode).toBe(200);
        res.once('data', () => { res.destroy(); resolve(); });
      });
      req.on('error', reject);
      req.end();
    });
    const tail = await get(t.hub, 'bytes=-100');
    expect(tail.rawPayload.equals(big.subarray(-100))).toBe(true);
    expect(t.hub.logs()).not.toContain('"level":50,"msg":"unhandled');
  });

  it('no map installed → 404 ROUTE_NOT_FOUND, with and without a Range; the route is `static`: guests are refused', async () => {
    const t = await open();
    for (const range of [undefined, 'bytes=0-6']) {
      const none = await get(t.hub, range);
      expect(none.statusCode).toBe(404);
      expect(none.json().error.code).toBe('ROUTE_NOT_FOUND');
    }
    expect(listRouteGuards(t.hub.app).filter((r) => r.url === URL_)).toEqual([{ method: 'GET', url: URL_, guards: ['host', 'guest'] }]);
    const g = await open({ guest_network_cidrs: ['10.9.0.0/16'] });
    await g.install(fixture());
    const denied = await g.hub.app.inject({ method: 'GET', url: URL_, remoteAddress: '10.9.0.5' });
    expect(denied.statusCode).toBe(403);
  });
});
