// 14 v0.3 row M-2 (P-46): the day report's supplier part, spread into the X and the Z's `report`: the business day that
// was opened last, which is the one an X shows and a Z closes. 1 statement; + 1 once somebody has a line.
import { supplierDay, type SupplierDay } from '@pos/domain';
import type Database from 'better-sqlite3';
import { linesOf } from './reads.js';

const LAST_OPENED = `SELECT event_id FROM events WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`;

export function suppliersReport(db: Database.Database): { suppliers?: SupplierDay } {
  const lines = linesOf(db);
  const suppliers = lines.length === 0 ? null : supplierDay(lines, db.prepare(LAST_OPENED).pluck().get() as string);
  return suppliers === null ? {} : { suppliers };
}
