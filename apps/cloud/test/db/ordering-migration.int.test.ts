import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';

// 15 v0.3 §5 "Cloud 8A": 0041 only adds; old rows keep their meaning, no version moves, and the CHECKs hold on their own.
const T = 1_761_000_000_000;
let pool: pg.Pool;
let before: unknown[];
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);
const fails = (sql: string, constraint?: string) => expect(q(sql)).rejects.toMatchObject({ code: '23514', ...(constraint === undefined ? {} : { constraint }) });

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(40));
  await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ('t', 't', 'PKR', $1)`, [T]);
  await q(`INSERT INTO branches (tenant_id, branch_id, name, status, created_at) VALUES ('t', 'b1', 'b1', 'pending_hub', $1), ('t', 'b2', 'b2', 'pending_hub', $1)`, [T]);
  await q(`INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at) VALUES ('t', 'b1', $1, $1)`, [T]);
  await q(
    `INSERT INTO stock_items (tenant_id, stock_item_id, name, stock_unit, carries_over, kind, is_a_item, created_at, updated_at)
     VALUES ('t', 'raw', 'raw', 'g', false, 'ingredient', false, $1, $1), ('t', 'daily', 'daily', 'g', false, 'ingredient', true, $1, $1), ('t', 'made', 'made', 'g', false, 'prepared', false, $1, $1)`,
    [T],
  );
  await q(`INSERT INTO suppliers (tenant_id, branch_id, supplier_id, name, name_key, created_at, updated_at) VALUES ('t', 'b1', 's1', 'one', 'one', $1, $1), ('t', 'b2', 's2', 'two', 'two', $1, $1)`, [T]);
  before = (await q('SELECT branch_id, config_version FROM branches ORDER BY branch_id')).rows;
  await migrate(pool, migrationsUpTo(41), fixedClock(T));
}, 40_000);
afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[15 v0.3 §5, C-1] cloud migration 0041', () => {
  it('nothing is weekly, the approval is off, and no hub is asked to read again', async () => {
    expect((await q('SELECT DISTINCT count_weekday FROM stock_items')).rows).toEqual([{ count_weekday: null }]);
    expect((await q(`SELECT DISTINCT order_approval_over_minor AS o FROM branch_engine_settings`)).rows).toEqual([{ o: null }]);
    expect((await q('SELECT branch_id, config_version FROM branches ORDER BY branch_id')).rows).toEqual(before);
  });

  it('[O-2] weekly only 1 – 7, never with the daily list, never on a prepared item', async () => {
    const set = (id: string, day: number) => `UPDATE stock_items SET count_weekday = ${day} WHERE stock_item_id = '${id}'`;
    await fails(set('raw', 0), 'stock_items_count_weekday_check');
    await fails(set('raw', 8), 'stock_items_count_weekday_check');
    await fails(set('daily', 1), 'stock_items_count_weekday_kind_check');
    await fails(set('made', 1), 'stock_items_count_weekday_kind_check');
    await q(set('raw', 7));
    await fails(`UPDATE stock_items SET is_a_item = true WHERE stock_item_id = 'raw'`, 'stock_items_count_weekday_kind_check');
  });

  it('[O-1, O-3] both limits or neither, the most above the least; one rank once; a supplier of this branch', async () => {
    const row = (min: string, max: string, safety = 'NULL') => `INSERT INTO stock_item_ordering VALUES ('t', 'b1', 'raw', 'g', ${min}, ${max}, ${safety}, ${T})`;
    for (const bad of [row('5', 'NULL'), row('NULL', '5'), row('5', '5'), row('6', '5'), row('NULL', 'NULL', '5001')]) await fails(bad);
    await q(row('0', '5', '0'));
    const sup = (id: string, rank: number, more = 'NULL, 1') => q(`INSERT INTO stock_item_suppliers VALUES ('t', 'b1', 'raw', '${id}', ${rank}, ${more})`);
    await expect(sup('s2', 1)).rejects.toMatchObject({ code: '23503' });
    await expect(sup('s1', 11)).rejects.toMatchObject({ code: '23514' });
    await expect(sup('s1', 1, 'NULL, 15')).rejects.toMatchObject({ code: '23514' });
    await expect(sup('s1', 1, '0, 1')).rejects.toMatchObject({ code: '23514' });
    await sup('s1', 1, '5000, 0');
    await q('DELETE FROM stock_item_ordering');
    expect((await q('SELECT 1 FROM stock_item_suppliers')).rowCount).toBe(0);
  });

  it('[O-10] the approval amount is never 0', async () => {
    await fails(`UPDATE branch_engine_settings SET order_approval_over_minor = 0`);
  });
});
