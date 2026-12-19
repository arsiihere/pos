/// <reference types="node" />
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';

// 10 §3.3: the hub's own files in `run/` (the folder comes from POS_HUB_HOME / host.paths.home, main.ts).
// - A15e `boot.json { pid, version, step, migration, at }` at each boot step and before each migration file; `step` is
//   the step's number (1a → 1), so "booting" = pid alive and step < 8.
// - A6a step 5 `ready { version, pid }` at boot step 8 and when the setup phase listens; a failed write is tried again
//   every second (HA16-9, HA16-20) until it lands or the hub stops.
// - A4 `db-ahead.json { user_version }` before exit 4.
// Every write is A9a's (temp + fsync + rename + fsyncDir, EPERM / EACCES / EBUSY retried); a failed one is logged and
// never stops the hub.

export const READY_RETRY_MS = 1_000;

export interface RunFiles {
  boot(step: string, migration: string | null): void;
  ready(): void;
  dbAhead(userVersion: number): void;
  /** stops a pending `ready` retry */
  cancel(): void;
}

export interface RunFilesOptions {
  dir: string;
  host: Pick<Host, 'fsyncDir' | 'secureFile'>;
  version: string;
  pid: number;
  wallNow: () => number;
  log: (entry: Record<string, unknown>) => void;
  /** default: make the folder, then A9a's write */
  write?: (path: string, text: string) => void;
  /** default: setTimeout; returns a cancel */
  schedule?: (fn: () => void, ms: number) => () => void;
}

/** boot() without run files (tests that boot in process) */
export const NO_RUN_FILES: RunFiles = {
  boot: () => undefined,
  ready: () => undefined,
  dbAhead: () => undefined,
  cancel: () => undefined,
};

export function createRunFiles(o: RunFilesOptions): RunFiles {
  const write =
    o.write ??
    ((path: string, text: string): void => {
      mkdirSync(o.dir, { recursive: true });
      writeFileAtomic(path, text, undefined, o.host);
    });
  const schedule =
    o.schedule ??
    ((fn: () => void, ms: number): (() => void) => {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    });
  let cancelReady: (() => void) | null = null;

  const put = (name: string, body: unknown): boolean => {
    try {
      write(join(o.dir, name), JSON.stringify(body));
      return true;
    } catch (error) {
      o.log({ level: 50, time: o.wallNow(), msg: 'run_file_write_failed', name, err: (error as Error).message });
      return false;
    }
  };

  const tryReady = (): void => {
    cancelReady = null;
    if (!put('ready', { version: o.version, pid: o.pid })) cancelReady = schedule(tryReady, READY_RETRY_MS);
  };

  return {
    boot(step, migration) {
      put('boot.json', { pid: o.pid, version: o.version, step: Number.parseInt(step, 10), migration, at: o.wallNow() });
    },
    ready() {
      cancelReady?.();
      tryReady();
    },
    dbAhead(userVersion) {
      put('db-ahead.json', { user_version: userVersion });
    },
    cancel() {
      cancelReady?.();
      cancelReady = null;
    },
  };
}
