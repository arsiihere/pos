// 12r QA R-40: what an order costs, by method, for a door payment no phone showed a price for: as the last rider's settle priced
// it (`dues_json`), else as its open bill does now, else its cash price from its invoices. Nothing is refused by it.
import type Database from 'better-sqlite3';
import { keyCashDue } from '../billing/delivery-reads.js';

/** by `mode_id`, and `cash`; empty = not known */
export type OrderPrices = Record<string, number>;

const PRICES = `
SELECT k.root_order_id AS order_id, k.bill_key,
  (SELECT s.dues_json FROM delivery_settled_orders s WHERE s.root_order_id = k.root_order_id ORDER BY s.rowid DESC LIMIT 1) AS dues_json,
  (SELECT SUM(i.total_minor) FROM delivery_invoices i WHERE i.bill_key = k.bill_key AND i.dead = 0) AS invoiced
  FROM delivery_keys k WHERE k.root_order_id IN (SELECT value FROM json_each(?))`;

/** 1 statement, + 1 when an order was not settled by a rider; 0 for [] */
export function orderPrices(db: Database.Database, order_ids: readonly string[]): Map<string, OrderPrices> {
  if (order_ids.length === 0) return new Map();
  const rows = db.prepare(PRICES).all(JSON.stringify(order_ids)) as Array<{ order_id: string; bill_key: string; dues_json: string | null; invoiced: number | null }>; // 1
  const dues = keyCashDue(db, rows.filter((r) => r.dues_json === null).map((r) => r.bill_key)); // 0–1
  return new Map(
    rows.map((r): [string, OrderPrices] => {
      if (r.dues_json !== null) return [r.order_id, JSON.parse(r.dues_json) as OrderPrices];
      const now = dues.get(r.bill_key);
      if (now !== undefined && now.cash_due_minor > 0) return [r.order_id, { ...Object.fromEntries(now.dues_by_mode.map((d) => [d.mode_id, d.due_minor])), cash: now.cash_due_minor }];
      return [r.order_id, r.invoiced === null ? {} : { cash: r.invoiced }];
    }),
  );
}
export const priceIn = (prices: OrderPrices | undefined, mode_id: string | null): number | null => (mode_id === null ? undefined : prices?.[mode_id]) ?? prices?.['cash'] ?? null;
