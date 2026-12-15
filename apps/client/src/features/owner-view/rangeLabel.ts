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

/** Q07-56 (v0.9.6 §20): a whole-date Home (no session picked) of a two-session date names every report, oldest first. */
export function wholeDateReports(view: Pick<OwnerHomeView, 'scope' | 'sessions'>): string | null {
  if (view.scope !== 'date' || view.sessions.length < 2) return null;
  const nos = view.sessions.map((s) => s.z_no).filter((no): no is number => no !== null).sort((a, b) => a - b);
  return nos.length === 0 ? null : nos.map(drNo).join(' + ');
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
    const nos = (days ?? [])
      .filter((d) => d.business_date === range.from)
      .map((d) => d.z_no)
      .filter((no): no is number => no !== null)
      .sort((a, b) => a - b);
    const twins = (days ?? []).filter((d) => d.business_date === range.from).length;
    return twins > 1 && nos.length > 0 ? fill(t('owner_view.session.whole_date'), { d: base, list: nos.map(drNo).join(' + ') }) : base;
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
