import { DEFAULT_DAY_STALE_AFTER_HOURS } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type { EngineState } from '@pos/engine';
import { localDate } from '../commands/open-business-day.js';

type Day = NonNullable<EngineState['business_day']>;

/** 15 v0.3 O-12: an order's today: the open day's date; with none open, or with one left open too long, the calendar's. */
export function orderDayOf(day: EngineState['business_day'], config: BranchConfig | null, now_ms: number): { today: string; open: Day | null; stale: boolean } {
  const open = day !== null && day.closed_at === null ? day : null;
  const stale = open !== null && now_ms - open.opened_at > (config?.day_stale_after_hours ?? DEFAULT_DAY_STALE_AFTER_HOURS) * 3_600_000;
  return { today: open === null || stale ? localDate(now_ms) : open.business_date, open, stale };
}

export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
