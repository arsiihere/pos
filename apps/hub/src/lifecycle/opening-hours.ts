// 10 A9c (U11, HA5-17, HA6-16; v0.20 owner 2026-12-18): `opening_hours = { opens, closes }` in whole hours 0–23.
// `closes` < `opens` = closes after midnight (12–3 = 12:00 to 03:00 next day); `opens` = `closes` = open 24 h.
// Pure functions: the installer page and "Change settings" derive active hours and `maintenance_hour` by the same rule,
// and `pending_reboot` (A30) names the next closed period.

export interface OpeningHours {
  opens: number;
  closes: number;
}

/** Windows active hours are at most 18 h (A9c: the open period capped at 18 h ending at closing) */
const ACTIVE_MAX = 18;
const PREFERRED_MAINTENANCE = 4;

const mod24 = (h: number): number => ((h % 24) + 24) % 24;

/** hours the restaurant is open; 24 for opens = closes */
function openLength(oh: OpeningHours): number {
  const length = mod24(oh.closes - oh.opens);
  return length === 0 ? 24 : length;
}

const TIME = /^(\d{1,2}):(\d{2})$/;

/** "H:MM" / "HH:MM", 0:00–24:00 → minutes after midnight (24:00 = 1440) */
function minutesOf(text: string): number {
  const m = TIME.exec(text.trim());
  if (m === null) throw new Error(`opening hours: "${text}" is not H:MM`);
  const [h, min] = [Number(m[1]), Number(m[2])];
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) throw new Error(`opening hours: "${text}" is not a time of day`);
  return h * 60 + min;
}

/**
 * A9c: the installer page's "opens at" / "closes at" rounded OUTWARDS to whole hours (opening down, closing up).
 * A closing time at or before the opening time closes after midnight; equal times, or a closed gap that the rounding
 * swallows, = open 24 h (`opens` = `closes`). The installer's Pascal (deploy/windows/opening-hours.iss) does the same,
 * both checked against test/lifecycle/opening-hours-cases.txt (T24).
 */
export function roundOpeningHours(opensAt: string, closesAt: string): OpeningHours {
  const open = minutesOf(opensAt) % 1440;
  const close = minutesOf(closesAt) % 1440;
  const opens = Math.floor(open / 60);
  const length = mod24min(close - open);
  if (length === 0) return { opens, closes: opens };
  const hours = Math.ceil(((open % 60) + length) / 60);
  return { opens, closes: hours >= 24 ? opens : mod24(opens + hours) };
}

const mod24min = (m: number): number => ((m % 1440) + 1440) % 1440;

/** the hour `h:00–h+1:00` lies inside the open period */
export function isOpenHour(oh: OpeningHours, h: number): boolean {
  return mod24(h - oh.opens) < openLength(oh);
}

/** A9c: the open period capped at 18 h, ending at closing */
export function activeHours(oh: OpeningHours): { start: number; end: number } {
  const length = Math.min(openLength(oh), ACTIVE_MAX);
  return { start: mod24(oh.closes - length), end: oh.closes };
}

/**
 * A9c: 4 if 04:00–05:00 is closed, else the first full closed hour after closing; no full closed hour (open 24 h) → 4,
 * and the backup runs while the restaurant may be open (`while_open`).
 */
export function maintenanceHour(oh: OpeningHours): { hour: number; while_open: boolean } {
  if (openLength(oh) === 24) return { hour: PREFERRED_MAINTENANCE, while_open: true };
  if (!isOpenHour(oh, PREFERRED_MAINTENANCE)) return { hour: PREFERRED_MAINTENANCE, while_open: false };
  return { hour: oh.closes, while_open: false };
}

/**
 * A30 `pending_reboot`: the next closed period seen from `hour` (`from` = `hour` itself when it is closed now),
 * `{ from, to }` in whole hours; null when the restaurant is open 24 h.
 */
export function nextClosedPeriod(oh: OpeningHours, hour: number): { from: number; to: number } | null {
  if (openLength(oh) === 24) return null;
  return { from: isOpenHour(oh, hour) ? oh.closes : mod24(hour), to: oh.opens };
}

/**
 * 10 v0.21 BR-1 (A22a): the newest closing (hub local time, `closes`:00) at or before `now`; null when the restaurant is
 * open 24 h (no closing).
 */
export function lastClosingAt(oh: OpeningHours, now: number): number | null {
  if (openLength(oh) === 24) return null;
  const d = new Date(now);
  d.setHours(oh.closes, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.getTime();
}
