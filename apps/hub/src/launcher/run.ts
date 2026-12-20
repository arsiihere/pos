/// <reference types="node" />
import { execFileSync, spawn as nodeSpawn } from 'node:child_process';
import { readlinkSync, realpathSync, statSync } from 'node:fs';
import { join, posix, win32 } from 'node:path';
import { writeFileAtomic } from '../config/write.js';
import type { Host, HostOs } from '../host/types.js';
import { appDir, chooseBuild, dbAheadChoice, nodeRel, readManifest, runCtx, writeCurrent, type AppCtx } from './choose.js';
import { clockSanityWait, recordLastStop, type ClockSample } from './clock.js';
import { readRunFile, removeRunFile, writeRunFile, type Log, type RunCtx } from './runfiles.js';

// 10 §3.2 A6a `launcher run` — the service's process (WinSW / systemd restart it on any non-zero exit, A6):
//   1. refuses to spawn (exit 1) while `run/restore-in-progress` exists except in `finishing` / `done`, or while
//      `run/upgrade.json` says `going_back`;
//   2. `run/child.json`'s pid alive with a hub executable (`app/*/pos-hub.exe`, Linux `app/*/bin/node`; a reused PID is
//      ignored) → wait up to 30 s, then kill;
//   3. picks the build (A6b), waits for a sane clock before the first spawn (A6c), spawns
//      `app/<v>/<node> app/<v>/hub.mjs run` (same env, IPC), writes `run/child.json` at once;
//   4. a stop request: no child → exit 0 at once; else one IPC `stop` (never an OS signal), wait, exit with the child's
//      code; still alive 30 s later → kill, exit 1;
//   5. `run/ready` (deleted before each spawn) of this child → `app/<v>/READY_ONCE` the first time; `upgrade.json` whose
//      `to` is this version → `phase: 'served'`;
//   6. relays the child's exit code, except 4 → A6g (the highest-seq candidate with enough migrations, current.json
//      rewritten, spawned again; none → exit 1). P2's A17 is not part of Part P.
// Also A6d: `run/launcher.json { version, pid }`. Run files are read with A6j.

export const STOP_KILL_MS = 30_000;
export const OLD_CHILD_WAIT_MS = 30_000;
export const POLL_MS = 500;

export interface ChildLike {
  readonly pid?: number | undefined;
  send(message: unknown): boolean;
  kill(signal: NodeJS.Signals): boolean;
  once(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  once(event: 'error', listener: (error: Error) => void): unknown;
}

export interface RunDeps {
  home: string;
  os: HostOs;
  host: Pick<Host, 'fsyncDir' | 'secureFile' | 'onStop'>;
  env: NodeJS.ProcessEnv;
  pid: number;
  launcherVersion: string;
  wallNow: () => number;
  monoNow: () => number;
  log: Log;
  cloudDate: () => Promise<ClockSample>;
  /** the executable path of a live process, null when it cannot be read (dead, no access) */
  exePath: (pid: number) => string | null;
  /** default: child_process.spawn */
  spawn?: (file: string, args: readonly string[], opts: { cwd: string; env: NodeJS.ProcessEnv }) => ChildLike;
  /** tests shorten these; the spec's values are the defaults */
  timeouts?: { stopKillMs: number; oldChildWaitMs: number; pollMs: number };
  sleepSync?: (ms: number) => void;
}

// A6a step 2: is `exe` one of app/<v>/pos-hub.exe (Windows, any case) or app/<v>/bin/node (Linux)
export function isHubExe(os: HostOs, app: string, exe: string | null): boolean {
  if (exe === null) return false;
  if (os === 'win32') {
    const rel = win32.relative(app.toLowerCase(), exe.toLowerCase());
    const parts = rel.split('\\');
    return parts.length === 2 && parts[0] !== '..' && parts[0] !== '' && parts[1] === 'pos-hub.exe';
  }
  const parts = posix.relative(app, exe).split('/');
  return parts.length === 3 && parts[0] !== '..' && parts[0] !== '' && parts[1] === 'bin' && parts[2] === 'node';
}

/** the Windows PID check (A3a: a constant command, the PID through env); a gone PID prints nothing (R2-14: no error block) */
export const PID_EXE_PS = '(Get-Process -Id $env:POS_HUB_PID -ErrorAction SilentlyContinue).Path';

type ExecText = (file: string, args: readonly string[], opts: { env?: NodeJS.ProcessEnv; timeout?: number; windowsHide?: boolean; encoding: 'utf8'; stdio: ['ignore', 'pipe', 'ignore'] }) => string;

/** the OS's executable path of a process: Linux /proc/<pid>/exe; Windows Get-Process (BR-42: stderr is not passed on) */
export function defaultExePath(os: HostOs, exec: ExecText = execFileSync): (pid: number) => string | null {
  if (os === 'win32') {
    return (pid) => {
      try {
        const out = exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PID_EXE_PS], {
          env: { ...process.env, POS_HUB_PID: String(pid) },
          timeout: 10_000,
          windowsHide: true,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        return out.length > 0 ? out : null;
      } catch {
        return null;
      }
    };
  }
  return (pid) => {
    try {
      return readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, '');
    } catch {
      return null;
    }
  };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: unknown }).code === 'EPERM';
  }
}

export async function runMode(d: RunDeps): Promise<number> {
  const t = d.timeouts ?? { stopKillMs: STOP_KILL_MS, oldChildWaitMs: OLD_CHILD_WAIT_MS, pollMs: POLL_MS };
  const app: AppCtx = { home: d.home, os: d.os, host: d.host, now: d.wallNow, log: d.log, sleep: d.sleepSync };
  const run: RunCtx = runCtx(app);
  const spawn =
    d.spawn ??
    ((file: string, args: readonly string[], opts: { cwd: string; env: NodeJS.ProcessEnv }): ChildLike =>
      nodeSpawn(file, [...args], { cwd: opts.cwd, env: opts.env, stdio: ['inherit', 'inherit', 'inherit', 'ipc'], windowsHide: true }));

  // stop requests (A5's sources through the Host): wake every wait; a running child gets one IPC stop
  let stopRequested = false;
  const wakers = new Set<() => void>();
  let onStopWithChild: (() => void) | null = null;
  d.host.onStop(() => {
    if (stopRequested) return;
    stopRequested = true;
    d.log({ level: 30, time: d.wallNow(), msg: 'stop_requested' });
    for (const wake of [...wakers]) wake();
    onStopWithChild?.();
  });
  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      if (stopRequested) return resolve();
      const done = (): void => {
        clearTimeout(timer);
        wakers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      wakers.add(done);
    });

  try {
    writeRunFile(run, 'launcher.json', { version: d.launcherVersion, pid: d.pid });
  } catch (error) {
    d.log({ level: 50, time: d.wallNow(), msg: 'run_file_write_failed', name: 'launcher.json', err: (error as Error).message });
  }

  // 1. refusals
  const refusal = (): string | null => {
    const journal = readRunFile(run, 'restore-in-progress');
    if (journal !== null && journal.phase !== 'finishing' && journal.phase !== 'done') return `restore_${journal.phase}`;
    if (readRunFile(run, 'upgrade.json')?.phase === 'going_back') return 'going_back';
    return null;
  };
  const refuse = (reason: string): number => {
    d.log({ level: 50, time: d.wallNow(), msg: 'spawn_refused', reason });
    return 1;
  };
  const first = refusal();
  if (first !== null) return refuse(first);

  // 2. an old child still alive
  const old = readRunFile(run, 'child.json');
  if (old !== null && old.pid !== d.pid && isAlive(old.pid)) {
    let appReal = appDir(app);
    try {
      appReal = realpathSync(appReal);
    } catch {
      // no app folder yet
    }
    if (isHubExe(d.os, appReal, d.exePath(old.pid))) {
      d.log({ level: 40, time: d.wallNow(), msg: 'old_child_waiting', pid: old.pid });
      const start = d.monoNow();
      while (isAlive(old.pid) && d.monoNow() - start < t.oldChildWaitMs) {
        await sleep(t.pollMs);
        if (stopRequested) return 0;
      }
      if (isAlive(old.pid)) {
        try {
          process.kill(old.pid, 'SIGKILL');
        } catch {
          // gone meanwhile
        }
        d.log({ level: 50, time: d.wallNow(), msg: 'old_child_killed', pid: old.pid });
        const killedAt = d.monoNow();
        while (isAlive(old.pid) && d.monoNow() - killedAt < 5_000) await sleep(t.pollMs);
      }
    }
  }
  if (stopRequested) return 0;

  // 3. the build, the clock, the spawn
  const picked = chooseBuild(app);
  if (picked === null) return 1;
  let version: string = picked.version;
  const builtAt = Date.parse(String(readManifest(join(appDir(app), version))?.built_at ?? ''));
  const clock = await clockSanityWait(
    { wallNow: d.wallNow, monoNow: d.monoNow, stopped: () => stopRequested, sleep, cloudDate: d.cloudDate, log: d.log },
    { lastStopAt: readRunFile(run, 'last-stop')?.at ?? null, builtAt: Number.isFinite(builtAt) ? builtAt : null },
  );
  if (clock === 'stopped' || stopRequested) return 0;

  for (;;) {
    const code = await spawnAndWatch(version);
    if (code !== 4 || stopRequested) {
      if (code === 0 && stopRequested) recordLastStop(run);
      // BR-30: an exit 0 nobody asked for is a failure, so the service manager starts the hub again
      return code === 0 && !stopRequested ? 1 : code;
    }
    // 6. A6g
    const ahead = readRunFile(run, 'db-ahead.json');
    const chosen: string | null = ahead === null ? null : dbAheadChoice(app, ahead.user_version, version);
    if (chosen === null) {
      d.log({ level: 50, time: d.wallNow(), msg: 'no_build_for_db', user_version: ahead?.user_version ?? null });
      return 1;
    }
    d.log({ level: 50, time: d.wallNow(), msg: 'db_ahead_fallback', chosen, user_version: ahead!.user_version });
    const again = refusal(); // A6i: the pointers re-read right before the current.json write
    if (again !== null) return refuse(again);
    writeCurrent(app, chosen);
    version = chosen;
  }

  async function spawnAndWatch(v: string): Promise<number> {
    removeRunFile(run, 'ready');
    const dir = join(appDir(app), v);
    const child = spawn(join(dir, nodeRel(d.os)), [join(dir, 'hub.mjs'), 'run'], { cwd: d.home, env: d.env });
    const pid = child.pid ?? -1;
    try {
      writeRunFile(run, 'child.json', { launcher_pid: d.pid, pid, version: v, started_at: d.wallNow() });
    } catch (error) {
      d.log({ level: 50, time: d.wallNow(), msg: 'run_file_write_failed', name: 'child.json', err: (error as Error).message });
    }
    d.log({ level: 30, time: d.wallNow(), msg: 'child_started', version: v, pid });
    return new Promise<number>((resolve) => {
      let killed = false;
      let readySeen = false;
      let killTimer: NodeJS.Timeout | undefined;
      const stop = (): void => {
        try {
          child.send({ type: 'stop' });
        } catch {
          // the channel is already closed: the child is exiting
        }
        killTimer = setTimeout(() => {
          killed = true;
          child.kill('SIGKILL');
          d.log({ level: 50, time: d.wallNow(), msg: 'child_killed', pid, after_ms: t.stopKillMs });
        }, t.stopKillMs);
      };
      const checkReady = (): void => {
        if (readySeen) return;
        try {
          // BR-30: the read is inside the try (a held or odd `ready` is tried again at the next poll)
          const ready = readRunFile(run, 'ready');
          if (ready === null || ready.version !== v || ready.pid !== pid) return;
          readySeen = true;
          const once = join(dir, 'READY_ONCE');
          if (!exists(once)) writeFileAtomic(once, JSON.stringify({ at: d.wallNow() }), undefined, d.host, d.sleepSync);
          const upgrade = readRunFile(run, 'upgrade.json');
          if (upgrade !== null && upgrade.to === v && upgrade.phase !== 'served') writeRunFile(run, 'upgrade.json', { ...upgrade, phase: 'served' });
        } catch (error) {
          readySeen = false; // tried again at the next poll
          d.log({ level: 50, time: d.wallNow(), msg: 'ready_marks_failed', err: (error as Error).message });
        }
        if (readySeen) d.log({ level: 30, time: d.wallNow(), msg: 'child_ready', version: v, pid });
      };
      const poll = setInterval(checkReady, t.pollMs);
      let finished = false;
      const finish = (code: number): void => {
        if (finished) return;
        finished = true;
        clearInterval(poll);
        if (killTimer !== undefined) clearTimeout(killTimer);
        onStopWithChild = null;
        d.log({ level: code === 0 ? 30 : 50, time: d.wallNow(), msg: 'child_exited', version: v, pid, code });
        resolve(code);
      };
      child.once('exit', (code) => finish(killed ? 1 : (code ?? 1)));
      child.once('error', (error) => {
        d.log({ level: 50, time: d.wallNow(), msg: 'child_spawn_failed', err: error.message });
        finish(1);
      });
      onStopWithChild = stop;
      if (stopRequested) stop();
    });
  }
}

function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

