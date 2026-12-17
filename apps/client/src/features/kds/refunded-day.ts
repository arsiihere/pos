// ⚠️ 03b v1.0.48 KQ28-5 (QA27 #73: a previous day's "Refunded · don't cook" still showed the next day): THE rule for how
// long a refunded note lives, for the KDS store and the Pass store alike — it belongs to its business day. It ends on
// `BusinessDayClosed` and `BusinessDayOpened` (both reach station and staff sockets) and on a catch-up that says the day
// is not open; OK still ends it earlier (KQ14-1).

export const REFUND_DAY_EVENTS: ReadonlySet<string> = new Set(['BusinessDayClosed', 'BusinessDayOpened']);

/** the notes that still stand after `day`: an event type, or a catch-up's `day_open` */
export function refundedAfterDay<T>(notes: readonly T[], day: { event: string } | { day_open: boolean }): T[] {
  if ('event' in day) return REFUND_DAY_EVENTS.has(day.event) ? [] : [...notes];
  return day.day_open ? [...notes] : [];
}
