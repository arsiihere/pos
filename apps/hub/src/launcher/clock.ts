/// <reference types="node" />
import { readRunFile, removeRunFile, writeRunFile, type Log, type RunCtx } from './runfiles.js';

// 10 §3.2 A6c (HA8-6, HA16-10): the clock sanity wait before the first spawn.
// 1. Wall time earlier than max(run/last-stop, manifest.built_at) → warn clock_behind; poll every 5 s up to 120 s.
// 2. The cloud answers within 5 s: its Date header more than 60 s from the OS clock, or a TLS error
//    CERT_NOT_YET_VALID / CERT_HAS_EXPIRED (a clock months off) → warn os_clock_wrong; wait the same way (the cloud asked
//    again every 5 s, up to 120 s) until it agrees. Then spawn either way: the hub shows A31's red text.
// A stop request during either wait ends it (A6a step 4: no child → exit 0 at once). The 120 s budget is counted on the
// monotonic clock (the wall clock is the suspect).
// `run/last-stop` is written when the child exits 0, only when `run/clock-ok` is younger than 24 h; else deleted.

export type ClockSample = { kind: 'date'; cloud_at: number; os_at: number } | { kind: 'tls_date_error'; code: string } | { kind: 'offline' };

export interface ClockWaitDeps {
  wallNow: () => number;
  monoNow: () => number;
  /** a stop request arrived */
  stopped: () => boolean;
  /** resolves after `ms`, or earlier on a stop request */
  sleep: (ms: number) => Promise<void>;
  cloudDate: () => Promise<ClockSample>;
  log: Log;
}

export const POLL_MS = 5_000;
export const WAIT_LIMIT_MS = 120_000;
export const CLOUD_TIMEOUT_MS = 5_000;
export const TOLERANCE_MS = 60_000;
const CLOCK_OK_FRESH_MS = 24 * 3_600_000;
const TLS_DATE_ERRORS = new Set(['CERT_NOT_YET_VALID', 'CERT_HAS_EXPIRED']);

/** true while the sample says the OS clock is wrong */
function wrong(sample: ClockSample): boolean {
  if (sample.kind === 'tls_date_error') return true;
  return sample.kind === 'date' && Math.abs(sample.cloud_at - sample.os_at) > TOLERANCE_MS;
}

export async function clockSanityWait(d: ClockWaitDeps, o: { lastStopAt: number | null; builtAt: number | null }): Promise<'ok' | 'stopped'> {
  if (d.stopped()) return 'stopped';
  const floor = Math.max(o.lastStopAt ?? -Infinity, o.builtAt ?? -Infinity);
  if (d.wallNow() < floor) {
    d.log({ level: 40, time: d.wallNow(), msg: 'clock_behind', behind_ms: floor - d.wallNow() });
    const start = d.monoNow();
    while (d.wallNow() < floor && d.monoNow() - start < WAIT_LIMIT_MS) {
      await d.sleep(POLL_MS);
      if (d.stopped()) return 'stopped';
    }
  }
  let sample = await d.cloudDate();
  if (d.stopped()) return 'stopped';
  if (wrong(sample)) {
    d.log({
      level: 40,
      time: d.wallNow(),
      msg: 'os_clock_wrong',
      ...(sample.kind === 'date' ? { by_ms: sample.cloud_at - sample.os_at } : { code: (sample as { code: string }).code }),
    });
    const start = d.monoNow();
    while (d.monoNow() - start < WAIT_LIMIT_MS) {
      await d.sleep(POLL_MS);
      if (d.stopped()) return 'stopped';
      if (d.monoNow() - start >= WAIT_LIMIT_MS) break;
      sample = await d.cloudDate();
      if (d.stopped()) return 'stopped';
      if (sample.kind === 'date' && !wrong(sample)) break;
    }
  }
  return 'ok';
}

/** A6c's cloud question: GET <cloud>/health within 5 s; the Date header, a TLS date error, or offline */
export async function fetchCloudDate(baseUrl: string, osNow: () => number, fetchImpl: typeof fetch = fetch): Promise<ClockSample> {
  const root = baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
  let response: Response;
  try {
    response = await fetchImpl(`${root}/health`, { method: 'GET', signal: AbortSignal.timeout(CLOUD_TIMEOUT_MS) });
  } catch (error) {
    const code = (error as { cause?: { code?: unknown } }).cause?.code;
    return typeof code === 'string' && TLS_DATE_ERRORS.has(code) ? { kind: 'tls_date_error', code } : { kind: 'offline' };
  }
  void response.body?.cancel();
  const cloudAt = Date.parse(response.headers.get('date') ?? '');
  return Number.isFinite(cloudAt) ? { kind: 'date', cloud_at: cloudAt, os_at: osNow() } : { kind: 'offline' };
}

/** A6c: after a child's exit 0 — `last-stop` = now when `clock-ok` is younger than 24 h; else no `last-stop` */
export function recordLastStop(run: RunCtx): void {
  const now = run.now();
  const ok = readRunFile(run, 'clock-ok');
  try {
    if (ok !== null && now - ok.at >= 0 && now - ok.at < CLOCK_OK_FRESH_MS) writeRunFile(run, 'last-stop', { at: now });
    else removeRunFile(run, 'last-stop');
  } catch (error) {
    // A9a: a failed last-stop write is logged and never stops anything
    run.log({ level: 50, time: now, msg: 'run_file_write_failed', name: 'last-stop', err: (error as Error).message });
  }
}
