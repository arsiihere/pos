import { readFileSync } from 'node:fs';
import type Database from 'better-sqlite3';

// ⚠️ 12 v1.3 row Q-1 (a) (02b v1.0.69): hub migration 0048_orders_delivery (the next contiguous number on this lane;
// renumbered at merge). The rewind tests of earlier migrations go back to a pre-0048 hub with this helper (before
// undoing 0047): `orders` rebuilt again with the old CHECK, without the two per-type token indexes.

export const ORDERS_DELIVERY_MIGRATION = '0048_orders_delivery.sql';

const SQL = readFileSync(new URL(`../../src/db/migrations/${ORDERS_DELIVERY_MIGRATION}`, import.meta.url), 'utf8');

/** Undoes 0048's schema: the 0047-era `orders` (CHECK without 'delivery', no per-type token indexes). */
export function undoOrdersDelivery0048(db: Database.Database): void {
  const back = SQL.replace("CHECK (order_type IN ('dine_in','takeaway','parking','delivery'))", "CHECK (order_type IN ('dine_in','takeaway','parking'))")
    .replace(/CREATE INDEX orders_token_delivery[^;]*;/, '')
    .replace(/CREATE INDEX orders_token_other[^;]*;/, '')
    .replace("DELETE FROM projection_checkpoints WHERE projection = 'orders';", '');
  if (back === SQL) throw new Error('undoOrdersDelivery0048: the migration text changed');
  db.exec(back);
}

// ⚠️ 12 v1.3 §5 (task 6): hub migration 0049_delivery — undone before 0048 by the rewind tests.
export const DELIVERY_MIGRATION = '0049_delivery.sql';

/** Undoes 0049's schema: the nine projection tables and the hub-state delivery_texts (their indexes go with them). */
export function undoDelivery0049(db: Database.Database): void {
  db.exec(
    ['delivery_orders', 'delivery_keys', 'delivery_bills', 'delivery_invoices', 'delivery_trips', 'rider_settlements', 'rider_receivables', 'rider_receivable_moves', 'delivery_permits', 'delivery_texts']
      .map((t) => `DROP TABLE IF EXISTS ${t};`)
      .join(' '),
  );
}

/** Undoes 02q's 0058_guest_suggestions and 0057_table_qr: its tables and the new columns of orders and order_lines. */
function undoTableQr0057(db: Database.Database): void {
  db.exec(['qr_suggestion_shown', 'qr_carts', 'qr_members', 'qr_pauses', 'qr_bills', 'qr_party_joins', 'qr_parties', 'qr_visits', 'table_qr_codes'].map((t) => `DROP TABLE IF EXISTS ${t};`).join(' '));
  for (const [table, column] of [['orders', 'guest_member_id'], ['order_lines', 'wanted_g'], ['order_lines', 'suggested_from'], ['order_lines', 'guest_units_json']]) {
    if ((db.pragma(`table_info(${table})`) as Array<{ name: string }>).some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

/** Undoes 15 v0.3's 0056_petty_joins; `supplier_bills.petty_minor` goes with its table (0053). */
function undoPettyJoins0056(db: Database.Database): void {
  db.exec(['petty_joins', 'petty_join_parts', 'petty_since'].map((t) => `DROP TABLE IF EXISTS ${t};`).join(' '));
}

/** Undoes 15 v0.3's 0055_purchase_goods and 0054_purchase_orders. */
function undoPurchase0054(db: Database.Database): void {
  undoPettyJoins0056(db); // ⚠️ 15 v0.3 §5: 0056 first
  for (const [table, column] of [['inventory_moves', 'charged_qty'], ['inventory_receipts', 'for_order']]) {
    if ((db.pragma(`table_info(${table})`) as Array<{ name: string }>).some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
  db.exec(['purchase_fills', 'purchase_orders', 'purchase_order_lines', 'purchase_number'].map((t) => `DROP TABLE IF EXISTS ${t};`).join(' '));
  db.exec("DELETE FROM projection_checkpoints WHERE projection = 'purchase'"); // a real hub before 0054 has none
}

/** 12r v0.10 §5: undoes 0061_rider_money: its new tables and columns (the two ledger tables run again as they are). */
function undoRiderMoney0061(db: Database.Database): void {
  db.exec(['delivery_settled_orders', 'delivery_extra_cash', 'delivery_door_payments', 'door_payment_proofs', 'door_return_requests', 'rider_relay_keys' /* 0062 */, 'rider_track_chunks' /* 0063 */, 'delivery_door_returns' /* 0064 */].map((t) => `DROP TABLE IF EXISTS ${t};`).join(' '));
  for (const [table, columns] of [['rider_settlements', ['short_used_minor']], ['payment_verifications', ['charge', 'cashier_from', 'cashier_until', 'given_back_minor', 'cashier_minor']]] as const) {
    const cols = (db.pragma(`table_info(${table})`) as Array<{ name: string }>).map((c) => c.name);
    for (const c of columns) if (cols.includes(c)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${c}`);
  }
}

/**
 * ⚠️ 12r v0.9 §5: undoes 0060_rider_outcomes (its table and delivery_keys' two columns). 0059_rider_device and the
 * delivery_texts rebuild need no undo: they only widen CHECKs and run again as they are.
 */
function undoRiderOutcomes0060(db: Database.Database): void {
  undoRiderMoney0061(db); // 12r v0.10 §5: 0061 first
  db.exec('DROP TABLE IF EXISTS delivery_trip_orders');
  const cols = (db.pragma('table_info(delivery_keys)') as Array<{ name: string }>).map((c) => c.name);
  for (const c of ['rider_said', 'bag']) if (cols.includes(c)) db.exec(`ALTER TABLE delivery_keys DROP COLUMN ${c}`);
}

/** Undoes 14 v0.3's 0053_suppliers: its tables and petty_cash's two columns. */
function undoSuppliers0053(db: Database.Database): void {
  undoRiderOutcomes0060(db); // ⚠️ 12r v0.9 §5: 0060 first
  undoPurchase0054(db); // ⚠️ 15 v0.3 §5: 0054 first
  db.exec(['supplier_lines', 'supplier_bills', 'suppliers_added', 'supplier_day', 'supplier_texts', 'supplier_push'].map((t) => `DROP TABLE IF EXISTS ${t};`).join(' '));
  db.exec("DELETE FROM projection_checkpoints WHERE projection = 'suppliers'"); // a real hub before 0053 has none
  const cols = (db.pragma('table_info(petty_cash)') as Array<{ name: string }>).map((c) => c.name);
  for (const c of ['supplier_id', 'reverses_entry_id']) if (cols.includes(c)) db.exec(`ALTER TABLE petty_cash DROP COLUMN ${c}`);
}

/** Undoes 08 v1.4.6's 0051_inventory_reach: the opened days, the new columns and index of the 0043 tables. */
function undoInventoryReach0051(db: Database.Database): void {
  undoTableQr0057(db); // ⚠️ 02q §5.1: 0057 first
  undoSuppliers0053(db); // ⚠️ 14 v0.3 §5: then 0053
  // ⚠️ 08 v1.4.8 §5.2: then 0052
  db.exec('DROP TABLE IF EXISTS inventory_receipts');
  if ((db.pragma('table_info(inventory_item_cost)') as Array<{ name: string }>).some((c) => c.name === 'unpriced_qty')) db.exec('ALTER TABLE inventory_item_cost DROP COLUMN unpriced_qty');
  db.exec('DROP TABLE IF EXISTS inventory_opened_days; DROP INDEX IF EXISTS inventory_count_history_day;');
  for (const [table, column] of [['inventory_moves', 'business_date'], ['inventory_count_history', 'is_estimated'], ['inventory_count_history', 'reach_json'], ['inventory_day_sets', 'cooked_reach_json']]) {
    const cols = (db.pragma(`table_info(${table})`) as Array<{ name: string }>).map((c) => c.name);
    if (cols.includes(column!)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

/** Undoes 21 §4's 0067_order_changes: its table and the new columns. */
export function undoOrderChanges0067(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS order_change_drafts');
  const added = [['orders', ['first_placed_at', 'moved_to_order_id', 'moved_from_order_id']], ['order_lines', ['added_order_id', 'added_order_item_id', 'pack', 'served_as', 'price_minor', 'extra_price_minor', 'allocated_price_minor', 'option_prices_json']], ['delivery_orders', ['moved_to_order_id']]] as const;
  for (const [table, columns] of added) {
    const cols = (db.pragma(`table_info(${table})`) as Array<{ name: string }>).map((c) => c.name);
    for (const c of columns) if (cols.includes(c)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${c}`);
  }
}

// ⚠️ 12 v1.5 §5 (task 11a): hub migration 0050_delivery_design — undone before 0049 by the rewind tests.
export const DELIVERY_DESIGN_MIGRATION = '0050_delivery_design.sql';

/** Undoes 0050's schema: the area pauses and rider attendance tables, and delivery_keys' two new columns. */
export function undoDeliveryDesign0050(db: Database.Database): void {
  undoOrderChanges0067(db); // 21 §4: 0067 first
  undoInventoryReach0051(db); // ⚠️ 08 v1.4.6 §5.2: 0051 first
  db.exec('DROP TABLE IF EXISTS delivery_area_pauses; DROP TABLE IF EXISTS rider_attendance;');
  const cols = (db.pragma('table_info(delivery_keys)') as Array<{ name: string }>).map((c) => c.name);
  for (const c of ['pays_with_minor', 'came_back_at']) if (cols.includes(c)) db.exec(`ALTER TABLE delivery_keys DROP COLUMN ${c}`);
}
