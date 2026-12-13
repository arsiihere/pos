import type { OwnerViewHead } from '@pos/domain';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { OwnerDayRow } from './api';
import { addDays, dateLabel, dayMonth } from './format';
import type { OwnerRange } from './OwnerView';

// Q07-5, Q07-6 (07 §8): on Sales and Leakage the header names the range shown, never the last picked day. A date
// with two sessions is read whole (a range read is by date): "Sat 5 Dec · whole date (DR-0336 + DR-0337)".

const drNo = (no: number) => fill(t('billing.report.z_no'), { no: String(no).padStart(4, '0') });

/** "Today · 11 Dec", "Yesterday · 10 Dec", "Sat 5 Dec" — one date as the header names it. */
export function dayName(date: string, today: string | null): string {
  if (date === today) return `${t('owner_view.session.today')} · ${dayMonth(date)}`;
  if (today !== null && date === addDays(today, -1)) return `${t('owner_view.session.yesterday')} · ${dayMonth(date)}`;
  return dateLabel(date);
}

/** The dates a range covers, as a drill or card header names them: "Thu 10 Dec" or "5 Dec – 11 Dec". */
export const spanLabel = (range: OwnerRange): string => (range.from === range.to ? dateLabel(range.from) : `${dayMonth(range.from)} – ${dayMonth(range.to)}`);

/** The header chip on Sales and Leakage. */
export function rangeLabel(range: OwnerRange, today: string | null, days: OwnerDayRow[] | null): string {
  if (range.from === range.to) {
    const base = dayName(range.from, today);
    const nos = (days ?? [])
      .filter((d) => d.business_date === range.from)
      .map((d) => d.z_no)
      .filter((no): no is number => no !== null)
      .sort((a, b) => a - b);
    const twins = (days ?? []).filter((d) => d.business_date === range.from).length;
    return twins > 1 && nos.length > 0 ? fill(t('owner_view.session.whole_date'), { d: base, list: nos.map(drNo).join(' + ') }) : base;
  }
  const span = `${dayMonth(range.from)} – ${dayMonth(range.to)}`;
  return range.preset === '7' || range.preset === '28' ? `${t(`owner_view.range.${range.preset}`)} · ${span}` : span;
}

/** What the status strip needs from a range read (Q07-6). */
export interface RangeHead {
  now: number;
  offset: number;
  earlier: boolean;
  stale: boolean;
}

export const headOf = (view: OwnerViewHead, stale: boolean): RangeHead => ({ now: view.now, offset: view.utc_offset_ms, earlier: view.earlier_hub.length > 0, stale });
