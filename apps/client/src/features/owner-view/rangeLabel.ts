import type { OwnerHomeView, OwnerViewHead } from '@pos/domain';
import { language, t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { OwnerDayRow } from './api';
import { addDays, dataAt, dateLabel, dayMonth } from './format';
import type { OwnerRange } from './OwnerView';

// Q07-5, Q07-6 (07 §8): on Sales and Leakage the header names the range shown, never the last picked day. A date
// with two sessions is read whole (a range read is by date): "Sat 5 Dec · whole date (DR-0336 + DR-0337)".

/** QA1 MINOR (Urdu date LTR): in Urdu a date or number inside a plain-text label sits in an LTR isolate (FSI … PDI). */
export const iso = (s: string): string => (language() === 'ur' ? `\u2068${s}\u2069` : s);

export const drNo = (no: number) => iso(fill(t('billing.report.z_no'), { no: String(no).padStart(4, '0') }));

/**
 * ⚠️ 07 v0.9.11 OV-3 (QA27 #80): a whole-date list names every session in the figures, oldest first — its report
 * number, or "open day" for one with none yet (open, or still building). Was: the sessions without a number dropped.
 */
export function partList(sessions: ReadonlyArray<{ z_no: number | null }>): string {
  const nos = sessions.map((s) => s.z_no).filter((no): no is number => no !== null).sort((a, b) => a - b);
  const open = sessions.length - nos.length;
  return [...nos.map(drNo), ...Array.from({ length: open }, () => t('owner_view.session.open_part'))].join(' + ');
}

/** One session's own part: "DR-0337", or "open day". */
export const partOf = (s: { z_no: number | null }): string => (s.z_no === null ? t('owner_view.session.open_part') : drNo(s.z_no));

/**
 * ⚠️ 07 v0.9.11 OV-2 (QA27 #82): a session's place on its date, counted oldest first ("2nd / 3rd / {n}th day on this
 * date"); null for the first (or only) one. `days` is the day list (newest first; z_no orders, open last).
 */
export function placeOnDate(days: readonly OwnerDayRow[] | null, id: string): { n: number; text: string; first: OwnerDayRow } | null {
  const row = (days ?? []).find((d) => d.business_day_id === id);
  if (row === undefined) return null;
  const twins = (days ?? []).filter((d) => d.business_date === row.business_date);
  if (twins.length < 2) return null;
  const order = [...twins].sort((a, b) => (a.z_no ?? Number.MAX_SAFE_INTEGER) - (b.z_no ?? Number.MAX_SAFE_INTEGER) || twins.indexOf(b) - twins.indexOf(a));
  const n = order.findIndex((d) => d.business_day_id === id) + 1;
  if (n <= 1) return null;
  return { n, text: ordinalText(n), first: order[0]! };
}

export const ordinalText = (n: number): string => (n === 2 ? t('owner_view.picker.second') : n === 3 ? t('owner_view.picker.third') : fill(t('owner_view.picker.nth'), { n: String(n) }));

/** Q07-56 (v0.9.6 §20): a whole-date Home (no session picked) of a two-session date names every report, oldest first. */
export function wholeDateReports(view: Pick<OwnerHomeView, 'scope' | 'sessions'>): string | null {
  if (view.scope !== 'date' || view.sessions.length < 2) return null;
  return partList(view.sessions);
}

/** "Today · 11 Dec", "Yesterday · 10 Dec", "Sat 5 Dec" — one date as the header names it. */
export function dayName(date: string, today: string | null, yesterday: string | null = today === null ? null : addDays(today, -1)): string {
  if (date === today) return `${t('owner_view.session.today')} · ${iso(dayMonth(date))}`;
  if (date === yesterday) return `${t('owner_view.session.yesterday')} · ${iso(dayMonth(date))}`;
  return iso(dateLabel(date));
}

/** The dates a range covers, as a drill or card header names them: "Thu 10 Dec" or "5 Dec – 11 Dec". */
export const spanLabel = (range: OwnerRange): string => (range.from === range.to ? dateLabel(range.from) : `${dayMonth(range.from)} – ${dayMonth(range.to)}`);

/** The header chip on Sales and Leakage. */
export function rangeLabel(range: OwnerRange, today: string | null, days: OwnerDayRow[] | null, yesterday?: string | null): string {
  if (range.from === range.to) {
    const base = dayName(range.from, today, yesterday);
    const twins = (days ?? []).filter((d) => d.business_date === range.from);
    return twins.length > 1 ? fill(t('owner_view.session.whole_date'), { d: base, list: partList(twins) }) : base;
  }
  const span = iso(`${dayMonth(range.from)} – ${dayMonth(range.to)}`);
  return range.preset === '7' || range.preset === '28' ? `${t(`owner_view.range.${range.preset}`)} · ${span}` : span;
}

/** What the status strip needs from a range read (Q07-6). */
export interface RangeHead {
  /** the data time (as_of) */
  at: number;
  offset: number;
  earlier: boolean;
  stale: boolean;
  /** Q07-67 (v0.9.7 §21): the view's own E15′ state; the strip is never "Live" while it is set. */
  notLive: boolean;
}

export const headOf = (view: OwnerViewHead, stale: boolean): RangeHead => ({ at: dataAt(view), offset: view.utc_offset_ms, earlier: view.earlier_hub.length > 0, stale, notLive: view.not_live !== null });
