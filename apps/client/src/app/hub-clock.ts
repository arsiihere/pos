// S47: the hub's now is `now_ms + (performance.now() − the performance.now() at receipt)`, read in the
// hub's zone from `utc_offset_ms`; never the device's wall clock or time zone.

export interface HubTime {
  now_ms: number;
  utc_offset_ms: number;
}

export interface HubClock {
  nowMs(): number;
  utcOffsetMs: number;
}

export function createHubClock(time: HubTime, perfNow: () => number = () => performance.now()): HubClock {
  const receivedAt = perfNow();
  return {
    // ⚠️ 05 v1.0.62 QA9-11 (R9-11): whole milliseconds — every epoch ms the hub reads is an integer (a fractional `to` was
    // refused 400 and the Money trail said "Bills didn't load")
    nowMs: () => time.now_ms + Math.floor(perfNow() - receivedAt),
    utcOffsetMs: time.utc_offset_ms,
  };
}

/**
 * ⚠️ 02a v1.1.21 DN-68 (QA15 NIT, "Counter 1's clock went from 5:38 back to 5:37"): a re-read hub time (05 v1.0.62 QA9-5)
 * that is behind the running clock by less than a minute — the answer's trip, the device's tick — keeps the running
 * reading, so the clock never steps back; ahead is taken at once, and a hub step back of a minute or more is followed.
 */
export const RESYNC_HOLD_MS = 60_000;
export function resyncHubClock(prev: HubClock | null, time: HubTime, perfNow: () => number = () => performance.now()): HubClock {
  const running = prev === null ? null : prev.nowMs();
  const back = running === null ? 0 : running - time.now_ms;
  const now_ms = running !== null && back > 0 && back < RESYNC_HOLD_MS ? running : time.now_ms;
  return createHubClock({ now_ms, utc_offset_ms: time.utc_offset_ms }, perfNow);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The UTC getters of a Date shifted by the hub's offset give the hub's wall time.
function inHubZone(ms: number, utcOffsetMs: number): Date {
  return new Date(ms + utcOffsetMs);
}

export function hubTimeText(ms: number, utcOffsetMs: number): string {
  const d = inHubZone(ms, utcOffsetMs);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function hubDayText(ms: number, utcOffsetMs: number): string {
  const d = inHubZone(ms, utcOffsetMs);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
