import { readFileSync } from 'node:fs';
import type Database from 'better-sqlite3';

// ⚠️ 12 v1.3 row Q-1 (a) (02b v1.0.69): hub migration 0047_orders_delivery (the next contiguous number on this lane;
// renumbered at merge). The rewind tests of earlier migrations go back to a pre-0047 hub with this helper (before
// undoing 0046): `orders` rebuilt again with the old CHECK, without the two per-type token indexes.

export const ORDERS_DELIVERY_MIGRATION = '0047_orders_delivery.sql';

const SQL = readFileSync(new URL(`../../src/db/migrations/${ORDERS_DELIVERY_MIGRATION}`, import.meta.url), 'utf8');

/** Undoes 0047's schema: the 0046-era `orders` (CHECK without 'delivery', no per-type token indexes). */
export function undoOrdersDelivery0047(db: Database.Database): void {
  const back = SQL.replace("CHECK (order_type IN ('dine_in','takeaway','parking','delivery'))", "CHECK (order_type IN ('dine_in','takeaway','parking'))")
    .replace(/CREATE INDEX orders_token_delivery[^;]*;/, '')
    .replace(/CREATE INDEX orders_token_other[^;]*;/, '')
    .replace("DELETE FROM projection_checkpoints WHERE projection = 'orders';", '');
  if (back === SQL) throw new Error('undoOrdersDelivery0047: the migration text changed');
  db.exec(back);
}
