/// <reference types="node" />
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Host } from '../host/types.js';
import { readRunFile, removeRunFile, writeRunFile, type Log, type RunCtx } from './runfiles.js';

// 10 §3.2 A6i (HA8-3, HA9-1, HA16-5, HA17-1, HA18-2, HA18-5): the operator lock.
// - `run/operator.lock`: an empty file held as an exclusive OS lock by host.lock() for the whole command (Linux: flock
//   on a kept descriptor; Windows: the PowerShell FileShare.None helper watching this PID, spike S2). The OS frees it
//   when the process ends: no stale rule.
// - `run/operator.json` = { token, pid, kind, command, started_at }: written with A9a right after the lock is taken
//   (a leftover one removed first), removed before the release; never locked, always readable.
// - Not available → OPERATOR_BUSY with the holder's command and start time ("another window" when unknown).
// - Passing it on: a child started with `--lock <token>` accepts it when the token equals operator.json's **and** the
//   lock is held (a read-only try-lock fails); it then neither takes nor releases it, and stops before its next
//   change once its parent is gone (IPC `disconnect`, watchParent).

export interface LockCtx {
  runDir: string;
  host: Pick<Host, 'lock' | 'fsyncDir' | 'secureFile'>;
  now: () => number;
  log: Log;
  pid: number;
  newToken: () => string;
  sleep?: (ms: number) => void;
}

export type LockResult =
  | { ok: true; token: string; passed: boolean; release(): void }
  | { ok: false; code: 'OPERATOR_BUSY'; message: string; holder: { command: string; started_at: number } | null };

export const LOCK_FILE = 'operator.lock';

export async function takeOperatorLock(ctx: LockCtx, o: { kind: string; command: string; token?: string }): Promise<LockResult> {
  mkdirSync(ctx.runDir, { recursive: true });
  const run: RunCtx = { runDir: ctx.runDir, host: ctx.host, now: ctx.now, log: ctx.log, sleep: ctx.sleep };
  const lockPath = join(ctx.runDir, LOCK_FILE);
  if (o.token !== undefined) {
    const info = readRunFile(run, 'operator.json');
    let held = false;
    try {
      const probe = await ctx.host.lock(lockPath, { readOnly: true });
      if (probe === null) held = true;
      else probe.release();
    } catch {
      held = false; // no lock file: nobody holds it
    }
    if (info !== null && info.token === o.token && held) {
      return { ok: true, token: o.token, passed: true, release: () => undefined };
    }
    return {
      ok: false,
      code: 'OPERATOR_BUSY',
      holder: info === null ? null : { command: info.command, started_at: info.started_at },
      message: 'the lock token does not belong to the window that holds the operator lock: close the other window, then run again',
    };
  }
  const held = await ctx.host.lock(lockPath);
  if (held === null) {
    const info = readRunFile(run, 'operator.json');
    const who = info === null ? 'another window' : `"${info.command}" (started ${new Date(info.started_at).toISOString()})`;
    return {
      ok: false,
      code: 'OPERATOR_BUSY',
      holder: info === null ? null : { command: info.command, started_at: info.started_at },
      message: `${who} is running: close that window, then run again`,
    };
  }
  try {
    removeRunFile(run, 'operator.json');
    const token = ctx.newToken();
    writeRunFile(run, 'operator.json', { token, pid: ctx.pid, kind: o.kind, command: o.command, started_at: ctx.now() });
    let released = false;
    return {
      ok: true,
      token,
      passed: false,
      release() {
        if (released) return;
        released = true;
        try {
          removeRunFile(run, 'operator.json');
        } finally {
          held.release();
        }
      },
    };
  } catch (error) {
    held.release();
    throw error;
  }
}

export class ParentGone extends Error {
  constructor() {
    super('the command that started this one is gone: stopped before the next change');
    this.name = 'ParentGone';
  }
}

export interface ParentWatch {
  /** throws ParentGone once the parent's IPC channel closed; call before each change */
  check(): void;
}

/** A6i (HA18-5), as A5: an IPC `disconnect` means the parent is gone. A process without an IPC channel has nothing to watch. */
export function watchParent(proc: { on(event: 'disconnect', listener: () => void): unknown; connected?: boolean }): ParentWatch {
  let gone = false;
  if (proc.connected === true) proc.on('disconnect', () => (gone = true));
  return {
    check() {
      if (gone) throw new ParentGone();
    },
  };
}
