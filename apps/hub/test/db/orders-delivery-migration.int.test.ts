// ⚠️ 12 v1.3 row Q-1 (a), (b) (02b v1.0.69), §11 task 5: hub migration 0048_orders_delivery rebuilds `orders` (CHECK
// + 'delivery'; the same columns and indexes; + the two per-type token indexes); the rows are kept; the orders
// checkpoint is deleted (refold); nextToken counts per type.
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { fixedClock, T } from '../../src/lib/clock';
import { nextToken } from '../../src/orders/commands/submit-order';
import { undoDelivery0049, undoDeliveryDesign0050, undoOrdersDelivery0048 } from './orders-delivery-0048';

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));

async function migrated(): Promise<Database.Database> {
  const db = new Database(':memory:');
  await runMigrations(db, { dir: migrations, clock: fixedClock(T) });
  return db;
}
const columns = (db: Database.Database) => db.prepare("SELECT name, type, \"notnull\", dflt_value, pk FROM pragma_table_info('orders')").all();
const indexes = (db: Database.Database) => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'orders' AND sql IS NOT NULL ORDER BY name").pluck().all() as string[]);
const insert = (db: Database.Database, order_id: string, order_type: string, token: number | null, placed_at = T) =>
  db
    .prepare(
      `INSERT INTO orders (order_id, order_type, table_key, business_date, token, placed_by, placed_at, follow_up)
       VALUES (?, ?, ?, '2026-12-19', ?, 'S1', ?, 0)`,
    )
    .run(order_id, order_type, `${order_type}:${order_id}`, token, placed_at);

describe('[12 Q-1 (a), (b)] 0048_orders_delivery', () => {
  it('a 0047 database: the rows and every column are kept, the CHECK takes delivery, the indexes are the old ones + the two token ones, the orders checkpoint is gone', async () => {
    const db = await migrated();
    const after = { columns: columns(db), indexes: indexes(db) };
    undoDeliveryDesign0050(db); // ⚠️ 12 v1.5 §5: 0050 first
    undoDelivery0049(db);
    undoOrdersDelivery0048(db);
    db.pragma('user_version = 47'); // ⚠️ lead 2026-12-20: 0046 is lane-10's invoice floors, this lane's migrations moved one up
    db.prepare('DELETE FROM migration_checksums WHERE version >= 48').run();
    expect(() => insert(db, 'D0', 'delivery', 1)).toThrow(/CHECK/);
    insert(db, 'O1', 'takeaway', 7);
    db.prepare("INSERT OR REPLACE INTO projection_checkpoints (branch_id, projection, last_seq) VALUES ('b1', 'orders', 9), ('b1', 'alerts', 9)").run();
    const before = { columns: columns(db), indexes: indexes(db) };
    expect(await runMigrations(db, { dir: migrations, clock: fixedClock(T) })).toMatchObject({ from: 47, to: 67, applied: ['0048_orders_delivery.sql', '0049_delivery.sql', '0050_delivery_design.sql', '0051_inventory_reach.sql', '0052_inventory_bills.sql', '0053_suppliers.sql', '0054_purchase_orders.sql', '0055_purchase_goods.sql', '0056_petty_joins.sql', '0057_table_qr.sql', '0058_guest_suggestions.sql', '0059_rider_device.sql', '0060_rider_outcomes.sql', '0061_rider_money.sql', '0062_rider_relay_keys.sql', '0063_rider_track.sql', '0064_door_returns.sql', '0065_door_payments_per_trip.sql', '0066_door_photo_due.sql', '0067_order_changes.sql'] });
    // ⚠️ 02q §5.1: 0057 runs after it and adds one column at the end; 21 §4: 0067 three more
    expect((columns(db) as Array<{ name: string }>).filter((c) => !['guest_member_id', 'first_placed_at', 'moved_to_order_id', 'moved_from_order_id'].includes(c.name))).toEqual(before.columns);
    expect(indexes(db)).toEqual([...before.indexes, 'orders_token_delivery', 'orders_token_other'].sort());
    expect({ columns: columns(db), indexes: indexes(db) }).toEqual(after);
    expect(db.prepare("SELECT order_id, token FROM orders").all()).toEqual([{ order_id: 'O1', token: 7 }]);
    insert(db, 'D1', 'delivery', 1);
    expect(() => insert(db, 'X1', 'drive_thru', null)).toThrow(/CHECK/);
    expect(db.prepare('SELECT projection FROM projection_checkpoints ORDER BY projection').pluck().all()).toEqual(['alerts']);
  });

  it('[02b Q-1 (b), D6-M2] nextToken: delivery and the other types each count their own tokens, from the day opening', async () => {
    const db = await migrated();
    const ctx = { tx: { db } } as never;
    expect(nextToken(ctx, '2026-12-19', T)).toBe(1);
    expect(nextToken(ctx, '2026-12-19', T, 'delivery')).toBe(1);
    insert(db, 'T1', 'takeaway', 1);
    insert(db, 'T2', 'takeaway', 2);
    insert(db, 'P1', 'parking', 3);
    expect(nextToken(ctx, '2026-12-19', T, 'takeaway')).toBe(4);
    expect(nextToken(ctx, '2026-12-19', T, 'delivery')).toBe(1);
    insert(db, 'D1', 'delivery', 1);
    expect(nextToken(ctx, '2026-12-19', T, 'delivery')).toBe(2);
    expect(nextToken(ctx, '2026-12-19', T, 'takeaway')).toBe(4);
    insert(db, 'D9', 'delivery', 9, T - 1); // before the day opened
    expect(nextToken(ctx, '2026-12-19', T, 'delivery')).toBe(2);
    // the per-type indexes serve the two statements
    const plan = (type: string) => JSON.stringify(db.prepare(`EXPLAIN QUERY PLAN SELECT COALESCE(MAX(token), 0) + 1 FROM orders WHERE business_date = ? AND placed_at >= ? AND order_type ${type}`).all('2026-12-19', T));
    expect(plan("= 'delivery'")).toContain('orders_token_delivery');
    expect(plan("<> 'delivery'")).toContain('orders_token_other');
  });
});
