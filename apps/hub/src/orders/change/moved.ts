import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import { SEATING_TABLES_JSON, tablesIdentifier } from '../../billing/identifier.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import type { OrderType } from '../contracts.js';

// 21 R-20, §4 "Late news": an order whose dishes all went to another one is not a cancelled order; who still asks for it is
// told where they are now. The chain is followed to its end (T7 → token 12 → T4).
const END = `WITH RECURSIVE way (id, n) AS (
    SELECT ?, 0 UNION ALL SELECT o.moved_to_order_id, w.n + 1 FROM way w JOIN orders o ON o.order_id = w.id WHERE o.moved_to_order_id IS NOT NULL
  )
  SELECT w.n, o.order_id, o.order_type, o.token, o.car_number, s.primary_table_id, ${SEATING_TABLES_JSON('s.seating_id')} AS table_ids
    FROM way w JOIN orders o ON o.order_id = w.id LEFT JOIN seating_orders so ON so.order_id = o.order_id LEFT JOIN seatings s ON s.seating_id = so.seating_id
   ORDER BY w.n DESC LIMIT 1`;

interface EndRow {
  n: number;
  order_id: string;
  order_type: OrderType;
  token: number | null;
  car_number: string | null;
  primary_table_id: string | null;
  table_ids: string;
}

function labelOf(r: EndRow): string {
  if (r.order_type === 'takeaway') return `#${r.token ?? 0}`;
  if (r.order_type === 'delivery') return `D${r.token ?? 0}`;
  if (r.order_type === 'parking') return r.car_number ?? '';
  const names = new Map((branchConfig()?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  const ids = JSON.parse(r.table_ids) as string[];
  return tablesIdentifier(ids.length > 0 ? ids : [r.primary_table_id ?? ''], (t) => names.get(t));
}

/** Where the dishes of an order are now: the end of its chain; `n` = how many changes away. 1 statement. */
function endOf(db: Database.Database, order_id: string): { n: number; at: MovedTo } | null {
  const r = db.prepare(END).get(order_id) as EndRow | undefined;
  return r === undefined ? null : { n: r.n, at: { to_order_id: r.order_id, order_type: r.order_type, label: labelOf(r) } };
}
export type MovedTo = { to_order_id: string; order_type: OrderType; label: string };
/** of an order that moved away; null for every other one */
export function movedTo(db: Database.Database, order_id: string): MovedTo | null {
  const end = endOf(db, order_id);
  return end === null || end.n === 0 ? null : end.at;
}
/** an order's own name for the log: "T7", "#12" */
export function nameOfOrder(db: Database.Database, order_id: string): { order_type: OrderType; label: string } {
  const { at } = endOf(db, order_id)!;
  return { order_type: at.order_type, label: at.label };
}

/** `409 ORDER_MOVED { to_order_id, order_type, label }`, or null for an order that did not move. `itself`: also for the last one of the chain. 1 statement. */
export function orderMoved(db: Database.Database, order_id: string, o: { itself?: boolean } = {}): DomainError | null {
  const end = endOf(db, order_id);
  if (end === null || (end.n === 0 && o.itself !== true)) return null;
  return new DomainError('ORDER_MOVED', { ...end.at });
}
