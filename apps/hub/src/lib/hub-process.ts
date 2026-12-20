/// <reference types="node" />
import { DbAheadError } from '../db/migrate.js';
import type { Host } from '../host/types.js';
import { BootStopped, type StoppedHandle } from './boot.js';

// 10 §3.2 A4, A5, A5a (03a v1.2.25 row A-1, changes 03a §3.12 / AD-33): the hub process around boot().
// - The stop handler (host.onStop: SIGTERM; SIGINT / SIGBREAK on Windows; IPC `stop`; IPC `disconnect`) is installed
//   before boot(). During boot, boot() checks the flag before each step and migration file (BootStopped → exit 0, or
//   the normal snapshot path once step 3 finished). After boot the first request runs onSigterm (synchronous snapshot
//   first); the host ignores later ones.
// - A5a: a stop arms the hub's own hard exit, exit(1) 25 s later if still running.
// - A4 exit codes: 0 only after a stop completed (onSigterm); 1 boot or stop() failed; 4 DB ahead (boot wrote
//   run/db-ahead.json); 3 for a requested restart (A31 clock, through boot's requestRestart) and provisioning's
//   own exit(3) (setup/provision.ts).

export const HARD_EXIT_MS = 25_000;

export interface RunHubOptions<H extends StoppedHandle> {
  host: Pick<Host, 'onStop'>;
  /** `requestRestart` (10 A4 exit 3, A31 clock restart): the same stop as A5, then exit 3 instead of 0 */
  boot(stopRequested: () => boolean, requestRestart: () => void): Promise<H>;
  onSigterm(handle: StoppedHandle, exit: (code: number) => void): Promise<void>;
  exit(code: number): void;
  /** default setTimeout */
  schedule?: (fn: () => void, ms: number) => void;
  /** logs a failed boot before exit 1 / 4 */
  bootFailed(error: unknown): void;
}

export async function runHub<H extends StoppedHandle>(o: RunHubOptions<H>): Promise<void> {
  const schedule = o.schedule ?? ((fn: () => void, ms: number): void => void setTimeout(fn, ms));
  let stopping = false;
  let doneCode = 0;
  let booted: H | undefined;
  // a stop that completes exits with doneCode (0, or 3 for a requested restart); a failed stop keeps its own code
  const exitDone = (code: number): void => o.exit(code === 0 ? doneCode : code);
  const stop = (code: number): void => {
    if (stopping) return;
    stopping = true;
    doneCode = code;
    schedule(() => o.exit(1), HARD_EXIT_MS);
    if (booted !== undefined) void o.onSigterm(booted, exitDone);
  };
  o.host.onStop(() => stop(0));
  try {
    booted = await o.boot(() => stopping, () => stop(3));
  } catch (error) {
    if (error instanceof BootStopped) {
      if (error.handle !== undefined) await o.onSigterm(error.handle, exitDone);
      else o.exit(doneCode);
      return;
    }
    o.bootFailed(error);
    o.exit(error instanceof DbAheadError ? 4 : 1);
    return;
  }
  // a request that arrived after boot's last check
  if (stopping) await o.onSigterm(booted, exitDone);
}
