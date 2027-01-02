import { DELIVERY_MIGRATION, ORDERS_DELIVERY_MIGRATION, undoDelivery0049, undoDeliveryDesign0050, undoOrdersDelivery0048 } from '../db/orders-delivery-0048';
import { OWNER_VIEW_MIGRATION, undoOwnerView0045 } from '../db/owner-view-0045';
import { CUSTOMERS_MIGRATION, undoCustomers0047 } from '../db/customers-0047';
import { INVOICE_FLOORS_MIGRATION, undoInvoiceFloors0046 } from '../db/invoice-floors-0046';
// 08 v1.4 Part C §10.3 test 36 (02b row O-3, §5.1): order_lines.added_seq = the seq of the ItemAdded copy order_lines
// keeps (the first by seq). Filled by applyAdded's existing INSERT (no new statement); a pre-0042 database gets it from
// the refold 0042 forces (orders checkpoint deleted).
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../../src/db/connection';
import { runMigrations } from '../../src/db/migrate';
import { registerHubProjections } from '../../src/lib/boot';
import { fixedClock, T } from '../../src/lib/clock';
import { createProjectionRegistry } from '../../src/projections/registry';
import { INVENTORY_MIGRATION, undoInventory0043 } from '../db/inventory-0043';
import { SERVED_REFUNDED_MIGRATION, undoServedRefunded0044 } from '../db/served-refunded-0044';
import { SALE_COST_MIGRATION, undoSaleCost0042 } from '../db/sale-cost-0042';
import { freshDb } from '../helpers/db';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { append, appendOrder, FX, openDay, openSeating } from '../kds/fixtures';
import { setZoneStock } from '../orders/fixtures';

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));

const firstAddedSeqs = (db: Database.Database): Map<string, number> =>
  new Map(
    (db.prepare("SELECT json_extract(payload, '$.order_item_id') AS id, MIN(seq) AS seq FROM events WHERE event_type = 'ItemAdded' GROUP BY id").all() as Array<{ id: string; seq: number }>).map((r) => [r.id, r.seq]),
  );
const storedSeqs = (db: Database.Database): Map<string, number | null> =>
  new Map((db.prepare('SELECT order_item_id, added_seq FROM order_lines').all() as Array<{ order_item_id: string; added_seq: number | null }>).map((r) => [r.order_item_id, r.added_seq]));

describe('[08c #36] order_lines.added_seq (02b O-3)', () => {
  const cleanups: Array<() => void | Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function hubWithOrders(): Promise<TestHub> {
    const hub = await createTestHub({ provisioned: true });
    cleanups.push(() => hub.close());
    openDay(hub, { stock: { [FX.stock]: 100_000 } });
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'K', item_id: FX.piece }, { order_item_id: 'R', option_id: FX.option, parent_order_item_id: 'K' }] });
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'D', deal_id: FX.deal }, { order_item_id: 'P1', deal_part_id: FX.dealParts[0], parent_order_item_id: 'D' }, { order_item_id: 'N', item_id: FX.naan }] });
    return hub;
  }

  it('[08c #36] a new line gets added_seq from the live fold: the seq of its ItemAdded', async () => {
    const hub = await hubWithOrders();
    const db = hub.deps.db;
    const stored = storedSeqs(db);
    expect([...stored.keys()].sort()).toEqual(['D', 'K', 'N', 'P1', 'R']);
    for (const [id, seq] of firstAddedSeqs(db)) expect(stored.get(id), id).toBe(seq);
  });

  it('[08c #36] a duplicate ItemAdded (same id, later seq, another order) leaves added_seq unchanged', async () => {
    const hub = await hubWithOrders();
    const db = hub.deps.db;
    const before = storedSeqs(db).get('N');
    const copy = JSON.parse(db.prepare("SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = 'N'").pluck().get() as string) as Record<string, unknown>;
    const other = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'X', item_id: FX.naan }] }).order_id;
    const [dup] = append(hub, [{ stream_type: 'order', stream_id: other, event_type: 'ItemAdded', payload: { ...copy, order_id: other } }]);
    expect(dup!.seq).toBeGreaterThan(before!);
    expect(storedSeqs(db).get('N')).toBe(before);
    expect(db.prepare("SELECT order_id FROM order_lines WHERE order_item_id = 'N'").pluck().get()).not.toBe(other);
  });

  const rowsOf = (db: Database.Database) => ({
    orders: db.prepare('SELECT * FROM orders ORDER BY order_id').all(),
    order_lines: db.prepare('SELECT * FROM order_lines ORDER BY order_item_id').all(),
    zone_stock: db.prepare('SELECT * FROM zone_stock ORDER BY zone_id, item_id').all(),
  });

  it('[08c #36] a pre-0042 database: 0042 adds the column and indexes and deletes the orders checkpoint; the refold fills every line', async () => {
    const hub = await hubWithOrders();
    // review: the log also holds a cross-order duplicate ItemAdded and a zone-served line before the snapshot
    const copyOfN = JSON.parse(hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = 'N'").pluck().get() as string) as Record<string, unknown>;
    const other = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'X', item_id: FX.naan }] }).order_id;
    append(hub, [{ stream_type: 'order', stream_id: other, event_type: 'ItemAdded', payload: { ...copyOfN, order_id: other } }]);
    setZoneStock(hub, FX.zone, FX.zoneItem, 10);
    openSeating(hub, { table_id: FX.zoneTable, seating_id: 'SEAT_Z' });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_Z', lines: [{ order_item_id: 'Z', item_id: FX.zoneItem, from_zone: true }] });
    expect(hub.deps.db.prepare("SELECT served_from_zone_id FROM order_lines WHERE order_item_id = 'Z'").pluck().get()).toBe(FX.zone);
    expect(hub.deps.db.prepare('SELECT on_hand FROM zone_stock WHERE zone_id = ? AND item_id = ?').pluck().get(FX.zone, FX.zoneItem)).toBe(9);
    const live = storedSeqs(hub.deps.db);
    const liveRows = rowsOf(hub.deps.db);
    const { dir, cleanup } = freshDb();
    cleanups.push(cleanup);
    const file = `${dir}/copy.sqlite`;
    hub.deps.db.prepare('VACUUM INTO ?').run(file);
    const copy = openDb(file);
    cleanups.push(() => { copy.close(); });
    undoDeliveryDesign0050(copy); // ⚠️ 12 v1.5 §5: 0050 first
    undoDelivery0049(copy); // ⚠️ 12 v1.3 §5: 0049 first
    undoOrdersDelivery0048(copy); // ⚠️ 12 v1.3 Q-1 (a): 0048 first
    undoCustomers0047(copy); // ⚠️ 13 v1.1 §5: 0047 runs after it (undone first)
    undoInvoiceFloors0046(copy); // 05 v1.0.97 B-1: 0046 runs after it (undone first)
    undoOwnerView0045(copy); // 07 §5.1: 0045 runs after it (undone first)
    undoServedRefunded0044(copy); // ⚠️ 02b v1.0.58 DN-B78: 0044 runs after it (undone first)
    undoInventory0043(copy); // 08d §5.2: 0043 runs after it (undone first)
    undoSaleCost0042(copy);
    copy.prepare('DELETE FROM migration_checksums WHERE version >= 42').run();
    copy.pragma('user_version = 41');
    const others = copy.prepare("SELECT * FROM projection_checkpoints WHERE projection NOT IN ('orders', 'inventory', 'delivery', 'audit') ORDER BY projection").all();

    expect(await runMigrations(copy, { dir: migrations, clock: fixedClock(T) })).toEqual({ from: 41, to: 67, applied: [SALE_COST_MIGRATION, INVENTORY_MIGRATION, SERVED_REFUNDED_MIGRATION, OWNER_VIEW_MIGRATION, INVOICE_FLOORS_MIGRATION, CUSTOMERS_MIGRATION, ORDERS_DELIVERY_MIGRATION, DELIVERY_MIGRATION, '0050_delivery_design.sql', '0051_inventory_reach.sql', '0052_inventory_bills.sql', '0053_suppliers.sql', '0054_purchase_orders.sql', '0055_purchase_goods.sql', '0056_petty_joins.sql', '0057_table_qr.sql', '0058_guest_suggestions.sql', '0059_rider_device.sql', '0060_rider_outcomes.sql', '0061_rider_money.sql', '0062_rider_relay_keys.sql', '0063_rider_track.sql', '0064_door_returns.sql', '0065_door_payments_per_trip.sql', '0066_door_photo_due.sql', '0067_order_lines_taken_back.sql'] }); // ⚠️ 12 v1.3: + 0048 // ⚠️ 13 v1.1 §5: + 0047; // ⚠️ 02b v1.0.58 DN-B78: + 0044
    expect(copy.prepare("SELECT COUNT(*) FROM projection_checkpoints WHERE projection = 'orders'").pluck().get()).toBe(0);
    expect(copy.prepare("SELECT * FROM projection_checkpoints WHERE projection <> 'orders' ORDER BY projection").all()).toEqual(others); // ⚠️ 08 v1.4.6 §5.2: 0051 deletes the inventory checkpoint too; ⚠️ 12r v0.9 §5: 0060 the delivery one, v0.10: 0061 the audit one
    expect([...storedSeqs(copy).values()].every((v) => v === null)).toBe(true); // no data UPDATE: the refold fills it
    const indexes = copy.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").pluck().all() as string[];
    expect(indexes).toEqual(expect.arrayContaining(['order_lines_added_seq', 'orders_not_day_closed']));
    expect(copy.prepare("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'sale_line_costs'").pluck().get()).toBe(1);

    const projections = createProjectionRegistry();
    registerHubProjections(projections);
    projections.catchUp(copy, hub.deps.config.provisioned!.branch_id);
    const refolded = storedSeqs(copy);
    expect(refolded).toEqual(live);
    for (const [id, seq] of firstAddedSeqs(copy)) expect(refolded.get(id), id).toBe(seq);
    expect(rowsOf(copy)).toEqual(liveRows); // the refold rebuilds orders / order_lines / zone_stock exactly
  });

  it('[08c §5.1] sale_line_costs CHECKs; read 1 / the day-close sweep use the new indexes (EXPLAIN QUERY PLAN)', async () => {
    const { db, cleanup } = freshDb();
    cleanups.push(cleanup);
    await runMigrations(db, { dir: migrations, clock: fixedClock(T) });
    const ins = db.prepare('INSERT INTO sale_line_costs (order_item_id, order_id, quantity, recipe_ids_json, line_cost_minor, cost_status, costed_seq, trigger) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    ins.run('L1', 'O1', 1, '{}', 10, 'costed', 5, 'bill_close');
    expect(() => ins.run('L2', 'O1', 1, '{}', 10, 'unknown', 5, 'bill_close')).toThrow(/CHECK/);
    expect(() => ins.run('L3', 'O1', 1, '{}', 10, 'costed', 5, 'reopen')).toThrow(/CHECK/);
    expect(() => ins.run('L1', 'O1', 1, '{}', 10, 'costed', 6, 'day_close')).toThrow(/UNIQUE/);
    const plan = (sql: string): string => (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>).map((r) => r.detail).join(' | ');
    expect(plan('SELECT order_item_id FROM order_lines WHERE added_seq > 1 AND added_seq < 9')).toContain('order_lines_added_seq');
    expect(plan('SELECT order_id FROM orders WHERE day_closed_at IS NULL')).toContain('orders_not_day_closed');
  });
});
