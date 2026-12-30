import type Database from 'better-sqlite3';

const SINCE = `SELECT (SELECT COALESCE(MAX(seq), 0) FROM events) AS head,
  EXISTS (SELECT 1 FROM events WHERE branch_id = (SELECT branch_id FROM events LIMIT 1) AND seq > ? AND (stream_type = 'inventory' OR event_type IN ('BusinessDayOpened', 'BusinessDayClosed'))) AS moved`;

/** 15 v0.4 O-44: did anything happen to the stock, or was a day opened or closed, after that event? And the newest event. */
export function movedSince(db: Database.Database, seq: number): { head: number; moved: boolean } {
  const { head, moved } = db.prepare(SINCE).get(seq) as { head: number; moved: number };
  return { head, moved: moved === 1 };
}
