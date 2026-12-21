// ⚠️ 12 v1.5 DR-5: the area pauses (a leaf module: orders' submit reads it without loading the delivery commands).
import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';

/** The area's pause still running at `now` (1 statement), for #1, #5, #12 and Q1. */
export function areaPausedUntil(db: Database.Database, area_id: string, now: number): number | null {
  const row = db.prepare('SELECT until_ms FROM delivery_area_pauses WHERE area_id = ? AND until_ms > ?').get(area_id, now) as { until_ms: number } | undefined;
  return row?.until_ms ?? null;
}

/** #1 and #5 refuse a paused area: 409 DELIVERY_AREA_PAUSED { area_id, until_ms }. 1 statement. */
export function requireAreaNotPaused(db: Database.Database, area_id: string, now: number): void {
  const until_ms = areaPausedUntil(db, area_id, now);
  if (until_ms !== null) throw new DomainError('DELIVERY_AREA_PAUSED', { area_id, until_ms });
}
