import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';

// 15 v0.4 §5 Part C (T-27): 0043 only adds; a row of before has no days, and no hub is asked to read again.
const T = 1_761_000_000_000;
let pool: pg.Pool;

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(42));
  await pool.query(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ('t', 't', 'PKR', ${T})`);
  await pool.query(`INSERT INTO branches (tenant_id, branch_id, name, status, created_at) VALUES ('t', 'b', 'b', 'pending_hub', ${T})`);
  await pool.query(`INSERT INTO stock_items (tenant_id, stock_item_id, name, stock_unit, carries_over, kind, is_a_item, created_at, updated_at) VALUES ('t', 'i', 'i', 'g', false, 'ingredient', false, ${T}, ${T})`);
  await pool.query(`INSERT INTO stock_item_ordering (tenant_id, branch_id, stock_item_id, stock_unit, safety_bp, updated_at) VALUES ('t', 'b', 'i', 'g', 0, ${T})`);
}, 40_000);
afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

it('[15 v0.4 §5] null for a row of before; 1 to 90; no version moves', async () => {
  const version = async () => (await pool.query('SELECT config_version FROM branches')).rows;
  const before = await version();
  await migrate(pool, migrationsUpTo(43), fixedClock(T));
  expect((await pool.query('SELECT safety_bp, keep_days FROM stock_item_ordering')).rows).toEqual([{ safety_bp: 0, keep_days: null }]);
  expect(await version()).toEqual(before);
  for (const bad of [0, 91]) await expect(pool.query('UPDATE stock_item_ordering SET keep_days = $1', [bad])).rejects.toMatchObject({ code: '23514' });
  for (const good of [1, 90, null]) await pool.query('UPDATE stock_item_ordering SET keep_days = $1', [good]);
}, 40_000);
