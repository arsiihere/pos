/** 16 v0.2 K-6: a day's sheet events as a join; the seq of the one that closed it is `daily_sheets.seq`, read here in the
 *  index of the event log alone. The day's counts stand in the same stream: one after the day's document builds it again
 *  too, with the same result. */
export const sheetEventJoin = (alias: string, dayId: string): string =>
  `JOIN events ${alias} ON ${alias}.stream_type = 'inventory' AND ${alias}.stream_id = 'sheet:' || ${dayId}`;
