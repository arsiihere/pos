/// <reference types="node" />
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { HostCheck } from '../host/types.js';
import { runningBuildDir } from '../lib/app-path.js';
import type { HubDeps } from '../server.js';
import { createClockWatch, type ClockSample, type ClockWatch } from './clock-check.js';
import { createHostChecks, registerHostCheckSource, type HostChecks } from './host-checks.js';
import { quietOk } from './quiet.js';

// 10 A30, A31: the hub's host checks and clock watch, started by boot (setup phase: the checks only; provisioned:
// the clock watch too). The config poll's clock samples reach the bound watch through `noteClockSample`.

let watch: ClockWatch | null = null;

/** sync/config-client.ts's `onSample` (server.ts): each poll's clock evidence → the running hub's watch */
export function noteClockSample(sample: ClockSample): void {
  watch?.observe(sample);
}

export interface HostLifecycle {
  checks: HostChecks;
  /** /health: the last run's rows */
  hostChecks(): HostCheck[];
  stop(): void;
}

export interface HostLifecycleOptions {
  deps: HubDeps;
  log: { error(obj: object, msg: string): void; warn(obj: object, msg: string): void };
  /** provisioned: the clock watch reads the events and may restart the hub (A31) */
  branchId: string | null;
  /** A4 exit 3; default `process.exit(3)` (lane F's stop-then-exit replaces it) */
  requestRestart?: () => void;
  /** `run/` (default `<POS_HUB_HOME or host home>/run`) */
  runDir?: string;
  /** BR-29: the running build's folder, whose `COMMITTED.at` feeds `pending_reboot` (default: hub.mjs's folder; dev: none) */
  buildDir?: string | null;
}

/** BR-29 (A6b): `COMMITTED.at` of the build in `dir`, read at each run (null when absent or unreadable) */
function committedAt(dir: string | null): number | null {
  if (dir === null) return null;
  try {
    const v: unknown = JSON.parse(readFileSync(join(dir, 'COMMITTED'), 'utf8'));
    const at = (v as { at?: unknown } | null)?.at;
    return typeof at === 'number' && Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

export function startHostLifecycle(o: HostLifecycleOptions): HostLifecycle {
  const { deps } = o;
  const runDir = o.runDir ?? join(process.env.POS_HUB_HOME ?? deps.host.paths.home, 'run');
  const unregister: Array<() => void> = [];
  if (o.branchId !== null) {
    const lastEvent = deps.db.prepare('SELECT recorded_at FROM events WHERE branch_id = ? ORDER BY seq DESC LIMIT 1');
    const branchId = o.branchId;
    watch = createClockWatch({
      osNow: Date.now,
      hubNow: () => deps.clock.branchNow(),
      lastRecordedAt: () => (lastEvent.get(branchId) as { recorded_at: number } | undefined)?.recorded_at ?? null,
      quietOk,
      requestRestart:
        o.requestRestart ??
        (() => {
          process.exit(3);
        }),
      readRunFile: (name) => {
        try {
          return readFileSync(join(runDir, name), 'utf8');
        } catch {
          return null;
        }
      },
      writeRunFile: (name, body) => writeRunFile(deps, runDir, name, body),
      log: o.log,
    });
    const own = watch;
    unregister.push(registerHostCheckSource(() => [own.check()]));
  }
  const buildDir = o.buildDir === undefined ? runningBuildDir() : o.buildDir;
  const checks = createHostChecks({ host: deps.host, config: deps.config, db: deps.db, clock: deps.clock, log: o.log, installedAt: () => committedAt(buildDir) });
  const stopTimer = checks.start();
  return {
    checks,
    hostChecks: () => checks.last(),
    stop() {
      stopTimer();
      for (const off of unregister) off();
      watch = null;
    },
  };
}

/** A9a-style: temp + fsync + rename + the folder made durable; a failure throws to the caller, which logs it */
function writeRunFile(deps: Pick<HubDeps, 'host'>, dir: string, name: string, body: string): void {
  const path = join(dir, name);
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, 'w', 0o600);
  try {
    writeSync(fd, body);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  deps.host.fsyncDir(dir);
}
