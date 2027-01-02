import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// 23 v0.2 §3, E-12: a scratch database at 0052, then the real folder (0053_order_rules.sql).
const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const T = 1_761_000_000_000;
let pool: pg.Pool;
beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(52));
}, 40_000);
afterAll(dropScratchDatabases, 40_000);

it('[23 E-12] a branch\'s own percent becomes its row and its hub hears of it; 125 leaves nothing; no row twice; no category and dish at once', async () => {
  await pool.query(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ('t', 't', 'PKR', $1)`, [T]);
  for (const [id, pct] of [['b1', 125], ['b2', 140]] as const) {
    await pool.query(`INSERT INTO branches (tenant_id, branch_id, name, status, config_version, created_at) VALUES ('t', $1, $1, 'pending_hub', 1, $2)`, [id, T]);
    await pool.query(`INSERT INTO branch_engine_settings (tenant_id, branch_id, dish_late_pct, created_at, updated_at) VALUES ('t', $1, $2, $3, $3)`, [id, pct, T]);
  }
  await migrate(pool, migrationsDir, fixedClock(T));
  expect((await pool.query('SELECT key, branch_id, category_id, item_id, value FROM order_rules')).rows).toEqual([{ key: 'late.orange_pct', branch_id: 'b2', category_id: null, item_id: null, value: 140 }]);
  expect((await pool.query('SELECT branch_id, config_version::int AS v, hub_features FROM branches ORDER BY 1')).rows).toEqual([{ branch_id: 'b1', v: 1, hub_features: null }, { branch_id: 'b2', v: 2, hub_features: null }]);
  const add = (branch: string | null, category: string | null, item: string | null) =>
    pool.query(`INSERT INTO order_rules (tenant_id, key, branch_id, category_id, item_id, value, updated_at) VALUES ('t', 'late.orange_pct', $1, $2, $3, '150', 0)`, [branch, category, item]);
  await add(null, null, null);
  await expect(add(null, null, null)).rejects.toMatchObject({ code: '23505' });
  await expect(add('b1', 'c', 'i')).rejects.toMatchObject({ code: '23514' });
});
