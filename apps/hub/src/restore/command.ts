/// <reference types="node" />
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statfsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, posix, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseKeyCode } from '../backup/key-code.js';
import { defaultExePath, isHubExe } from '../launcher/run.js';
import { defaultLauncherDir, isLauncherExe } from '../launcher/upgrade.js';
import type { Host, ServiceState } from '../host/types.js';
import { consoleAsk, folderAsk, type Ask } from '../lib/ask.js';
import { appPath, BUNDLED, runningBuildDir } from '../lib/app-path.js';
import { ulidGen } from '../lib/ids.js';
import { OperatorJsonSchema, readRunFile, removeFile, writeJson, type Log } from './files.js';
import { runRestore, RestoreExit, type RestoreArgs, type RestoreDeps, type RestoreResult } from './restore.js';

// 10 v0.20 `pos-hub restore` (A24-0, A6h, A6i, A24-L).
//   restore <db.enc> <config.enc>
//   restore --pre-migrate <file> [--force] [--damaged-confirmed] [--no-start]
//   restore --abort [--from-installer]
// common: [--lock <token>] [--ask-dir <dir>] [--key-file <file>] (the key file is for tests only, A6h; v0.23 BR-41: only
// in a test build — a `test: true` manifest of the running build or POS_HUB_TEST=1 — a release build refuses it).
// There is no `--undo` and no "use this folder" (L-14): any other option is a usage error (exit 2).
// A6h: `host.isHubOperator('restore')`. A6i: the operator lock (`run/operator.lock` + `run/operator.json`) is taken
// before any question, or passed on with `--lock <token>`. A24-L (Linux): root only drives the service manager; every
// file step runs in `restore-worker`, a child running as the owner of POS_HUB_HOME.

export const USAGE =
  'usage: pos-hub restore <db.enc> <config.enc> | restore --pre-migrate <file> [--force] [--damaged-confirmed] [--no-start] | restore --abort [--from-installer]';

export interface CommandEnv {
  home: string;
  configPath: string;
  host: Host;
  out: NodeJS.WritableStream;
  input?: NodeJS.ReadableStream;
  wallNow: () => number;
  monoNow: () => number;
  /** tests: the cut hook (T14's SIGKILL points); production passes none */
  cut?: (point: string) => void;
  /** tests: replaces S8's link command (default: the hub's own `issue-admin-bootstrap --reason restore`) */
  issueLink?: () => Promise<string>;
  /** tests: the hub / launcher PID check of S2 (default: the executable path rule of A6a step 2) */
  pidIsHub?: (pid: number) => boolean;
  /** tests: a virtual clock's sleep (default setTimeout) */
  sleep?: (ms: number) => Promise<void>;
  /** tests: free bytes (default statfs) */
  freeBytes?: (dir: string) => number;
  /** A24-L: true inside `restore-worker` (the lock and every file step happen here) */
  worker?: boolean;
  /** A24-L: the worker's entry (default: this hub's `hub.mjs restore-worker`) */
  workerEntry?: { execPath: string; args: string[]; env?: NodeJS.ProcessEnv };
  /** A24-L: run as root's parent (default: on Linux, where the restore operator is root, A1) */
  asRoot?: boolean;
  /** tests: a folder delete in the early end (BR-37's EBUSY row); production passes none */
  removeDir?: (dir: string) => void;
}

interface Parsed {
  args: RestoreArgs;
  lock?: string;
  askDir?: string;
  keyFile?: string;
}

export const KEY_FILE_REFUSED = '--key-file exists only in test builds: type the key from the key card';

/** 10 v0.23 BR-41: a test build = POS_HUB_TEST=1, or the running build's `manifest.json` says `test: true` (A7a) */
export function isTestBuild(env: NodeJS.ProcessEnv = process.env, buildDir: string | null = runningBuildDir()): boolean {
  if (env.POS_HUB_TEST === '1') return true;
  if (buildDir === null) return false;
  try {
    return (JSON.parse(readFileSync(join(buildDir, 'manifest.json'), 'utf8')) as { test?: unknown }).test === true;
  } catch {
    return false;
  }
}

export function parseRestoreArgs(argv: string[], testBuild: boolean = isTestBuild()): Parsed {
  let values: Record<string, string | boolean | undefined>;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        'pre-migrate': { type: 'string' },
        force: { type: 'boolean' },
        'damaged-confirmed': { type: 'boolean' },
        'no-start': { type: 'boolean' },
        abort: { type: 'boolean' },
        'from-installer': { type: 'boolean' },
        lock: { type: 'string' },
        'ask-dir': { type: 'string' },
        'key-file': { type: 'string' },
      },
    }));
  } catch {
    throw new RestoreExit(2, 'usage', USAGE);
  }
  if (values['key-file'] !== undefined && !testBuild) throw new RestoreExit(2, 'usage', KEY_FILE_REFUSED);
  const common = { lock: values.lock as string | undefined, askDir: values['ask-dir'] as string | undefined, keyFile: values['key-file'] as string | undefined };
  if (values.abort === true) {
    if (positionals.length > 0 || values['pre-migrate'] !== undefined) throw new RestoreExit(2, 'usage', USAGE);
    return { args: { kind: 'abort', fromInstaller: values['from-installer'] === true }, ...common };
  }
  if (values['from-installer'] === true) throw new RestoreExit(2, 'usage', USAGE);
  if (values['pre-migrate'] !== undefined) {
    if (positionals.length > 0) throw new RestoreExit(2, 'usage', USAGE);
    return {
      args: {
        kind: 'pre_migrate',
        file: values['pre-migrate'] as string,
        force: values.force === true,
        damagedConfirmed: values['damaged-confirmed'] === true,
        noStart: values['no-start'] === true,
      },
      ...common,
    };
  }
  if (positionals.length !== 2 || values.force === true || values['damaged-confirmed'] === true || values['no-start'] === true) {
    throw new RestoreExit(2, 'usage', USAGE);
  }
  return { args: { kind: 'pair', db: positionals[0]!, config: positionals[1]! }, ...common };
}

/** `pos-hub restore …`; returns the exit code (the result line is written to `out`) */
export async function runRestoreCommand(argv: string[], env: CommandEnv): Promise<number> {
  const log: Log = (entry) => env.out.write(`${JSON.stringify(entry)}\n`);
  let parsed: Parsed;
  try {
    parsed = parseRestoreArgs(argv);
  } catch (error) {
    return report(env, error as RestoreExit);
  }
  if (!env.worker) {
    if (!(await env.host.isHubOperator('restore', { dataDir: env.home }))) {
      return report(env, new RestoreExit(1, 'not_operator', 'refusing to run: not the hub operator'));
    }
    // A24-L: on Linux the operator is root (A1), which only drives the service manager
    if (env.asRoot ?? env.host.os === 'linux') return runAsRootParent(argv, env);
  }
  const runDir = join(env.home, 'run');
  mkdirSync(runDir, { recursive: true });
  // A6i: the operator lock before any question, or the holder's token
  const held = await takeLock(env, runDir, parsed.lock, argv, log);
  if ('refused' in held) return report(env, held.refused);
  let parentGone = false;
  if (parsed.lock !== undefined && typeof process.send === 'function') process.once('disconnect', () => (parentGone = true));
  const ask = parsed.askDir === undefined ? consoleAsk({ input: env.input, output: env.out }) : folderAsk({ dir: parsed.askDir, monoNow: env.monoNow, wallNow: env.wallNow, isLockHolder: held.holder, host: env.host });
  try {
    const deps: RestoreDeps = {
      home: env.home,
      configPath: env.configPath,
      host: env.host,
      ask,
      say: (text) => env.out.write(`${text}\n`),
      log,
      wallNow: env.wallNow,
      monoNow: env.monoNow,
      sleep: env.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
      migrationsCount: migrationsCount(),
      newId: (() => {
        const ids = ulidGen({ branchNow: env.wallNow });
        return () => ids.next().toLowerCase();
      })(),
      checkpoint: (point) => {
        env.cut?.(point);
        // A6i (HA18-5): a child given the token stops before its next change when its parent is gone
        if (parentGone) throw new RestoreExit(1, 'parent_gone', 'the installer is gone: stopped before the next change');
      },
      pidIsHub: env.pidIsHub ?? ((pid) => hubPid(env, pid)),
      pidAlive,
      issueLink: env.issueLink ?? (() => linkFromHub(env)),
      freeBytes: env.freeBytes ?? ((dir) => {
        const s = statfsSync(dir);
        return s.bavail * s.bsize;
      }),
      readKey: () => readKey(ask, parsed.keyFile),
      fromInstallerToken: parsed.lock !== undefined,
      removeDir: env.removeDir,
    };
    const result = await runRestore(deps, parsed.args);
    ask.result(resultFile(result));
    return report(env, result);
  } catch (error) {
    if (error instanceof RestoreExit) {
      ask.result(resultFile(error));
      return report(env, error);
    }
    throw error;
  } finally {
    ask.close();
    held.release();
  }
}

/** I-3 `result.json` { ok, outcome, text } (the folder adds `at`): outcome = the result's msg, text = its reason */
function resultFile(r: RestoreResult | RestoreExit): { ok: boolean; outcome: string; text: string } {
  const outcome = r.msg ?? 'restored';
  return { ok: r.code === 0, outcome, text: r.reason ?? outcome };
}

export function report(env: CommandEnv, r: RestoreResult | RestoreExit): number {
  const line: Record<string, unknown> = { level: r.code === 0 ? 30 : 50, time: env.wallNow(), msg: r.msg ?? 'restored' };
  if (r.reason !== undefined) line.reason = r.reason;
  if (r.details !== undefined) line.details = r.details;
  env.out.write(`${JSON.stringify(line)}\n`);
  return r.code;
}

export type Held = { holder: boolean; release(): void } | { refused: RestoreExit };

/** A6i; `label` names the holder in operator.json (default: this restore command) */
export async function takeLock(env: CommandEnv, runDir: string, token: string | undefined, argv: string[], log: Log, label: { kind: string; command: string } = { kind: 'restore', command: `restore ${argv.join(' ')}` }): Promise<Held> {
  const lockPath = join(runDir, 'operator.lock');
  const opPath = join(runDir, 'operator.json');
  const busy = (): RestoreExit => {
    const op = readRunFile(opPath, OperatorJsonSchema, { log, now: env.wallNow });
    return new RestoreExit(2, 'OPERATOR_BUSY', op === null ? 'another window is running a hub command: close that window, then run again' : `"${op.command}" (started ${new Date(op.started_at).toISOString()}) is running: close that window, then run again`, op === null ? undefined : { command: op.command, started_at: op.started_at });
  };
  if (token !== undefined) {
    // A6i (HA9-1): accepted when the token equals operator.json's and the lock is held (a try-lock fails)
    const op = readRunFile(opPath, OperatorJsonSchema, { log, now: env.wallNow });
    const probe = await env.host.lock(lockPath, { readOnly: true });
    if (probe !== null) {
      probe.release();
      return { refused: busy() };
    }
    if (op === null || op.token !== token) return { refused: busy() };
    return { holder: false, release: () => undefined };
  }
  const lock = await env.host.lock(lockPath);
  if (lock === null) return { refused: busy() };
  removeFile(opPath, env.host); // HA18-5: a leftover operator.json goes first
  writeJson(opPath, { token: randomBytes(16).toString('hex'), pid: process.pid, kind: label.kind, command: label.command, started_at: env.wallNow() }, env.host);
  return {
    holder: true,
    release: () => {
      removeFile(opPath, env.host);
      lock.release();
    },
  };
}

export async function readKey(ask: Ask, keyFile: string | undefined): Promise<Buffer | null> {
  const text = keyFile !== undefined ? readFileSync(keyFile, 'utf8') : await ask.ask({ key: 'key', type: 'secret', text: 'The backup key from the key card' });
  const parsed = parseKeyCode(text);
  return parsed.ok ? parsed.key : null;
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** this build's migrations_count (S3, S7a; BR-25 `use-folder`) */
export function migrationsCount(): number {
  return readdirSync(appPath('db/migrations')).filter((n) => n.endsWith('.sql')).length;
}

/**
 * A6a step 2's rule for S2 (10 v0.22 BR-25, R1-16, both OSes): alive and its executable is `app/<v>/pos-hub.exe`
 * (Windows, via the launcher's `Get-Process` path) or `app/<v>/bin/node` (Linux), or lies in the launcher's folder.
 * A PID reused by another program, or one whose path cannot be read, is not the hub.
 */
export function hubPid(env: Pick<CommandEnv, 'home' | 'host'>, pid: number, exePath: (pid: number) => string | null = defaultExePath(env.host.os)): boolean {
  if (!pidAlive(pid)) return false;
  const os = env.host.os;
  const exe = exePath(pid);
  if (exe === null) return false;
  const app = (os === 'win32' ? win32 : posix).join(env.home, 'app');
  return isHubExe(os, app, exe) || isLauncherExe(os, defaultLauncherDir(os), exe);
}

/** S8: the running hub's own command prints the link (M72) */
function linkFromHub(env: CommandEnv): Promise<string> {
  const execArgv = BUNDLED ? [] : ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href];
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [...execArgv, appPath('hub.mjs'), 'issue-admin-bootstrap', '--reason', 'restore'],
      { env: { ...process.env, POS_HUB_CONFIG: env.configPath, POS_HUB_HOME: env.home }, encoding: 'utf8', timeout: 120_000 },
      (error, stdout, stderr) => (error === null ? resolve(stdout.trimEnd()) : reject(new Error(stderr.trim() || error.message))),
    );
  });
}

// ---------------------------------------------------------------- A24-L

/** Linux root: spawn `restore-worker` as the owner of POS_HUB_HOME; answer its service requests; relay its exit */
export async function runAsRootParent(argv: string[], env: CommandEnv, worker = 'restore-worker'): Promise<number> {
  const owner = statSync(env.home);
  const entry = env.workerEntry ?? defaultWorkerEntry(worker);
  const child: ChildProcess = spawn(entry.execPath, [...entry.args, ...argv], {
    uid: owner.uid,
    gid: owner.gid,
    env: { ...process.env, ...entry.env, POS_HUB_HOME: env.home, POS_HUB_CONFIG: env.configPath },
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
  });
  return serveWorker(child, env.host);
}

function defaultWorkerEntry(worker: string): { execPath: string; args: string[]; env?: NodeJS.ProcessEnv } {
  const execArgv = BUNDLED ? [] : ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href];
  return { execPath: process.execPath, args: [...execArgv, appPath('hub.mjs'), worker] };
}

interface ServiceRequest {
  type: 'service';
  id: number;
  action: 'start' | 'stop' | 'state';
}

/** the root side of A24-L: only the service manager */
export function serveWorker(child: ChildProcess, host: Pick<Host, 'service'>): Promise<number> {
  child.on('message', (m: unknown) => {
    const req = m as ServiceRequest;
    if (req?.type !== 'service') return;
    const run = req.action === 'start' ? host.service.start() : req.action === 'stop' ? host.service.stop() : host.service.state();
    run.then(
      (value) => child.send({ type: 'service', id: req.id, ok: true, value: value ?? null }),
      (error: unknown) => child.send({ type: 'service', id: req.id, ok: false, error: (error as Error).message }),
    );
  });
  return new Promise((resolve) => child.once('exit', (code, signal) => resolve(signal !== null ? 1 : (code ?? 1))));
}

/** the worker side of A24-L: the service through the root parent (IPC) */
export function ipcService(): Host['service'] {
  let next = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  process.on('message', (m: unknown) => {
    const r = m as { type?: string; id: number; ok: boolean; value?: unknown; error?: string };
    if (r?.type !== 'service') return;
    const p = pending.get(r.id);
    pending.delete(r.id);
    if (p === undefined) return;
    if (r.ok) p.resolve(r.value);
    else p.reject(new Error(r.error));
  });
  const call = (action: ServiceRequest['action']): Promise<unknown> =>
    new Promise((resolve, reject) => {
      if (typeof process.send !== 'function') {
        reject(new Error('restore-worker runs only as the child of pos-hub restore'));
        return;
      }
      next += 1;
      pending.set(next, { resolve, reject });
      process.send({ type: 'service', id: next, action });
    });
  return {
    start: async () => void (await call('start')),
    stop: async () => void (await call('stop')),
    state: async () => (await call('state')) as ServiceState,
  };
}

/** `hub.mjs restore-worker …` (A24-L): runs the restore as the owner of POS_HUB_HOME */
export async function runRestoreWorker(argv: string[], env: CommandEnv): Promise<number> {
  if (typeof process.send !== 'function') {
    env.out.write(`${JSON.stringify({ level: 50, time: env.wallNow(), msg: 'restore_worker_alone', reason: 'run pos-hub restore' })}\n`);
    return 1;
  }
  const host: Host = Object.create(env.host, { service: { value: ipcService() } });
  const code = await runRestoreCommand(argv, { ...env, host, worker: true });
  process.disconnect?.();
  return code;
}
