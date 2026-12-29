// 14 v0.3: the reads that the commands, the queries and the push share about a supplier's page.
import { settleBills, type SupplierLine, type SupplierSettle } from '@pos/domain';
import type Database from 'better-sqlite3';

/** A line as the hub keeps it: the domain's line and what only the hub shows. */
/**
 * P-33: 08's own reason (a changed amount, an undone or a corrected delivery) stands in its event, for a correction in the
 * reversal written just before it; 14's own notes are in `supplier_texts`. `l` = the line.
 */
export const REASON_08 = `(SELECT COALESCE(CASE WHEN e.event_type = 'GoodsReceived' THEN NULL ELSE json_extract(e.payload, '$.note') END, json_extract(r.payload, '$.note'))
    FROM events e LEFT JOIN events r ON e.event_type = 'GoodsReceived' AND r.branch_id = e.branch_id AND r.seq = e.seq - 1 AND r.event_type = 'InventoryEntryReversed'
     AND json_extract(r.payload, '$.reversed_event_id') = json_extract(e.payload, '$.replaces_event_id')
   WHERE e.event_id = l.entry_id AND l.kind IN ('undone', 'amount_changed', 'moved_out'))`;

export interface HubSupplierLine extends SupplierLine {
  seq: number;
  supplier_id: string;
  recorded_at: number;
  business_day_id: string | null;
  actor_id: string | null;
  source: 'counter' | 'owner' | 'bank' | null;
  undoes_kind: string | null;
  reason: 'sent_back' | 'let_off' | null;
  shift_id: string | null;
  approved: boolean;
  corrects_entry_id: string | null;
}

type Raw = Omit<HubSupplierLine, 'line_id' | 'picks' | 'approved' | 'settle'> & { line_no: number; picks_json: string; approved: number; settle: string | null };

const toLine = ({ line_no, picks_json, approved, settle, ...r }: Raw): HubSupplierLine => ({
  ...r,
  line_id: `${r.seq}:${line_no}`,
  settle: settle as SupplierSettle | null,
  picks: JSON.parse(picks_json) as string[],
  approved: approved === 1,
});

/** The lines of one supplier, of some, or of everybody, as written. 1 statement. */
export function linesOf(db: Database.Database, supplier_id?: string | readonly string[]): HubSupplierLine[] {
  const where = supplier_id === undefined ? '' : typeof supplier_id === 'string' ? 'WHERE supplier_id = ?' : 'WHERE supplier_id IN (SELECT value FROM json_each(?))';
  const of = supplier_id === undefined ? [] : [typeof supplier_id === 'string' ? supplier_id : JSON.stringify(supplier_id)];
  const rows = db.prepare(`SELECT * FROM supplier_lines ${where} ORDER BY seq, line_no`).all(...of) as Raw[];
  return rows.map(toLine);
}

/** The same lines, supplier by supplier. */
export function bySupplier(lines: readonly HubSupplierLine[]): Map<string, HubSupplierLine[]> {
  const out = new Map<string, HubSupplierLine[]>();
  for (const l of lines) {
    const own = out.get(l.supplier_id);
    if (own === undefined) out.set(l.supplier_id, [l]);
    else own.push(l);
  }
  return out;
}

export interface DeliveryBill {
  bill_id: string;
  supplier_id: string | null;
  settle: SupplierSettle;
  sent_back_minor: number;
  paid_minor: number;
}

/** 08 row I-2: the bills of some deliveries as they stand, with what is paid of each. 2 statements. */
export function deliveryBills(db: Database.Database, receipt_event_ids: readonly string[]): Map<string, DeliveryBill> {
  const rows = db
    .prepare('SELECT receipt_event_id, bill_id, supplier_id, settle, sent_back_minor FROM supplier_bills WHERE gone = 0 AND receipt_event_id IN (SELECT value FROM json_each(?))')
    .all(JSON.stringify(receipt_event_ids)) as Array<Omit<DeliveryBill, 'paid_minor'> & { receipt_event_id: string }>;
  const paid = new Map<string, number>();
  const suppliers = [...new Set(rows.flatMap((r) => (r.supplier_id === null ? [] : [r.supplier_id])))];
  for (const lines of bySupplier(linesOf(db, suppliers)).values()) for (const p of settleBills(lines).paid) paid.set(p.bill_id, (paid.get(p.bill_id) ?? 0) + p.amount_minor);
  return new Map(rows.map(({ receipt_event_id, ...b }) => [receipt_event_id, { ...b, paid_minor: paid.get(b.bill_id) ?? 0 }]));
}
