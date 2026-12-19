// 10 A30 (boot + every 10 min, on /setup and admin home through /health), A31 (the config poll's samples reach the
// watch; run/clock-ok), A25 (the banner flag), §4.2 (`/health.host_checks`).
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { type BootHandle } from '../../src/lib/boot';
import { CHECK_IDS, registerHostCheckSource } from '../../src/lifecycle/host-checks';
import { noteClockSample, startHostLifecycle } from '../../src/lifecycle/host-lifecycle';
import { pendingRebootCheck } from '../../src/host/shared';
import type { HostCheck } from '../../src/host/types';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { bootProvisioned } from '../helpers/provisioned-db';

const HOST = '192.168.10.2:3000';
const cleanups: Array<() => Promise<void> | void> = [];
const savedHome = process.env.POS_HUB_HOME;
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  if (savedHome === undefined) delete process.env.POS_HUB_HOME;
  else process.env.POS_HUB_HOME = savedHome;
});

async function bootHub(provisioned: boolean, host: FakeHost): Promise<{ h: BootHandle; home: string }> {
  const home = mkdtempSync(join(tmpdir(), 'pos-life-'));
  cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, 'run'));
  mkdirSync(join(home, 'data'));
  process.env.POS_HUB_HOME = home;
  const path = join(home, 'config.json');
  writeFileSync(
    path,
    JSON.stringify({
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: join(home, 'data'),
      backup_dir: join(home, 'data'),
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
      ...(provisioned ? { advertised_host: '192.168.10.2', provisioned: { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'k' } } : {}),
    }),
  );
  const h = await bootProvisioned({ configPath: path, wallNow: () => Date.now(), monoNow: () => 0, configClient: stubConfigCloud(), cloudClient: offlineCloud(), host, requestRestart: () => undefined });
  cleanups.push(() => h.stop());
  return { h, home };
}

async function health(h: BootHandle): Promise<Record<string, unknown>> {
  for (let i = 0; i < 50; i += 1) {
    const data = (await h.app.inject({ method: 'GET', url: '/health', headers: { host: HOST }, remoteAddress: '127.0.0.1' })).json().data as Record<string, unknown>;
    if (Array.isArray(data.host_checks) && data.host_checks.length > 0) return data;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error('host checks never ran');
}

describe('[10 A30, §4.2] /health.host_checks from boot', () => {
  it('setup phase: every A30 id (for /setup)', async () => {
    const { h } = await bootHub(false, new FakeHost({ ipv4: ['192.168.10.2'] }));
    const data = await health(h);
    expect((data.host_checks as Array<{ id: string }>).map((r) => r.id)).toEqual([...CHECK_IDS]);
  });

  it('provisioned: every id, the OS rows from the host, advertised_host_missing false; a config poll sample writes run/clock-ok', async () => {
    const host = new FakeHost({ ipv4: ['192.168.10.2'], checks: [{ id: 'firewall_rule', level: 'green', detail: 'ok' }] });
    const { h, home } = await bootHub(true, host);
    const data = await health(h);
    const rows = data.host_checks as Array<{ id: string; level: string }>;
    expect(rows.map((r) => r.id)).toEqual([...CHECK_IDS]);
    expect(rows.find((r) => r.id === 'firewall_rule')?.level).toBe('green');
    expect(rows.find((r) => r.id === 'clock_skew')?.level).toBe('green');
    // v0.22 BR-22 (R1-5): the backup's two rows, both in the list (no backup yet: both red "never")
    expect(rows.filter((r) => r.id.startsWith('backup_age'))).toEqual([
      { id: 'backup_age_local', level: 'red', detail: 'local: never' },
      { id: 'backup_age_usb', level: 'red', detail: 'usb: never' },
    ]);
    expect(data.advertised_host_missing).toBe(false);
    const now = Date.now();
    noteClockSample({ kind: 'date', cloud_at: now, os_at: now });
    expect(JSON.parse(readFileSync(join(home, 'run', 'clock-ok'), 'utf8'))).toEqual({ at: now });
    await h.stop();
    cleanups.pop();
    noteClockSample({ kind: 'date', cloud_at: now + 1, os_at: now + 1 });
    expect(JSON.parse(readFileSync(join(home, 'run', 'clock-ok'), 'utf8'))).toEqual({ at: now }); // a stopped hub listens no more
    expect(existsSync(join(home, 'run', 'clock-restart'))).toBe(false);
  });
});

describe('[10 v0.22 BR-29] pending_reboot reads COMMITTED.at of the running build (wiring)', () => {
  const rowOf = (rows: HostCheck[]): HostCheck | undefined => rows.find((r) => r.id === 'pending_reboot');
  const quietLog = { error: () => undefined, warn: () => undefined };

  it('booted before the install → amber; after → green; no COMMITTED (dev) → not checked', async () => {
    const installedAt = Date.now() - 60_000;
    for (const [bootedAt, level] of [[installedAt - 1_000, 'amber'], [installedAt + 1_000, 'green']] as const) {
      // the Windows host's own row (win32.ts): pendingRebootCheck with the context the lifecycle builds
      const off = registerHostCheckSource((ctx) => {
        const row = pendingRebootCheck(ctx, bootedAt);
        return row === null ? [] : [row];
      });
      const { h, home } = await bootHub(false, new FakeHost({ ipv4: ['192.168.10.2'] }));
      const build = join(home, 'app', '0.12.0');
      mkdirSync(build, { recursive: true });
      writeFileSync(join(build, 'COMMITTED'), JSON.stringify({ at: installedAt, seq: 3 }));
      const life = startHostLifecycle({ deps: h.deps, log: quietLog, branchId: null, buildDir: build });
      try {
        const row = rowOf(await life.checks.run());
        expect(row?.level, String(bootedAt)).toBe(level);
        expect(row?.detail).not.toBe('not checked on this host');
      } finally {
        life.stop();
      }
      const none = startHostLifecycle({ deps: h.deps, log: quietLog, branchId: null, buildDir: join(home, 'app', '0.13.0') });
      try {
        expect(rowOf(await none.checks.run())).toEqual({ id: 'pending_reboot', level: 'amber', detail: 'not checked on this host' });
      } finally {
        none.stop();
        off();
      }
    }
  });
});
