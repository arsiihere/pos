/// <reference types="node" />
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { openReadOnly } from '../../src/db/connection';
import { provisionFor } from '../helpers/provisioned-db';

// 10 T5 (A5, 03a v1.2.25 row A-1) with a real child process: the hub as the launcher spawns it (`cli.ts run`, an IPC
// channel), stopped by SIGTERM, IPC `stop`, IPC `disconnect`, and during a boot with blocking steps. The hard exit's
// 25 s (A5a) is checked with an injected timer in stop.int.test.ts (no timing asserts, AD-32).

const HUB = fileURLToPath(new URL('../../', import.meta.url));
const WAIT_MS = 90_000;

interface Hub {
  child: ChildProcess;
  home: string;
  dataDir: string;
  stdout: () => string;
  stderr: () => string;
  exited: Promise<number | null>;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(typeof address === 'object' && address !== null ? address.port : 0));
    });
  });
}

async function startHub(entry: string[]): Promise<Hub> {
  const home = mkdtempSync(join(tmpdir(), 'pos-stop-child-'));
  const dataDir = join(home, 'data');
  mkdirSync(dataDir);
  mkdirSync(join(home, 'backups'));
  const configPath = join(home, 'config.json');
  writeFileSync(
    configPath,
    JSON.stringify({
      cloud_base_url: 'http://127.0.0.1:9',
      http_port: await freePort(),
      data_dir: dataDir,
      backup_dir: join(home, 'backups'),
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
      advertised_host: '127.0.0.1',
      provisioned: { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'test-branch-api-key', confirmed_at: 1 },
    }),
  );
  await provisionFor(configPath); // 10 A3g: a provisioned config needs its DB with HubProvisioned
  const child = spawn(process.execPath, ['--import', 'tsx', ...entry], {
    cwd: HUB,
    env: { ...process.env, POS_HUB_CONFIG: configPath, POS_HUB_HOME: home },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let out = '';
  let err = '';
  child.stdout!.on('data', (chunk: Buffer) => (out += chunk.toString()));
  child.stderr!.on('data', (chunk: Buffer) => (err += chunk.toString()));
  const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
  return { child, home, dataDir, stdout: () => out, stderr: () => err, exited };
}

async function until(what: string, ok: () => boolean, hub: Hub): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!ok()) {
    if (hub.child.exitCode !== null) throw new Error(`hub exited ${hub.child.exitCode} before ${what}: ${hub.stderr()}`);
    if (Date.now() > deadline) throw new Error(`no ${what}: ${hub.stderr()}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const readyFile = (hub: Hub): string => join(hub.home, 'run', 'ready');

function countIn(hub: Hub, sql: string): number {
  const db = openReadOnly(join(hub.dataDir, 'hub.sqlite'));
  try {
    return db.prepare(sql).pluck().get() as number;
  } finally {
    db.close();
  }
}

describe('[10 T5] stop requests to a real hub process', () => {
  const hubs: Hub[] = [];
  afterEach(() => {
    for (const hub of hubs.splice(0)) {
      if (hub.child.exitCode === null) hub.child.kill('SIGKILL');
      rmSync(hub.home, { recursive: true, force: true });
    }
  });

  async function readyHub(): Promise<Hub> {
    const hub = await startHub(['src/cli.ts', 'run']);
    hubs.push(hub);
    await until('run/ready', () => existsSync(readyFile(hub)), hub);
    expect(JSON.parse(readFileSync(readyFile(hub), 'utf8'))).toEqual({ version: '0.0.0', pid: hub.child.pid });
    return hub;
  }

  it('SIGTERM → snapshot, exit 0; a second request (IPC stop) is ignored', async () => {
    const hub = await readyHub();
    hub.child.kill('SIGTERM');
    hub.child.send({ type: 'stop' });
    expect(await hub.exited).toBe(0);
    expect(hub.stderr()).not.toMatch(/failed/);
    expect(hub.stdout()).not.toContain('hub stop at SIGTERM failed');
    expect(countIn(hub, 'SELECT COUNT(*) FROM engine_snapshots')).toBeGreaterThan(0);
  }, WAIT_MS + 30_000);

  it('IPC { type: "stop" } → exit 0', async () => {
    const hub = await readyHub();
    hub.child.send({ type: 'stop' });
    expect(await hub.exited).toBe(0);
  }, WAIT_MS + 30_000);

  it('IPC disconnect (the launcher is gone) → exit 0', async () => {
    const hub = await readyHub();
    hub.child.disconnect();
    expect(await hub.exited).toBe(0);
  }, WAIT_MS + 30_000);

  it('a stop sent during a boot with blocking steps → exit 0 before listen (no ready, no HubStarted)', async () => {
    const hub = await startHub([fileURLToPath(new URL('./fixtures/blocking-boot.ts', import.meta.url))]);
    hubs.push(hub);
    await until('step 2', () => hub.stdout().includes('step 2\n'), hub);
    hub.child.kill('SIGTERM');
    expect(await hub.exited).toBe(0);
    expect(existsSync(readyFile(hub))).toBe(false);
    const bootJson = JSON.parse(readFileSync(join(hub.home, 'run', 'boot.json'), 'utf8')) as { step: number };
    expect(bootJson.step).toBeLessThan(7);
    expect(countIn(hub, `SELECT COUNT(*) FROM events WHERE event_type = 'HubStarted'`)).toBe(0);
  }, WAIT_MS + 30_000);
});
