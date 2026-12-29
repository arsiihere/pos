// 14 v0.3 P-32, P-34: the suppliers' part of the owner push (07 §7.2 row O-1): new suppliers that the snapshot does not
// carry yet, the lines after the last one the cloud confirmed, and the hub's last line. The bank reference stays here.
import { SUPPLIER_PUSH_MAX_LINES, type SupplierAck, type SupplierPushLine } from '@pos/events';
import { withoutPhone } from '@pos/domain';
import type Database from 'better-sqlite3';
import { branchConfig } from '../sync/branch-config-holder.js';
import { supplierToday } from './page.js';
import { LINE_REASON } from './reads.js';

export interface SupplierPart {
  /** ready for the body, one entry each */
  added: string[];
  lines: string[];
  head: string | null;
}

// P-7, 08e P7B-05: a line written between two days counts for the next one (P-46), but was written on its own day
const LINES = `SELECT l.*, CASE WHEN d.seq < l.seq THEN json_extract(d.payload, '$.business_date') END AS business_date,
    COALESCE((SELECT text FROM supplier_texts t WHERE t.subject_id = l.entry_id AND t.field = 'note'), ${LINE_REASON}) AS note,
    (SELECT text FROM supplier_texts t WHERE t.subject_id = l.entry_id AND t.field = 'what') AS what
  FROM supplier_lines l LEFT JOIN events d ON d.event_id = l.business_day_id
 WHERE (l.seq, l.line_no) > (SELECT COALESCE(MAX(acked_seq), 0), COALESCE(MAX(acked_line_no), -1) FROM supplier_push WHERE generation = ?)
 ORDER BY l.seq, l.line_no LIMIT ${SUPPLIER_PUSH_MAX_LINES}`;

type Raw = Omit<SupplierPushLine, 'line_id' | 'written_on' | 'picks' | 'approved' | 'drawer'> & { shift_id: string | null; seq: number; line_no: number; business_date: string | null; picks_json: string; approved: number };

const wire = (r: Raw): SupplierPushLine => ({
  line_id: `${r.seq}:${r.line_no}`,
  supplier_id: r.supplier_id,
  kind: r.kind,
  debt_minor: r.debt_minor,
  date: r.date,
  recorded_at: r.recorded_at,
  written_on: r.business_date ?? supplierToday(null, r.recorded_at),
  actor_id: r.actor_id,
  source: r.source,
  entry_id: r.entry_id,
  undoes_entry_id: r.undoes_entry_id,
  undoes_kind: r.undoes_kind,
  bill_id: r.bill_id,
  bill_date: r.bill_date,
  settle: r.settle,
  amount_minor: r.amount_minor,
  picks: JSON.parse(r.picks_json) as string[],
  reason: r.reason,
  approved: r.approved === 1,
  corrects_entry_id: r.corrects_entry_id,
  drawer: r.shift_id !== null,
  note: withoutPhone(r.note)?.slice(0, 200) ?? null,
  what: withoutPhone(r.what),
});

/** 3 statements. A reset gives a new generation, and the lines start again. */
export function supplierPart(db: Database.Database, generation: number): SupplierPart {
  const known = new Set((branchConfig()?.suppliers ?? []).map((s) => s.supplier_id));
  const added = (db.prepare('SELECT supplier_id, name FROM suppliers_added ORDER BY seq').all() as Array<{ supplier_id: string; name: string }>).filter((s) => !known.has(s.supplier_id));
  const lines = (db.prepare(LINES).all(String(generation)) as Raw[]).map(wire);
  const head = db.prepare("SELECT seq || ':' || line_no FROM supplier_lines ORDER BY seq DESC, line_no DESC LIMIT 1").pluck().get() as string | undefined;
  return { added: added.map((s) => JSON.stringify(s)), lines: lines.map((l) => JSON.stringify(l)), head: head ?? null };
}

/** The cloud holds every line up to this one. 1 statement, none when it took nothing. */
export function keepSupplierAck(db: Database.Database, generation: number, ack: SupplierAck | undefined): void {
  const at = ack?.up_to?.split(':').map(Number);
  if (at === undefined) return;
  db.prepare(
    `INSERT INTO supplier_push (one, generation, acked_seq, acked_line_no) VALUES (1, ?, ?, ?)
     ON CONFLICT (one) DO UPDATE SET generation = excluded.generation, acked_seq = excluded.acked_seq, acked_line_no = excluded.acked_line_no`,
  ).run(String(generation), at[0], at[1]);
}
