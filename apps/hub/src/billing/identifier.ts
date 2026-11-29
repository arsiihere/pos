// ⚠️ 05 v1.0.44 DB-40 (owner 2026-11-29 DESK-BUILD fix 2, item 3): ONE display id for a dine-in bill's tables — the
// open-bills / bills-today row, the bill view head, the check bill and the receipt all read it ("T4 + T5" for a merged
// seating; on paper the kitchen bar's rule, `TABLE 4 + 5`, 03c SL-8). Pure.
import { tableLabel } from '../kds/details.js';

/** The SQL fragment of a seating's tables in `seating_tables` order (joined_at, then table_id — 03b's order): a JSON array. */
export const SEATING_TABLES_JSON = (seatingIdExpr: string): string => `(SELECT json_group_array(st.table_id)
     FROM (SELECT st0.table_id FROM seating_tables st0 WHERE st0.seating_id = ${seatingIdExpr} ORDER BY st0.joined_at, st0.table_id) st)`;

/** A seating's tables from SEATING_TABLES_JSON; none listed (a CLOSED / cleaned seating) → its primary table alone. */
export function seatingTableIds(json: string | null | undefined, primary_table_id: string): string[] {
  const ids = JSON.parse(json ?? '[]') as string[];
  return ids.length === 0 ? [primary_table_id] : ids;
}

/** "T4 + T5": each table's label (`tableLabel` of its name, else its id) in the seating's order, joined by " + ". */
export function tablesIdentifier(table_ids: readonly string[], nameOf: (table_id: string) => string | undefined): string {
  return table_ids.map((t) => tableLabel(nameOf(t) ?? t)).join(' + ');
}
