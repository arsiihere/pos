// 10 §3.8 A31: the clock check (`clock_skew`) and the one at-quiet clock restart. The hub's clock never reads the OS
// clock after boot (lib/clock.ts:18–24, D48); only a restart corrects it, and a restart starts at
// max(OS now, lastRecordedAt + 1). The `tonight` plan is cut (run 10): events stamped ahead get support text only.
//   OS trusted = within the last 10 min a config poll's `Date` agreed with the OS clock within 60 s (`run/clock-ok`).
//   Each poll: the OS vs `Date` (and a TLS date error); every 10 min (with the host checks): the hub vs the OS.

import type { HostCheck } from '../host/types.js';

const MIN = 60_000;
const H = 60 * MIN;
/** A31: "within 60 s" */
export const CLOCK_TOLERANCE_MS = 60_000;
/** A31: a `Date` agreement trusts the OS clock for 10 min */
export const TRUST_WINDOW_MS = 10 * MIN;
/** A31: at most one clock restart per 6 h (`run/clock-restart`) */
export const RESTART_SPACING_MS = 6 * H;
/** A31: stamped ahead by more than this → the owner decision text */
const SUPPORT_LIMIT_MS = 24 * H;

export interface ClockFacts {
  os_now: number;
  hub_now: number;
  /** the newest event's `recorded_at`; null with no event */
  last_recorded_at: number | null;
  /** the last `Date` agreement (`run/clock-ok`); null when none */
  clock_ok_at: number | null;
  /** the last poll's `Date` disagreed with the OS by this much (ms); null when it agreed or none came */
  os_wrong_by: number | null;
  /** the last poll failed with `CERT_NOT_YET_VALID` / `CERT_HAS_EXPIRED` */
  tls_date_error: boolean;
}

const span = (ms: number): string => (ms >= H ? `${Math.round(ms / H)} h` : `${Math.max(1, Math.round(ms / MIN))} min`);

/** A31's rules, in order; `restart` = exit 3 is due at the next `quiet.ok` (the 6 h spacing is the watch's) */
export function clockRule(f: ClockFacts): { check: HostCheck; restart: boolean } {
  const row = (level: HostCheck['level'], detail: string, restart = false) => ({ check: { id: 'clock_skew', level, detail }, restart });
  if (f.tls_date_error) return row('red', "the PC's time is probably wrong");
  if (f.os_wrong_by !== null) return row('red', "the PC's time is wrong");
  const off = f.hub_now - f.os_now;
  const trusted = f.clock_ok_at !== null && f.os_now - f.clock_ok_at <= TRUST_WINDOW_MS;
  if (Math.abs(off) < CLOCK_TOLERANCE_MS) return row('green', trusted ? 'hub, PC and internet time agree' : 'hub and PC time agree (not checked against the internet)');
  // HA7-5: a wrongly set Windows clock offline never pulls a right hub off
  if (!trusted) return row('amber', 'cannot check the time without internet');
  if (f.last_recorded_at !== null && f.last_recorded_at >= f.os_now) {
    // HA9-5: events already stamped ahead: red at once, support text, never a restart; backups run on time
    const after = new Date(f.last_recorded_at + MIN).toISOString();
    if (off <= SUPPORT_LIMIT_MS) {
      return row('red', `The hub's clock is ${span(off)} ahead. To fix it: at closing stop the hub and start it again after ${after} — the restaurant cannot work until then`);
    }
    return row('red', `Owner decision: keep working with times ${span(off)} ahead, close for the time it takes, or restore the backup from before ${after}`);
  }
  return row('red', `restart needed: the hub clock is ${span(Math.abs(off))} ${off < 0 ? 'behind' : 'ahead'}`, true);
}

/** one config poll's clock evidence (sync/config-client.ts) */
export type ClockSample = { kind: 'date'; cloud_at: number; os_at: number } | { kind: 'tls_date_error'; code: string } | { kind: 'offline' };

export interface ClockWatchDeps {
  osNow: () => number;
  hubNow: () => number;
  lastRecordedAt: () => number | null;
  /** A15: the restart waits for quiet */
  quietOk: () => boolean;
  /** A4: exit 3 (the launcher / service restarts the hub); lane F owns the stop-then-exit plumbing */
  requestRestart: () => void;
  /** `run/<name>` text, null when absent */
  readRunFile: (name: 'clock-ok' | 'clock-restart') => string | null;
  /** A9a-style atomic write of `run/<name>`; may throw: logged, never stops the hub */
  writeRunFile: (name: 'clock-ok' | 'clock-restart', body: string) => void;
  log: { error(obj: object, msg: string): void; warn(obj: object, msg: string): void };
}

export interface ClockWatch {
  observe(sample: ClockSample): void;
  /** the `clock_skew` row now; starts the restart when it is due, quiet and outside the 6 h spacing */
  check(): HostCheck;
}

export function createClockWatch(deps: ClockWatchDeps): ClockWatch {
  let clockOkAt = readAt('clock-ok');
  let lastRestartAt = readAt('clock-restart');
  let osWrongBy: number | null = null;
  let tlsDateError = false;

  function readAt(name: 'clock-ok' | 'clock-restart'): number | null {
    try {
      const text = deps.readRunFile(name);
      if (text === null) return null;
      const at = (JSON.parse(text) as { at?: unknown }).at;
      return typeof at === 'number' && Number.isFinite(at) ? at : null;
    } catch {
      return null; // A6j: an unreadable run file reads as absent
    }
  }

  function write(name: 'clock-ok' | 'clock-restart', at: number): void {
    try {
      deps.writeRunFile(name, JSON.stringify({ at }));
    } catch (error) {
      deps.log.error({ msg: 'run_file_write_failed', name, err: (error as Error).message }, 'run_file_write_failed');
    }
  }

  return {
    observe(sample) {
      if (sample.kind === 'offline') return;
      if (sample.kind === 'tls_date_error') {
        tlsDateError = true;
        return;
      }
      tlsDateError = false;
      const by = Math.abs(sample.cloud_at - sample.os_at);
      if (by > CLOCK_TOLERANCE_MS) {
        osWrongBy = by;
        return;
      }
      osWrongBy = null;
      clockOkAt = sample.os_at;
      write('clock-ok', sample.os_at);
    },
    check() {
      const os = deps.osNow();
      const { check, restart } = clockRule({
        os_now: os,
        hub_now: deps.hubNow(),
        last_recorded_at: deps.lastRecordedAt(),
        clock_ok_at: clockOkAt,
        os_wrong_by: osWrongBy,
        tls_date_error: tlsDateError,
      });
      if (restart && (lastRestartAt === null || os - lastRestartAt >= RESTART_SPACING_MS) && deps.quietOk()) {
        lastRestartAt = os;
        write('clock-restart', os);
        deps.log.warn({ msg: 'clock_restart', detail: check.detail }, 'clock_restart');
        deps.requestRestart();
      }
      return check;
    },
  };
}
