// 15 v0.3 §3.5: what the join commands and the query read about a petty cash entry and what is left of it. Read-only: no
// drawer, shift or petty cash row is ever written here.
import type Database from 'better-sqlite3';

/** O-31: what is left of an entry `e` = spent − its standing parts on bills that stand − what was said to be no goods. */
export const SPENT = `(CASE WHEN e.kind = 'advance' THEN e.spent_minor ELSE e.amount_minor END)`;
const PARTS = `(SELECT COALESCE(SUM(p.amount_minor), 0) FROM petty_joins j JOIN petty_join_parts p ON p.join_id = j.join_id JOIN supplier_bills b ON b.bill_id = p.bill_id
    WHERE j.entry_id = e.entry_id AND j.undone = 0 AND b.gone = 0)`;
const REST = `(SELECT COALESCE(SUM(j.rest_other), 0) FROM petty_joins j WHERE j.entry_id = e.entry_id AND j.undone = 0)`;
export const JOINED_AND_LEFT = `${PARTS} AS joined_minor, ${SPENT} - ${PARTS} - ${REST} AS left_minor`;
/** what was written with the entry: "Paid to", else its note */
export const WORDS = `(SELECT text FROM bill_texts t WHERE t.subject_id = e.entry_id AND t.field IN ('paid_to', 'note') ORDER BY t.field = 'paid_to' DESC LIMIT 1)`;

export interface PettyEntryNow {
  entry_id: string;
  kind: 'out' | 'in' | 'advance' | 'drop';
  supplier_id: string | null;
  settled_at: number | null;
  date: string;
  spent_minor: number | null;
  left_minor: number | null;
  /** who joined or undid something of it last */
  by: string | null;
  at: number | null;
}

/** 1 statement. */
export function pettyEntryNow(db: Database.Database, entry_id: string): PettyEntryNow | undefined {
  return db
    .prepare(
      `SELECT e.entry_id, e.kind, e.supplier_id, e.settled_at, s.business_date AS date, ${SPENT} AS spent_minor, ${JOINED_AND_LEFT}, l.by, l.at
         FROM petty_cash e JOIN shifts s ON s.shift_id = e.shift_id
         LEFT JOIN (SELECT CASE WHEN undone = 1 THEN undone_by ELSE actor_id END AS by, COALESCE(undone_at, at) AS at FROM petty_joins WHERE entry_id = @entry_id ORDER BY 2 DESC LIMIT 1) l
        WHERE e.entry_id = @entry_id`,
    )
    .get({ entry_id }) as PettyEntryNow | undefined;
}
