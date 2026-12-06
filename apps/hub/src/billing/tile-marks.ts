import type Database from 'better-sqlite3';
import type { TileMarks, TileMarksReader } from '../tables/contracts.js';
import { CHECK_OLD_AMOUNT, CHECK_PRINTED_AT } from './check-printed.js';

// 05 §6.4a (R-30 (b), row T-4): the table-tile marks reader 02a asks through registerTileMarks (registered at startup
// by task 33, §6.30). 02a `seatings` is read-only here (§4.1). Ids and times only: never a total, a name or money.

/**
 * Per asked seating: `reopened` = some open, non-absorbed bill on it has reopen_count ≥ 1 (full edit or corrections);
 * `check_printed_at` = the latest real Check bill print of those bills — ⚠️ 05 v1.0.65 QA10-1 (R10-1): the printer's ACK
 * of its check bill job (check-printed.ts `CHECK_PRINTED_AT`), never the tap —
 * null when none printed. ⚠️ Changed by 02a v1.1.14 §6.17 DN-20 (desk QA8 R8-14; R7-4): the seating's
 * `bill_requested_at` no longer counts — an ask never prints (02a v1.1.14 §6.12 struck 05's print from BillRequested),
 * so H6-9's "max with the ask" put the chip on every asked and every paid table (the ask time survives Paid). Only open,
 * non-absorbed bills of the asked (current) seating count: Paid, a reopen with no print, a new seating and a join (the
 * absorbed bill) never set it. A seating with neither mark is left out (02a answers false / null). 1 statement for the
 * whole list (`bills_seating` index).
 */
export const billTileMarks: TileMarksReader = (db: Database.Database, seating_ids: string[]): Map<string, TileMarks> => {
  const out = new Map<string, TileMarks>();
  if (seating_ids.length === 0) return out;
  const rows = db
    .prepare(
      `SELECT s.seating_id AS seating_id,
              COALESCE(MAX(b.reopen_count >= 1), 0) AS reopened,
              MAX(${CHECK_PRINTED_AT('b')}) AS printed_at,
              -- ⚠️ 05 v1.0.68 QA11-9 (R11-9): the printed check bill shows an old amount (check-printed.ts, THE rule)
              COALESCE(MAX(${CHECK_OLD_AMOUNT('b', 's.seating_id')}), 0) AS check_old
       FROM seatings s
       JOIN (SELECT DISTINCT value AS seating_id FROM json_each(?)) j ON j.seating_id = s.seating_id
       LEFT JOIN bills b ON b.seating_id = s.seating_id AND b.absorbed_into IS NULL AND b.state <> 'closed'
       GROUP BY s.seating_id`,
    )
    .all(JSON.stringify(seating_ids)) as Array<{ seating_id: string; reopened: number; printed_at: number | null; check_old: number }>;
  for (const r of rows) {
    const marks: TileMarks = { reopened: r.reopened === 1, check_printed_at: r.printed_at, ...(r.printed_at !== null && r.check_old === 1 ? { check_old: true } : {}) };
    if (marks.reopened || marks.check_printed_at !== null) out.set(r.seating_id, marks);
  }
  return out;
};
