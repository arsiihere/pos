// 14 v0.3: the reads that the commands, the queries and the push share about a supplier's page.
import type { SupplierLine, SupplierSettle } from '@pos/domain';
import type Database from 'better-sqlite3';

/** A line as the hub keeps it: the domain's line and what only the hub shows. */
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

/** One supplier's lines, or everybody's, as written. 1 statement. */
export function linesOf(db: Database.Database, supplier_id?: string): HubSupplierLine[] {
  const where = supplier_id === undefined ? '' : 'WHERE supplier_id = ?';
  const rows = db.prepare(`SELECT * FROM supplier_lines ${where} ORDER BY seq, line_no`).all(...(supplier_id === undefined ? [] : [supplier_id])) as Raw[];
  return rows.map(toLine);
}
