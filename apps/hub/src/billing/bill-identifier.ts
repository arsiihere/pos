// ⚠️ 05 v1.0.47 R-Q3 (QA-8) and QA-12: a bill's identifier in the DB-40 form ("T4 + T5", "#53", "PARKING ABC-123
// SEDAN") read inside another statement — the duplicate-reference refusal names the bill that holds the reference,
// and the audit log names a bill subject — with no statement of its own: a correlated SQL fragment gives the facts as
// one JSON object, `billIdentifierOf` builds the text with the open-bills `deskIdentifier` (the one function).
import type { BillOrderType } from './commands/ensure-bill.js';
import { SEATING_TABLES_JSON, seatingTableIds } from './identifier.js';
import { deskIdentifier } from './queries/open-bills.js';

/**
 * SQL: the facts of bill `billIdExpr` as one JSON text, or NULL (no such bill): its order type, its seating's tables
 * (SEATING_TABLES_JSON, the primary table when none is listed) and its root order (the first order of its key, for a
 * takeaway / parking bill).
 */
export const BILL_IDENTIFIER_JSON = (billIdExpr: string): string => `(SELECT json_object('order_type', bi.order_type,
     'primary_table_id', si.primary_table_id, 'table_ids', json(${SEATING_TABLES_JSON('bi.seating_id')}),
     'root', json((SELECT json_object('order_type', r.order_type, 'token', r.token, 'car_number', r.car_number, 'car_type', r.car_type,
                    'business_date', r.business_date)
                  FROM orders r WHERE bi.table_key IS NOT NULL AND r.bill_key = bi.table_key ORDER BY r.placed_at, r.order_id LIMIT 1)))
   FROM bills bi LEFT JOIN seatings si ON si.seating_id = bi.seating_id WHERE bi.bill_id = ${billIdExpr})`;

interface Facts {
  order_type: BillOrderType;
  primary_table_id: string | null;
  table_ids: string[] | null;
  root: { order_type: string; token: number | null; car_number: string | null; car_type: string | null; business_date: string } | null;
}

/** The identifier from BILL_IDENTIFIER_JSON's text (≤ 40, deskIdentifier); null when the bill is unknown. Pure. */
export function billIdentifierOf(json: string | null, nameOf: ReadonlyMap<string, string>, today: string | null): string | null {
  if (json === null) return null;
  const f = JSON.parse(json) as Facts;
  const table_ids = f.primary_table_id === null ? [] : seatingTableIds(f.table_ids === null ? null : JSON.stringify(f.table_ids), f.primary_table_id);
  const root = f.root === null ? null : { ...f.root, order_type: f.root.order_type as BillOrderType };
  return deskIdentifier({ order_type: f.order_type, table_ids, root }, nameOf, today);
}

/**
 * ⚠️ 05 v1.0.80 QA19-30: the bill's seating is closed (cleaned): its tables are no longer listed (seating_tables holds
 * open seatings only), so the identifier names its primary table alone. A row that recorded the act's tables ("T4 + T5")
 * names those instead. Pure.
 */
export function seatingTablesGone(json: string | null): boolean {
  if (json === null) return false;
  const f = JSON.parse(json) as Facts;
  return f.primary_table_id !== null && (f.table_ids === null || f.table_ids.length === 0);
}

/** The config's table names by id (the open-bills `nameOf`). */
export function tableNamesOf(config: { floors: ReadonlyArray<{ tables: ReadonlyArray<{ table_id: string; name: string }> }> } | null): Map<string, string> {
  return new Map((config?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
}
