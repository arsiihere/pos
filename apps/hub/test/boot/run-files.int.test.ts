/// <reference types="node" />
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { writeFileAtomic } from '../../src/config/write';

import { DbAheadError } from '../../src/db/migrate';
import { FakeHost } from '../../src/host/fake';
import { HUB_VERSION } from '../../src/lib/health';
import { createRunFiles, type RunFilesOptions } from '../../src/lib/run-files';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { bootProvisioned, provisionFor } from '../helpers/provisioned-db';
import { createDb } from '../helpers/db';

// 10 §3.4b A15e (T25's boot.json rows), §3.2 A6a step 5 (`run/ready`, HA16-9 / HA16-20), A4 (`run/db-ahead.json`).

const WALL = 1_761_000_000_000;
const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const MIGRATIONS = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
const quiet = (): Writable => new Writable({ write: (_chunk, _enc, done) => done() });

interface Written {
  name: string;
  body: Record<string, unknown>;
}

describe('[10 A15e, A6a step 5, A4] run files', () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  function scratch(): string {
    const dir = mkdtempSync(join(tmpdir(), 'pos-run-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
  }

  function runFiles(dir: string, extra: Partial<RunFilesOptions> = {}) {
    const logs: Array<Record<string, unknown>> = [];
    const written: Written[] = [];
    const host = new FakeHost();
    const files = createRunFiles({
      dir,
      host,
      version: HUB_VERSION,
      pid: 4242,
      wallNow: () => WALL,
      log: (entry) => logs.push(entry),
      write: (path, text) => {
        mkdirSync(dir, { recursive: true });
        writeFileAtomic(path, text, undefined, host);
        written.push({ name: basename(path), body: JSON.parse(text) as Record<string, unknown> });
      },
      ...extra,
    });
    return { files, logs, written, host };
  }

  it('[10 A15e] boot.json = { pid, version, step, migration, at }, written atomically (temp + rename + fsyncDir), the run folder made', () => {
    const home = scratch();
    const dir = join(home, 'run');
    const { files, host } = runFiles(dir, { write: undefined }); // the default writer
    files.boot('1a', '0001_events.sql');
    expect(JSON.parse(readFileSync(join(dir, 'boot.json'), 'utf8'))).toEqual({
      pid: 4242,
      version: HUB_VERSION,
      step: 1,
      migration: '0001_events.sql',
      at: WALL,
    });
    expect(readdirSync(dir)).toEqual(['boot.json']);
    expect(host.calls).toContain(`fsyncDir ${dir}`);
    files.boot('4b', null);
    expect(JSON.parse(readFileSync(join(dir, 'boot.json'), 'utf8'))).toMatchObject({ step: 4, migration: null });
  });

  it('[10 A15e, HA16-9] a failed boot.json write is logged and never throws (the boot goes on)', () => {
    const home = scratch();
    writeFileSync(join(home, 'run'), 'a file where the folder should be');
    const { files, logs } = runFiles(join(home, 'run'), { write: undefined });
    expect(() => files.boot('2', null)).not.toThrow();
    expect(logs).toEqual([expect.objectContaining({ level: 50, msg: 'run_file_write_failed', name: 'boot.json' })]);
  });

  it('[10 A6a step 5, HA16-9] ready = { version, pid }; a failed write is tried again every second until it lands; cancel stops the tries', () => {
    const dir = join(scratch(), 'run');
    const timers: Array<{ fn: () => void; ms: number }> = [];
    let failures = 2;
    const { files, logs } = runFiles(dir, {
      schedule: (fn, ms) => {
        timers.push({ fn, ms });
        return () => undefined;
      },
      write: (path, text) => {
        if (failures > 0) {
          failures -= 1;
          throw Object.assign(new Error('busy'), { code: 'EIO' });
        }
        mkdirSync(dir, { recursive: true });
        writeFileSync(path, text);
      },
    });
    files.ready();
    expect(existsSync(join(dir, 'ready'))).toBe(false);
    expect(timers.map((t) => t.ms)).toEqual([1_000]);
    timers[0]!.fn();
    expect(timers.map((t) => t.ms)).toEqual([1_000, 1_000]);
    timers[1]!.fn();
    expect(JSON.parse(readFileSync(join(dir, 'ready'), 'utf8'))).toEqual({ version: HUB_VERSION, pid: 4242 });
    expect(timers).toHaveLength(2);
    expect(logs.filter((l) => l.name === 'ready')).toHaveLength(2);

    const cancelled: string[] = [];
    const again = runFiles(join(scratch(), 'run'), {
      schedule: () => () => cancelled.push('cancel'),
      write: () => {
        throw new Error('never lands');
      },
    });
    again.files.ready();
    again.files.cancel();
    expect(cancelled).toEqual(['cancel']);
  });

  it('[10 A15e T25] a provisioned boot writes boot.json at each step and before each migration file; ready at step 8', async () => {
    const cfg = writeConfig({ provisioned: true });
    cleanups.push(cfg.cleanup);
    const dir = join(cfg.home, 'run');
    const { files, written } = runFiles(dir);
    await provisionFor(cfg.path, { migrate: 'event_store' }); // 10 A3g: setup's DB holds 0001 and HubProvisioned
    const booted = await bootProvisioned({
      configPath: cfg.path,
      wallNow: () => WALL,
      monoNow: () => 0,
      configClient: stubConfigCloud(),
      cloudClient: offlineCloud(),
      logStream: quiet(),
      runFiles: files,
    });
    cleanups.push(() => booted.stop());
    const boots = written.filter((w) => w.name === 'boot.json').map((w) => w.body);
    for (const body of boots) expect(body).toMatchObject({ pid: 4242, version: HUB_VERSION, at: WALL });
    const perMigration = boots.filter((b) => b.migration !== null);
    expect(perMigration.map((b) => b.migration)).toEqual(MIGRATIONS.slice(1));
    expect(perMigration.every((b) => b.step === 1)).toBe(true);
    const steps = boots.map((b) => b.step as number);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps); // in step order
    expect(new Set(steps)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]));
    expect(written.at(-1)).toEqual({ name: 'ready', body: { version: HUB_VERSION, pid: 4242 } });
    expect(JSON.parse(readFileSync(join(dir, 'boot.json'), 'utf8'))).toMatchObject({ step: 8, migration: null });
    expect(JSON.parse(readFileSync(join(dir, 'ready'), 'utf8'))).toEqual({ version: HUB_VERSION, pid: 4242 });
  });

  it('[10 A6a step 5, HA16-20, v0.21 BR-2] the setup phase writes boot.json step 8, then ready, when it starts listening', async () => {
    const cfg = writeConfig({ provisioned: false });
    cleanups.push(cfg.cleanup);
    const { files, written } = runFiles(join(cfg.home, 'run'));
    const booted = await bootProvisioned({ configPath: cfg.path, wallNow: () => WALL, monoNow: () => 0, logStream: quiet(), runFiles: files });
    cleanups.push(() => booted.stop());
    expect(written.at(-1)).toEqual({ name: 'ready', body: { version: HUB_VERSION, pid: 4242 } });
    // 10 v0.21 BR-2 (A15e): a hub in setup is not "booting": step 8 when it listens, before ready
    expect(written.at(-2)).toEqual({ name: 'boot.json', body: { pid: 4242, version: HUB_VERSION, step: 8, migration: null, at: WALL } });
    expect(JSON.parse(readFileSync(join(cfg.home, 'run', 'boot.json'), 'utf8'))).toMatchObject({ step: 8, migration: null });
  });

  it('[10 A3f, A4] a DB ahead of this build: step 1a writes run/db-ahead.json { user_version } and boot rejects with DbAheadError', async () => {
    const cfg = writeConfig({ provisioned: true });
    cleanups.push(cfg.cleanup);
    await provisionFor(cfg.path); // 10 A3g: the second guard runs before the migrations' DB-ahead check
    const db = createDb(join(cfg.dataDir, 'hub.sqlite'));
    db.pragma('user_version = 999');
    db.close();
    const dir = join(cfg.home, 'run');
    const { files } = runFiles(dir);
    const error = await bootProvisioned({
      configPath: cfg.path,
      wallNow: () => WALL,
      monoNow: () => 0,
      configClient: stubConfigCloud(),
      cloudClient: offlineCloud(),
      logStream: quiet(),
      runFiles: files,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DbAheadError);
    expect(JSON.parse(readFileSync(join(dir, 'db-ahead.json'), 'utf8'))).toEqual({ user_version: 999 });
    expect(existsSync(join(dir, 'ready'))).toBe(false);
  });
});

function writeConfig(o: { provisioned: boolean }): { path: string; home: string; dataDir: string; cleanup: () => void } {
  const home = mkdtempSync(join(tmpdir(), 'pos-run-boot-'));
  const dataDir = join(home, 'data');
  const backupDir = join(home, 'backups');
  mkdirSync(dataDir);
  mkdirSync(backupDir);
  const path = join(home, 'config.json');
  const body: Record<string, unknown> = {
    cloud_base_url: 'https://cloud.example',
    http_port: 3000,
    data_dir: dataDir,
    backup_dir: backupDir,
    min_client_version: '1.0.0',
    backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
  };
  if (o.provisioned) {
    body.advertised_host = '192.168.10.2';
    body.provisioned = { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'test-branch-api-key', confirmed_at: 1 };
  }
  writeFileSync(path, JSON.stringify(body));
  return { path, home, dataDir, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}
