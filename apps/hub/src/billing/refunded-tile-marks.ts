import type Database from 'better-sqlite3';
import type { TileMarks, TileMarksReader } from '../tables/contracts.js';

// ⚠️ 02a v1.1.20 DN-58 (QA14-14 MAJOR, lead ruling 2026-12-08): the tablet says "Refunded", never "Paid · 1 coming",
// for a seating whose bill was returned in full. A second tile-marks reader of 05's tables (the T-4 pattern; 02a never
// reads them). `refunded` = the seating has a closed, non-absorbed bill, no open one, and every closed bill of it is
// returned in full: it has a return, and every unit of every live sale invoice was returned (units, not money: two
// partial credits round on their own, so a bill returned in two steps can keep Rs 1 of net while nothing is left on it —
// hostile H-11; the same test as the return's cancel, 03b v1.0.29 KQ14-1). Ids only. 1 statement for the whole list.
const REFUNDED = `SELECT s.seating_id AS seating_id,
       SUM(b.state <> 'closed') AS open_bills,
       COUNT(b.bill_id) AS bills,
       SUM(b.state = 'closed'
           AND EXISTS (SELECT 1 FROM bill_returns x WHERE x.bill_id = b.bill_id)
           AND NOT EXISTS (
             SELECT 1 FROM invoices i, json_each(i.doc_json, '$.lines') l
              WHERE i.bill_id = b.bill_id AND i.series = 'sale' AND i.credited_by IS NULL
                AND json_extract(l.value, '$.units') > COALESCE((SELECT SUM(rl.units) FROM bill_returns r JOIN bill_return_lines rl ON rl.return_id = r.return_id
                                                                  WHERE r.invoice_id = i.invoice_id AND rl.order_item_id = json_extract(l.value, '$.order_item_id')), 0))) AS refunded_bills
  FROM seatings s
  JOIN (SELECT DISTINCT value AS seating_id FROM json_each(?)) j ON j.seating_id = s.seating_id
  JOIN bills b ON b.seating_id = s.seating_id AND b.absorbed_into IS NULL
 GROUP BY s.seating_id`;

export const refundedTileMarks: TileMarksReader = (db: Database.Database, seating_ids: string[]): Map<string, TileMarks> => {
  const out = new Map<string, TileMarks>();
  if (seating_ids.length === 0) return out;
  const rows = db.prepare(REFUNDED).all(JSON.stringify(seating_ids)) as Array<{ seating_id: string; open_bills: number; bills: number; refunded_bills: number }>;
  for (const r of rows) if (r.open_bills === 0 && r.bills > 0 && r.refunded_bills === r.bills) out.set(r.seating_id, { reopened: false, check_printed_at: null, refunded: true });
  return out;
};
