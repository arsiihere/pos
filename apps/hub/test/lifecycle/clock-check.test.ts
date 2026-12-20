// 10 T17 (A31): the clock rules. Offline with OS and hub apart → amber, no restart (an OS set 12 h wrong offline leaves
// a right hub right); trusted behind → one restart at quiet, not again within 6 h; trusted ahead with the last event in
// the past → one restart; ahead with stamped events → red at once with the support text (≤ 24 h) or the owner decision
// (> 24 h), never a restart; TLS date error → red; OS wrong per the cloud `Date` → red. (The launcher rows of T17 —
// A6c's wait at start — belong to the launcher, plan task 6.)
import { describe, expect, it } from 'vitest';
import { clockRule, createClockWatch, type ClockFacts } from '../../src/lifecycle/clock-check';

const MIN = 60_000;
const H = 60 * MIN;
const OS = 1_761_000_000_000;

const facts = (o: Partial<ClockFacts> = {}): ClockFacts => ({
  os_now: OS,
  hub_now: OS,
  last_recorded_at: OS - 10 * MIN,
  clock_ok_at: OS - 5 * MIN,
  os_wrong_by: null,
  tls_date_error: false,
  ...o,
});

describe('[10 T17, A31] clockRule', () => {
  it('trusted, all within 60 s → green', () => {
    expect(clockRule(facts({ hub_now: OS + 59_000 }))).toEqual({ check: { id: 'clock_skew', level: 'green', detail: 'hub, PC and internet time agree' }, restart: false });
  });

  it('not trusted (offline): hub and OS apart → amber, never a restart; agree → green', () => {
    const offline = { clock_ok_at: OS - 11 * MIN };
    expect(clockRule(facts({ ...offline, hub_now: OS - 12 * H }))).toEqual({ check: { id: 'clock_skew', level: 'amber', detail: 'cannot check the time without internet' }, restart: false });
    expect(clockRule(facts({ ...offline, clock_ok_at: null, hub_now: OS + 12 * H, last_recorded_at: OS + 12 * H - MIN })).restart).toBe(false);
    expect(clockRule(facts({ ...offline })).check.level).toBe('green');
  });

  it('trusted, hub behind ≥ 60 s → red "restart needed", restart at quiet', () => {
    expect(clockRule(facts({ hub_now: OS - 2 * MIN, last_recorded_at: OS - 3 * MIN }))).toEqual({ check: { id: 'clock_skew', level: 'red', detail: 'restart needed: the hub clock is 2 min behind' }, restart: true });
  });

  it('trusted, hub ahead with the last event in the past → restart', () => {
    expect(clockRule(facts({ hub_now: OS + 5 * MIN, last_recorded_at: OS - MIN }))).toMatchObject({ check: { level: 'red' }, restart: true });
  });

  it('trusted, events stamped ahead (≤ 24 h) → red support text with the time, never a restart', () => {
    const r = clockRule(facts({ hub_now: OS + 5 * H, last_recorded_at: OS + 5 * H - MIN }));
    expect(r.restart).toBe(false);
    expect(r.check.level).toBe('red');
    expect(r.check.detail).toBe(
      `The hub's clock is 5 h ahead. To fix it: at closing stop the hub and start it again after ${new Date(OS + 5 * H).toISOString()} — the restaurant cannot work until then`,
    );
  });

  it('trusted, events stamped ahead > 24 h → the owner decision text', () => {
    const r = clockRule(facts({ hub_now: OS + 30 * H, last_recorded_at: OS + 30 * H - 2 * MIN }));
    expect(r.restart).toBe(false);
    expect(r.check.detail).toBe(
      `Owner decision: keep working with times 30 h ahead, close for the time it takes, or restore the backup from before ${new Date(OS + 30 * H - MIN).toISOString()}`,
    );
  });

  it('a TLS date error → red "the PC\'s time is probably wrong"; OS wrong per Date → red "the PC\'s time is wrong"; neither restarts', () => {
    expect(clockRule(facts({ tls_date_error: true }))).toEqual({ check: { id: 'clock_skew', level: 'red', detail: "the PC's time is probably wrong" }, restart: false });
    expect(clockRule(facts({ os_wrong_by: 3 * H, hub_now: OS - 2 * MIN }))).toEqual({ check: { id: 'clock_skew', level: 'red', detail: "the PC's time is wrong" }, restart: false });
  });
});

describe('[10 T17, A31] the watch: clock-ok, at most one restart per 6 h, only at quiet.ok', () => {
  function rig(o: { hubOffset: number; lastEvent?: number; clockOk?: number | null; lastRestart?: number | null }) {
    const files: Record<string, string> = {};
    if (o.clockOk != null) files['clock-ok'] = JSON.stringify({ at: o.clockOk });
    if (o.lastRestart != null) files['clock-restart'] = JSON.stringify({ at: o.lastRestart });
    let os = OS;
    let quiet = false;
    const restarts: number[] = [];
    const watch = createClockWatch({
      osNow: () => os,
      hubNow: () => os + o.hubOffset,
      lastRecordedAt: () => o.lastEvent ?? os - 10 * MIN,
      quietOk: () => quiet,
      requestRestart: () => restarts.push(os),
      readRunFile: (name) => files[name] ?? null,
      writeRunFile: (name, body) => {
        files[name] = body;
      },
      log: { error: () => undefined, warn: () => undefined },
    });
    return {
      watch,
      files,
      restarts,
      advance: (ms: number) => {
        os += ms;
      },
      setQuiet: (q: boolean) => {
        quiet = q;
      },
    };
  }

  it('a poll whose Date agrees within 60 s writes run/clock-ok; one that disagrees marks the OS wrong', () => {
    const r = rig({ hubOffset: 0 });
    r.watch.observe({ kind: 'date', cloud_at: OS + 30_000, os_at: OS });
    expect(JSON.parse(r.files['clock-ok']!)).toEqual({ at: OS });
    expect(r.watch.check().level).toBe('green');
    r.watch.observe({ kind: 'date', cloud_at: OS + 2 * H, os_at: OS });
    expect(r.watch.check()).toMatchObject({ level: 'red', detail: "the PC's time is wrong" });
    r.watch.observe({ kind: 'tls_date_error', code: 'CERT_NOT_YET_VALID' });
    expect(r.watch.check().detail).toBe("the PC's time is probably wrong");
  });

  it('trusted behind: the restart waits for quiet.ok, happens once, not again within 6 h (run/clock-restart)', () => {
    const r = rig({ hubOffset: -3 * MIN, clockOk: OS });
    r.watch.check();
    expect(r.restarts).toEqual([]); // not quiet
    r.setQuiet(true);
    r.watch.check();
    expect(r.restarts).toEqual([OS]);
    expect(JSON.parse(r.files['clock-restart']!)).toEqual({ at: OS });
    // the restarted hub is still behind (say the OS moved again): a second restart only after 6 h
    const again = rig({ hubOffset: -3 * MIN, clockOk: OS + 5 * H, lastRestart: OS });
    again.setQuiet(true);
    again.advance(5 * H);
    again.watch.check();
    expect(again.restarts).toEqual([]);
    again.advance(H);
    again.watch.observe({ kind: 'date', cloud_at: OS + 6 * H, os_at: OS + 6 * H });
    again.watch.check();
    expect(again.restarts).toEqual([OS + 6 * H]);
  });

  it('trusted ahead with the last event in the past → one restart at quiet', () => {
    const r = rig({ hubOffset: 10 * MIN, lastEvent: OS - MIN, clockOk: OS });
    r.setQuiet(true);
    r.watch.check();
    r.watch.check();
    expect(r.restarts).toEqual([OS]);
  });

  it('ahead with stamped events → red at once, never a restart, even quiet', () => {
    const r = rig({ hubOffset: 5 * H, lastEvent: OS + 5 * H - MIN, clockOk: OS });
    r.setQuiet(true);
    expect(r.watch.check().level).toBe('red');
    expect(r.restarts).toEqual([]);
  });

  it('offline (clock-ok older than 10 min): an OS set 12 h wrong leaves the right hub alone', () => {
    const r = rig({ hubOffset: -12 * H, clockOk: OS - 11 * MIN });
    r.setQuiet(true);
    expect(r.watch.check()).toMatchObject({ level: 'amber' });
    r.watch.observe({ kind: 'offline' });
    r.watch.check();
    expect(r.restarts).toEqual([]);
  });

  it('an unreadable run file reads as absent (A6j: not trusted) and a failed write is logged, never thrown (A9a)', () => {
    const errors: unknown[] = [];
    const watch = createClockWatch({
      osNow: () => OS,
      hubNow: () => OS - 3 * MIN,
      lastRecordedAt: () => OS - 10 * MIN,
      quietOk: () => true,
      requestRestart: () => {
        throw new Error('must not restart');
      },
      readRunFile: () => '{not json',
      writeRunFile: () => {
        throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
      },
      log: { error: (obj) => errors.push(obj), warn: () => undefined },
    });
    expect(watch.check()).toMatchObject({ level: 'amber' });
    watch.observe({ kind: 'date', cloud_at: OS, os_at: OS });
    expect(errors).toEqual([expect.objectContaining({ msg: 'run_file_write_failed', name: 'clock-ok' })]);
  });
});
