/// <reference types="node" />
import { existsSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';

// 10 §3.3 run files and §3.2 A6j (HA16-3): a file in `run/` that cannot be parsed (0 bytes, bad JSON, wrong shape) is
// renamed `<name>.bad-<time>`, logged `error { msg: 'run_file_bad', name }`, and read as absent — the journal
// `restore-in-progress` too, always (HA17-5). A rename refused by EPERM / EACCES / EBUSY (antivirus) is retried as A9a
// (100 ms steps, 10 s); past that the file still reads as absent (never a reason to spawn nothing for longer).
// Writes are A9a's (temp + fsync + rename + fsyncDir, retried). Node builtins only (A6a).

export type LogEntry = Record<string, unknown>;
export type Log = (entry: LogEntry) => void;

export interface RunCtx {
  runDir: string;
  host: Pick<Host, 'fsyncDir' | 'secureFile'>;
  /** wall clock (the `.bad-<time>` name, log times) */
  now: () => number;
  log: Log;
  /** synchronous sleep for the rename retry; default Atomics.wait */
  sleep?: (ms: number) => void;
  /** default renameSync (tests: a refusing rename) */
  rename?: (from: string, to: string) => void;
}

/** A24-J journal (owned by the restore; the launcher reads only `mode` and `phase`) */
export interface Journal {
  mode: 'pair' | 'pre_migrate';
  phase: 'staging' | 'switched' | 'finishing' | 'aborting' | 'done';
  [key: string]: unknown;
}

/** I-3 `upgrade.json`: `{ from, to, phase: 'installing', started_at }`; step g writes `{ phase: 'going_back', old, file, force, damaged }` */
export interface UpgradeState {
  phase: 'installing' | 'going_back' | 'served';
  from?: string;
  to?: string;
  old?: string;
  [key: string]: unknown;
}

export interface RunFiles {
  'restore-in-progress': Journal;
  'upgrade.json': UpgradeState;
  'operator.json': { token: string; pid: number; kind: string; command: string; started_at: number };
  'child.json': { launcher_pid: number; pid: number; version: string; started_at: number };
  'boot.json': { pid: number; version: string; step: number; migration: string | null; at: number };
  'clock-ok': { at: number };
  'clock-restart': { at: number };
  'last-stop': { at: number };
  ready: { version: string; pid: number };
  'db-ahead.json': { user_version: number };
  'launcher.json': { version: string; pid: number };
}

export type RunFileName = keyof RunFiles;

export const RUN_FILE_NAMES = [
  'restore-in-progress',
  'upgrade.json',
  'operator.json',
  'child.json',
  'boot.json',
  'clock-ok',
  'clock-restart',
  'last-stop',
  'ready',
  'db-ahead.json',
  'launcher.json',
] as const satisfies readonly RunFileName[];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): boolean => typeof v === 'string' && v.length > 0;
const int = (v: unknown): boolean => typeof v === 'number' && Number.isSafeInteger(v);
const time = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
const optStr = (v: unknown): boolean => v === undefined || str(v);

const SHAPES: { [N in RunFileName]: (v: Obj) => boolean } = {
  'restore-in-progress': (v) =>
    ['pair', 'pre_migrate'].includes(v.mode as string) && ['staging', 'switched', 'finishing', 'aborting', 'done'].includes(v.phase as string),
  'upgrade.json': (v) => ['installing', 'going_back', 'served'].includes(v.phase as string) && optStr(v.from) && optStr(v.to) && optStr(v.old),
  'operator.json': (v) => str(v.token) && int(v.pid) && str(v.kind) && str(v.command) && time(v.started_at),
  'child.json': (v) => int(v.launcher_pid) && int(v.pid) && str(v.version) && time(v.started_at),
  'boot.json': (v) => int(v.pid) && str(v.version) && int(v.step) && (v.migration === null || str(v.migration)) && time(v.at),
  'clock-ok': (v) => time(v.at),
  'clock-restart': (v) => time(v.at),
  'last-stop': (v) => time(v.at),
  ready: (v) => str(v.version) && int(v.pid),
  'db-ahead.json': (v) => int(v.user_version),
  'launcher.json': (v) => str(v.version) && int(v.pid),
};

const RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RETRY_STEP_MS = 100;
const RETRY_LIMIT_MS = 10_000;

const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** `20261219T101530123Z`: an ISO time without the characters a Windows file name cannot hold */
export function fileTime(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:.]/g, '');
}

/** A6j: the parsed file, or null when absent or unreadable (then renamed `.bad-<time>` and logged) */
export function readRunFile<N extends RunFileName>(ctx: RunCtx, name: N): RunFiles[N] | null {
  const path = join(ctx.runDir, name);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return null;
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = undefined;
  }
  if (isObj(value) && SHAPES[name](value)) return value as RunFiles[N];
  setAsideBad(ctx, name);
  return null;
}

function setAsideBad(ctx: RunCtx, name: string): void {
  const path = join(ctx.runDir, name);
  const base = `${path}.bad-${fileTime(ctx.now())}`;
  let target = base;
  for (let n = 1; existsSync(target); n += 1) target = `${base}-${n}`;
  const rename = ctx.rename ?? renameSync;
  const sleep = ctx.sleep ?? sleepSync;
  ctx.log({ level: 50, time: ctx.now(), msg: 'run_file_bad', name });
  for (let waited = 0; ; waited += RETRY_STEP_MS) {
    try {
      rename(path, target);
      return;
    } catch (error) {
      const code = String((error as { code?: unknown }).code);
      if (code === 'ENOENT') return;
      if (!RETRY_CODES.has(code) || waited >= RETRY_LIMIT_MS) {
        ctx.log({ level: 50, time: ctx.now(), msg: 'run_file_rename_failed', name, err: (error as Error).message });
        return;
      }
      sleep(RETRY_STEP_MS);
    }
  }
}

/** A9a's write of a run file */
export function writeRunFile<N extends RunFileName>(ctx: RunCtx, name: N, body: RunFiles[N]): void {
  writeFileAtomic(join(ctx.runDir, name), JSON.stringify(body), undefined, ctx.host, ctx.sleep);
}

export function removeRunFile(ctx: RunCtx, name: RunFileName): void {
  try {
    unlinkSync(join(ctx.runDir, name));
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'ENOENT') throw error;
  }
}
