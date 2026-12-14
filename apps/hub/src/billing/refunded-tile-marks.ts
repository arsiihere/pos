import type Database from 'better-sqlite3';
import type { TileMarks, TileMarksReader } from '../tables/contracts.js';

// ⚠️ 02a v1.1.20 DN-58 (QA14-14 MAJOR, lead ruling 2026-12-08): the tablet says "Refunded", never "Paid · 1 coming",
// for a seating whose bill was returned in full. A second tile-marks reader of 05's tables (the T-4 pattern; 02a never
// reads them). `refunded` = the seating has a closed, non-absorbed bill, no open one, and every closed bill of it is
// returned in full: it has a return, and every unit of every live sale invoice was returned (units, not money: two
// partial credits round on their own, so a bill returned in two steps can keep Rs 1 of net while nothing is left on it —
// hostile H-11; the same test as the return's cancel, 03b v1.0.29 KQ14-1). Ids only. 1 statement for the whole list.
// ⚠️ 02a v1.1.30 DN-93 (QA22-5, lead "a refunded line doesn't count as coming"): + `refunded_unserved` — for each live,
// unserved food line of the seating with a return on it (02a's `unserved` filter): its live units minus the units still
// on the seating's live sale invoices (Σ invoiced − returned, at most the live units; not invoiced = all still coming).
// An items split adds its invoices' units, an equal split's invoices each carry the line: one guest's half back leaves
// the other's, so nothing is refunded until both are. Same statement (still 1 per reader).
const LIVE = '(ol.units - ol.removed_units - ol.voided_units)';
const REFUNDED = `SELECT s.seating_id AS seating_id,
       SUM(b.state <> 'closed') AS open_bills,
       COUNT(b.bill_id) AS bills,
       SUM(b.state = 'closed'
           AND EXISTS (SELECT 1 FROM bill_returns x WHERE x.bill_id = b.bill_id)
           AND NOT EXISTS (
             SELECT 1 FROM invoices i, json_each(i.doc_json, '$.lines') l
              WHERE i.bill_id = b.bill_id AND i.series = 'sale' AND i.credited_by IS NULL
                AND json_extract(l.value, '$.units') > COALESCE((SELECT SUM(rl.units) FROM bill_returns r JOIN bill_return_lines rl ON rl.return_id = r.return_id
                                                                  WHERE r.invoice_id = i.invoice_id AND rl.order_item_id = json_extract(l.value, '$.order_item_id')), 0))) AS refunded_bills,
       (SELECT COALESCE(SUM(${LIVE} - MIN(${LIVE}, MAX(0, COALESCE((
                 SELECT SUM(json_extract(il.value, '$.units') - COALESCE((SELECT SUM(rl.units) FROM bill_returns r JOIN bill_return_lines rl ON rl.return_id = r.return_id
                                                                          WHERE r.invoice_id = i.invoice_id AND rl.order_item_id = ol.order_item_id), 0))
                   FROM bills b2 JOIN invoices i ON i.bill_id = b2.bill_id, json_each(i.doc_json, '$.lines') il
                  WHERE b2.seating_id = s.seating_id AND b2.absorbed_into IS NULL AND i.series = 'sale' AND i.credited_by IS NULL
                    AND json_extract(il.value, '$.order_item_id') = ol.order_item_id), ${LIVE})))), 0)
          FROM seating_orders so JOIN order_lines ol ON ol.order_id = so.order_id
         WHERE so.seating_id = s.seating_id AND so.cancelled = 0 AND ol.served_at IS NULL AND ol.served_from_zone_id IS NULL
           AND ol.is_food = 1 AND ol.line_kind <> 'deal' AND ${LIVE} > 0
           AND EXISTS (SELECT 1 FROM bills b3 JOIN bill_returns r ON r.bill_id = b3.bill_id JOIN bill_return_lines rl ON rl.return_id = r.return_id
                        WHERE b3.seating_id = s.seating_id AND rl.order_item_id = ol.order_item_id)) AS refunded_unserved
  FROM seatings s
  JOIN (SELECT DISTINCT value AS seating_id FROM json_each(?)) j ON j.seating_id = s.seating_id
  JOIN bills b ON b.seating_id = s.seating_id AND b.absorbed_into IS NULL
 GROUP BY s.seating_id`;

export const refundedTileMarks: TileMarksReader = (db: Database.Database, seating_ids: string[]): Map<string, TileMarks> => {
  const out = new Map<string, TileMarks>();
  if (seating_ids.length === 0) return out;
  const rows = db.prepare(REFUNDED).all(JSON.stringify(seating_ids)) as Array<{ seating_id: string; open_bills: number; bills: number; refunded_bills: number; refunded_unserved: number }>;
  for (const r of rows) {
    const refunded = r.open_bills === 0 && r.bills > 0 && r.refunded_bills === r.bills;
    if (!refunded && r.refunded_unserved <= 0) continue;
    out.set(r.seating_id, { reopened: false, check_printed_at: null, ...(refunded ? { refunded: true } : {}), ...(r.refunded_unserved > 0 ? { refunded_unserved: r.refunded_unserved } : {}) });
  }
  return out;
};
