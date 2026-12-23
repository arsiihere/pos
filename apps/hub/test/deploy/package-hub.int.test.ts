/// <reference types="node" />
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openReadOnly } from '../../src/db/connection';
import { provisionFor } from '../helpers/provisioned-db';

// 10 §6.2 T0 (gate, Linux, no network): build.mjs + `package-hub.mjs <os> --test` into a temp folder outside the
// checkout; the packaged linux folder starts unprovisioned (/health setup, /setup, a /ui/ file) and provisioned
// (/health ready, /staff/, /kds/, an /admin/ page), with its own Node binary, from a cwd outside the checkout.
// Running hub.mjs (argv[1] = hub.mjs) writes no admin bootstrap token (A3e: the entry guards are gone).
// The launcher rows (10 plan task 6): the package carries `launcher/launcher.mjs` (Node builtins only, A6a); the packaged
// launcher with the package's own Node runs `install <package> --allow-test` twice (the same end state, A6f) and
// `run` (the hub child answers /health, READY_ONCE, a stop → one IPC stop → exit 0, A6a).
const HUB = fileURLToPath(new URL('../../', import.meta.url));
const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const VERSION = '0.1.0';

const work = mkdtempSync(join(tmpdir(), 'pos-t0-'));
const pkg = (os: string): string => join(work, `pos-hub-${VERSION}-${os}-x64`);
const children: ChildProcess[] = [];

function packageHub(os: string): void {
  const r = spawnSync(process.execPath, ['package-hub.mjs', os, '--test', '--out', work], { cwd: HUB, encoding: 'utf8', timeout: 240_000 });
  if (r.status !== 0) throw new Error(`package-hub.mjs ${os} --test: exit ${r.status}\n${r.stdout}\n${r.stderr}`);
}

function walk(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'));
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

async function startPackaged(name: string, config: Record<string, unknown>): Promise<{ port: number; child: ChildProcess; stderr: () => string }> {
  const port = await freePort();
  const home = join(work, name);
  mkdirSync(join(home, 'data'), { recursive: true });
  const configPath = join(home, 'config.json');
  writeFileSync(configPath, JSON.stringify({ ...config, http_port: port, data_dir: join(home, 'data'), backup_dir: join(home, 'data') }));
  const dir = pkg('linux');
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, TZ: process.env.TZ, POS_HUB_CONFIG: configPath };
  let err = '';
  await provisionFor(configPath); // 10 A3g: a provisioned config needs its DB with HubProvisioned
  const child = spawn(join(dir, 'bin/node'), [join(dir, 'hub.mjs'), 'run'], { cwd: home, env, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr?.on('data', (chunk: Buffer) => (err += chunk.toString('utf8')));
  children.push(child);
  for (let i = 0; i < 300; i += 1) {
    if (child.exitCode !== null) throw new Error(`packaged hub exited ${child.exitCode}: ${err}`);
    try {
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      if (health.ok) return { port, child, stderr: () => err };
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`packaged hub did not answer /health: ${err}`);
}

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  const exited = new Promise((r) => child.once('exit', r));
  child.kill('SIGTERM');
  await exited;
}

const get = (port: number, path: string): Promise<Response> => fetch(`http://127.0.0.1:${port}${path}`);

const BASE_CONFIG = {
  cloud_base_url: 'http://127.0.0.1:9',
  min_client_version: '1.0.0',
  backup_encryption_key: Buffer.alloc(32, 1).toString('base64'),
};

beforeAll(() => {
  packageHub('linux');
  packageHub('win32');
}, 480_000);

afterAll(async () => {
  for (const child of children) await stop(child);
  rmSync(work, { recursive: true, force: true });
});

describe('[10 §6.2 T0] the packaged --test folder', () => {
  it('is outside the checkout', () => {
    expect(relative(REPO, work).startsWith('..')).toBe(true);
  });

  it.each(['linux', 'win32'])('%s: manifest.json (A7a) lists every file with its size and sha256', (os) => {
    const dir = pkg(os);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({ version: VERSION, build: 1, os, node: process.version, test: true, min_client_version: expect.any(String), launcher_min: expect.any(String) });
    expect(manifest.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(Number.isNaN(Date.parse(manifest.built_at))).toBe(false);
    expect(manifest.migrations_count).toBe(readdirSync(join(HUB, 'src/db/migrations')).filter((f) => f.endsWith('.sql')).length);
    const files = walk(dir).filter((f) => f !== 'manifest.json').sort();
    expect(Object.keys(manifest.files).sort()).toEqual(files);
    for (const file of files) {
      const body = readFileSync(join(dir, file));
      expect(manifest.files[file], file).toEqual({ size: statSync(join(dir, file)).size, sha256: createHash('sha256').update(body).digest('hex') });
    }
  });

  it('linux: A7 contents — bin/node, hub.mjs, usb-child.mjs, only the linux natives, migrations, ui-kit, every client build', () => {
    const files = walk(pkg('linux'));
    for (const f of ['bin/node', 'hub.mjs', 'usb-child.mjs', 'node_modules/better-sqlite3/prebuilds/linux-x64.node', 'ui-kit/tokens.css', 'ui-kit/components/bundle.css', 'db/migrations/0001_event_store.sql'])
      expect(files, f).toContain(f);
    for (const app of ['admin-stock', 'staff', 'kds', 'admin-kitchen-screens', 'admin-printers', 'admin-fiscal', 'admin-food-cost', 'admin-owner'])
      expect(files, app).toContain(`client/dist/${app}/index.html`);
    expect(files.filter((f) => f.startsWith('node_modules/better-sqlite3/prebuilds/'))).toEqual(['node_modules/better-sqlite3/prebuilds/linux-x64.node']);
    expect(files.some((f) => f.startsWith('node_modules/@node-rs/argon2-linux-x64-gnu/') && f.endsWith('.node'))).toBe(true);
    // ⚠️ 03c v1.0.42 IM-T4: resvg, its linux-x64-gnu build and the slip fonts
    expect(files).toContain('node_modules/@resvg/resvg-js/index.js');
    expect(files.some((f) => f.startsWith('node_modules/@resvg/resvg-js-linux-x64-gnu/') && f.endsWith('.node'))).toBe(true);
    expect(files).toContain('assets/fonts/nastaliq-700.ttf');
    expect(files).toContain('assets/fonts/figtree-500.ttf');
    expect(files.filter((f) => f.endsWith('.node') || f.endsWith('.exe'))).toEqual(
      files.filter((f) => f.endsWith('.node') || f.endsWith('.exe')).filter((f) => f.includes('linux')),
    );
    expect(files.some((f) => f.startsWith('client/dist/owner/'))).toBe(false);
  });

  it('BR-14: linux carries deploy/linux/ (install.sh, the units, the pos-hub wrapper) as in the checkout, in the manifest; win32 does not', () => {
    const dir = pkg('linux');
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { files: Record<string, unknown> };
    for (const f of ['install.sh', 'pos-hub.service', 'media-posbackup.mount', 'media-posbackup.automount', 'pos-hub']) {
      const rel = `deploy/linux/${f}`;
      expect(manifest.files[rel], rel).toBeDefined();
      expect(readFileSync(join(dir, rel), 'utf8'), rel).toBe(readFileSync(join(HUB, rel), 'utf8'));
    }
    for (const f of ['install.sh', 'pos-hub']) expect(statSync(join(dir, 'deploy/linux', f)).mode & 0o777, f).toBe(0o755);
    expect(walk(dir).filter((f) => f.startsWith('deploy/')).sort()).toEqual(
      ['install.sh', 'media-posbackup.automount', 'media-posbackup.mount', 'pos-hub', 'pos-hub.service'].map((f) => `deploy/linux/${f}`),
    );
    expect(walk(pkg('win32')).some((f) => f.startsWith('deploy/'))).toBe(false);
  });

  it('win32: pos-hub.exe, hub.mjs, only the win32 natives (packaged on Linux, HA16-6), no usb-child.mjs', () => {
    const files = walk(pkg('win32'));
    expect(files).toContain('pos-hub.exe');
    expect(files).toContain('hub.mjs');
    expect(files).not.toContain('usb-child.mjs');
    expect(files).not.toContain('bin/node');
    expect(files.filter((f) => f.startsWith('node_modules/better-sqlite3/prebuilds/'))).toEqual(['node_modules/better-sqlite3/prebuilds/win32-x64.node']);
    expect(files.some((f) => f.startsWith('node_modules/@node-rs/argon2-win32-x64-msvc/') && f.endsWith('.node'))).toBe(true);
    // ⚠️ 03c v1.0.42 IM-T4: resvg, its win32-x64-msvc build and the slip fonts
    expect(files).toContain('node_modules/@resvg/resvg-js/index.js');
    expect(files.some((f) => f.startsWith('node_modules/@resvg/resvg-js-win32-x64-msvc/') && f.endsWith('.node'))).toBe(true);
    expect(files).toContain('assets/fonts/nastaliq-700.ttf');
    expect(files).toContain('assets/fonts/figtree-500.ttf');
    expect(files.filter((f) => f.endsWith('.node')).every((f) => f.includes('win32'))).toBe(true);
    expect(files.some((f) => f.startsWith('bin/'))).toBe(false);
  });

  it('linux, unprovisioned: /health setup, /setup 200, a /ui/ file 200', async () => {
    const { port, child } = await startPackaged('setup', BASE_CONFIG);
    const health = (await (await get(port, '/health')).json()) as { data: { status: string } };
    expect(health.data.status).toBe('setup');
    expect((await get(port, '/setup')).status).toBe(200);
    const css = await get(port, '/ui/tokens.css');
    expect(css.status).toBe(200);
    expect(await css.text()).toBe(readFileSync(join(REPO, 'packages/ui-kit/tokens.css'), 'utf8'));
    await stop(child);
  }, 60_000);

  it('linux, provisioned: /health ready with this build version, /staff/, /kds/, /admin/stock/ 200; no bootstrap token written', async () => {
    const { port, child, stderr } = await startPackaged('ready', {
      ...BASE_CONFIG,
      advertised_host: '127.0.0.1',
      provisioned: { tenant_id: 'tenant-t0', branch_id: 'branch-t0', branch_name: 'T0', branch_api_key: 'test-key', confirmed_at: 1 },
    });
    let status = '';
    for (let i = 0; i < 300 && status !== 'ready'; i += 1) {
      status = ((await (await get(port, '/health')).json()) as { data: { status: string } }).data.status;
      if (status !== 'ready') await new Promise((r) => setTimeout(r, 100));
    }
    expect(status, stderr()).toBe('ready');
    const health = (await (await get(port, '/health')).json()) as { data: { hub_version: string } };
    expect(health.data.hub_version).toBe(VERSION);
    for (const path of ['/staff/', '/kds/', '/admin/stock/']) {
      const page = await get(port, path);
      expect(page.status, path).toBe(200);
      expect(await page.text(), path).toContain('<html');
    }
    await stop(child);
    const db = openReadOnly(join(work, 'ready/data/hub.sqlite'));
    try {
      const issued = db.prepare("SELECT COUNT(*) AS n FROM events WHERE event_type = 'AdminBootstrapTokenIssued'").get() as { n: number };
      expect(issued.n).toBe(0);
    } finally {
      db.close();
    }
    expect(existsSync(join(work, 'ready/data/hub.sqlite'))).toBe(true);
  }, 60_000);

  it.each(['linux', 'win32'])('%s: launcher/launcher.mjs is in the package and imports Node builtins only (A6a)', (os) => {
    const text = readFileSync(join(pkg(os), 'launcher/launcher.mjs'), 'utf8');
    const specifiers = [...text.matchAll(/(?:^|[;\s])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2]);
    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((sp) => !sp!.startsWith('node:'))).toEqual([]);
    expect(text).not.toContain('better-sqlite3');
  });

  describe('the packaged launcher (linux)', () => {
    const home = join(work, 'launcher-home');
    const launcher = (args: string[], env: NodeJS.ProcessEnv = {}): ReturnType<typeof spawnSync> =>
      spawnSync(join(pkg('linux'), 'bin/node'), [join(pkg('linux'), 'launcher/launcher.mjs'), ...args], {
        cwd: work,
        encoding: 'utf8',
        timeout: 120_000,
        env: { PATH: process.env.PATH, TZ: process.env.TZ, POS_HUB_HOME: home, POS_HUB_CONFIG: join(home, 'config.json'), ...env },
      });
    function appTree(): Record<string, string> {
      const out: Record<string, string> = {};
      for (const f of walk(join(home, 'app'))) out[f] = createHash('sha256').update(readFileSync(join(home, 'app', f))).digest('hex');
      return out;
    }
    let port = 0;

    it('install <package> without --allow-test is refused (a test package); with it, twice → exit 0, the same end state (A6f)', async () => {
      port = await freePort();
      mkdirSync(home, { recursive: true });
      const seed = JSON.stringify({ http_port: port, cloud_base_url: 'http://127.0.0.1:9', maintenance_hour: 4 });
      const refused = launcher(['install', pkg('linux'), '--seed', seed]);
      expect(refused.status, String(refused.stderr)).toBe(2);
      const first = launcher(['install', pkg('linux'), '--allow-test', '--seed', seed]);
      expect(first.status, String(first.stderr)).toBe(0);
      const once = appTree();
      expect(once['current.json']).toBeDefined();
      expect(JSON.parse(readFileSync(join(home, 'app/current.json'), 'utf8'))).toEqual({ version: VERSION });
      expect(JSON.parse(readFileSync(join(home, 'app', VERSION, 'COMMITTED'), 'utf8'))).toMatchObject({ seq: 1 });
      const second = launcher(['install', pkg('linux'), '--allow-test', '--seed', seed]);
      expect(second.status, String(second.stderr)).toBe(0);
      expect(appTree()).toEqual(once);
      expect(JSON.parse(readFileSync(join(home, 'config.json'), 'utf8'))).toMatchObject({ http_port: port, data_dir: join(home, 'data') });
    }, 240_000);

    it('run: spawns the installed hub, /health answers, ready → READY_ONCE, a stop → exit 0', async () => {
      const proc = spawn(join(pkg('linux'), 'bin/node'), [join(pkg('linux'), 'launcher/launcher.mjs'), 'run'], {
        cwd: work,
        env: { PATH: process.env.PATH, TZ: process.env.TZ, POS_HUB_HOME: home, POS_HUB_CONFIG: join(home, 'config.json') },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      children.push(proc);
      let out = '';
      proc.stdout?.on('data', (c: Buffer) => (out += c.toString('utf8')));
      proc.stderr?.on('data', (c: Buffer) => (out += c.toString('utf8')));
      let ok = false;
      for (let i = 0; i < 300 && !ok; i += 1) {
        if (proc.exitCode !== null) throw new Error(`launcher exited ${proc.exitCode}: ${out}`);
        try {
          ok = (await fetch(`http://127.0.0.1:${port}/health`)).ok;
        } catch {
          // not listening yet
        }
        if (!ok) await new Promise((r) => setTimeout(r, 100));
      }
      expect(ok, out).toBe(true);
      for (let i = 0; i < 100 && !existsSync(join(home, 'app', VERSION, 'READY_ONCE')); i += 1) await new Promise((r) => setTimeout(r, 100));
      expect(existsSync(join(home, 'app', VERSION, 'READY_ONCE')), out).toBe(true);
      const child = JSON.parse(readFileSync(join(home, 'run/child.json'), 'utf8'));
      expect(child).toMatchObject({ launcher_pid: proc.pid, version: VERSION });
      expect(JSON.parse(readFileSync(join(home, 'run/launcher.json'), 'utf8'))).toEqual({ version: VERSION, pid: proc.pid });
      const exited = new Promise<number | null>((r) => proc.once('exit', (code) => r(code)));
      proc.kill('SIGTERM');
      expect(await exited, out).toBe(0);
      expect(() => process.kill(child.pid, 0)).toThrow();
    }, 120_000);
  });
});
