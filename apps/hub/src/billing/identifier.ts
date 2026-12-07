// ⚠️ 05 v1.0.44 DB-40 (owner 2026-11-29 DESK-BUILD fix 2, item 3): ONE display id for a dine-in bill's tables — the
// open-bills / bills-today row, the bill view head, the check bill and the receipt all read it ("T4 + T5" for a merged
// seating; on paper the kitchen bar's rule, `TABLE 4 + 5`, 03c SL-8). Pure.
import { tableLabel } from '../kds/details.js';
import { branchConfig } from '../sync/branch-config-holder.js';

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

/**
 * ⚠️ 05 v1.0.60 QA7-27 (R7-27): a seating bill's request card names ALL its tables, lock-safe ("T4 + T5"; names only,
 * ≤ 40) — the phone reads the same as the desk, never the primary table alone. Pure: the caller's own read carries the
 * tables (SEATING_TABLES_JSON → `seatingTableIds`).
 */
export function seatingCode(table_ids: readonly string[]): string {
  const tables = branchConfig()?.floors.flatMap((f) => f.tables) ?? [];
  return tablesIdentifier(table_ids, (t) => tables.find((x) => x.table_id === t)?.name).slice(0, 40);
}
