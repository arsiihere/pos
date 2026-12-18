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
// ⚠️ 02a v1.1.32 DN-98 (QA24-4 MINOR): the open-Ready half is gone — the tile's Food ready (`ready_lines` /
// `ready_units`) is every dish done at the Pass, Ready tapped or not (02a `passReady`, engine memory), the sheet's "Ready
// at the Pass". This reader answers the hand-over only (still 1 statement).
const LIVE_UNITS = 'MAX(0, ol.units - ol.removed_units - ol.voided_units)';
const HANDED_LINES = `SELECT so.seating_id AS seating_id, COALESCE(SUM(${LIVE_UNITS}), 0) AS handed, GROUP_CONCAT(hl.order_item_id) AS handed_ids
    FROM handover_lines hl
    JOIN handovers h ON h.handover_id = hl.handover_id
    JOIN seating_orders so ON so.order_id = h.order_id
    JOIN order_lines ol ON ol.order_item_id = hl.order_item_id
   WHERE hl.settled_at IS NULL AND so.cancelled = 0 AND ol.served_at IS NULL
     AND so.seating_id IN (SELECT value FROM json_each(?))
   GROUP BY so.seating_id`;

/** Per asked seating with handed lines: `{ handed_units, handed_item_ids }` (no other mark); a seating with none is left out (02a: 0 / []). */
export const readyTileMarks: TileMarksReader = (db: Database.Database, seating_ids: string[]): Map<string, TileMarks> => {
  const out = new Map<string, TileMarks>();
  if (seating_ids.length === 0) return out;
  const rows = db.prepare(HANDED_LINES).all(JSON.stringify(seating_ids)) as Array<{ seating_id: string; handed: number; handed_ids: string | null }>;
  for (const r of rows) if (r.handed > 0) out.set(r.seating_id, { reopened: false, check_printed_at: null, handed_units: r.handed, handed_item_ids: r.handed_ids === null ? [] : r.handed_ids.split(',') });
  return out;
};
