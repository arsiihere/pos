// ⚠️ 05 v1.0.47 R-Q3 (QA-8) and QA-12: a bill's identifier in the DB-40 form ("T4 + T5", "#53", "PARKING ABC-123
// SEDAN") read inside another statement — the duplicate-reference refusal names the bill that holds the reference,
// and the audit log names a bill subject — with no statement of its own: a correlated SQL fragment gives the facts as
// one JSON object, `billIdentifierOf` builds the text with the open-bills `deskIdentifier` (the one function).
import { carriedSql } from '../kds/token-date.js';
import type { BillOrderType } from './commands/ensure-bill.js';
import { SEATING_TABLES_JSON, seatingTableIds } from './identifier.js';
import { deskIdentifier } from './queries/open-bills.js';

/**
 * ⚠️ 05 v1.0.81 QA21-31 (⚠️ 05 v1.0.83 QA19-30: shared with bills-today): SQL, the tables a CLOSED (cleaned) seating
 * `s` was cleaned with — its TableCleaned event's `table_ids` as JSON text — else NULL. A correlated read, no statement.
 */
export const CLEANED_TABLES_JSON = (s: string): string => `(SELECT json_extract(ev.payload, '$.table_ids') FROM events ev
        WHERE ${s}.state = 'CLOSED' AND ev.stream_type = 'table' AND ev.stream_id = ${s}.primary_table_id AND ev.event_type = 'TableCleaned'
          AND json_extract(ev.payload, '$.seating_id') = ${s}.seating_id ORDER BY ev.seq DESC LIMIT 1)`;

/**
 * SQL: the facts of bill `billIdExpr` as one JSON text, or NULL (no such bill): its order type, its seating's tables
 * (SEATING_TABLES_JSON, the primary table when none is listed) and its root order (the first order of its key, for a
 * takeaway / parking bill).
 */
export const BILL_IDENTIFIER_JSON = (billIdExpr: string): string => `(SELECT json_object('order_type', bi.order_type,
     'primary_table_id', si.primary_table_id, 'table_ids', json(${SEATING_TABLES_JSON('bi.seating_id')}),
     'cleaned_table_ids', json(${CLEANED_TABLES_JSON('si')}),
     'root', json((SELECT json_object('order_type', r.order_type, 'token', r.token, 'car_number', r.car_number, 'car_type', r.car_type,
                    'business_date', r.business_date, 'carried', ${carriedSql('r')})
                  FROM orders r WHERE bi.table_key IS NOT NULL AND r.bill_key = bi.table_key ORDER BY r.placed_at, r.order_id LIMIT 1)))
   FROM bills bi LEFT JOIN seatings si ON si.seating_id = bi.seating_id WHERE bi.bill_id = ${billIdExpr})`;

interface Facts {
  order_type: BillOrderType;
  primary_table_id: string | null;
  table_ids: string[] | null;
  /** ⚠️ 05 v1.0.81 QA21-31: a cleaned seating's tables, from its TableCleaned event (absent on an open seating) */
  cleaned_table_ids?: string[] | null;
  root: { order_type: string; token: number | null; car_number: string | null; car_type: string | null; business_date: string; carried?: number } | null;
}

/** The identifier from BILL_IDENTIFIER_JSON's text (≤ 40, deskIdentifier); null when the bill is unknown. Pure. */
export function billIdentifierOf(json: string | null, nameOf: ReadonlyMap<string, string>, today: string | null): string | null {
  if (json === null) return null;
  const f = JSON.parse(json) as Facts;
  // ⚠️ 05 v1.0.81 QA21-31: a cleaned seating names the tables it was cleaned with ("T9 + T10"), never its primary alone
  const listed = f.table_ids !== null && f.table_ids.length > 0 ? f.table_ids : (f.cleaned_table_ids ?? null);
  const table_ids = f.primary_table_id === null ? [] : seatingTableIds(listed === null ? null : JSON.stringify(listed), f.primary_table_id);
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
  return f.primary_table_id !== null && (f.table_ids === null || f.table_ids.length === 0) && (f.cleaned_table_ids == null || f.cleaned_table_ids.length === 0);
}

/** The config's table names by id (the open-bills `nameOf`). */
export function tableNamesOf(config: { floors: ReadonlyArray<{ tables: ReadonlyArray<{ table_id: string; name: string }> }> } | null): Map<string, string> {
  return new Map((config?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
}
