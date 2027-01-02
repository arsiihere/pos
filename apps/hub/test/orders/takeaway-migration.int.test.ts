import { undoDelivery0049, undoDeliveryDesign0050, undoOrdersDelivery0048 } from '../db/orders-delivery-0048';
import { undoOwnerView0045 } from '../db/owner-view-0045';
import { undoCustomers0047 } from '../db/customers-0047';
import { INVOICE_FLOORS_MIGRATION, undoInvoiceFloors0046 } from '../db/invoice-floors-0046';
import { undoSaleCost0042 } from '../db/sale-cost-0042';
import { undoInventory0043 } from '../db/inventory-0043';
import { undoServedRefunded0044 } from '../db/served-refunded-0044';
import { undoOrderLinesServedBy0041 } from '../db/served-by-0041';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { runMigrations } from '../../src/db/migrate';
import { fixedClock, T } from '../../src/lib/clock';
import { ORDERS_EVENT_TYPES } from '../../src/orders/projection';
import { dropBillingDesk0030 } from '../db/billing-0023';
import { freshDb } from '../helpers/db';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { append, appendOrder, FX, openDay, openSeating } from '../kds/fixtures';
import { BILLING_EVENT_TYPES } from '../../src/billing/projections/billing';
import { inventoryProjection } from '../../src/inventory/projections/inventory';
import { auditProjection } from '../../src/audit/projection'; // 12r v0.10 §5: 0061 deletes the audit checkpoint
import { suppliersProjection } from '../../src/suppliers/projection';
import { DELIVERY_EVENT_TYPES } from '../../src/delivery/projection'; // ⚠️ 12r v0.9 §5: 0060 deletes the delivery checkpoint
import { undoInvoiceTaxes0033 } from '../db/invoice-taxes-0033';
import { undoBillPrintTotal0034 } from '../db/bill-print-total-0034';
import { undoCardMethods0035 } from '../db/card-methods-0035';
import { undoBillHolds0037 } from '../db/bill-holds-0037';
import { undoOrdersHeld0038 } from '../db/orders-held-0038';
import { undoOrdersReadyAt0039 } from '../db/orders-ready-at-0039';
import { undoConfigApplied0040 } from '../db/config-applied-0040';
import { bootProvisioned } from '../helpers/provisioned-db';
import { createDb } from '../helpers/db';

// 02b v1.0.25 §5 (R1, R3, R4, R9; run 2 R2-M-6; run 3 R3-M-1, R3-M-8; verify V-04; plan B1-2), test 65: hub migration
// 0029_orders_takeaway adds the eight takeaway / approval columns, the group tracking cutoff and three indexes, and
// deletes the `orders` checkpoint, so the next boot refolds from seq 0 (00 v1.10 H-2). Folds: OrderPlaced →
// pickup_at_ms; OrderBoosted → pickup_boosted for a pickup order (the time kept); OrderContactSet → phone_key;
// ItemAdded → option_id, deal_part_id, option_refs_json. (UnpaidHandoverApproved / OpenOrderBillChanged fill and clear
// the approval columns: plan U-1.)

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const MIGRATION = '0029_orders_takeaway.sql';
const NEW_ORDER_COLUMNS = ['pickup_at_ms', 'pickup_boosted', 'phone_key', 'unpaid_handover_approved_at', 'unpaid_handover_approved_due_minor', 'tracking_close_cutoff_ms'];
const NEW_LINE_COLUMNS = ['option_id', 'deal_part_id', 'option_refs_json'];
const NEW_INDEXES = ['orders_open_takeaway_paid', 'orders_phone', 'orders_placed'];

const checkpoint = (db: Database.Database, projection: string) => db.prepare('SELECT last_seq FROM projection_checkpoints WHERE projection = ?').pluck().get(projection) as number | undefined;
const columns = (db: Database.Database, table: string) => (db.pragma(`table_info(${table})`) as Array<{ name: string; type: string; notnull: number; dflt_value: string | null }>);
const orderRows = (db: Database.Database) => db.prepare('SELECT * FROM orders ORDER BY order_id').all() as Array<Record<string, unknown>>;
const lineRows = (db: Database.Database) => db.prepare('SELECT * FROM order_lines ORDER BY order_item_id').all() as Array<Record<string, unknown>>;

/** A pickup takeaway with a contact and a Boost, a plain takeaway, and a dine-in order with an option child and a deal. */
function someOrders(hub: TestHub): { pickup: string; plain: string; pickupAt: number } {
  openDay(hub, { stock: { [FX.stock]: 100_000 } });
  const pickupAt = hub.clock.branchNow() + 3_600_000;
  const pickup = appendOrder(hub, { order_type: 'takeaway', pickup_at_ms: pickupAt, lines: [{ order_item_id: 'TP', item_id: FX.naan }] }).order_id;
  append(hub, [{ stream_type: 'order', stream_id: pickup, event_type: 'OrderContactSet', payload: { order_id: pickup, customer_name: 'Ali', phone: '03001234567' } }]);
  append(hub, [{ stream_type: 'order', stream_id: pickup, event_type: 'OrderBoosted', payload: { order_id: pickup } }]);
  const plain = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'TN', item_id: FX.naan }] }).order_id;
  append(hub, [{ stream_type: 'order', stream_id: plain, event_type: 'OrderBoosted', payload: { order_id: plain } }]); // no pickup: not a pickup boost
  append(hub, [{ stream_type: 'order', stream_id: plain, event_type: 'OrderContactSet', payload: { order_id: plain, customer_name: 'Sara', phone: null } }]); // #64: no phone → no key
  // ⚠️ 02b v1.0.25 #65 approval half (U-1, D2): a named approval with its amount on `plain`; one on `pickup`, then its
  // effective clear (OpenOrderBillChanged's decided subset).
  append(hub, [{ stream_type: 'order', stream_id: plain, event_type: 'UnpaidHandoverApproved', payload: { order_id: plain, alert_id: 'AL_PLAIN', approved_by_staff_id: 'S_MGR', due_minor: 50_000 } }]);
  append(hub, [{ stream_type: 'order', stream_id: pickup, event_type: 'UnpaidHandoverApproved', payload: { order_id: pickup, alert_id: 'AL_PICK', approved_by_staff_id: 'S_MGR', due_minor: 40_000 } }]);
  append(hub, [{ stream_type: 'order', stream_id: pickup, event_type: 'OpenOrderBillChanged', payload: { order_ids: [pickup], approval_cleared_order_ids: [pickup] } }]);
  openSeating(hub, { table_id: FX.zoneTable, seating_id: 'SZ' });
  appendOrder(hub, {
    order_type: 'dine_in',
    seating_id: 'SZ',
    lines: [
      { order_item_id: 'K', item_id: FX.piece },
      { order_item_id: 'R', option_id: FX.option, parent_order_item_id: 'K' },
      { order_item_id: 'D', deal_id: FX.deal },
      { order_item_id: 'P1', deal_part_id: FX.dealParts[0], parent_order_item_id: 'D' },
    ],
  });
  return { pickup, plain, pickupAt };
}

/** Back to a pre-0029 hub: the columns and indexes gone, 0029 not applied. */
function toPre0029(db: Database.Database): void {
  undoDeliveryDesign0050(db); // ⚠️ 12 v1.5 §5: 0050 first
  undoDelivery0049(db); // ⚠️ 12 v1.3 §5: 0049 first
  undoOrdersDelivery0048(db); // ⚠️ 12 v1.3 Q-1 (a): 0048 first
  undoCustomers0047(db); // ⚠️ 13 v1.1 §5: 0047 runs after it (undone first)
  undoInvoiceFloors0046(db); // 05 v1.0.97 B-1: 0046 runs after it (undone first)
  undoOwnerView0045(db); // 07 §5.1: 0045 runs after it (undone first)
  undoServedRefunded0044(db); // ⚠️ 02b v1.0.58 DN-B78: 0044 runs after it (undone first)
  undoInventory0043(db); // 08d §5.2: 0043 runs after it (undone first)
  undoSaleCost0042(db); // ⚠️ 08c §5.1 (O-3): 0042 runs after it (undone first)
  undoOrderLinesServedBy0041(db); // ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): 0041 runs after it (undone first)
  undoConfigApplied0040(db); // ⚠️ 05 v1.0.57 P1: 0040 runs after it (undone first)
  undoOrdersReadyAt0039(db); // ⚠️ 05 v1.0.56 L1: 0039 runs after it (undone first)
  undoOrdersHeld0038(db); // ⚠️ 02b v1.0.38 S6b: 0038 runs after it (undone first)
  undoBillHolds0037(db); // ⚠️ 05 v1.0.50 S2: 0037 runs after it (undone first; 0036 is a rebuild that re-runs as is)
  undoCardMethods0035(db); // ⚠️ 05 v1.0.50 S1: 0035 runs after it (undone first)
  undoBillPrintTotal0034(db); // ⚠️ 05 v1.0.49 QC-5: 0034 runs after it (undone first)
  undoInvoiceTaxes0033(db); // ⚠️ 05 v1.0.41 DB-26: 0033 runs after it (undone first)
  // ⚠️ 05 v1.0.41 DB-12: 0031 runs after it
  db.exec('DROP TABLE IF EXISTS bill_return_lines; DROP TABLE IF EXISTS bill_returns; ALTER TABLE bill_payments DROP COLUMN return_id');
  dropBillingDesk0030(db); // ⚠️ 05 v1.0.41 DB-23: 0030 runs after it
  db.exec(NEW_INDEXES.map((i) => `DROP INDEX ${i};`).join(' '));
  for (const c of NEW_ORDER_COLUMNS) db.exec(`ALTER TABLE orders DROP COLUMN ${c}`);
  for (const c of NEW_LINE_COLUMNS) db.exec(`ALTER TABLE order_lines DROP COLUMN ${c}`);
  db.prepare('DELETE FROM migration_checksums WHERE version >= 29').run(); // ⚠️ 05 v1.0.41: 0030's row too
  db.pragma('user_version = 28');
}

describe('[02b v1.0.25 §5, #65] hub migration 0029_orders_takeaway', () => {
  const cleanups: Array<() => void | Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  it('a 0028 database migrates to 0029: the nine columns (defaults), three indexes; only the orders checkpoint is deleted; no data UPDATE; re-run is a no-op', async () => {
    const { db, dir, cleanup } = freshDb();
    cleanups.push(cleanup);
    await runMigrations(db, { dir: copyUpTo(dir, '0028'), clock: fixedClock(T) });
    db.prepare("INSERT INTO orders (order_id, order_type, table_key, business_date, placed_by, placed_at, follow_up) VALUES ('O1', 'takeaway', 'takeaway:O1', '2026-11-26', 'S_WAIT', 1, 0)").run();
    const cp = db.prepare('INSERT INTO projection_checkpoints (branch_id, projection, last_seq) VALUES (?, ?, ?)');
    for (const projection of ['orders', 'kitchen_tickets', 'pass', 'audit']) cp.run('branch-1', projection, 42);
    const others = db.prepare("SELECT * FROM projection_checkpoints WHERE projection <> 'orders' ORDER BY projection").all();

    expect(await runMigrations(db, { dir: copyUpTo(dir, '0029'), clock: fixedClock(T) })).toEqual({ from: 28, to: 29, applied: [MIGRATION] });
    const orderCols = new Map(columns(db, 'orders').map((c) => [c.name, c]));
    for (const c of NEW_ORDER_COLUMNS) expect(orderCols.has(c), c).toBe(true);
    expect(orderCols.get('pickup_boosted')).toMatchObject({ type: 'INTEGER', notnull: 1, dflt_value: '0' });
    expect(orderCols.get('phone_key')).toMatchObject({ type: 'TEXT', notnull: 0 });
    for (const c of ['pickup_at_ms', 'unpaid_handover_approved_at', 'unpaid_handover_approved_due_minor', 'tracking_close_cutoff_ms']) expect(orderCols.get(c), c).toMatchObject({ type: 'INTEGER', notnull: 0, dflt_value: null });
    const lineCols = new Map(columns(db, 'order_lines').map((c) => [c.name, c]));
    for (const c of NEW_LINE_COLUMNS) expect(lineCols.get(c), c).toMatchObject({ type: 'TEXT', notnull: 0, dflt_value: null });
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'orders'").pluck().all() as string[]);
    expect(indexes).toEqual(expect.arrayContaining(NEW_INDEXES));
    // the old row takes the defaults
    expect(db.prepare("SELECT pickup_at_ms, pickup_boosted, phone_key, unpaid_handover_approved_at, unpaid_handover_approved_due_minor, tracking_close_cutoff_ms FROM orders WHERE order_id = 'O1'").get()).toEqual({
      pickup_at_ms: null, pickup_boosted: 0, phone_key: null, unpaid_handover_approved_at: null, unpaid_handover_approved_due_minor: null, tracking_close_cutoff_ms: null,
    });
    expect(checkpoint(db, 'orders')).toBeUndefined();
    expect(db.prepare("SELECT * FROM projection_checkpoints WHERE projection <> 'orders' ORDER BY projection").all()).toEqual(others);
    expect(await runMigrations(db, { dir: copyUpTo(dir, '0029b'), clock: fixedClock(T + 1) })).toEqual({ from: 29, to: 29, applied: [] });
  });

  it('EXPLAIN QUERY PLAN: customer-orders uses orders_phone, top-items orders_placed, open-orders orders_open and orders_open_takeaway_paid', async () => {
    const { db, cleanup } = freshDb();
    cleanups.push(cleanup);
    await runMigrations(db, { dir: migrations, clock: fixedClock(T) });
    const plan = (sql: string): string => (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>).map((r) => r.detail).join(' | ');
    expect(plan("SELECT order_id FROM orders WHERE phone_key = '923001234567' AND cancelled_at IS NULL ORDER BY placed_at DESC")).toContain('orders_phone');
    expect(plan('SELECT order_id FROM orders WHERE placed_at >= 1 AND placed_at < 2')).toContain('orders_placed');
    expect(plan("SELECT order_id FROM orders WHERE order_type = 'takeaway' AND billed_at IS NULL AND cancelled_at IS NULL AND day_closed_at IS NULL ORDER BY placed_at")).toContain('orders_open');
    expect(plan("SELECT order_id FROM orders WHERE order_type = 'takeaway' AND billed_at IS NOT NULL AND cancelled_at IS NULL AND day_closed_at IS NULL ORDER BY placed_at")).toContain('orders_open_takeaway_paid');
  });

  it('a real boot() over a pre-0029 database (forced boot-time ClockAlarm) refolds orders from seq 0: rows equal the fresh fold; phone_key, pickup_at_ms, the Boost and the line refs filled; other checkpoints kept', async () => {
    const hub = await createTestHub({ provisioned: true });
    cleanups.push(() => hub.close());
    const { pickup, plain, pickupAt } = someOrders(hub);
    const liveOrders = orderRows(hub.deps.db);
    const liveLines = lineRows(hub.deps.db);
    const byId = new Map(liveOrders.map((r) => [r.order_id, r]));
    expect(byId.get(pickup)).toMatchObject({ pickup_at_ms: pickupAt, pickup_boosted: 1, phone: '03001234567', phone_key: '923001234567', unpaid_handover_approved_at: null, unpaid_handover_approved_due_minor: null });
    expect(byId.get(plain)).toMatchObject({ pickup_at_ms: null, pickup_boosted: 0, customer_name: 'Sara', phone: null, phone_key: null, unpaid_handover_approved_due_minor: 50_000 });
    expect(byId.get(plain)!.unpaid_handover_approved_at).toEqual(expect.any(Number));
    const lines = new Map(liveLines.map((r) => [r.order_item_id, r]));
    expect(lines.get('R')).toMatchObject({ option_id: FX.option, deal_part_id: null, option_refs_json: null });
    expect(lines.get('P1')).toMatchObject({ deal_part_id: FX.dealParts[0], option_id: null });
    expect(lines.get('K')!.option_refs_json, 'the parent lists its plain options only').toBeNull();
    const maxSeq = hub.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
    const lastRecordedAt = hub.deps.db.prepare('SELECT MAX(recorded_at) FROM events').pluck().get() as number;

    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    const file = join(cfg.dataDir, 'hub.sqlite');
    hub.deps.db.prepare('VACUUM INTO ?').run(file);
    const copy = createDb(file);
    toPre0029(copy);
    expect((await runMigrations(copy, { dir: migrations, clock: fixedClock(T) })).applied).toEqual([MIGRATION, '0030_billing_desk.sql', '0031_billing_returns.sql', '0032_petty_drop.sql', '0033_invoice_taxes_by_mode.sql', '0034_bill_print_jobs_total.sql', '0035_card_method_settlements.sql', '0036_payment_not_received.sql', '0037_bill_holds.sql', '0038_orders_held.sql', '0039_orders_ready_at.sql', '0040_config_applied.sql', '0041_order_lines_served_by.sql', '0042_sale_cost.sql', '0043_inventory.sql', '0044_order_lines_served_refunded.sql', '0045_owner_view.sql', INVOICE_FLOORS_MIGRATION, '0047_customers.sql', '0048_orders_delivery.sql', '0049_delivery.sql', '0050_delivery_design.sql', '0051_inventory_reach.sql', '0052_inventory_bills.sql', '0053_suppliers.sql', '0054_purchase_orders.sql', '0055_purchase_goods.sql', '0056_petty_joins.sql', '0057_table_qr.sql', '0058_guest_suggestions.sql', '0059_rider_device.sql', '0060_rider_outcomes.sql', '0061_rider_money.sql', '0062_rider_relay_keys.sql', '0063_rider_track.sql', '0064_door_returns.sql', '0065_door_payments_per_trip.sql', '0066_door_photo_due.sql', '0067_order_lines_taken_back.sql']); // ⚠️ 05 v1.0.41: + 0030 – 0033; ⚠️ 05 v1.0.49 QC-5: + 0034 // ⚠️ 05 v1.0.97 B-1 (lane-10 a7c4424e): + 0046
    expect(checkpoint(copy, 'orders')).toBeUndefined();
    expect(checkpoint(copy, 'kitchen_tickets'), 'forward-only checkpoints kept').toBe(maxSeq);
    copy.close();

    const booted = await bootProvisioned({ configPath: cfg.path, wallNow: () => lastRecordedAt - 60_000, monoNow: () => 0, configClient: stubConfigCloud(), cloudClient: offlineCloud(), logStream: quiet() });
    cleanups.push(() => booted.stop());
    const db = booted.deps.db;
    expect(db.prepare('SELECT event_type FROM events WHERE seq > ? ORDER BY seq').pluck().all(maxSeq)[0], 'boot wrote ClockAlarm before its catch-up').toBe('ClockAlarm');
    expect(orderRows(db)).toEqual(liveOrders);
    expect(lineRows(db)).toEqual(liveLines);
    const countOf = (types: readonly string[]) => db.prepare('SELECT COUNT(*) FROM events WHERE event_type IN (SELECT value FROM json_each(?))').pluck().get(JSON.stringify(types)) as number;
    const started = db.prepare("SELECT payload FROM events WHERE event_type = 'HubStarted' ORDER BY seq DESC LIMIT 1").pluck().get() as string;
    // ⚠️ 05 v1.0.41 DB-26: 0030 (re-applied after 0029 here) deletes the billing checkpoint too, so billing replays as well
    // 08 v1.4.6 E3-1: 0051 deletes the inventory checkpoint, so inventory replays as well
    expect((JSON.parse(started) as { events_replayed: number }).events_replayed, 'only orders, billing, inventory, suppliers, delivery and audit replay').toBe(countOf(ORDERS_EVENT_TYPES) + countOf(BILLING_EVENT_TYPES) + countOf(inventoryProjection().eventTypes) + countOf(suppliersProjection().eventTypes) + countOf(DELIVERY_EVENT_TYPES) + countOf(auditProjection().eventTypes)); // ⚠️ 14 v0.3 §5: 0053 is new, so `suppliers` replays
  });
});

const quiet = (): Writable => new Writable({ write: (_chunk, _enc, done) => done() });

function copyUpTo(parent: string, last: string): string {
  const target = join(parent, `migrations-${last}`);
  mkdirSync(target);
  for (const name of readdirSync(migrations)) {
    if (name.endsWith('.sql') && name.slice(0, 4) <= last.slice(0, 4)) copyFileSync(join(migrations, name), join(target, name));
  }
  return target;
}

function writeConfig(): { path: string; dataDir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'pos-0029-'));
  const dataDir = join(dir, 'data');
  const backupDir = join(dir, 'backup');
  mkdirSync(dataDir);
  mkdirSync(backupDir);
  const path = join(dir, 'config.json');
  writeFileSync(
    path,
    JSON.stringify({
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: dataDir,
      backup_dir: backupDir,
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
      advertised_host: '192.168.10.2',
      provisioned: { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'test-branch-api-key' },
    }),
  );
  return { path, dataDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
