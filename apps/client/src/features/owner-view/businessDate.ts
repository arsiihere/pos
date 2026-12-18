import type { OwnerHomeView } from '@pos/domain';
import type { OwnerDayRow } from './api';
import { addDays } from './format';

// 07 v0.9.6 §20 (Q07-52 – Q07-55): the owner view never uses the phone's calendar date. "Today" is the open session's
// business date (a session from an earlier hub is not open); with none open, the newest business date. "Yesterday" is
// the business date before it (as compose's Yesterday card), else the calendar day before.

const isOpen = (d: OwnerDayRow): boolean => !d.closed && !d.earlier_hub;

export function businessToday(days: readonly OwnerDayRow[] | null, view: OwnerHomeView | null): string | null {
  const open = days?.find(isOpen);
  if (open !== undefined) return open.business_date;
  const live = view?.sessions.find((s) => !s.closed && !view.earlier_hub.includes(s.business_day_id));
  if (live !== undefined) return live.business_date;
  const newest = (days ?? []).reduce<string | null>((a, d) => (a === null || d.business_date > a ? d.business_date : a), null);
  return newest ?? view?.dates[0] ?? null;
}

export function businessBefore(days: readonly OwnerDayRow[] | null, date: string): string {
  const before = (days ?? []).map((d) => d.business_date).filter((d) => d < date);
  return before.length === 0 ? addDays(date, -1) : before.reduce((a, d) => (d > a ? d : a));
}

/** A range is live while it holds an open session's date; "Closed" only when every session in it is closed. */
export function rangeHasOpen(days: readonly OwnerDayRow[] | null, from: string, to: string): boolean {
  return (days ?? []).some((d) => isOpen(d) && d.business_date >= from && d.business_date <= to);
}
