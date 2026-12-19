/// <reference types="node" />
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { readCurrent } from '../../src/launcher/choose';
import { defaultExePath, isHubExe, OLD_CHILD_WAIT_MS, runMode, STOP_KILL_MS, type RunDeps } from '../../src/launcher/run';
import { tempHome, WALL, writeApp } from './fixtures';

// 10 §3.2 A6a `run` (T7), A6b / A6g through it, A6c's stop during the wait, A6j's run files (T14 A6j rows): real child
// processes (a small Node script as `app/<v>/hub.mjs`, the test's own Node as `bin/node`) and FakeHost for the stop.

const cleanups: Array<() => void> = [];
const extra: ChildProcess[] = [];
afterEach(() => {
  for (const p of extra.splice(0)) if (p.exitCode === null) p.kill('SIGKILL');
  for (const c of cleanups.splice(0)) c();
});

interface ChildPlan {
  ready?: boolean;
  exit?: number;
  dbAhead?: number;
  ignoreStop?: boolean;
  stopCode?: number;
  /** BR-30: `run/ready` is first a folder (a read error other than ENOENT), then the real file */
  readyAfterDir?: boolean;
}

function childScript(version: string, plan: ChildPlan): string {
  return `
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const plan = ${JSON.stringify(plan)};
const run = join(process.env.POS_HUB_HOME, 'run');
const note = (line) => appendFileSync(join(process.env.POS_HUB_HOME, 'child-log'), line + '\\n');
note('start ${version} ' + process.argv.slice(2).join(' ') + ' ' + process.pid);
process.on('message', (m) => {
  if (m && m.type === 'stop') {
    note('stop ${version}');
    if (!plan.ignoreStop) process.exit(plan.stopCode ?? 0);
  }
});
if (plan.ready) writeFileSync(join(run, 'ready'), JSON.stringify({ version: '${version}', pid: process.pid }));
if (plan.readyAfterDir) {
  const { mkdirSync, rmdirSync } = await import('node:fs');
  mkdirSync(join(run, 'ready'));
  setTimeout(() => { rmdirSync(join(run, 'ready')); writeFileSync(join(run, 'ready'), JSON.stringify({ version: '${version}', pid: process.pid })); }, 150);
}
if (plan.dbAhead !== undefined) {
  writeFileSync(join(run, 'db-ahead.json'), JSON.stringify({ user_version: plan.dbAhead }));
  process.exit(4);
}
if (plan.exit !== undefined) process.exit(plan.exit);
setInterval(() => undefined, 1_000_000);
`;
}

/** an installed build whose hub.mjs is the fake child; bin/node → this test's Node */
function build(home: string, n: number, plan: ChildPlan, o: { seq?: number; migrations?: number; builtAt?: string } = {}): string {
  const v = `0.${n}.0`;
  const appDir = join(home, 'app');
  writeApp(appDir, { build: n, seq: o.seq ?? n, migrations: o.migrations, builtAt: o.builtAt, files: { 'hub.mjs': childScript(v, plan) } });
  const node = join(appDir, v, 'bin/node');
  unlinkSync(node);
  symlinkSync(process.execPath, node);
  // the manifest lists the size of what bin/node is now
  const manifestPath = join(appDir, v, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.files['bin/node'].size = statSync(process.execPath).size;
  writeFileSync(manifestPath, JSON.stringify(manifest));
  return v;
}

function deps(home: string, o: Partial<RunDeps> = {}): RunDeps & { host: FakeHost; logs: Array<Record<string, unknown>> } {
  const logs: Array<Record<string, unknown>> = [];
  return {
    home,
    os: 'linux',
    host: new FakeHost(),
    env: { ...process.env, POS_HUB_HOME: home },
    pid: process.pid,
    launcherVersion: '0.1.0',
    wallNow: () => WALL,
    monoNow: () => performance.now(),
    log: (e) => logs.push(e),
    cloudDate: async () => ({ kind: 'offline' }),
    exePath: () => null,
    timeouts: { stopKillMs: 300, oldChildWaitMs: 300, pollMs: 20 },
    logs,
    ...o,
  } as RunDeps & { host: FakeHost; logs: Array<Record<string, unknown>> };
}

const childLog = (home: string): string[] => (existsSync(join(home, 'child-log')) ? readFileSync(join(home, 'child-log'), 'utf8').trim().split('\n') : []);

async function until(fn: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 1_000; i += 1) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const current = (home: string, v: string): void => writeFileSync(join(home, 'app/current.json'), JSON.stringify({ version: v }));

describe('[10 A6a] launcher run (T7)', () => {
  it('the spec limits: kill 30 s after the IPC stop; an old child waited for 30 s', () => {
    expect(STOP_KILL_MS).toBe(30_000);
    expect(OLD_CHILD_WAIT_MS).toBe(30_000);
  });

  it('spawns app/<v>/bin/node app/<v>/hub.mjs run with IPC; launcher.json and child.json at once; relays the exit code', async () => {
    for (const code of [1, 3, 7]) {
      const home = tempHome(cleanups);
      const v = build(home, 11, { exit: code });
      current(home, v);
      const d = deps(home);
      expect(await runMode(d), String(code)).toBe(code);
      expect(childLog(home)[0]).toMatch(/^start 0\.11\.0 run \d+$/);
      expect(JSON.parse(readFileSync(join(home, 'run/launcher.json'), 'utf8'))).toEqual({ version: '0.1.0', pid: process.pid });
      const child = JSON.parse(readFileSync(join(home, 'run/child.json'), 'utf8'));
      expect(child).toEqual({ launcher_pid: process.pid, pid: Number(childLog(home)[0]!.split(' ')[3]), version: '0.11.0', started_at: WALL });
    }
  });

  it('[BR-30] a child exit 0 without a requested stop → the launcher exits 1 (the service manager restarts); no last-stop', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 11, { exit: 0 }));
    const d = deps(home);
    expect(await runMode(d)).toBe(1);
    expect(existsSync(join(home, 'run/last-stop'))).toBe(false);
  });

  it('[BR-30] checkReady: a read error other than ENOENT is logged and tried again, never ends the launcher', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 12, { readyAfterDir: true, stopCode: 0 }));
    const d = deps(home);
    const done = runMode(d);
    await until(() => existsSync(join(home, 'app/0.12.0/READY_ONCE')), 'READY_ONCE after the folder');
    expect(d.logs.some((l) => l.msg === 'ready_marks_failed')).toBe(true);
    d.host.requestStop();
    expect(await done).toBe(0);
  });

  it('a stop sends one IPC stop (never a signal), waits, exits with the child code; a second stop request sends nothing more', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 11, { stopCode: 0 }));
    const d = deps(home);
    const done = runMode(d);
    await until(() => childLog(home).length === 1, 'child start');
    d.host.requestStop();
    d.host.requestStop();
    expect(await done).toBe(0);
    expect(childLog(home).filter((l) => l.startsWith('stop'))).toEqual(['stop 0.11.0']);
  });

  it('a child that ignores the stop is killed when the limit passes → exit 1', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 11, { ignoreStop: true }));
    const d = deps(home);
    const done = runMode(d);
    await until(() => childLog(home).length === 1, 'child start');
    d.host.requestStop();
    expect(await done).toBe(1);
    expect(d.logs.map((l) => l.msg)).toContain('child_killed');
    const pid = Number(childLog(home)[0]!.split(' ')[3]);
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it('a stop during the clock wait → exit 0 at once, nothing spawned (A6c, HA5-20)', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 11, {}));
    writeFileSync(join(home, 'run/last-stop'), JSON.stringify({ at: WALL + 3_600_000 }));
    const d = deps(home);
    const done = runMode(d);
    await until(() => d.logs.some((l) => l.msg === 'clock_behind'), 'clock wait');
    d.host.requestStop();
    expect(await done).toBe(0);
    expect(childLog(home)).toEqual([]);
  });

  it('refuses to spawn (exit 1) with a restore journal in staging / switched / aborting, or upgrade.json going_back; spawns in finishing / done', async () => {
    for (const phase of ['staging', 'switched', 'aborting', 'finishing', 'done']) {
      const home = tempHome(cleanups);
      current(home, build(home, 11, { exit: 3 }));
      writeFileSync(join(home, 'run/restore-in-progress'), JSON.stringify({ mode: 'pair', phase }));
      const code = await runMode(deps(home));
      if (phase === 'finishing' || phase === 'done') expect(code, phase).toBe(3);
      else {
        expect(code, phase).toBe(1);
        expect(childLog(home), phase).toEqual([]);
      }
    }
    const home = tempHome(cleanups);
    current(home, build(home, 11, { exit: 3 }));
    writeFileSync(join(home, 'run/upgrade.json'), JSON.stringify({ phase: 'going_back', old: '0.10.0', file: 'f' }));
    const d = deps(home);
    expect(await runMode(d)).toBe(1);
    expect(childLog(home)).toEqual([]);
    expect(d.logs.at(-1)).toMatchObject({ msg: 'spawn_refused', reason: 'going_back' });
  });

  it('an old live child from child.json with a hub executable is waited for, then killed; a reused PID is ignored', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 11, { exit: 3 }));
    const old = nodeSpawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'ignore' });
    extra.push(old);
    writeFileSync(join(home, 'run/child.json'), JSON.stringify({ launcher_pid: 1, pid: old.pid, version: '0.11.0', started_at: WALL }));
    const hubExe = join(realpathSync(join(home, 'app')), '0.11.0', 'bin', 'node');
    const reused = deps(home, { exePath: () => '/usr/bin/something-else' });
    expect(await runMode(reused)).toBe(3);
    expect(old.exitCode === null && old.signalCode === null).toBe(true);
    writeFileSync(join(home, 'run/child.json'), JSON.stringify({ launcher_pid: 1, pid: old.pid, version: '0.11.0', started_at: WALL }));
    const d = deps(home, { exePath: (pid) => (pid === old.pid ? hubExe : null) });
    expect(await runMode(d)).toBe(3);
    await until(() => old.signalCode !== null || old.exitCode !== null, 'old child killed');
    expect(d.logs.map((l) => l.msg)).toEqual(expect.arrayContaining(['old_child_waiting', 'old_child_killed']));
  });

  it('a stop while waiting for an old child → exit 0, nothing spawned', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 11, { exit: 3 }));
    const old = nodeSpawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'ignore' });
    extra.push(old);
    writeFileSync(join(home, 'run/child.json'), JSON.stringify({ launcher_pid: 1, pid: old.pid, version: '0.11.0', started_at: WALL }));
    const hubExe = join(realpathSync(join(home, 'app')), '0.11.0', 'bin', 'node');
    const d = deps(home, { exePath: () => hubExe, timeouts: { stopKillMs: 300, oldChildWaitMs: 60_000, pollMs: 20 } });
    const done = runMode(d);
    await until(() => d.logs.some((l) => l.msg === 'old_child_waiting'), 'old child wait');
    d.host.requestStop();
    expect(await done).toBe(0);
    expect(childLog(home)).toEqual([]);
  });

  it('ready: deleted before the spawn; the first ready of a version writes READY_ONCE; upgrade.json.to → served', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 12, { ready: true }));
    writeFileSync(join(home, 'run/ready'), JSON.stringify({ version: '0.12.0', pid: 1 }));
    writeFileSync(join(home, 'run/upgrade.json'), JSON.stringify({ from: '0.11.0', to: '0.12.0', phase: 'installing', started_at: WALL }));
    const d = deps(home);
    const done = runMode(d);
    await until(() => existsSync(join(home, 'app/0.12.0/READY_ONCE')), 'READY_ONCE');
    await until(() => JSON.parse(readFileSync(join(home, 'run/upgrade.json'), 'utf8')).phase === 'served', 'served');
    expect(JSON.parse(readFileSync(join(home, 'app/0.12.0/READY_ONCE'), 'utf8'))).toEqual({ at: WALL });
    expect(JSON.parse(readFileSync(join(home, 'run/upgrade.json'), 'utf8'))).toEqual({ from: '0.11.0', to: '0.12.0', phase: 'served', started_at: WALL });
    d.host.requestStop();
    expect(await done).toBe(0);
  });

  it('a stale ready (another pid) before the spawn writes no READY_ONCE', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 12, {}));
    writeFileSync(join(home, 'run/ready'), JSON.stringify({ version: '0.12.0', pid: 1 }));
    const d = deps(home);
    const done = runMode(d);
    await until(() => childLog(home).length === 1, 'child start');
    expect(existsSync(join(home, 'run/ready'))).toBe(false);
    await new Promise((r) => setTimeout(r, 100));
    expect(existsSync(join(home, 'app/0.12.0/READY_ONCE'))).toBe(false);
    d.host.requestStop();
    expect(await done).toBe(0);
  });

  it('exit 4 → A6g: the highest-seq candidate with enough migrations, current.json rewritten, spawned', async () => {
    const home = tempHome(cleanups);
    build(home, 10, { exit: 9 }, { seq: 1, migrations: 50 });
    build(home, 11, { exit: 3 }, { seq: 2, migrations: 45 });
    build(home, 12, { dbAhead: 45 }, { seq: 3, migrations: 40 });
    current(home, '0.12.0');
    const d = deps(home);
    expect(await runMode(d)).toBe(3);
    expect(readCurrent({ home })).toBe('0.11.0');
    expect(childLog(home).map((l) => l.split(' ')[1])).toEqual(['0.12.0', '0.11.0']);
    expect(d.logs).toContainEqual(expect.objectContaining({ level: 50, msg: 'db_ahead_fallback', chosen: '0.11.0' }));
  });

  it('exit 4 with no build for the DB → exit 1, no_build_for_db', async () => {
    const home = tempHome(cleanups);
    build(home, 11, { exit: 3 }, { seq: 1, migrations: 40 });
    build(home, 12, { dbAhead: 45 }, { seq: 2, migrations: 40 });
    current(home, '0.12.0');
    const d = deps(home);
    expect(await runMode(d)).toBe(1);
    expect(d.logs).toContainEqual(expect.objectContaining({ level: 50, msg: 'no_build_for_db', user_version: 45 }));
    expect(readCurrent({ home })).toBe('0.12.0');
  });

  it('no runnable build → exit 1', async () => {
    const home = tempHome(cleanups);
    const d = deps(home);
    expect(await runMode(d)).toBe(1);
    expect(d.logs.at(-1)).toMatchObject({ msg: 'no_runnable_build' });
  });

  it('a child exit 0 after a stop writes last-stop when clock-ok is fresh', async () => {
    const home = tempHome(cleanups);
    current(home, build(home, 11, {}));
    writeFileSync(join(home, 'run/clock-ok'), JSON.stringify({ at: WALL - 60_000 }));
    const d = deps(home);
    const done = runMode(d);
    await until(() => childLog(home).length === 1, 'child start');
    d.host.requestStop();
    expect(await done).toBe(0);
    expect(JSON.parse(readFileSync(join(home, 'run/last-stop'), 'utf8'))).toEqual({ at: WALL });
  });

  it('[A6j] every run file the launcher reads 0 bytes / bad JSON → renamed .bad-<time>, read as absent, the hub starts', async () => {
    for (const text of ['', '{bad']) {
      const home = tempHome(cleanups);
      current(home, build(home, 11, { exit: 3 }));
      for (const name of ['restore-in-progress', 'upgrade.json', 'child.json', 'last-stop', 'launcher.json', 'operator.json', 'boot.json', 'clock-restart', 'db-ahead.json']) {
        writeFileSync(join(home, 'run', name), text);
      }
      const d = deps(home);
      expect(await runMode(d)).toBe(3);
      const files = readdirSync(join(home, 'run'));
      for (const name of ['restore-in-progress', 'upgrade.json', 'child.json', 'last-stop']) {
        expect(files.some((f) => f.startsWith(`${name}.bad-`)), name).toBe(true);
        expect(d.logs).toContainEqual(expect.objectContaining({ msg: 'run_file_bad', name }));
      }
      expect(childLog(home)).toHaveLength(1);
    }
  });
});

describe('[10 A6a step 2] the executable check', () => {
  it('isHubExe: app/<v>/bin/node (Linux), app\\<v>\\pos-hub.exe (Windows, any case); nothing else', () => {
    expect(isHubExe('linux', '/var/lib/pos-hub/app', '/var/lib/pos-hub/app/0.11.0/bin/node')).toBe(true);
    expect(isHubExe('linux', '/var/lib/pos-hub/app', '/var/lib/pos-hub/app/0.11.0/bin/node2')).toBe(false);
    expect(isHubExe('linux', '/var/lib/pos-hub/app', '/usr/bin/node')).toBe(false);
    expect(isHubExe('linux', '/var/lib/pos-hub/app', '/var/lib/pos-hub/app/x/y/bin/node')).toBe(false);
    expect(isHubExe('linux', '/var/lib/pos-hub/app', null)).toBe(false);
    expect(isHubExe('win32', 'C:\\ProgramData\\PosHub\\app', 'c:\\programdata\\poshub\\APP\\0.11.0\\POS-HUB.EXE')).toBe(true);
    expect(isHubExe('win32', 'C:\\ProgramData\\PosHub\\app', 'C:\\Program Files\\PosHub\\launcher\\pos-hub-launcher.exe')).toBe(false);
  });

  it('defaultExePath (Linux) reads /proc/<pid>/exe; a dead PID → null', () => {
    mkdirSync('/dev/shm', { recursive: true });
    expect(defaultExePath('linux')(process.pid)).toBe(realpathSync(process.execPath));
    expect(defaultExePath('linux')(2 ** 22 + 7)).toBeNull();
  });

  it('[BR-42, R2-14] defaultExePath (Windows): Get-Process -ErrorAction SilentlyContinue, stderr not passed on; a gone PID → null', () => {
    const calls: Array<{ file: string; args: readonly string[]; opts: { env?: NodeJS.ProcessEnv; stdio?: unknown } }> = [];
    const out = new Map<string, string>([['42', 'C:\\ProgramData\\PosHub\\app\\0.3.0\\pos-hub.exe\r\n'], ['43', '']]);
    const exec = (file: string, args: readonly string[], opts: { env?: NodeJS.ProcessEnv; stdio?: unknown }): string => {
      calls.push({ file, args, opts });
      return out.get(opts.env?.POS_HUB_PID ?? '') ?? '';
    };
    const exe = defaultExePath('win32', exec);
    expect(exe(42)).toBe('C:\\ProgramData\\PosHub\\app\\0.3.0\\pos-hub.exe');
    expect(exe(43)).toBeNull();
    const command = calls[0]?.args.at(-1) ?? '';
    expect(command).toContain('Get-Process -Id $env:POS_HUB_PID -ErrorAction SilentlyContinue');
    expect(command).not.toContain('-ErrorAction Stop');
    expect(calls[0]?.opts.stdio).toEqual(['ignore', 'pipe', 'ignore']);
  });
});
