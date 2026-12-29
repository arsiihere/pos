import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';

// 17 v0.4 §3: 0044 only adds; every entity of before may still be written, and no hub is asked to read again.
const T = 1_761_000_000_000;
let pool: pg.Pool;

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(43));
  await pool.query(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ('t', 't', 'PKR', ${T})`);
  await pool.query(`INSERT INTO branches (tenant_id, branch_id, name, status, created_at) VALUES ('t', 'b', 'b', 'pending_hub', ${T})`);
}, 40_000);
afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

const entities = async (): Promise<string[]> => {
  const [row] = (await pool.query<{ def: string }>(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'config_audit_entity_check'`)).rows;
  return [...row!.def.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
};

it('[17 v0.4 §3] the audit list + branch_forms, an array of at most 20, no version moves', async () => {
  const version = async () => (await pool.query('SELECT config_version FROM branches')).rows;
  const before = { version: await version(), entities: await entities() };
  await migrate(pool, migrationsUpTo(44), fixedClock(T));
  expect(await version()).toEqual(before.version);
  expect(await entities()).toEqual([...before.entities, 'branch_forms']);
  const put = (forms: unknown) => pool.query(`INSERT INTO branch_forms (tenant_id, branch_id, forms, updated_at) VALUES ('t', 'b', $1, ${T}) ON CONFLICT (tenant_id, branch_id) DO UPDATE SET forms = excluded.forms RETURNING version`, [JSON.stringify(forms)]);
  for (const bad of [{}, Array(21).fill({})]) await expect(put(bad)).rejects.toMatchObject({ code: '23514' });
  expect((await put(Array(20).fill({}))).rows).toEqual([{ version: 1 }]);
}, 40_000);
