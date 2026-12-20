/// <reference types="node" />
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { appendFileSync, chownSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { readCurrent } from '../../src/launcher/choose';
import { takeOperatorLock } from '../../src/launcher/lock';
import { defaultLauncherDir, lastJson, NO_CHILD_LIMIT_MS, READY_LIMIT_MS, upgrade } from '../../src/launcher/upgrade';
import { homeOwner, rootProxy, serveRoot, type IpcEnd } from '../../src/launcher/upgrade-root';
import { tempHome, WALL } from './fixtures';
import { installApp, keyOf, makeBuild, readJson, scenario, type Scenario } from './upgrade-fixtures';

// 10 §6.4 I-3, T25 (HA16-4, HA17-2): `launcher upgrade <package> --ask-dir <folder>` on FakeHost, the installer's
// answers written as files, three test builds side by side (0.1.0, 0.2.0 installed; the package 0.3.0). The hub
// subcommands the upgrade calls (`db-version`, `verify-backup`, `newer-data`, `booted`, `restore …`) are answered by the
// builds' scripted hub.mjs (upgrade-fixtures.ts), so these rows do not depend on the restore lane. Fake clocks only.

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

const DB_V2 = { missing: false, user_version: 2, unknown_event_versions: [] };
const DB_V3 = { missing: false, user_version: 3, unknown_event_versions: [] };

function setup(o: Parameters<typeof scenario>[1] = {}): Scenario {
  return scenario(tempHome(cleanups), o);
}

/** one installer run: the installer also answers in real time while a child command runs */
async function runUpgrade(s: Scenario, o: { cut?: string; args?: string[] } = {}): Promise<{ code: number; result: Record<string, unknown> | null }> {
  rmSync(join(s.askDir, 'result.json'), { force: true });
  const timer = setInterval(() => s.installer.tick(), 5);
  try {
    const code = await upgrade(s.deps({ cut: o.cut }), o.args ?? [s.pkg, '--ask-dir', s.askDir, '--allow-test']);
    return { code, result: readJson(join(s.askDir, 'result.json')) };
  } finally {
    clearInterval(timer);
  }
}

const lastService = (s: Scenario): string | undefined => s.world.host.calls.filter((c) => c.startsWith('service.')).at(-1);
const run = (s: Scenario, name: string): Record<string, unknown> | null => readJson(join(s.home, 'run', name));
const appFile = (s: Scenario, v: string, name: string): Record<string, unknown> | null => readJson(join(s.home, 'app', v, name));
const launcherText = (s: Scenario, suffix = ''): string | null => {
  const p = join(`${s.launcherDir}${suffix}`, 'launcher.mjs');
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
};
const preMigrate = (s: Scenario, dir: 'backups' | 'data', name: string, mtime: number): string => {
  const p = join(s.home, dir, name);
  writeFileSync(p, 'encrypted');
  utimesSync(p, mtime / 1000, mtime / 1000);
  return p;
};
/** a 0.3.0 that never becomes ready, and the go-back's hub answers on 0.2.0 */
function brokenNew(s: Scenario, old: Record<string, unknown> = {}): void {
  s.plan({ '0.3.0': { run: { ready: false } }, '0.2.0': old });
}

describe('[10 T25] launcher upgrade: steps 1–4', () => {
  it('a good build: quiet → stop → upgrade.json → launcher (launcher.prev kept) → install → start → ready → upgrade.json removed; result.json last', async () => {
    const s = setup();
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(0);
    expect(result).toMatchObject({ ok: true, outcome: 'installed' });
    expect(readCurrent({ home: s.home })).toBe('0.3.0');
    expect(launcherText(s)).toBe('launcher L3');
    expect(launcherText(s, '.prev')).toBe('launcher L2');
    expect(run(s, 'upgrade.json')).toBe(null);
    expect(s.world.host.calls.filter((c) => c.startsWith('service.'))).toEqual(['service.stop', 'service.start']);
    expect(s.installer.asked).toEqual([]);
    expect(existsSync(join(s.askDir, 'launcher-alive'))).toBe(true);
    expect(run(s, 'operator.json')).toBe(null);
  });

  it('BR-5: a slow step 3 (40 files, 7 s each) keeps launcher-alive changing: the installer never sees 60 s without a change', async () => {
    const s = setup();
    const files = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`lib/f${i}.js`, `// file ${i}\n`]));
    makeBuild(s.pkg, 3, { launcher: 'launcher L3', files });
    const alivePath = join(s.askDir, 'launcher-alive');
    let last = '';
    let lastChange = 0;
    let maxGap = 0;
    let changes = 0;
    let copies = 0;
    const deps = {
      ...s.deps(),
      copyFile: (from: string, to: string) => {
        copyFileSync(from, to);
        copies += 1;
        s.world.mono += 7_000;
        s.installer.tick();
        const now = existsSync(alivePath) ? readFileSync(alivePath, 'utf8') : '';
        if (now !== last) {
          last = now;
          lastChange = s.world.mono;
          changes += 1;
        }
        maxGap = Math.max(maxGap, s.world.mono - lastChange);
      },
    };
    rmSync(join(s.askDir, 'result.json'), { force: true });
    const code = await upgrade(deps, [s.pkg, '--ask-dir', s.askDir, '--allow-test']);
    expect(code).toBe(0);
    expect(copies).toBeGreaterThanOrEqual(40);
    expect(changes).toBeGreaterThanOrEqual(30);
    expect(maxGap).toBeLessThan(60_000);
    expect(readCurrent({ home: s.home })).toBe('0.3.0');
  });

  it('BR-6: the launcher folder is a fixed path, never read from the environment (tests pass launcherDir explicitly)', () => {
    expect(defaultLauncherDir('win32')).toBe('C:\\Program Files\\PosHub\\launcher');
    expect(defaultLauncherDir('linux')).toBe('/usr/lib/pos-hub/launcher');
    const saved = process.env.ProgramFiles;
    process.env.ProgramFiles = 'D:\\Elsewhere';
    try {
      expect(defaultLauncherDir('win32')).toBe('C:\\Program Files\\PosHub\\launcher');
    } finally {
      if (saved === undefined) delete process.env.ProgramFiles;
      else process.env.ProgramFiles = saved;
    }
  });

  it('the same installer run twice → launcher.prev stays the good launcher (HA17-10)', async () => {
    const s = setup();
    expect((await runUpgrade(s)).code).toBe(0);
    expect((await runUpgrade(s)).code).toBe(0);
    expect(launcherText(s)).toBe('launcher L3');
    expect(launcherText(s, '.prev')).toBe('launcher L2');
  });

  it('step 2 writes upgrade.json after the stop: { from, to, phase: installing, started_at, step3_at (BR-26) }', async () => {
    const s = setup();
    await runUpgrade(s, { cut: '2' });
    expect(run(s, 'upgrade.json')).toEqual({ from: '0.2.0', to: '0.3.0', phase: 'installing', started_at: expect.any(Number), step3_at: expect.any(Number) });
    expect(s.world.host.calls).toContain('service.stop');
  });

  it('a failed step 3 → the service started again on current.json’s build, upgrade.json removed (HA18-6)', async () => {
    const s = setup();
    appendFileSync(join(s.pkg, 'hub.mjs'), '// damaged after packaging\n');
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, outcome: 'install_failed' });
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
    expect(run(s, 'upgrade.json')).toBe(null);
    expect(s.world.host.calls.filter((c) => c.startsWith('service.'))).toEqual(['service.stop', 'service.start']);
  });

  it('[BR-26] the hub does not stop within 60 s → wait for the stop to end, start the service again: "nothing changed; the hub runs again"', async () => {
    const s = setup();
    const world = s.world;
    let stopAt: number | null = null;
    world.host.service.stop = async () => {
      world.host.calls.push('service.stop');
      world.host.serviceState = 'stopping';
      stopAt = world.mono;
    };
    world.host.service.state = async () => {
      if (stopAt !== null && world.host.serviceState === 'stopping' && world.mono - stopAt >= 95_000) world.host.serviceState = 'stopped';
      return world.host.serviceState;
    };
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, outcome: 'not_stopped', text: 'The hub did not stop within 60 s: nothing changed; the hub runs again' });
    expect(world.mono).toBeGreaterThanOrEqual(95_000);
    expect(s.world.host.calls.filter((c) => c.startsWith('service.'))).toEqual(['service.stop', 'service.start']);
    expect(world.host.serviceState).toBe('running');
    expect(run(s, 'upgrade.json')).toBe(null);
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
    expect(launcherText(s)).toBe('launcher L2');
  });

  it('[BR-38] the hub stays stopping for ever → after 5 min "The hub did not stop: call support" (exit 1), nothing changed', async () => {
    const s = setup();
    const world = s.world;
    let stopAt: number | null = null;
    world.host.service.stop = async () => {
      world.host.calls.push('service.stop');
      world.host.serviceState = 'stopping';
      stopAt = world.mono;
    };
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, outcome: 'not_stopped', text: 'The hub did not stop: call support' });
    expect(stopAt).not.toBe(null);
    expect(world.mono - (stopAt ?? 0)).toBeGreaterThanOrEqual(5 * 60_000);
    expect(world.mono - (stopAt ?? 0)).toBeLessThan(6 * 60_000 + 10_000); // the 60 s stop wait, then at most 5 min
    expect(s.world.host.calls.filter((c) => c.startsWith('service.'))).toEqual(['service.stop']);
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
    expect(launcherText(s)).toBe('launcher L2');
  });

  it('[BR-38] a throwing service.state() while waiting for the stop is caught: the wait goes on, then the service is started again', async () => {
    const s = setup();
    const world = s.world;
    let stopAt: number | null = null;
    world.host.service.stop = async () => {
      world.host.calls.push('service.stop');
      world.host.serviceState = 'stopping';
      stopAt = world.mono;
    };
    world.host.service.state = async () => {
      if (stopAt !== null && world.mono - stopAt >= 60_000 && world.mono - stopAt < 80_000) throw new Error('Get-Service: RPC server unavailable');
      if (stopAt !== null && world.host.serviceState === 'stopping' && world.mono - stopAt >= 95_000) world.host.serviceState = 'stopped';
      return world.host.serviceState;
    };
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, outcome: 'not_stopped', text: 'The hub did not stop within 60 s: nothing changed; the hub runs again' });
    expect(s.world.host.calls.filter((c) => c.startsWith('service.'))).toEqual(['service.stop', 'service.start']);
    expect(world.host.serviceState).toBe('running');
  });

  it('[BR-38] service.state() throws for ever → after 5 min "The hub did not stop: call support" (exit 1)', async () => {
    const s = setup();
    const world = s.world;
    let stopAt: number | null = null;
    world.host.service.stop = async () => {
      world.host.calls.push('service.stop');
      world.host.serviceState = 'stopping';
      stopAt = world.mono;
    };
    world.host.service.state = async () => {
      if (stopAt !== null && world.mono - stopAt >= 60_000) throw new Error('Get-Service: RPC server unavailable');
      return world.host.serviceState;
    };
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, outcome: 'not_stopped', text: 'The hub did not stop: call support' });
    expect(world.mono - (stopAt ?? 0)).toBeGreaterThanOrEqual(5 * 60_000);
    expect(s.world.host.calls.filter((c) => c.startsWith('service.'))).toEqual(['service.stop']);
  });

  it('the 180 s limit starts at the new child: a 120 s clock wait does not fail a good build (HA9-10)', async () => {
    const s = setup();
    s.plan({ '0.3.0': { run: { clockWaitMs: 120_000, readyAfterMs: 150_000 } } });
    const { code } = await runUpgrade(s);
    expect(code).toBe(0);
    expect(s.world.mono).toBeGreaterThan(READY_LIMIT_MS);
    expect(s.writes.join('')).toContain("waiting for the PC's clock");
  });

  it('not ready 180 s after the new child → fail → the go-back is offered (default Yes without READY_ONCE)', async () => {
    const s = setup();
    s.plan({ '0.3.0': { run: { readyAfterMs: READY_LIMIT_MS + 5_000 } } });
    s.installer.answers = { go_back: 'no' };
    const { result } = await runUpgrade(s);
    expect(s.installer.keys()).toEqual(['go_back']);
    expect(s.installer.asked[0]).toMatchObject({ type: 'choice', default: 'yes', text: 'The new version did not start. Go back to 0.2.0?' });
    expect(result).toMatchObject({ outcome: 'kept_new' });
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing' });
  });

  it('a repair (the installed version again, its folder damaged) becomes served: from = to, step 4 checks it, upgrade.json removed', async () => {
    const s = setup({ pkgBuild: 2 });
    writeFileSync(join(s.home, 'app/0.2.0/hub.mjs'), '// damaged');
    const seen: string[] = [];
    const base = s.world.tick.bind(s.world);
    s.world.tick = () => {
      base();
      const up = run(s, 'upgrade.json');
      if (up !== null) seen.push(`${String(up.from)}>${String(up.to)} ${String(up.phase)}`);
    };
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'installed' });
    expect(seen).toContain('0.2.0>0.2.0 served');
    expect(readFileSync(join(s.home, 'app/0.2.0/hub.mjs'), 'utf8')).toContain('const V = "0.2.0"');
    expect(run(s, 'upgrade.json')).toBe(null);
  });

  it('step 1: not quiet → "Install anyway?" default No: nothing written; the installer’s alive stops → the default', async () => {
    const s = setup();
    s.world.health = { status: 'ready', hub_version: '0.2.0', quiet: { ok: false, reason: 'day_open', idle_minutes: 3 } };
    s.installer.alive = false;
    const { result } = await runUpgrade(s);
    expect(s.installer.asked[0]).toMatchObject({ type: 'choice', default: 'no', text: 'The restaurant is working (day_open, last activity 3 min ago). Install anyway?' });
    expect(result).toMatchObject({ ok: false, outcome: 'not_now' });
    expect(run(s, 'upgrade.json')).toBe(null);
    expect(s.world.host.calls).not.toContain('service.stop');
  });

  it('step 1: no answer and boot.json’s PID alive → "The hub is starting", wait 120 s, then "not answering" (default Yes)', async () => {
    const s = setup();
    s.world.health = null;
    writeFileSync(join(s.home, 'run/boot.json'), JSON.stringify({ pid: 777, version: '0.2.0', step: 3, migration: null, at: WALL }));
    const deps = s.deps();
    deps.pidExe = (pid) => ({ alive: pid === 777, exe: null });
    s.installer.answers = { not_answering: 'yes' };
    const timer = setInterval(() => s.installer.tick(), 5);
    const code = await upgrade(deps, [s.pkg, '--ask-dir', s.askDir, '--allow-test']).finally(() => clearInterval(timer));
    expect(code).toBe(0);
    expect(s.writes.join('')).toContain('The hub is starting (step 3)');
    expect(s.installer.keys()).toEqual(['not_answering']);
  });

  it('the operator lock first: another holder → OPERATOR_BUSY, nothing written, no result.json (only the holder writes it)', async () => {
    const s = setup();
    const held = await takeOperatorLock(
      { runDir: join(s.home, 'run'), host: new FakeHost(), now: () => WALL, log: () => undefined, pid: 1, newToken: () => 'other' },
      { kind: 'restore', command: 'pos-hub restore a b' },
    );
    cleanups.push(() => held.ok && held.release());
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(2);
    expect(result).toBe(null);
    expect(s.writes.join('')).toContain('OPERATOR_BUSY');
    expect(run(s, 'upgrade.json')).toBe(null);
  });
});

describe('[10 T25] go-back (step 5 a–j)', () => {
  it('a new launcher that starts no child → fail after 5 min → go-back: launcher.prev restored, old activated, started (HA16-11, HA10-8)', async () => {
    const s = setup({ pkgLauncher: 'launcher L3 BROKEN' });
    brokenNew(s, { 'db-version': { stdout: DB_V2 } });
    s.installer.answers = { go_back: 'yes' };
    const { code, result } = await runUpgrade(s);
    expect(s.world.mono).toBeGreaterThanOrEqual(NO_CHILD_LIMIT_MS);
    expect(code).toBe(0);
    expect(result).toMatchObject({ ok: true, outcome: 'went_back' });
    expect(launcherText(s)).toBe('launcher L2');
    expect(existsSync(`${s.launcherDir}.prev`)).toBe(false);
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
    expect(appFile(s, '0.3.0', 'REJECTED')).toMatchObject({ reason: 'install_failed' });
    expect(run(s, 'upgrade.json')).toBe(null);
    // no file needed: user_version 2 ≤ 0.2.0's migrations; the failed build is never asked
    expect(s.calls().map((c) => `${c.v} ${c.key}`)).toEqual(['0.2.0 db-version']);
  });

  it('a good file after one boot event goes back: db-version on the old build, the newest fitting pre-migrate file, verify, newer-data, h on the old build', async () => {
    const s = setup();
    const file = preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    preMigrate(s, 'data', 'pre-migrate-1-2.sqlite.enc', WALL - 86_400_000);
    preMigrate(s, 'data', 'pre-migrate-3-4.sqlite.enc', WALL + 5_000); // from 3 > 0.2.0's 2 migrations
    brokenNew(s, {
      'db-version': { stdout: DB_V3 },
      'newer-data': { stdout: { readable: true, held: false, newer_events: 0, last_at: null } },
      'restore-pre-migrate': { journal: null },
    });
    s.installer.answers = { go_back: 'yes' };
    const { code, result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'went_back' });
    expect(code).toBe(0);
    const calls = s.calls();
    expect(calls.every((c) => c.v === '0.2.0')).toBe(true);
    expect(calls.map((c) => c.key)).toEqual(['db-version', 'verify-backup', 'newer-data', 'restore-pre-migrate']);
    expect(calls[1]!.args).toEqual(['verify-backup', file]);
    const token = calls[3]!.args[calls[3]!.args.indexOf('--lock') + 1];
    expect(calls[3]!.args).toEqual(['restore', '--pre-migrate', file, '--no-start', '--lock', token, '--ask-dir', s.askDir]);
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
    expect(appFile(s, '0.3.0', 'REJECTED')).toMatchObject({ reason: 'install_failed' });
  });

  it('"No" to newer data changes nothing: the service is started again on the new build, upgrade.json stays installing', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    brokenNew(s, { 'db-version': { stdout: DB_V3 }, 'newer-data': { stdout: { readable: true, held: false, newer_events: 5, last_at: WALL + 60_000 } } });
    s.installer.answers = { go_back: 'yes', newer_data: 'no' };
    const { result } = await runUpgrade(s);
    expect(s.installer.asked[1]).toMatchObject({ type: 'choice', default: 'no' });
    expect(String(s.installer.asked[1]!.text)).toContain('(5 events, last at');
    expect(result).toMatchObject({ outcome: 'kept_new' });
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing' });
    expect(readCurrent({ home: s.home })).toBe('0.3.0');
    expect(s.calls().map((c) => c.key)).not.toContain('restore-pre-migrate');
    expect(lastService(s)).toBe('service.start');
  });

  it('a held live set → the result says the restored hub stays held (HA11-2)', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    brokenNew(s, { 'db-version': { stdout: DB_V3 }, 'newer-data': { stdout: { readable: true, held: true, newer_events: 0 } }, 'restore-pre-migrate': { journal: null } });
    s.installer.answers = { go_back: 'yes' };
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'went_back', text: 'Went back to 0.2.0. The restored hub stays held until the manager confirms the receipt numbers.' });
  });

  it('"Yes" to newer data → force stored in going_back and passed to h', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    brokenNew(s, { 'db-version': { stdout: DB_V3 }, 'newer-data': { stdout: { readable: true, held: false, newer_events: 5, last_at: WALL } }, 'restore-pre-migrate': { journal: null } });
    s.installer.answers = { go_back: 'yes', newer_data: 'yes' };
    await runUpgrade(s, { cut: 'g' });
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'going_back', old: '0.2.0', force: true, damaged: false });
  });

  it('step f: the live set cannot be read → DAMAGED asked (default No); typed → stored in going_back and h passes --damaged-confirmed; a held set is said (HA11-2)', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    brokenNew(s, { 'db-version': { stdout: DB_V3 }, 'newer-data': { stdout: { readable: false } }, 'restore-pre-migrate': { journal: null } });
    s.installer.answers = { go_back: 'yes', damaged: 'DAMAGED' };
    await runUpgrade(s, { cut: 'g' });
    expect(s.installer.asked[1]).toMatchObject({ type: 'text', default: '' });
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'going_back', damaged: true, force: false });
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'went_back' });
    expect(s.calls().find((c) => c.key === 'restore-pre-migrate')!.args).toContain('--damaged-confirmed');
  });

  it('step d `missing` → only a file newer than started_at is accepted (else "data file is lost", nothing changed); f asks DAMAGED with the file time (HA13-1, HA14-4)', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL - 3_600_000); // before the upgrade began
    brokenNew(s, { 'db-version': { stdout: { missing: true } }, 'restore-pre-migrate': { journal: null } });
    s.installer.answers = { go_back: 'yes', damaged: 'DAMAGED' };
    const first = await runUpgrade(s);
    expect(first.result).toMatchObject({ outcome: 'data_lost' });
    expect(first.result!.text).toBe('The data file is lost: restore the last backup pair (pos-hub restore)');
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing' });
    expect(s.calls().map((c) => c.key)).toEqual(['db-version']);
    const started = Number(run(s, 'upgrade.json')!.started_at);
    const later = preMigrate(s, 'data', 'pre-migrate-2-3.sqlite.enc', started + 10_000);
    s.installer.answers = { unfinished_upgrade: 'go_back', damaged: 'DAMAGED' };
    const second = await runUpgrade(s);
    expect(second.result).toMatchObject({ outcome: 'went_back' });
    const damagedQ = s.installer.asked.find((q) => keyOf(q) === 'damaged')!;
    expect(String(damagedQ.text)).toContain(new Date(started + 10_000).toISOString());
    expect(s.calls().map((c) => c.key)).not.toContain('newer-data');
    expect(s.calls().find((c) => c.key === 'restore-pre-migrate')!.args).toEqual(expect.arrayContaining([later, '--damaged-confirmed']));
  });

  it('disk too small → stop before any change', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    brokenNew(s, { 'db-version': { stdout: DB_V3 } });
    s.world.free = 1_000;
    s.installer.answers = { go_back: 'yes' };
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'no_space' });
    expect(String(result!.text)).toMatch(/^Not enough disk space to go back: free [\d.]+ GB, then run the installer again$/);
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing' });
    expect(s.calls().map((c) => c.key)).toEqual(['db-version']);
    expect(readCurrent({ home: s.home })).toBe('0.3.0');
  });

  it('an old build facing a newer event schema_version → "call support" before any change (HA9-11)', async () => {
    const s = setup();
    brokenNew(s, { 'db-version': { stdout: { missing: false, user_version: 2, unknown_event_versions: [{ type: 'OrderPlaced', schema_version: 9 }] } } });
    s.installer.answers = { go_back: 'yes' };
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'support' });
    expect(String(result!.text)).toContain('Cannot go back automatically: call support');
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing' });
    expect(readCurrent({ home: s.home })).toBe('0.3.0');
  });

  it('h failing in staging → abort --from-installer on the old build, installing, service started; twice the same (HA10-3)', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    const staging = { id: 'r1', mode: 'pre_migrate', phase: 'staging', staged_dir: 'data-r1' };
    brokenNew(s, {
      'db-version': { stdout: DB_V3 },
      'newer-data': { stdout: { readable: true, held: false, newer_events: 0 } },
      'restore-pre-migrate': { journal: staging, code: 2 },
      'restore-abort': { journal: null },
    });
    s.installer.answers = { go_back: 'yes', unfinished_upgrade: 'go_back' };
    for (let round = 1; round <= 2; round += 1) {
      const { result } = await runUpgrade(s);
      expect(result).toMatchObject({ outcome: 'go_back_failed' });
      expect(run(s, 'upgrade.json')).toEqual({ from: '0.2.0', to: '0.3.0', phase: 'installing', started_at: expect.any(Number), step3_at: expect.any(Number) });
      expect(lastService(s)).toBe('service.start');
      const abort = s.calls().filter((c) => c.key === 'restore-abort');
      expect(abort).toHaveLength(round);
      expect(abort[round - 1]!.v).toBe('0.2.0');
      expect(abort[round - 1]!.args).toEqual(['restore', '--abort', '--from-installer', '--lock', expect.any(String)]);
    }
  });

  it('h failing after the switch → going_back kept, service stopped; the next run continues h, then i and j', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    brokenNew(s, {
      'db-version': { stdout: DB_V3 },
      'newer-data': { stdout: { readable: true, held: false, newer_events: 0 } },
      'restore-pre-migrate': [{ journal: { id: 'r1', mode: 'pre_migrate', phase: 'switched', staged_dir: 'data-r1' }, code: 2 }, { journal: null }],
    });
    s.installer.answers = { go_back: 'yes' };
    const first = await runUpgrade(s);
    expect(first.result).toMatchObject({ outcome: 'go_back_unfinished', text: 'The go-back did not finish: run the installer again; if this repeats, call support' });
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'going_back', old: '0.2.0', h_failures: 1 });
    expect(s.world.host.serviceState).toBe('stopped');
    expect(s.calls().map((c) => c.key)).not.toContain('restore-abort');
    const asked = s.installer.asked.length;
    const second = await runUpgrade(s);
    expect(second.result).toMatchObject({ outcome: 'went_back' });
    expect(s.installer.asked.length).toBe(asked); // step 0 continues h without asking
    expect(s.calls().filter((c) => c.key === 'restore-pre-migrate')).toHaveLength(2);
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
    expect(run(s, 'upgrade.json')).toBe(null);
  });

  it('h failing after the switch twice → "call support"', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    brokenNew(s, {
      'db-version': { stdout: DB_V3 },
      'newer-data': { stdout: { readable: true, held: false, newer_events: 0 } },
      'restore-pre-migrate': { journal: { id: 'r1', mode: 'pre_migrate', phase: 'switched', staged_dir: 'data-r1' }, code: 2 },
    });
    s.installer.answers = { go_back: 'yes' };
    await runUpgrade(s);
    const second = await runUpgrade(s);
    expect(second.result).toMatchObject({ text: 'The go-back failed again after it switched: call support' });
  });

  for (const cut of ['g', 'h', 'i']) {
    it(`a cut after step ${cut}, then the installer again → step 0 continues the go-back from h and finishes`, async () => {
      const s = setup();
      preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
      brokenNew(s, { 'db-version': { stdout: DB_V3 }, 'newer-data': { stdout: { readable: true, held: false, newer_events: 0 } }, 'restore-pre-migrate': { journal: null } });
      s.installer.answers = { go_back: 'yes' };
      const first = await runUpgrade(s, { cut });
      expect(first.result).toMatchObject({ outcome: 'failed' });
      expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'going_back', old: '0.2.0' });
      const second = await runUpgrade(s);
      expect(second.result).toMatchObject({ outcome: 'went_back' });
      expect(readCurrent({ home: s.home })).toBe('0.2.0');
      expect(appFile(s, '0.3.0', 'REJECTED')).toMatchObject({ reason: 'install_failed' });
      expect(run(s, 'upgrade.json')).toBe(null);
      expect(s.world.health).toMatchObject({ hub_version: '0.2.0' });
    });
  }

  it('a cut after j’s removal of upgrade.json leaves current.json on the old build (the launcher spawns it)', async () => {
    const s = setup();
    brokenNew(s, { 'db-version': { stdout: DB_V2 } });
    s.installer.answers = { go_back: 'yes' };
    await runUpgrade(s, { cut: 'j' });
    expect(run(s, 'upgrade.json')).toBe(null);
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
  });

  it('a cut inside the abort of h (journal aborting), then the installer again → --abort --from-installer --build <old>, installing, service started (HA10-3)', async () => {
    const s = setup();
    preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL + 1_000);
    const journal = { id: 'r1', mode: 'pre_migrate', phase: 'staging', staged_dir: 'data-r1' };
    brokenNew(s, {
      'db-version': { stdout: DB_V3 },
      'newer-data': { stdout: { readable: true, held: false, newer_events: 0 } },
      'restore-pre-migrate': { journal, code: 2 },
      'restore-abort': [{ journal: { ...journal, phase: 'aborting' }, code: 1 }, { journal: null }],
    });
    s.installer.answers = { go_back: 'yes' };
    await runUpgrade(s);
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'going_back' });
    expect(run(s, 'restore-in-progress')).toMatchObject({ phase: 'aborting' });
    const asked = s.installer.asked.length;
    const second = await runUpgrade(s);
    expect(second.result).toMatchObject({ outcome: 'go_back_failed' });
    expect(s.installer.asked.length).toBe(asked);
    const aborts = s.calls().filter((c) => c.key === 'restore-abort');
    expect(aborts.map((c) => c.v)).toEqual(['0.2.0', '0.2.0']);
    expect(aborts[1]!.args).toContain('--from-installer');
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing' });
    expect(lastService(s)).toBe('service.start');
  });

  it('a restore journal open → no go-back offered, going_back never written (HA12-1)', async () => {
    const s = setup();
    brokenNew(s, { 'db-version': { stdout: DB_V2 } });
    writeFileSync(join(s.home, 'run/restore-in-progress'), JSON.stringify({ id: 'r9', mode: 'pair', phase: 'finishing', staged_dir: 'data-r9' }));
    s.plan({ '0.3.0': { run: { ready: false } }, '0.2.0': { booted: { stdout: { booted: false } }, restore: { code: 2 } } });
    s.installer.answers = { restore_db_file: '/m/a.sqlite.enc', restore_config_file: '/m/a.config.enc' };
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'restore_open', text: 'A restore is still open: install another build, or run the restore again' });
    expect(s.installer.keys()).toEqual(['restore_db_file', 'restore_config_file']);
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing' });
  });
});

describe('[10 T25] step 0: unfinished work first', () => {
  it('an open pair restore finished in step 0, followed by the upgrade’s own questions: numbers never reused; the secret answer deleted (HA18-1)', async () => {
    const s = setup();
    writeFileSync(join(s.home, 'run/restore-in-progress'), JSON.stringify({ id: 'r1', mode: 'pair', phase: 'switched', staged_dir: 'data-r1' }));
    s.plan({ '0.2.0': { restore: { ask: [['secret', 'restore_key']], journal: null } } });
    s.world.health = null;
    s.installer.answers = { restore_db_file: '/media/b.sqlite.enc', restore_config_file: '/media/b.config.enc', restore_key: 'K3Y-AAAA', not_answering: 'yes' };
    const { code } = await runUpgrade(s);
    expect(code).toBe(0);
    expect(s.installer.asked.map((q) => [q.n, keyOf(q), q.type])).toEqual([
      [1, 'restore_db_file', 'file'],
      [2, 'restore_config_file', 'file'],
      [3, 'restore_key', 'secret'],
      [4, 'not_answering', 'choice'],
    ]);
    expect(existsSync(join(s.askDir, 'answer-3.json'))).toBe(false);
    const restore = s.calls().find((c) => c.key === 'restore')!;
    expect(restore.args).toEqual(['restore', '/media/b.sqlite.enc', '/media/b.config.enc', '--lock', expect.any(String), '--ask-dir', s.askDir]);
    expect(s.notes()).toContain('answer restore_key K3Y-AAAA');
    expect(readCurrent({ home: s.home })).toBe('0.3.0');
  });

  it('a staging restore with the installer gone (no default) → stops before the next change: the restore untouched, result.json written', async () => {
    const s = setup();
    const journal = { id: 'r1', mode: 'pair', phase: 'staging', staged_dir: 'data-r1' };
    writeFileSync(join(s.home, 'run/restore-in-progress'), JSON.stringify(journal));
    s.installer.alive = false;
    const { code, result } = await runUpgrade(s);
    expect(code).toBe(1);
    expect(result).toMatchObject({ ok: false, outcome: 'stopped' });
    expect(run(s, 'restore-in-progress')).toEqual(journal);
    expect(s.calls()).toEqual([]);
    expect(run(s, 'upgrade.json')).toBe(null);
  });

  it('a booted `finishing` restore → S8 only, no files asked: started, ready → journal removed (HA12-1)', async () => {
    const s = setup();
    writeFileSync(join(s.home, 'run/restore-in-progress'), JSON.stringify({ id: 'r1', mode: 'pair', phase: 'finishing', staged_dir: 'data-r1' }));
    s.world.host.serviceState = 'stopped';
    s.world.health = null;
    s.plan({ '0.2.0': { booted: { stdout: { booted: true } } } });
    const { code } = await runUpgrade(s);
    expect(code).toBe(0);
    expect(s.calls()[0]!.args).toEqual(['booted', join(s.home, 'data-r1'), 'r1']);
    expect(s.installer.asked).toEqual([]);
    expect(run(s, 'restore-in-progress')).toBe(null);
  });

  it('a journal still open after step 0 and a current build that never was ready → REJECTED not_ready_with_restore (HA13-2)', async () => {
    const s = setup();
    rmSync(join(s.home, 'app/0.2.0/READY_ONCE'));
    writeFileSync(join(s.home, 'run/restore-in-progress'), JSON.stringify({ id: 'r1', mode: 'pair', phase: 'finishing', staged_dir: 'data-r1' }));
    s.plan({ '0.2.0': { booted: { stdout: { booted: false } }, restore: { code: 2 } } });
    s.installer.answers = { restore_db_file: '/m/a', restore_config_file: '/m/b' };
    await runUpgrade(s);
    expect(appFile(s, '0.2.0', 'REJECTED')).toMatchObject({ reason: 'not_ready_with_restore' });
  });

  it('a power cut in step 4, then the installer again → offers finish / go back / install this', async () => {
    const s = setup();
    await runUpgrade(s, { cut: '3' });
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'installing', from: '0.2.0', to: '0.3.0' });
    s.installer.answers = { unfinished_upgrade: 'finish', not_answering: 'yes' };
    const { code } = await runUpgrade(s);
    expect(code).toBe(0);
    expect(s.installer.asked[0]).toMatchObject({
      type: 'choice',
      text: 'An upgrade to 0.3.0 did not finish.',
      choices: [
        { value: 'finish', text: 'Finish the upgrade to 0.3.0' },
        { value: 'go_back', text: 'Go back to 0.2.0' },
        { value: 'install', text: 'Install 0.3.0' },
      ],
    });
    expect(run(s, 'upgrade.json')).toBe(null);
  });

  it('"Install this" keeps the stored from (no new one in step 2) and REJECTs a `to` that never wrote READY_ONCE (HA9-14, HA8-1); a repair becomes served', async () => {
    const s = setup({ pkgBuild: 4 });
    writeFileSync(join(s.home, 'run/upgrade.json'), JSON.stringify({ from: '0.1.0', to: '0.2.0', phase: 'installing', started_at: WALL - 5 }));
    rmSync(join(s.home, 'app/0.2.0/READY_ONCE'));
    s.installer.answers = { unfinished_upgrade: 'install', not_answering: 'yes' };
    await runUpgrade(s, { cut: '2' });
    expect(run(s, 'upgrade.json')).toEqual({ from: '0.1.0', to: '0.4.0', phase: 'installing', started_at: WALL - 5, step3_at: expect.any(Number) });
    expect(appFile(s, '0.2.0', 'REJECTED')).toMatchObject({ reason: 'never_ready' });
    const { result } = await runUpgrade(s, {});
    expect(result).toMatchObject({ outcome: 'installed' });
  });

  it('[BR-26, R1-19] "Install this" with a launcher that starts no child: step 3\'s own time (step3_at) is compared, so launcher.prev is put back', async () => {
    const s = setup({ pkgLauncher: 'launcher L3 BROKEN' });
    // attempt 1 (to 0.2.0) began long ago; 0.2.0 has run since (its child.json is newer than that started_at)
    writeFileSync(join(s.home, 'run/upgrade.json'), JSON.stringify({ from: '0.1.0', to: '0.2.0', phase: 'installing', started_at: WALL - 50 }));
    writeFileSync(join(s.home, 'run/child.json'), JSON.stringify({ launcher_pid: 7, pid: 7, version: '0.2.0', started_at: WALL - 10 }));
    s.plan({ '0.3.0': { run: { ready: false } }, '0.1.0': { 'db-version': { stdout: { missing: false, user_version: 1, unknown_event_versions: [] } } } });
    s.installer.answers = { unfinished_upgrade: 'install', not_answering: 'yes', go_back: 'yes' };
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'went_back' });
    expect(launcherText(s)).toBe('launcher L2');
  });

  it('[BR-26] step 2 stores step3_at on every attempt; started_at stays the first attempt\'s', async () => {
    const s = setup({ pkgBuild: 4 });
    writeFileSync(join(s.home, 'run/upgrade.json'), JSON.stringify({ from: '0.1.0', to: '0.2.0', phase: 'installing', started_at: WALL - 5, step3_at: WALL - 5 }));
    s.installer.answers = { unfinished_upgrade: 'install', not_answering: 'yes' };
    await runUpgrade(s, { cut: '2' });
    const up = run(s, 'upgrade.json')!;
    expect(up).toMatchObject({ from: '0.1.0', to: '0.4.0', started_at: WALL - 5 });
    expect(up.step3_at).toBeGreaterThanOrEqual(WALL);
  });

  it('going_back whose old build is this package and is damaged → install repairs it first (current.json untouched), then the go-back finishes; the failed build is never asked', async () => {
    const s = setup({ pkgBuild: 2 });
    writeFileSync(join(s.home, 'app/0.2.0/hub.mjs'), '// damaged');
    installAppNew(s);
    writeFileSync(join(s.home, 'run/upgrade.json'), JSON.stringify({ from: '0.2.0', to: '0.3.0', phase: 'going_back', old: '0.2.0', file: null, force: false, damaged: false, started_at: WALL - 5 }));
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'went_back' });
    expect(readFileSync(join(s.home, 'app/0.2.0/hub.mjs'), 'utf8')).toContain('const V = "0.2.0"');
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
    expect(s.calls().filter((c) => c.v === '0.3.0')).toEqual([]);
  });

  it('a `pre_migrate` journal without going_back (unreadable upgrade.json) → continued as a go-back with the journal’s file, old from step c (HA17-5)', async () => {
    const s = setup();
    installAppNew(s);
    const file = preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL);
    writeFileSync(join(s.home, 'run/upgrade.json'), '{"phase":'); // unreadable → absent (A6j)
    writeFileSync(
      join(s.home, 'run/restore-in-progress'),
      JSON.stringify({ id: 'r1', mode: 'pre_migrate', phase: 'switched', staged_dir: 'data-r1', inputs: [{ name: 'pre-migrate-2-3.sqlite.enc', sha256: 'x' }], force: true, damaged: false }),
    );
    s.plan({ '0.2.0': { 'restore-pre-migrate': { journal: null } } });
    const { result } = await runUpgrade(s);
    expect(result).toMatchObject({ outcome: 'went_back' });
    const h = s.calls().find((c) => c.key === 'restore-pre-migrate')!;
    expect(h.v).toBe('0.2.0');
    expect(h.args.slice(0, 4)).toEqual(['restore', '--pre-migrate', file, '--force']);
    expect(readCurrent({ home: s.home })).toBe('0.2.0');
  });
});

/** 0.3.0 installed and current (the state a failed upgrade leaves) */
function installAppNew(s: Scenario): void {
  installApp(s.home, 3, { seq: 3 });
  writeFileSync(join(s.home, 'app/current.json'), JSON.stringify({ version: '0.3.0' }));
}

describe('[10 T25] a killed launcher upgrade → its child restore stops before its next change (HA18-5)', () => {
  const work = mkdtempSync(join(tmpdir(), 'pos-upgrade-proc-'));
  let script = '';
  const procs: ChildProcess[] = [];
  beforeAll(async () => {
    script = join(work, 'upgrade-proc.mjs');
    await build({
      entryPoints: [fileURLToPath(new URL('./upgrade-proc.ts', import.meta.url))],
      outfile: script,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      logLevel: 'warning',
    });
  });
  afterAll(() => {
    for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
    rmSync(work, { recursive: true, force: true });
  });

  it('SIGKILL of the upgrade while h runs → the restore sees disconnect and stops', async () => {
    const s = setup();
    installAppNew(s);
    const file = preMigrate(s, 'backups', 'pre-migrate-2-3.sqlite.enc', WALL);
    writeFileSync(join(s.home, 'run/upgrade.json'), JSON.stringify({ from: '0.2.0', to: '0.3.0', phase: 'going_back', old: '0.2.0', file, force: false, damaged: false, started_at: WALL }));
    s.plan({ '0.2.0': { 'restore-pre-migrate': { waitParent: true } } });
    const p = spawn(process.execPath, [script, s.home, s.pkg, s.askDir], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, POS_HUB_HOME: s.home } });
    procs.push(p);
    const waitFor = async (line: string): Promise<void> => {
      for (let i = 0; i < 400 && !s.notes().includes(line); i += 1) await new Promise((r) => setTimeout(r, 25));
      expect(s.notes()).toContain(line);
    };
    await waitFor('restore waiting');
    p.kill('SIGKILL');
    await waitFor('parent gone: stopped before the next change');
    expect(run(s, 'upgrade.json')).toMatchObject({ phase: 'going_back' });
  });
});

describe('[10 A24-L] Linux users of upgrade: root does the service manager and the launcher folder only', () => {
  it('homeOwner: one process unless root on Linux and POS_HUB_HOME belongs to another user', () => {
    const home = tempHome(cleanups);
    expect(homeOwner('win32', 0, home)).toBe(null);
    expect(homeOwner('linux', 1000, home)).toBe(null);
    const st = statSync(home);
    expect(homeOwner('linux', 0, home)).toEqual(st.uid === 0 ? null : { uid: st.uid, gid: st.gid });
    if (st.uid === 0) {
      chownSync(home, 65_534, 65_534);
      expect(homeOwner('linux', 0, home)).toEqual({ uid: 65_534, gid: 65_534 });
    }
  });

  it('the hub user’s half asks root over IPC: service stop / start / state, launcher install / restorePrev; a failure comes back as an error', async () => {
    const toRoot = new EventEmitter();
    const toChild = new EventEmitter();
    const childEnd: IpcEnd = { send: (m) => queueMicrotask(() => toRoot.emit('message', m)), on: (e, l) => toChild.on(e, l) };
    const rootEnd: IpcEnd = { send: (m) => queueMicrotask(() => toChild.emit('message', m)), on: (e, l) => toRoot.on(e, l) };
    const host = new FakeHost({ service: 'running' });
    let installs = 0;
    serveRoot(rootEnd, { service: host.service, installLauncher: async () => (++installs === 1 ? 'installed' : 'same'), restorePrev: async () => { throw new Error('no launcher.prev'); } }, () => undefined, () => WALL);
    const proxy = rootProxy(childEnd);
    await proxy.service.stop();
    expect(await proxy.service.state()).toBe('stopped');
    await proxy.service.start();
    expect(host.calls).toEqual(['service.stop', 'service.start']);
    expect(await proxy.launcherOps.install('/ignored/by/root')).toBe('installed');
    expect(await proxy.launcherOps.install('/x')).toBe('same');
    await expect(proxy.launcherOps.restorePrev()).rejects.toThrow('no launcher.prev');
  });
});

describe('[10 I-3] child JSON', () => {
  it('the JSON object on the last line that holds one', () => {
    expect(lastJson('{"level":30}\n{"missing":true}\n\n')).toEqual({ missing: true });
    expect(lastJson('not json\n')).toBe(null);
  });
});

