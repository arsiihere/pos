/// <reference types="node" />
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { openReadOnly } from '../../src/db/connection';
import { DbAheadError } from '../../src/db/migrate';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { onSigterm } from '../../src/engine-host/snapshots';
import { FakeHost } from '../../src/host/fake';
import { BootStopped, type BootHandle } from '../../src/lib/boot';
import { HARD_EXIT_MS, runHub } from '../../src/lib/hub-process';
import type { RunFiles } from '../../src/lib/run-files';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { bootProvisioned, provisionFor } from '../helpers/provisioned-db';

// 10 §3.2 A4, A5, A5a (03a v1.2.25 row A-1): stop requests before and during boot, exit codes, the hard exit.
// The real child process half of T5 is stop-child.int.test.ts.

registerEngineBootSteps(() => performance.now());

const WALL = 1_761_000_000_000;
const quiet = (): Writable => new Writable({ write: (_chunk, _enc, done) => done() });

/** a RunFiles that records boot.json writes and raises the stop flag at a chosen one */
function stopAt(match: (step: string, migration: string | null) => boolean) {
  const flag = { stop: false };
  const seen: Array<[string, string | null]> = [];
  const runFiles: RunFiles = {
    boot(step, migration) {
      seen.push([step, migration]);
      if (match(step, migration)) flag.stop = true;
    },
    ready: () => undefined,
    dbAhead: () => undefined,
    cancel: () => undefined,
  };
  return { flag, seen, runFiles, stopRequested: () => flag.stop };
}

describe('[10 A5] a stop request during boot', () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  // 10 A3g: the provisioned DB holds setup's HubProvisioned and only migration 0001, so boot still runs the others
  const bootWith = async (cfg: { path: string }, s: ReturnType<typeof stopAt>): Promise<BootHandle> => {
    await provisionFor(cfg.path, { migrate: 'event_store' });
    return bootProvisioned({
      configPath: cfg.path,
      wallNow: () => WALL,
      monoNow: () => 0,
      configClient: stubConfigCloud(),
      cloudClient: offlineCloud(),
      logStream: quiet(),
      runFiles: s.runFiles,
      stopRequested: s.stopRequested,
    });
  };

  it('a stop before the first step: BootStopped with nothing opened (the database file untouched)', async () => {
    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    await provisionFor(cfg.path, { migrate: 'event_store' });
    const before = readFileSync(join(cfg.dataDir, 'hub.sqlite'));
    const s = stopAt((step) => step === '0');
    const error = await bootWith(cfg, s).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BootStopped);
    expect((error as BootStopped).handle).toBeUndefined();
    expect(s.seen).toEqual([['0', null]]);
    expect(readFileSync(join(cfg.dataDir, 'hub.sqlite')).equals(before)).toBe(true);
    expect(existsSync(join(cfg.dataDir, 'hub.sqlite-wal'))).toBe(false);
  });

  it('a stop between migration files: the next file is not applied, the database is closed, no snapshot path', async () => {
    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    let files = 0;
    const s = stopAt((_step, migration) => migration !== null && (files += 1) === 2);
    const error = await bootWith(cfg, s).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BootStopped);
    expect((error as BootStopped).handle).toBeUndefined();
    const db = openReadOnly(join(cfg.dataDir, 'hub.sqlite'));
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(2); // 0001 was there (A3g), the stop came before the 2nd pending file
    } finally {
      db.close();
    }
  });

  it('a stop once step 3 finished takes the normal snapshot path: onSigterm writes the snapshot, closes, exit 0; nothing listened, no HubStarted', async () => {
    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    const s = stopAt((step) => step === '4');
    const error = await bootWith(cfg, s).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BootStopped);
    const handle = (error as BootStopped).handle!;
    expect(handle).toBeDefined();
    expect(s.seen.map(([step]) => step)).not.toContain('5');
    const exits: number[] = [];
    await onSigterm(handle, (code) => exits.push(code));
    expect(exits).toEqual([0]);
    expect(handle.deps.db.open).toBe(false);
    const db = openReadOnly(join(cfg.dataDir, 'hub.sqlite'));
    try {
      expect(db.prepare('SELECT COUNT(*) FROM engine_snapshots').pluck().get()).toBe(1);
      expect(db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'HubStarted'`).pluck().get()).toBe(0);
    } finally {
      db.close();
    }
  });

  it('without a stop the boot reaches step 8 as before', async () => {
    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    const s = stopAt(() => false);
    const booted = await bootWith(cfg, s);
    cleanups.push(() => booted.stop());
    expect(booted.step()).toBe('8');
  });
});

describe('[10 A4, A5, A5a] runHub: the stop handler, exit codes, the hard exit', () => {
  interface Rig {
    host: FakeHost;
    exits: number[];
    sigterms: unknown[];
    timers: Array<{ fn: () => void; ms: number }>;
    failures: unknown[];
    order: string[];
  }

  function rig(): Rig {
    return { host: new FakeHost(), exits: [], sigterms: [], timers: [], failures: [], order: [] };
  }

  function start(
    r: Rig,
    bootImpl: (stopRequested: () => boolean, requestRestart: () => void) => Promise<BootHandle>,
  ): Promise<void> {
    const onStop = r.host.onStop.bind(r.host);
    r.host.onStop = (handler) => {
      r.order.push('onStop');
      onStop(handler);
    };
    return runHub({
      host: r.host,
      boot: (stopRequested, requestRestart) => {
        r.order.push('boot');
        return bootImpl(stopRequested, requestRestart);
      },
      onSigterm: async (handle, exit) => {
        r.sigterms.push(handle);
        exit(0);
      },
      exit: (code) => r.exits.push(code),
      schedule: (fn, ms) => r.timers.push({ fn, ms }),
      bootFailed: (error) => r.failures.push(error),
    });
  }

  const fakeHandle = { tag: 'handle' } as unknown as BootHandle;

  it('host.onStop is installed before boot(); a stop during boot is seen by boot; BootStopped → exit 0', async () => {
    const r = rig();
    let seen = false;
    await start(r, async (stopRequested) => {
      r.host.requestStop();
      seen = stopRequested();
      throw new BootStopped();
    });
    expect(r.order).toEqual(['onStop', 'boot']);
    expect(seen).toBe(true);
    expect(r.exits).toEqual([0]);
    expect(r.sigterms).toEqual([]);
  });

  it('BootStopped after step 3 carries a handle → the normal snapshot path (onSigterm)', async () => {
    const r = rig();
    await start(r, async () => {
      r.host.requestStop();
      throw new BootStopped(fakeHandle);
    });
    expect(r.sigterms).toEqual([fakeHandle]);
    expect(r.exits).toEqual([0]);
  });

  it('after boot the first request runs onSigterm once; later requests are ignored', async () => {
    const r = rig();
    await start(r, async () => fakeHandle);
    expect(r.sigterms).toEqual([]);
    r.host.requestStop();
    r.host.requestStop();
    expect(r.sigterms).toEqual([fakeHandle]);
    expect(r.timers).toHaveLength(1);
  });

  it('[A4, A31] a requested restart after boot takes the same stop path (onSigterm, hard exit armed) and exits 3', async () => {
    const r = rig();
    let restart: () => void = () => undefined;
    await start(r, async (_stop, requestRestart) => {
      restart = requestRestart;
      return fakeHandle;
    });
    restart();
    await Promise.resolve();
    expect(r.sigterms).toEqual([fakeHandle]);
    expect(r.exits).toEqual([3]);
    expect(r.timers).toHaveLength(1);
    r.host.requestStop(); // a later stop changes nothing
    expect(r.sigterms).toEqual([fakeHandle]);
  });

  it('[A4] a restart requested during boot ends boot at its next check and exits 3', async () => {
    const r = rig();
    await start(r, async (stopRequested, requestRestart) => {
      requestRestart();
      expect(stopRequested()).toBe(true);
      throw new BootStopped();
    });
    expect(r.exits).toEqual([3]);
  });

  it('a stop that lands after boot made its last check still runs onSigterm once boot returns', async () => {
    const r = rig();
    await start(r, async () => {
      r.host.requestStop();
      return fakeHandle;
    });
    expect(r.sigterms).toEqual([fakeHandle]);
  });

  it(`[A5a] a stop arms the hard exit: exit(1) ${HARD_EXIT_MS} ms later; nothing is armed before a stop`, async () => {
    expect(HARD_EXIT_MS).toBe(25_000);
    const r = rig();
    await start(r, async () => fakeHandle);
    expect(r.timers).toEqual([]);
    r.host.requestStop();
    expect(r.timers.map((t) => t.ms)).toEqual([25_000]);
    r.timers[0]!.fn();
    expect(r.exits).toEqual([0, 1]);
  });

  it('[A4] DbAheadError → exit 4; any other boot failure → exit 1 (logged)', async () => {
    const ahead = rig();
    const aheadError = new DbAheadError(50, 46, '/migrations');
    await start(ahead, async () => {
      throw aheadError;
    });
    expect(ahead.exits).toEqual([4]);
    expect(ahead.failures).toEqual([aheadError]);

    const broken = rig();
    const error = new Error('broken');
    await start(broken, async () => {
      throw error;
    });
    expect(broken.exits).toEqual([1]);
    expect(broken.failures).toEqual([error]);
  });
});

function writeConfig(): { path: string; dataDir: string; cleanup: () => void } {
  const home = mkdtempSync(join(tmpdir(), 'pos-stop-'));
  const dataDir = join(home, 'data');
  const backupDir = join(home, 'backups');
  mkdirSync(dataDir);
  mkdirSync(backupDir);
  const path = join(home, 'config.json');
  writeFileSync(
    path,
    JSON.stringify({
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: dataDir,
      backup_dir: backupDir,
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
      advertised_host: '192.168.10.2',
      provisioned: { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'test-branch-api-key', confirmed_at: 1 },
    }),
  );
  return { path, dataDir, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}
