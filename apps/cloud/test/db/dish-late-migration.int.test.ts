import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// ⚠️ 03b v1.0.55 KR4-3: a scratch database at 0051, then the real folder (0052_dish_late_from.sql): 125 is the default,
// a branch on the old 150 moves to it, a percent the owner typed stays, and every hub receives it.

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const T = 1_761_000_000_000;
let pool: pg.Pool;

const settings = async (id: string, pct: number | null) => {
  await pool.query(`INSERT INTO branches (tenant_id, branch_id, name, status, config_version, created_at) VALUES ('t', $1, $1, 'pending_hub', 1, $2)`, [id, T]);
  await pool.query(`INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at) VALUES ('t', $1, $2, $2)`, [id, T]);
  if (pct !== null) await pool.query(`UPDATE branch_engine_settings SET dish_late_pct = $2 WHERE branch_id = $1`, [id, pct]);
};
const rows = async () =>
  (await pool.query(`SELECT b.branch_id, b.config_version::int AS v, s.dish_late_pct::int AS pct FROM branches b JOIN branch_engine_settings s USING (tenant_id, branch_id) ORDER BY 1`)).rows as Array<{ branch_id: string; v: number; pct: number }>;

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(51));
  await pool.query(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ('t', 't', 'PKR', $1)`, [T]);
}, 40_000);
afterAll(dropScratchDatabases, 40_000);

describe('[03b v1.0.55 KR4-3] cloud migration 0052_dish_late_from.sql', () => {
  it('moves 150 to 125, keeps a typed percent, bumps every branch, and 125 is the new default', async () => {
    await settings('b1', null);
    await settings('b2', 200);
    const before = await rows();
    expect(before.map((r) => r.pct)).toEqual([150, 200]);
    await migrate(pool, migrationsDir, fixedClock(T));
    expect(await rows()).toEqual([{ branch_id: 'b1', v: before[0]!.v + 1, pct: 125 }, { branch_id: 'b2', v: before[1]!.v + 1, pct: 200 }]);
    await settings('b3', null);
    expect((await rows())[2]!.pct).toBe(125);
    expect((await pool.query('SELECT count(*)::int AS n FROM config_audit')).rows[0]).toEqual({ n: 0 });
  });
});
