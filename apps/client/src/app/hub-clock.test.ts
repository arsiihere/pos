import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHubClock, hubDayText, hubTimeText, resyncHubClock } from './hub-clock';

afterEach(() => vi.restoreAllMocks());

describe('hub clock', () => {
  it('[01a S47] nowMs advances with performance.now, not Date.now', () => {
    let perf = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => perf);
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(5);

    const clock = createHubClock({ now_ms: 1_000_000, utc_offset_ms: 18_000_000 });
    expect(clock.nowMs()).toBe(1_000_000);
    expect(clock.utcOffsetMs).toBe(18_000_000);

    perf += 60_000;
    dateNow.mockReturnValue(999_999_999_999);
    expect(clock.nowMs()).toBe(1_060_000);
  });

  it('[05 v1.0.62 QA9-11 (R9-11)] nowMs is whole milliseconds — performance.now() is fractional; the hub reads a ms as an integer (the Money trail\'s `to=…080.9` was refused, "Bills didn\'t load")', () => {
    let perf = 1_000.25;
    const clock = createHubClock({ now_ms: 1_000_000, utc_offset_ms: 0 }, () => perf);
    perf += 80.9;
    expect(clock.nowMs()).toBe(1_000_080);
    expect(Number.isInteger(clock.nowMs())).toBe(true);
  });

  it('[01a S47] times and days read in the hub zone from utc_offset_ms', () => {
    // 2026-10-24T04:12:00Z is Sat 24 Oct 09:12 at +5 h, Fri 23 Oct 23:12 at −5 h.
    const ms = Date.UTC(2026, 9, 24, 4, 12);
    expect(hubTimeText(ms, 5 * 3_600_000)).toBe('09:12');
    expect(hubDayText(ms, 5 * 3_600_000)).toBe('Sat 24 Oct');
    expect(hubTimeText(ms, -5 * 3_600_000)).toBe('23:12');
    expect(hubDayText(ms, -5 * 3_600_000)).toBe('Fri 23 Oct');
  });

  // ⚠️ 02a v1.1.21 DN-68 (QA15 NIT "Counter 1's clock went from 5:38 back to 5:37"): a re-read hub time a little behind
  // the running clock (the answer's trip, the device's tick) never moves the clock back; a real hub step back (≥ 1 min) is
  // followed, as QA9-5 rules
  it('[02a v1.1.21 DN-68] QA15 NIT: a resync a few seconds behind never moves the clock back; a step back of a minute or more is followed', () => {
    let perf = 0;
    const p = () => perf;
    const MIN = 60_000;
    const old = createHubClock({ now_ms: 38 * MIN, utc_offset_ms: 0 }, p); // 00:38:00
    perf = 2_000;
    const held = resyncHubClock(old, { now_ms: 38 * MIN - 1_500, utc_offset_ms: 0 }, p);
    expect(held.nowMs()).toBe(38 * MIN + 2_000);
    perf = 3_000;
    expect(held.nowMs()).toBe(38 * MIN + 3_000);
    // ahead is taken at once
    expect(resyncHubClock(old, { now_ms: 40 * MIN, utc_offset_ms: 0 }, p).nowMs()).toBe(40 * MIN);
    // a real hub correction back is followed
    expect(resyncHubClock(old, { now_ms: 30 * MIN, utc_offset_ms: 0 }, p).nowMs()).toBe(30 * MIN);
    // no running clock: the reading as it is
    expect(resyncHubClock(null, { now_ms: 5, utc_offset_ms: 7 }, p)).toMatchObject({ utcOffsetMs: 7 });
  });
});
