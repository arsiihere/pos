import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// 01b v1.15 §6.3a, §6.15 (owner 2026-11-29 QA-R4, ruling R4-1): a scratch database migrated to 0024 (the predecessor of
// 0025) with tenants whose Pass role was seeded at the old 5-minute default, then the real folder (with
// 0025_pass_role_idle.sql).

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const T = 1_761_000_000_000;

let pool: pg.Pool;
let before: Record<string, number> = {};
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);

async function role(tenant: string, roleId: string, name: string, key: string | null, idleMs: number, archived: number | null = null): Promise<void> {
  await q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key, archived_at) VALUES ($1, $2, $3, $4, $5, $6)`, [tenant, roleId, name, idleMs, key, archived]);
}
async function versions(): Promise<Record<string, number>> {
  const { rows } = await q(`SELECT tenant_id, directory_version FROM tenants ORDER BY tenant_id`);
  return Object.fromEntries(rows.map((r) => [r.tenant_id, Number(r.directory_version)]));
}
async function idle(): Promise<Array<[string, number]>> {
  return (await q(`SELECT role_id, session_idle_ttl_ms FROM roles WHERE default_key IS DISTINCT FROM 'rider' ORDER BY role_id` /* ⚠️ 12 v1.3 B-1: 0034's Rider roles (its own test) left out */)).rows.map((r) => [r.role_id, Number(r.session_idle_ttl_ms)]);
}

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(24));
  for (const t of ['tA', 'tB', 'tC']) await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, $1, 'PKR', $2)`, [t, T]);
  // tA: the default Pass role at the old 5 min (renamed by the owner) → 30 min; its 5-minute Cook stays
  await role('tA', 'rA-pass', 'Expo', 'pass', 300_000);
  await role('tA', 'rA-cook', 'Cook', 'cook', 300_000);
  // tB: the owner set the Pass role to 10 min — kept
  await role('tB', 'rB-pass', 'Pass', 'pass', 600_000);
  // tC: an archived default Pass role and a key-less custom "Pass" at 5 min — neither changes
  await role('tC', 'rC-pass-old', 'Pass', 'pass', 300_000, T);
  await role('tC', 'rC-custom', 'Pass', null, 300_000);
  before = await versions();
  await migrate(pool, migrationsDir, fixedClock(T));
}, 40_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[01b v1.15 owner 2026-11-29 QA-R4 R4-1] cloud migration 0025_pass_role_idle.sql', () => {
  it("an active default Pass role at the old 5 min moves to 30 min; an owner's own value, archived and custom roles stay", async () => {
    expect(await idle()).toEqual([
      ['rA-cook', 300_000],
      ['rA-pass', 1_800_000],
      ['rB-pass', 600_000],
      ['rC-custom', 300_000],
      ['rC-pass-old', 300_000],
    ]);
  });

  it('directory_version +1 only for a tenant whose Pass role changed', async () => {
    const after = await versions();
    // ⚠️ 12 v1.3 B-1: + 1 each by 0034 (every tenant gains its Rider role; its own test: rider-role-migration.int.test.ts)
    expect(after['tA']).toBe(before['tA']! + 2);
    expect(after['tB']).toBe(before['tB']! + 1);
    expect(after['tC']).toBe(before['tC']! + 1);
  });
});
