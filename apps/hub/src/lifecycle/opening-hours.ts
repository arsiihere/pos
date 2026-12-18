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
