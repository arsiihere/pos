/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runAppRelease } from '../../src/app-update/cli';
import { DbMissingError, openDb, openReadOnly } from '../../src/db/connection';
import { createDb } from '../helpers/db';
import { runMigrations } from '../../src/db/migrate';
import { FakeHost } from '../../src/host/fake';
import { boot } from '../../src/lib/boot';
import { fixedClock } from '../../src/lib/clock';
import { runIssueAdminBootstrap } from '../../src/setup/issue-admin-bootstrap';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { appendHubProvisioned, createProvisionedDb } from '../helpers/provisioned-db';

// 10 v0.20 A3g (HA13-1, HA14-1, HA15-1, HA15-4), T14's A3g rows: a lost live DB is never recreated.

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const hubRoot = fileURLToPath(new URL('../..', import.meta.url));
const WALL = 1_761_000_000_000;

const sink = (): NodeJS.WritableStream => new Writable({ write: (_c, _e, cb) => cb() });

describe('A3g: a lost DB is never recreated', () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  function site(provisioned = true): { path: string; dataDir: string; db: string } {
    const dir = mkdtempSync(join(tmpdir(), 'pos-a3g-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir);
    mkdirSync(join(dir, 'backup'));
    const body: Record<string, unknown> = {
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: dataDir,
      backup_dir: join(dir, 'backup'),
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
    };
    if (provisioned) {
      body.advertised_host = '192.168.10.2';
      body.provisioned = { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'k' };
    }
    const path = join(dir, 'config.json');
    writeFileSync(path, JSON.stringify(body));
    return { path, dataDir, db: join(dataDir, 'hub.sqlite') };
  }

  const bootOf = (configPath: string) =>
    boot({ configPath, wallNow: () => WALL, monoNow: () => 0, configClient: stubConfigCloud(), cloudClient: offlineCloud(), host: new FakeHost() });

  it('openDb: create defaults to false — a missing file throws DbMissingError and nothing is created; create: true makes it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-a3g-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'hub.sqlite');
    expect(() => openDb(path)).toThrow(DbMissingError);
    expect(existsSync(path)).toBe(false);
    writeFileSync(path, '');
    expect(() => openDb(path)).toThrow(DbMissingError);
    expect(statSync(path).size).toBe(0);
    rmSync(path);
    openDb(path, { create: true }).close();
    expect(existsSync(path)).toBe(true);
  });

  it('boot of a provisioned hub with hub.sqlite missing → db_missing, nothing created', async () => {
    const s = site();
    await expect(bootOf(s.path)).rejects.toMatchObject({ name: 'DbMissingError', message: 'db_missing', fix: 'pos-hub restore <backup pair>' });
    expect(existsSync(s.db)).toBe(false);
  });

  it('boot of a provisioned hub with a 0-byte hub.sqlite → db_missing, the file stays 0 bytes', async () => {
    const s = site();
    writeFileSync(s.db, '');
    await expect(bootOf(s.path)).rejects.toBeInstanceOf(DbMissingError);
    expect(statSync(s.db).size).toBe(0);
    expect(existsSync(`${s.db}-wal`)).toBe(false);
  });

  it('second guard, before the migrations: a valid empty DB (no events table) → db_missing, still unmigrated', async () => {
    const s = site();
    const raw = createDb(s.db);
    raw.exec('CREATE TABLE something (x INTEGER)');
    raw.close();
    await expect(bootOf(s.path)).rejects.toBeInstanceOf(DbMissingError);
    const check = openReadOnly(s.db);
    expect(check.pragma('user_version', { simple: true })).toBe(0);
    check.close();
  });

  it('second guard: a migrated DB without any event, or with another branch only → db_missing', async () => {
    const s = site();
    const db = openDb(s.db, { create: true });
    await runMigrations(db, { dir: migrationsDir, clock: fixedClock(WALL) });
    db.close();
    await expect(bootOf(s.path)).rejects.toBeInstanceOf(DbMissingError);
    const again = openDb(s.db);
    appendHubProvisioned(again, { tenant: 'tenant-a', branch: 'branch-other', at: WALL });
    again.close();
    await expect(bootOf(s.path)).rejects.toBeInstanceOf(DbMissingError);
  });

  it('a DB with this branch HubProvisioned boots (the shared helper); first setup still creates the DB', async () => {
    const s = site();
    await createProvisionedDb(s.dataDir);
    const booted = await bootOf(s.path);
    await booted.stop();
    const setup = site(false);
    const fresh = await bootOf(setup.path);
    await fresh.stop();
    expect(existsSync(setup.db)).toBe(true);
  });

  it('issue-admin-bootstrap and app-release refuse a missing or 0-byte live DB with db_missing; nothing created', async () => {
    for (const zero of [false, true]) {
      const s = site();
      if (zero) writeFileSync(s.db, '');
      await expect(
        runIssueAdminBootstrap({ configPath: s.path, wallNow: () => WALL, monoNow: () => 0, host: new FakeHost(), out: sink() }),
      ).rejects.toBeInstanceOf(DbMissingError);
      await expect(runAppRelease({ configPath: s.path, args: ['mark-good', '3'], wallNow: () => WALL, out: sink() })).rejects.toBeInstanceOf(
        DbMissingError,
      );
      if (zero) expect(statSync(s.db).size).toBe(0);
      else expect(existsSync(s.db)).toBe(false);
    }
  });

  it('db-version prints {"missing":true} and exits 0 for a missing, 0-byte or eventless DB (I-3 step d, AD-8)', async () => {
    const s = site();
    const run = () =>
      spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'db-version'], {
        cwd: hubRoot,
        env: { ...process.env, POS_HUB_CONFIG: s.path },
        encoding: 'utf8',
        timeout: 60_000,
      });
    let r = run();
    expect([r.status, r.stdout.trim()]).toEqual([0, '{"missing":true}']);
    expect(existsSync(s.db)).toBe(false);
    writeFileSync(s.db, '');
    r = run();
    expect([r.status, r.stdout.trim()]).toEqual([0, '{"missing":true}']);
    expect(statSync(s.db).size).toBe(0);
    rmSync(s.db);
    const db = openDb(s.db, { create: true });
    await runMigrations(db, { dir: migrationsDir, clock: fixedClock(WALL) });
    db.close();
    r = run();
    expect([r.status, r.stdout.trim()]).toEqual([0, '{"missing":true}']);
  });

  it('db-version: user_version and the event versions this build does not know (A10, HA9-11, AD-8)', async () => {
    const s = site();
    await createProvisionedDb(s.dataDir, { tenant_id: 'tenant-a', branch_id: 'branch-1', at: WALL, seq: 1 });
    const run = () =>
      spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'db-version'], {
        cwd: hubRoot,
        env: { ...process.env, POS_HUB_CONFIG: s.path },
        encoding: 'utf8',
        timeout: 60_000,
      });
    let r = run();
    expect(r.status, r.stderr).toBe(0);
    const known = JSON.parse(r.stdout.trim().split('\n').pop()!);
    const db = openDb(s.db);
    const userVersion = Number(db.pragma('user_version', { simple: true }));
    expect(known).toMatchObject({ missing: false, user_version: userVersion, unknown_event_versions: [], schema_versions: { HubProvisioned: 1 } });
    // a newer build wrote a version this build does not know (events are append-only: a new row)
    db.prepare(
      `INSERT INTO events (event_id, tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq)
       VALUES ('future-1', 'tenant-a', 'branch-1', 'hub', 'branch-1', 'HubProvisioned', 99, '{}', 1, 1, NULL, 'hub', (SELECT MAX(seq) + 1 FROM events))`,
    ).run();
    db.close();
    r = run();
    expect(JSON.parse(r.stdout.trim().split('\n').pop()!)).toMatchObject({ missing: false, unknown_event_versions: [{ type: 'HubProvisioned', schema_version: 99 }] });
  });
});
