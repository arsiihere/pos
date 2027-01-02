import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// 01a v2.11 §5.2a PT-1, PT-5, test 219: a scratch database migrated to 0022 with two branches and three points, then
// the real folder (with 0023_point_order_types.sql).

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const now = 1_761_000_000_000;
let pool: pg.Pool;

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(22));
  await pool.query("INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ('t', 'Pilot', 'PKR', $1)", [now]);
  await pool.query(
    `INSERT INTO branches (tenant_id, branch_id, name, status, config_version, created_at)
     VALUES ('t', 'b1', 'b1', 'pending_hub', 7, $1), ('t', 'b2', 'b2', 'pending_hub', 12, $1)`, [now],
  );
  await pool.query(
    `INSERT INTO points (tenant_id, branch_id, point_id, name, sort_order, created_at, updated_at)
     VALUES ('t', 'b1', 'p1', 'Pass', 0, $1, $1), ('t', 'b1', 'p2', 'Takeaway Pass', 1, $1, $1), ('t', 'b2', 'p3', 'Pass', 0, $1, $1)`, [now],
  );
  await migrate(pool, migrationsDir, fixedClock(now));
}, 40_000);

afterAll(dropScratchDatabases, 40_000);

describe('[01a v2.11 §5.2a PT-1, PT-5, #219] point order types migration', () => {
  it('every existing point reads order_types NULL (= all); no branch config_version changes; no config_audit row', async () => {
    expect((await pool.query('SELECT point_id, order_types FROM points ORDER BY point_id')).rows).toEqual([
      { point_id: 'p1', order_types: null }, { point_id: 'p2', order_types: null }, { point_id: 'p3', order_types: null },
    ]);
    expect((await pool.query('SELECT branch_id, config_version::int FROM branches ORDER BY branch_id')).rows).toEqual([
      // 0022 itself bumps nothing; the whole folder runs and 0027 (01a v2.15 CS-2) bumps every branch once more.
      // 0028 (08c C§5.2) bumps every branch once more. [08c §5.2 release bump]
      // 0029 (08d D§5.1) bumps every branch once more. [08d §5.1 release bump]
      // 0031 (03b v1.0.46 KR3-18/KR3-20) bumps every branch once more. [03b v1.0.46 release bump]
      // 0032 (01a v2.19 CR-1, QA28-3) bumps every branch once more. [01a v2.18 release bump]
      // 0038 (08 v1.4.7 E4-1, 01a v2.23 A-5) bumps every branch once more. [08 v1.4.7 release bump]
      // 0052 (03b v1.0.55 KR4-3) bumps every branch once more.
      { branch_id: 'b1', config_version: 14 }, { branch_id: 'b2', config_version: 19 },
    ]);
    expect((await pool.query('SELECT * FROM config_audit')).rows).toEqual([]);
  });

  it("the CHECK refuses '{}' and '{pickup}' and accepts '{takeaway,parking}'", async () => {
    for (const value of ['{}', '{pickup}', '{takeaway,pickup}']) {
      await expect(pool.query("UPDATE points SET order_types = $1 WHERE point_id = 'p2'", [value])).rejects.toMatchObject({ code: '23514' });
    }
    await pool.query("UPDATE points SET order_types = '{takeaway,parking}' WHERE point_id = 'p2'");
    expect((await pool.query("SELECT order_types FROM points WHERE point_id = 'p2'")).rows).toEqual([{ order_types: ['takeaway', 'parking'] }]);
    await pool.query("UPDATE points SET order_types = NULL WHERE point_id = 'p2'");
  });

  it('[R3-M-1, D6] cloud migration versions are unique and contiguous from 1, ending at the last migration file (07 §5.4: 0030; 03b v1.0.46 KR3-18/KR3-20: 0031; 01a v2.19 CR-1, QA28-3: 0032; 07 v0.9.12 O-2: 0033 (lane-10); 13: 0034; 12: 0035, 0036 — renumbered after the #731 merge, 2026-12-20)', () => {
    const files = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
    expect(files.map((name) => Number(name.slice(0, 4)))).toEqual(files.map((_, i) => i + 1));
    expect(files.at(-1)).toBe('0054_order_rules.sql'); // [23 v0.2 §3, after 0053_type_prices, 20 §4, after 0052_dish_late_from; 03b v1.0.55 KR4-3, after 0051_rider_app, 12r v0.12 SW-1, after its 0050_rider_position; 12r v0.10 S-1, after its 0049_door_card; 05 v1.0.114 BD-3, after 0048_buyer_skip, after 0047_forms, 17 v0.4 §3, after 0046_keep_days, 15 v0.4 §5 Part C, after 02q §5.3, §5.4, after 0042_receive_prefilled, 15 v0.3 O-18a, after 15 v0.3 §5, after 14 v0.3 §5's 0040_suppliers, after 08 v1.4.9 A-3, after 08 v1.4.7 E4-1's 0038_inventory_count_at_close, after 07 v0.9.13 FB-O1, after 12 row A-1's 0036_delivery_config; lane-10 keeps 0033_owner_backup_age]
  });
});
