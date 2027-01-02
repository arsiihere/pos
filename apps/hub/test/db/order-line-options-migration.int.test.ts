import { undoDelivery0049, undoDeliveryDesign0050, undoOrdersDelivery0048 } from './orders-delivery-0048';
import { undoOwnerView0045 } from './owner-view-0045';
import { undoCustomers0047 } from './customers-0047';
import { INVOICE_FLOORS_MIGRATION, undoInvoiceFloors0046 } from './invoice-floors-0046';
import { undoSaleCost0042 } from '../db/sale-cost-0042';
import { undoInventory0043 } from '../db/inventory-0043';
import { undoServedRefunded0044 } from '../db/served-refunded-0044';
import { undoOrderLinesServedBy0041 } from './served-by-0041';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { undoOrdersHeld0038 } from './orders-held-0038';
import { undoOrdersReadyAt0039 } from './orders-ready-at-0039';
import { undoConfigApplied0040 } from './config-applied-0040';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { runMigrations } from '../../src/db/migrate';
import { fixedClock, T } from '../../src/lib/clock';
import { freshDb } from '../helpers/db';
import { dropBilling0023 } from './billing-0023';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { append, appendOrder, FX, openDay, openSeating, removeLine } from '../kds/fixtures';
import { bootProvisioned } from '../helpers/provisioned-db';
import { createDb } from '../helpers/db';

// 02b v1.0.7 §5 (owner 2026-11-11, B3-2) with v1.0.9 (B3-5), task P0.16: hub migration 0016_order_line_options adds
// order_lines.options_json and backfills it in SQL from the events' ItemAdded payloads — exactly what the live fold
// writes — with no projection rebuild (the `orders` checkpoint stays), so a boot that writes ClockAlarm before its
// catch-up still ends with every line filled.

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const MIGRATION = '0016_order_line_options.sql';

const plain = (name: string, quantity: number) => ({ option_id: `O_${quantity}_${name}`, modifier_group_id: 'G_PLAIN', name, price_minor: 0, quantity, charge_minor: 0 });
// Names that JSON escapes or keeps as UTF-8, to prove SQLite's json_object and the fold's JSON.stringify agree.
const TRICKY = ['No onion', 'Kam "mirch"', 'Back\\slash', 'Dahi — ü / ç'];

/** Real orders through the 02b fixtures: plain options on items and a deal part, a repeated ItemAdded, none. */
function ordersWithOptions(hub: TestHub): void {
  openDay(hub);
  openSeating(hub, { table_id: FX.table, seating_id: 'SE1' });
  const o = appendOrder(hub, {
    order_type: 'dine_in',
    seating_id: 'SE1',
    lines: [
      { order_item_id: 'K1', item_id: FX.piece, quantity: 2, item: { options: [plain(TRICKY[0]!, 2), plain(TRICKY[1]!, 1), plain(TRICKY[2]!, 3)] } },
      { order_item_id: 'K2', item_id: FX.piece, item: { options: [plain(TRICKY[3]!, 1)] } },
      { order_item_id: 'N1', item_id: FX.naan, quantity: 3 },
      { order_item_id: 'D', deal_id: FX.deal },
      { order_item_id: 'Da', deal_part_id: FX.dealParts[0], parent_order_item_id: 'D', item: { options: [plain('Mild', 1)] } },
      { order_item_id: 'Db', deal_part_id: FX.dealParts[1], parent_order_item_id: 'D' },
    ],
  });
  removeLine(hub, o.order_id, 'N1', 1);
  // A second ItemAdded of a known id with other options: the fold keeps the first copy, so must the backfill.
  const k2 = hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = 'K2'").pluck().get() as string;
  append(hub, [{ stream_type: 'order', stream_id: o.order_id, event_type: 'ItemAdded', payload: { ...(JSON.parse(k2) as object), options: [plain('Changed', 5)] } }]);
}

const linesOf = (db: Database.Database) => db.prepare('SELECT order_item_id, options_json FROM order_lines ORDER BY order_item_id').all() as Array<{ order_item_id: string; options_json: string | null }>;

/** Back to a pre-0016 hub: the column gone, 0016 (and the later 04 0017 / 0018, 02b v1.0.12 0019, v1.0.13 0020, v1.0.16 0021, 03c 0022, 05 0023, 0024) not applied; every
 *  projection (and checkpoint) as it was. */
const LATER = ['0017_staff_names.sql', '0018_audit.sql', '0019_order_line_station.sql', '0020_order_line_option_quantity.sql', '0021_orders_billing.sql', '0022_bill_routes.sql', '0023_billing.sql', '0024_billing_payments_shift.sql', '0025_billing_z_reports_key.sql', '0026_order_line_part_of.sql', '0027_device_profiles.sql', '0028_pass_bag_ready.sql', '0029_orders_takeaway.sql', '0030_billing_desk.sql', '0031_billing_returns.sql', '0032_petty_drop.sql', '0033_invoice_taxes_by_mode.sql', '0034_bill_print_jobs_total.sql', '0035_card_method_settlements.sql', '0036_payment_not_received.sql', '0037_bill_holds.sql', '0038_orders_held.sql', '0039_orders_ready_at.sql', '0040_config_applied.sql', '0041_order_lines_served_by.sql', '0042_sale_cost.sql', '0043_inventory.sql', '0044_order_lines_served_refunded.sql', '0045_owner_view.sql', INVOICE_FLOORS_MIGRATION, '0047_customers.sql', '0048_orders_delivery.sql', '0049_delivery.sql', '0050_delivery_design.sql', '0051_inventory_reach.sql', '0052_inventory_bills.sql', '0053_suppliers.sql', '0054_purchase_orders.sql', '0055_purchase_goods.sql', '0056_petty_joins.sql', '0057_table_qr.sql', '0058_guest_suggestions.sql', '0059_rider_device.sql', '0060_rider_outcomes.sql', '0061_rider_money.sql', '0062_rider_relay_keys.sql', '0063_rider_track.sql', '0064_door_returns.sql', '0065_door_payments_per_trip.sql', '0066_door_photo_due.sql', '0067_order_changes.sql']; // +0025: 05 hub migration 0025_billing_z_reports_key (05 task 25, R-85)
function toPre0016(db: Database.Database): void {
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
  // 0021 (02b v1.0.16, 05 Q-1 / Q-5 / Q-6, R-7 / R-17) re-adds these and orders_token_day / orders_bill_key
  dropBilling0023(db); // 0023 (05 v1.0.7 §5) runs after 0022
  db.exec('DROP TABLE bill_routes'); // 0022 (03c v1.0.13, 05 row P-1)
  db.exec('DROP INDEX orders_bill_key; DROP INDEX orders_token_day');
  db.exec('CREATE UNIQUE INDEX orders_token ON orders (business_date, token) WHERE token IS NOT NULL');
  db.exec('ALTER TABLE orders DROP COLUMN bill_key; ALTER TABLE orders DROP COLUMN carried_over');
  db.exec('ALTER TABLE order_lines DROP COLUMN unit_price_minor; ALTER TABLE order_lines DROP COLUMN tax_profile_id');
  db.exec('ALTER TABLE order_lines DROP COLUMN option_quantity'); // 0020 (02b v1.0.13, 04 Q-19) re-adds it
  db.exec('ALTER TABLE order_lines DROP COLUMN station_id'); // 0019 (02b v1.0.12, 04 Q-14) re-adds it
  db.exec('ALTER TABLE order_lines DROP COLUMN options_json');
  db.exec('DROP TABLE staff_names; DROP TABLE audit_entries; DROP TABLE audit_requests; DROP TABLE audit_orders');
  db.exec('DROP TABLE device_people; DROP TABLE device_profiles; ALTER TABLE pair_requests DROP COLUMN hardware_hint'); // 0027 (05a §5.1) runs after it; its devices rebuild needs no undo
  db.exec('DROP TABLE pass_bag_ready; ALTER TABLE pass_orders DROP COLUMN ready_explicit'); // 0028 (03b v1.0.16 §5, R3-M-9) runs after it
  db.exec('DROP INDEX orders_open_takeaway_paid; DROP INDEX orders_phone; DROP INDEX orders_placed'); // 0029 (02b v1.0.25 §5) runs after it
  undo0031(db); // 0031 (05 v1.0.41 DB-12) runs after it; 0030 is a no-op placeholder
  db.exec('ALTER TABLE orders DROP COLUMN pickup_at_ms');
  db.exec('ALTER TABLE orders DROP COLUMN pickup_boosted');
  db.exec('ALTER TABLE orders DROP COLUMN phone_key');
  db.exec('ALTER TABLE orders DROP COLUMN unpaid_handover_approved_at');
  db.exec('ALTER TABLE orders DROP COLUMN unpaid_handover_approved_due_minor');
  db.exec('ALTER TABLE orders DROP COLUMN tracking_close_cutoff_ms');
  db.exec('ALTER TABLE order_lines DROP COLUMN option_id');
  db.exec('ALTER TABLE order_lines DROP COLUMN deal_part_id');
  db.exec('ALTER TABLE order_lines DROP COLUMN option_refs_json');
  db.exec('ALTER TABLE order_lines DROP COLUMN part_of'); // 0026 (02b v1.0.20, STAB-5) runs after it
  db.prepare('DELETE FROM migration_checksums WHERE version >= 16').run();
  db.pragma('user_version = 15');
}

describe('[02b v1.0.7 / v1.0.9 §5] hub migration 0016_order_line_options', () => {
  const cleanups: Array<() => void | Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  it('[02b v1.0.9 §5] a 0015 database migrates to 0016: options_json TEXT NULL; a line with no ItemAdded stays NULL; every checkpoint row kept', async () => {
    const handle = freshDb();
    cleanups.push(handle.cleanup);
    const { db, dir } = handle;
    await runMigrations(db, { dir: copyUpTo(dir, '0015'), clock: fixedClock(T) });
    db.prepare(
      "INSERT INTO order_lines (order_item_id, order_id, line_kind, name, sale_unit, units, added_at, is_food) VALUES ('L1', 'O1', 'item', 'Naan', 'piece', 2, 1, 1)",
    ).run();
    const checkpoint = db.prepare('INSERT INTO projection_checkpoints (branch_id, projection, last_seq) VALUES (?, ?, ?)');
    for (const projection of ['orders', 'tables', 'pass']) checkpoint.run('branch-1', projection, 42);
    const before = db.prepare('SELECT * FROM projection_checkpoints ORDER BY projection').all();

    const result = await runMigrations(db, { dir: copyUpTo(dir, '0016'), clock: fixedClock(T) });
    expect(result).toEqual({ from: 15, to: 16, applied: [MIGRATION] });
    expect(db.pragma('user_version', { simple: true })).toBe(16);
    const cols = db.pragma('table_info(order_lines)') as Array<{ name: string; type: string; notnull: number; dflt_value: string | null; pk: number }>;
    expect(cols.at(-1)).toEqual({ cid: cols.length - 1, name: 'options_json', type: 'TEXT', notnull: 0, dflt_value: null, pk: 0 });
    expect(db.prepare("SELECT options_json FROM order_lines WHERE order_item_id = 'L1'").pluck().get()).toBeNull();
    expect(db.prepare('SELECT * FROM projection_checkpoints ORDER BY projection').all(), 'B3-5: no checkpoint is deleted').toEqual(before);
    expect(await runMigrations(db, { dir: copyUpTo(dir, '0016b'), clock: fixedClock(T + 1) })).toEqual({ from: 16, to: 16, applied: [] });
  });

  it('[02b v1.0.9 §5] the SQL backfill writes exactly what the live fold wrote for the same events (string-equal; first copy; none → NULL)', async () => {
    const hub = await createTestHub({ provisioned: true });
    cleanups.push(() => hub.close());
    ordersWithOptions(hub);
    const db = hub.deps.db;
    const live = linesOf(db);
    expect(Object.fromEntries(live.map((l) => [l.order_item_id, l.options_json]))).toEqual({
      K1: JSON.stringify(TRICKY.slice(0, 3).map((name, i) => ({ name, quantity: [2, 1, 3][i] }))),
      K2: JSON.stringify([{ name: TRICKY[3], quantity: 1 }]),
      N1: null,
      D: null,
      Da: '[{"name":"Mild","quantity":1}]',
      Db: null,
    });
    // station_id (0019), option_quantity (0020), tax_profile_id and unit_price_minor (0021) are filled by the boot-time refold, not by runMigrations; left out here.
    const allRows = () => (db.prepare('SELECT * FROM order_lines ORDER BY order_item_id').all() as Array<Record<string, unknown>>).map((r) => {
      delete r.station_id;
      delete r.option_quantity;
      delete r.tax_profile_id; // 0021 (02b v1.0.16), refold-filled as well
      delete r.unit_price_minor;
      delete r.option_id; // 0029 (02b v1.0.25 §5), refold-filled as well
      delete r.deal_part_id;
      delete r.option_refs_json;
      delete r.added_seq; // ⚠️ 08c §5.1 (O-3): 0042, refold-filled as well
      for (const c of ['added_order_id', 'added_order_item_id', 'price_minor', 'extra_price_minor', 'allocated_price_minor', 'option_prices_json']) delete r[c]; // 21 §4: 0067, refold-filled as well
      return r;
    });
    const all = allRows();

    toPre0016(db);
    expect((await runMigrations(db, { dir: migrations, clock: fixedClock(T) })).applied).toEqual([MIGRATION, ...LATER]);
    expect(linesOf(db)).toEqual(live);
    expect(allRows(), 'nothing else on the rows changes').toEqual(all);
  });

  // Reading (u10, 02b v1.0.12): the boot now also applies 0019, whose orders refold rewrites options_json, so 0016's
  // SQL backfill is asserted on its own first (migrations up to 0018 on the copy, before boot), then through the boot.
  it('[02b v1.0.9 §5] a pre-0016 database: 0016–0018 alone (orders checkpoint kept) → options_json backfilled in SQL; then a real boot() with the wall clock behind the last event (ClockAlarm before catch-up, 0019 refold) → options_json still equal', async () => {
    const hub = await createTestHub({ provisioned: true });
    cleanups.push(() => hub.close());
    ordersWithOptions(hub);
    const live = linesOf(hub.deps.db);
    const lastRecordedAt = hub.deps.db.prepare('SELECT MAX(recorded_at) FROM events').pluck().get() as number;

    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    const file = join(cfg.dataDir, 'hub.sqlite');
    hub.deps.db.prepare('VACUUM INTO ?').run(file);
    const copy = createDb(file);
    toPre0016(copy);
    const checkpoints = copy.prepare('SELECT projection, last_seq FROM projection_checkpoints ORDER BY projection').all();
    expect(checkpoints.length).toBeGreaterThan(0);
    // 0016's SQL backfill on its own: migrate to 0018 (before 0019's refold), no projection runs
    expect((await runMigrations(copy, { dir: copyUpTo(dirname(cfg.path), '0018'), clock: fixedClock(T) })).applied).toEqual([MIGRATION, ...LATER.slice(0, 2)]);
    expect(linesOf(copy), 'B3-5 SQL backfill, before any refold').toEqual(live);
    expect(copy.prepare('SELECT projection, last_seq FROM projection_checkpoints ORDER BY projection').all(), 'B3-5: no checkpoint is deleted').toEqual(checkpoints);
    copy.close();

    const wall = lastRecordedAt - 60_000;
    const booted = await bootProvisioned({ configPath: cfg.path, wallNow: () => wall, monoNow: () => 0, configClient: stubConfigCloud(), cloudClient: offlineCloud(), logStream: quiet() });
    cleanups.push(() => booted.stop());
    const db = booted.deps.db;
    expect(db.pragma('user_version', { simple: true })).toBe(67); // 21 §4: +0067_order_changes; 12r v0.12 §5: +0059 – +0066 (0066_door_photo_due); ⚠️ 02q §5.1: +0057_table_qr, +0058_guest_suggestions; // ⚠️ 15 v0.3 §5: +0054_purchase_orders, +0055_purchase_goods, +0056_petty_joins; ⚠️ 14 v0.3 §5: +0053_suppliers; ⚠️ 05 v1.0.97 B-1 (lane-10 a7c4424e): +0046_invoice_number_floors; ⚠️ 12 v1.5 §5: +0050_delivery_design; 12 v1.3 §5: +0049_delivery; Q-1 (a): +0048_orders_delivery; ⚠️ 13 v1.1 §5: +0047_customers; 07 §5.1: +0045_owner_view; ⚠️ 02b v1.0.58 DN-B78: +0044_order_lines_served_refunded; 08d §5.2: +0043_inventory; ⚠️ 08c §5.1: +0042_sale_cost; ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): +0041_order_lines_served_by; ⚠️ 05 v1.0.57 P1: +0040_config_applied; ⚠️ 05 v1.0.56 L1: +0039_orders_ready_at; ⚠️ 02b v1.0.38 S6b: +0038_orders_held; ⚠️ 05 v1.0.50 S2: +0037_bill_holds; ⚠️ 05 v1.0.50 S5: +0036_payment_not_received; ⚠️ 05 v1.0.50 S1: +0035_card_method_settlements; ⚠️ 05 v1.0.49 QC-5: +0034_bill_print_jobs_total; +0030 – 0033: 05 v1.0.41 0030_billing_desk, 0031_billing_returns, 0032_petty_drop, 0033_invoice_taxes_by_mode; +0029: 02b v1.0.25 0029_orders_takeaway; // +0028: 03b v1.0.16 0028_pass_bag_ready; // +0027: 05a §5.1 0027_device_profiles // +0026: 02b v1.0.20 migration 0026_order_line_part_of (STAB-5) // +0025: 05 hub migration 0025_billing_z_reports_key (05 task 25, R-85)
    const after = db.prepare('SELECT event_type FROM events WHERE seq > (SELECT MAX(seq) FROM events WHERE recorded_at <= ?) ORDER BY seq').pluck().all(lastRecordedAt);
    expect(after[0], 'boot wrote ClockAlarm before its catch-up').toBe('ClockAlarm');
    expect(linesOf(db)).toEqual(live);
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

/** A provisioned hub config for the test hub's tenant / branch (as test/boot/boot.int.test.ts). */
function writeConfig(): { path: string; dataDir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'pos-0016-'));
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

/** ⚠️ 05 v1.0.41 DB-12: undo 0031 (its tables; `bill_payments.return_id` unless 0023's table is already gone). */
function undo0031(db: Database.Database): void {
  db.exec('DROP TABLE IF EXISTS bill_return_lines; DROP TABLE IF EXISTS bill_returns');
  if ((db.pragma('table_info(bill_payments)') as Array<{ name: string }>).some((c) => c.name === 'return_id')) db.exec('ALTER TABLE bill_payments DROP COLUMN return_id');
}
