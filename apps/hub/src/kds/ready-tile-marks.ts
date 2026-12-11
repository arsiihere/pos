import type Database from 'better-sqlite3';
import type { TileMarks, TileMarksReader } from '../tables/contracts.js';

// ⚠️ 03b v1.0.24 §4.2 (owner 2026-11-30 DINE, DN-G3, row DN-K): the floor tile's `ready_lines` (02a v1.1.14 §6.17),
// through 02a's registerTileMarks (the 05 T-4 pattern). 02a never reads 03b's tables; 02a `seating_orders` is read-only
// here. A line counts while it is in an OPEN Ready (`pass_orders.ready_alert_id` set: an Undo or a closed alert ends it)
// and unsettled (`pass_ready_lines.settled_at IS NULL`: the pass projection settles it on ItemServed, a removal / void
// to 0 units and OrderCancelled), so "not served" needs no `order_lines` read. Ready only under v1.0.23's Pass rule
// (KQ1-1 / KQ1-2: every fired line of the card done; a held order is never on the Pass). 1 statement for the list.
// ⚠️ 03b v1.0.26 KQ2-5 (owner list): + `ready_units`, the live units of those lines (`order_lines` units − removed −
// voided), in the same statement (the floor tile shows dishes, not lines).
// ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): + `handed_units`, the live units of the seating's lines the Pass handed over
// (`handover_lines` unsettled: settled on ItemServed, a removal / void to 0 units and OrderCancelled) — "With you"; a
// handed line no longer counts as Food ready (still 1 statement: the two halves are one UNION ALL).
// ⚠️ 03b v1.0.40 KQ23-1 / 02a v1.1.31 DN-94 (QA23-1 MAJOR): + `handed_item_ids`, the ids of those handed lines, in the
// same statement (GROUP_CONCAT of the second half) — the sheet's "With you" / "Served all" take exactly these lines.
const LIVE_UNITS = 'MAX(0, ol.units - ol.removed_units - ol.voided_units)';
const READY_LINES = `SELECT seating_id, SUM(n) AS n, COALESCE(SUM(units), 0) AS units, COALESCE(SUM(handed), 0) AS handed, GROUP_CONCAT(handed_id) AS handed_ids FROM (
  SELECT so.seating_id AS seating_id, 1 AS n, ${LIVE_UNITS} AS units, 0 AS handed, NULL AS handed_id
    FROM pass_ready_lines prl
    JOIN pass_orders po ON po.order_id = prl.order_id AND po.point_id = prl.point_id
    JOIN seating_orders so ON so.order_id = prl.order_id
    LEFT JOIN order_lines ol ON ol.order_item_id = prl.order_item_id
   WHERE prl.settled_at IS NULL AND po.ready_alert_id IS NOT NULL AND so.cancelled = 0
     AND so.seating_id IN (SELECT value FROM json_each(?))
     AND NOT EXISTS (SELECT 1 FROM handover_lines hx WHERE hx.order_item_id = prl.order_item_id AND hx.settled_at IS NULL)
  UNION ALL
  SELECT so.seating_id, 0, 0, ${LIVE_UNITS}, hl.order_item_id
    FROM handover_lines hl
    JOIN handovers h ON h.handover_id = hl.handover_id
    JOIN seating_orders so ON so.order_id = h.order_id
    JOIN order_lines ol ON ol.order_item_id = hl.order_item_id
   WHERE hl.settled_at IS NULL AND so.cancelled = 0 AND ol.served_at IS NULL
     AND so.seating_id IN (SELECT value FROM json_each(?))
) GROUP BY seating_id`;

/** Per asked seating with ready or handed lines: `{ ready_lines, ready_units, handed_units, handed_item_ids }` (no other mark); a seating with none is left out (02a: 0 / []). */
export const readyTileMarks: TileMarksReader = (db: Database.Database, seating_ids: string[]): Map<string, TileMarks> => {
  const out = new Map<string, TileMarks>();
  if (seating_ids.length === 0) return out;
  const ids = JSON.stringify(seating_ids);
  const rows = db.prepare(READY_LINES).all(ids, ids) as Array<{ seating_id: string; n: number; units: number; handed: number; handed_ids: string | null }>;
  for (const r of rows) if (r.n > 0 || r.handed > 0) out.set(r.seating_id, { reopened: false, check_printed_at: null, ready_lines: r.n, ready_units: r.units, handed_units: r.handed, handed_item_ids: r.handed_ids === null ? [] : r.handed_ids.split(',') });
  return out;
};
