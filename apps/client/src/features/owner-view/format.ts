import { language, t, type MessageKey } from '../../i18n';

// 07 v0.9.3 §8 UX rules: money in standard grouping ("Rs 182,400"), short forms (combined totals, chart axes) in k /
// million, never lakh. Figures arrive in minor units; D-3: the unit size comes from the branch currency
// (`minor_per_unit`, 100 for PKR), never a hard-coded 100 inside a screen. Money, times and dates are written LTR by
// the caller (<Ltr>), so an Urdu sentence never reorders them.

export const MINOR_PER_UNIT = 100;

const group = (n: number): string => n.toLocaleString('en-US');
const whole = (minor: number, mpu: number): number => Math.round(Math.abs(minor) / mpu);

/** "182,400" / "−2,400": whole units, half away from zero. */
export function amount(minor: number, mpu = MINOR_PER_UNIT): string {
  const w = whole(minor, mpu);
  return `${minor < 0 && w !== 0 ? '−' : ''}${group(w)}`;
}

/** "Rs 182,400" / "−Rs 2,400" (the desk's form). */
export function money(minor: number, mpu = MINOR_PER_UNIT): string {
  const w = whole(minor, mpu);
  return `${minor < 0 && w !== 0 ? '−' : ''}Rs ${group(w)}`;
}

/** "Rs 1.45 million", "Rs 66k", "Rs 6,150": the short form for combined totals and chart axes. */
export function moneyShort(minor: number, mpu = MINOR_PER_UNIT): string {
  const w = whole(minor, mpu);
  const sign = minor < 0 && w !== 0 ? '−' : '';
  // Q07-94 (v0.9.9 §23): in Urdu the same units in Urdu words, the figure in its own LTR isolate, the word after it
  const ur = language() === 'ur';
  const unit = (n: string, en: string, urWord: string) => (ur ? `\u2068${sign}Rs ${n}\u2069\u00a0${urWord}` : `${sign}Rs ${n}${en}`);
  if (w >= 1_000_000) return unit(String(Number((w / 1_000_000).toFixed(2))), ' million', 'ملین');
  if (w >= 10_000) return unit(String(Math.round(w / 1000)), 'k', 'ہزار');
  return `${sign}Rs ${group(w)}`;
}

/** A whole percent of `whole` (0 when there is nothing to divide by). */
export function pct(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((part / total) * 100);
}

export type Delta = { dir: 'up' | 'down' | 'same'; p: number };

/** "10% above" / "10% below" / "Same as usual"; null when there is no usual to compare with.
 *  Q07-3: the ONE rounding of a % vs usual, used by Home, the hub page and the All-branches card. `usual` is
 *  compose's, never recomputed here. Half away from zero, so +10.5 % and −10.5 % both read 11 %. */
export function delta(actual: number, usual: number | null): Delta | null {
  if (usual === null || usual <= 0) return null;
  const diff = actual - usual;
  const p = Math.round((Math.abs(diff) * 100) / usual);
  if (p === 0) return { dir: 'same', p: 0 };
  return { dir: diff > 0 ? 'up' : 'down', p };
}

/** "1.6" for "1.6× usual"; null without a usual. */
export function times(actual: number, usual: number | null): string | null {
  if (usual === null || usual <= 0) return null;
  return (Math.round((actual / usual) * 10) / 10).toFixed(1);
}

/** "2:31 PM" in the hub's zone (A3: never the runtime zone). */
/** Q07-44 (07 v0.9.4 §3.6): the data's time for "as of" and "Live ·": `as_of` (the open session's push / build time,
 * else the latest close). Only a view with no session (as_of null) falls back to its compose time. */
export const dataAt = (view: { as_of: number | null; now: number }): number => view.as_of ?? view.now;

export function clock(ms: number, utcOffsetMs: number): string {
  const d = new Date(ms + utcOffsetMs);
  const h = d.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "2:30 PM" from a local minute of the day (compose's `label_minute`, already rounded down to :00 / :30). */
export function minuteLabel(minute: number): string {
  return clock(minute * 60_000, 0);
}

/** "9 AM" for a clock hour of the business date (24, 25 … past midnight wrap). */
export function hourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

/** "Fri 11 Dec" for a business date (YYYY-MM-DD). */
export function dateLabel(date: string): string {
  const d = parts(date);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "11 Dec". */
export function dayMonth(date: string): string {
  const d = parts(date);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** A7: "Usual = 13, 20, 27 Nov, 4 Dec" — the days of one month share its name. */
export function usualDates(dates: readonly string[]): string {
  const out: string[] = [];
  let run: number[] = [];
  let month = -1;
  for (const date of dates) {
    const d = parts(date);
    if (d.getUTCMonth() !== month && run.length > 0) {
      out.push(`${run.join(', ')} ${MONTHS[month]}`);
      run = [];
    }
    month = d.getUTCMonth();
    run.push(d.getUTCDate());
  }
  if (run.length > 0) out.push(`${run.join(', ')} ${MONTHS[month]}`);
  return out.join(', ');
}

const WEEKDAY_KEYS: readonly MessageKey[] = [
  'owner_view.wd.0',
  'owner_view.wd.1',
  'owner_view.wd.2',
  'owner_view.wd.3',
  'owner_view.wd.4',
  'owner_view.wd.5',
  'owner_view.wd.6',
];

/** "Friday" / "جمعہ" (weekday 0 = Sunday, as the doc's `meta.weekday`). */
export function weekdayName(weekday: number): string {
  return t(WEEKDAY_KEYS[((weekday % 7) + 7) % 7]!);
}

/** The local date (YYYY-MM-DD) of a hub-clock instant. */
export function localDate(ms: number, utcOffsetMs: number): string {
  return new Date(ms + utcOffsetMs).toISOString().slice(0, 10);
}

/** QA1 MINOR (hour axis from opening): the clock hour the first of the date's sessions opened; null when none
 * opened on that date (an hour chart's index is the clock hour of the business date, A3). */
export function openHour(sessions: ReadonlyArray<{ business_date: string; opened_at: number }>, utcOffsetMs: number): number | null {
  const hours = sessions.filter((s) => localDate(s.opened_at, utcOffsetMs) === s.business_date).map((s) => new Date(s.opened_at + utcOffsetMs).getUTCHours());
  return hours.length === 0 ? null : Math.min(...hours);
}

/** YYYY-MM-DD `n` days from `date`. */
export function addDays(date: string, n: number): string {
  const d = parts(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Inclusive count of dates from `from` to `to`. */
export function datesBetween(from: string, to: string): number {
  return Math.round((parts(to).getTime() - parts(from).getTime()) / 86_400_000) + 1;
}

/** Q07-1: recipe coverage in tenths of a % ("82.4"), Food cost's rule (features/admin/food-cost/format.ts
 *  coverageNumber, pinned by format.test.ts): the owner bundle can't import the admin one. */
export function coverageNumber(bp: number): string {
  const tenths = Math.floor(bp / 10);
  const rest = tenths % 10;
  return rest === 0 ? String(Math.floor(tenths / 10)) : `${Math.floor(tenths / 10)}.${rest}`;
}
