/// <reference types="node" />
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { clockSanityWait, fetchCloudDate, recordLastStop, type ClockSample, type ClockWaitDeps } from '../../src/launcher/clock';
import type { RunCtx } from '../../src/launcher/runfiles';

// 10 §3.2 A6c (T8): before the first spawn, wall time earlier than max(run/last-stop, manifest.built_at) →
// warn clock_behind, poll every 5 s up to 120 s; the cloud's Date more than 60 s away, or a TLS date error
// (CERT_NOT_YET_VALID / CERT_HAS_EXPIRED, HA16-10) → warn os_clock_wrong, wait the same way; a stop during the wait
// ends it. `run/last-stop` written when the child exits 0 only if `run/clock-ok` is younger than 24 h; else deleted.
// (The red text itself is the hub's A31 clock check, lifecycle/clock-check.ts.)

const T0 = Date.UTC(2026, 11, 19, 10, 0, 0);
const MIN = 60_000;

function fake(o: { wall?: number; samples?: ClockSample[]; fixAfter?: number; stopAfter?: number } = {}): ClockWaitDeps & { logs: Array<Record<string, unknown>>; slept: number[] } {
  let wall = o.wall ?? T0;
  let mono = 0;
  let stopped = false;
  const samples = [...(o.samples ?? [{ kind: 'offline' } as ClockSample])];
  const logs: Array<Record<string, unknown>> = [];
  const slept: number[] = [];
  return {
    wallNow: () => wall,
    monoNow: () => mono,
    stopped: () => stopped,
    sleep: async (ms) => {
      slept.push(ms);
      mono += ms;
      wall += ms;
      if (o.fixAfter !== undefined && mono >= o.fixAfter) wall = Math.max(wall, T0 + 10 * MIN);
      if (o.stopAfter !== undefined && mono >= o.stopAfter) stopped = true;
    },
    cloudDate: async () => (samples.length > 1 ? samples.shift()! : samples[0]!),
    log: (e) => logs.push(e),
    logs,
    slept,
  };
}

describe('[10 A6c] clock sanity wait (T8)', () => {
  it('wall time not behind, cloud offline → no wait', async () => {
    const d = fake();
    expect(await clockSanityWait(d, { lastStopAt: T0 - MIN, builtAt: T0 - 2 * MIN })).toBe('ok');
    expect(d.slept).toEqual([]);
    expect(d.logs).toEqual([]);
  });

  it('behind last-stop → clock_behind, 5 s polls up to 120 s, then spawn anyway', async () => {
    const d = fake();
    expect(await clockSanityWait(d, { lastStopAt: T0 + 10 * MIN, builtAt: null })).toBe('ok');
    expect(d.logs).toEqual([expect.objectContaining({ level: 40, msg: 'clock_behind' })]);
    expect(d.slept).toEqual(Array(24).fill(5_000));
  });

  it('behind built_at, the clock is fixed after 15 s → the wait ends then', async () => {
    const d = fake({ fixAfter: 15_000 });
    expect(await clockSanityWait(d, { lastStopAt: null, builtAt: T0 + 5 * MIN })).toBe('ok');
    expect(d.slept).toEqual([5_000, 5_000, 5_000]);
  });

  it('a stop during the wait → stopped at once', async () => {
    const d = fake({ stopAfter: 10_000 });
    expect(await clockSanityWait(d, { lastStopAt: T0 + 10 * MIN, builtAt: null })).toBe('stopped');
    expect(d.slept).toEqual([5_000, 5_000]);
  });

  it('cloud Date within 60 s → no wait; more than 60 s away → os_clock_wrong, wait until it agrees', async () => {
    const ok = fake({ samples: [{ kind: 'date', cloud_at: T0 + 59_000, os_at: T0 }] });
    expect(await clockSanityWait(ok, { lastStopAt: null, builtAt: null })).toBe('ok');
    expect(ok.slept).toEqual([]);
    const wrong = fake({
      samples: [
        { kind: 'date', cloud_at: T0 + 2 * MIN, os_at: T0 },
        { kind: 'date', cloud_at: T0 + 2 * MIN, os_at: T0 },
        { kind: 'date', cloud_at: T0, os_at: T0 },
      ],
    });
    expect(await clockSanityWait(wrong, { lastStopAt: null, builtAt: null })).toBe('ok');
    expect(wrong.logs).toEqual([expect.objectContaining({ level: 40, msg: 'os_clock_wrong', by_ms: 2 * MIN })]);
    expect(wrong.slept).toEqual([5_000, 5_000]);
  });

  it('a TLS date error before the first spawn → os_clock_wrong, wait up to 120 s, then spawn (HA16-10)', async () => {
    const d = fake({ samples: [{ kind: 'tls_date_error', code: 'CERT_NOT_YET_VALID' }] });
    expect(await clockSanityWait(d, { lastStopAt: null, builtAt: null })).toBe('ok');
    expect(d.logs).toEqual([expect.objectContaining({ level: 40, msg: 'os_clock_wrong', code: 'CERT_NOT_YET_VALID' })]);
    expect(d.slept).toEqual(Array(24).fill(5_000));
  });
});

describe('[10 A6c] fetchCloudDate', () => {
  let server: Server | undefined;
  afterEach(() => server?.close());

  it('reads the Date header within 5 s; no answer → offline', async () => {
    server = createServer((_req, res) => {
      res.setHeader('date', new Date(T0).toUTCString());
      res.end('{}');
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    expect(await fetchCloudDate(`http://127.0.0.1:${port}/v1`, () => T0 + 5)).toEqual({ kind: 'date', cloud_at: T0, os_at: T0 + 5 });
    expect(await fetchCloudDate('http://127.0.0.1:9', () => T0)).toEqual({ kind: 'offline' });
  });

  it('a TLS certificate date error → tls_date_error', async () => {
    const failing = async (): Promise<Response> => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'CERT_HAS_EXPIRED' } });
    };
    expect(await fetchCloudDate('https://cloud.invalid', () => T0, failing)).toEqual({ kind: 'tls_date_error', code: 'CERT_HAS_EXPIRED' });
  });
});

describe('[10 A6c] last-stop', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function run(now: number): RunCtx {
    const runDir = mkdtempSync(join(tmpdir(), 'pos-laststop-'));
    dirs.push(runDir);
    return { runDir, host: new FakeHost(), now: () => now, log: () => undefined };
  }

  it('written with a fresh clock-ok (< 24 h); deleted with an old, missing or unreadable one', () => {
    const now = T0;
    const fresh = run(now);
    writeFileSync(join(fresh.runDir, 'clock-ok'), JSON.stringify({ at: now - 23 * 60 * MIN }));
    recordLastStop(fresh);
    expect(JSON.parse(readFileSync(join(fresh.runDir, 'last-stop'), 'utf8'))).toEqual({ at: now });

    for (const clockOk of [JSON.stringify({ at: now - 25 * 60 * MIN }), null, '']) {
      const r = run(now);
      writeFileSync(join(r.runDir, 'last-stop'), JSON.stringify({ at: 1 }));
      if (clockOk !== null) writeFileSync(join(r.runDir, 'clock-ok'), clockOk);
      recordLastStop(r);
      expect(existsSync(join(r.runDir, 'last-stop')), String(clockOk)).toBe(false);
    }
  });
});
