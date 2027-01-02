import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';

// 20 §4: 0053 only adds; every audit entity of before may still be written, and no hub is asked to read again.
const T = 1_761_000_000_000;
let pool: pg.Pool;
beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(52));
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

it('[20 §4] two empty tables with their bounds, the audit list + type_prices, no version moves', async () => {
  const version = async () => (await pool.query('SELECT config_version FROM branches')).rows;
  const before = { version: await version(), entities: await entities() };
  await migrate(pool, migrationsUpTo(53), fixedClock(T));
  expect(await version()).toEqual(before.version);
  expect(await entities()).toEqual([...before.entities, 'type_prices']);
  expect((await pool.query('SELECT hub_features FROM branches')).rows).toEqual([{ hub_features: null }]);

  const percent = (type: string, category: string, bp: number) => pool.query(`INSERT INTO branch_type_percents VALUES ('t', 'b', $1, $2, $3)`, [type, category, bp]);
  for (const bad of [-9_010, 20_010, 1_005]) await expect(percent('delivery', '', bad)).rejects.toMatchObject({ code: '23514' });
  await expect(percent('drive_in', '', 100)).rejects.toMatchObject({ code: '23514' });
  for (const bp of [-9_000, 20_000]) await percent('delivery', `c${bp}`, bp);
  await percent('delivery', '', 0);
  await expect(percent('delivery', '', 10)).rejects.toMatchObject({ code: '23505' });

  const fixed = (kind: string, price: number) => pool.query(`INSERT INTO branch_type_fixed_prices VALUES ('t', 'b', 'parking', $1, 'x', $2)`, [kind, price]);
  for (const bad of [-1, 1_000_000_001]) await expect(fixed('item', bad)).rejects.toMatchObject({ code: '23514' });
  await expect(fixed('category', 1)).rejects.toMatchObject({ code: '23514' });
  for (const kind of ['item', 'option', 'deal']) await fixed(kind, 0);
}, 40_000);
