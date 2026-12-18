import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';

// ⚠️ 01a v2.19 CR-1 (QA28-3; QA27 #47, owner ruling 14): cloud migration 0032_comp_reasons_owner_list.sql. A scratch
// database migrated to 0031 with branches on 0028's untouched default, an owner-edited list, 0028's chips with edited
// kinds, and one without a settings row; then the folder up to 0032.

const T = 1_761_000_000_000;
const TN = 't1';
const OLD_CHIPS = ['Late', 'Wrong item', 'Quality', 'Guest'];
const OLD_KINDS = ['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp'];
const NEW_CHIPS = ['Guest (free)', 'Remake / quality', 'Staff meal', 'Owner meal'];
const NEW_KINDS = ['guest_comp', 'remake_quality', 'staff_meal', 'owner_meal'];
const EDITED_KINDS = ['other', 'remake_quality', 'remake_quality', 'staff_meal'];

let pool: pg.Pool;
let preVersions: Record<string, number> = {};
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);
const settings = async (branch: string) =>
  (await q(`SELECT comp_reason_chips, comp_reason_chip_kinds, updated_at::text AS updated_at FROM branch_engine_settings WHERE branch_id = $1`, [branch]))
    .rows[0] as { comp_reason_chips: string[]; comp_reason_chip_kinds: string[]; updated_at: string };

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(31));
  await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, 'Pilot', 'PKR', $2)`, [TN, T]);
  await q(
    `INSERT INTO branches (tenant_id, branch_id, name, status, config_version, created_at)
     VALUES ($1, 'b_default', 'b_default', 'pending_hub', 3, $2), ($1, 'b_custom', 'b_custom', 'pending_hub', 7, $2),
            ($1, 'b_kinds', 'b_kinds', 'pending_hub', 11, $2), ($1, 'b_none', 'b_none', 'pending_hub', 1, $2)`,
    [TN, T],
  );
  await q(
    `INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at)
     SELECT tenant_id, branch_id, $2, $2 FROM branches WHERE tenant_id = $1 AND branch_id <> 'b_none'`,
    [TN, T],
  );
  await q(`UPDATE branch_engine_settings SET comp_reason_chips = ARRAY['Late','Staff khana'], comp_reason_chip_kinds = ARRAY['guest_comp','staff_meal'] WHERE branch_id = 'b_custom'`);
  await q(`UPDATE branch_engine_settings SET comp_reason_chip_kinds = $1 WHERE branch_id = 'b_kinds'`, [EDITED_KINDS]);
  // the base: 0028's default is what a new row got before 0032
  expect(await settings('b_default')).toMatchObject({ comp_reason_chips: OLD_CHIPS, comp_reason_chip_kinds: OLD_KINDS });
  preVersions = Object.fromEntries((await q(`SELECT branch_id, config_version FROM branches ORDER BY branch_id`)).rows.map((r) => [r.branch_id, Number(r.config_version)]));
  await migrate(pool, migrationsUpTo(32), fixedClock(T));
}, 40_000);

afterAll(dropScratchDatabases, 40_000);

describe('[01a v2.19 CR-1, QA28-3] cloud migration 0032: the comp reasons are the owner app\'s list', () => {
  it('a branch on 0028\'s untouched default takes the owner app\'s reasons, each with its own kind; updated_at untouched', async () => {
    expect(await settings('b_default')).toEqual({ comp_reason_chips: NEW_CHIPS, comp_reason_chip_kinds: NEW_KINDS, updated_at: String(T) });
  });

  it('an owner-edited list stays as it is: edited chips, and 0028\'s chips with edited kinds', async () => {
    expect(await settings('b_custom')).toEqual({ comp_reason_chips: ['Late', 'Staff khana'], comp_reason_chip_kinds: ['guest_comp', 'staff_meal'], updated_at: String(T) });
    expect(await settings('b_kinds')).toEqual({ comp_reason_chips: OLD_CHIPS, comp_reason_chip_kinds: EDITED_KINDS, updated_at: String(T) });
  });

  it('[AD-9] the release bump raises config_version of every branch (+1), the one without a settings row included; no config_audit row', async () => {
    const { rows } = await q(`SELECT branch_id, config_version FROM branches ORDER BY branch_id`);
    expect(Object.fromEntries(rows.map((r) => [r.branch_id, Number(r.config_version)]))).toEqual(
      Object.fromEntries(Object.entries(preVersions).map(([b, v]) => [b, v + 1])),
    );
    expect((await q(`SELECT count(*)::int AS n FROM config_audit`)).rows[0]).toEqual({ n: 0 });
  });

  it('[AD-6] a branch row inserted with every default (the issue-registration-code.ts insert) gets the new pair and passes the CHECK', async () => {
    await q(`INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at) VALUES ($1, 'b_none', $2, $2)`, [TN, T]);
    expect(await settings('b_none')).toMatchObject({ comp_reason_chips: NEW_CHIPS, comp_reason_chip_kinds: NEW_KINDS });
    // the CHECK is still in force on the new defaults
    await expect(q(`UPDATE branch_engine_settings SET comp_reason_chips = ARRAY['Guest (free)'] WHERE branch_id = 'b_none'`)).rejects.toMatchObject({
      code: '23514',
      constraint: 'comp_reason_chip_kinds_valid',
    });
  });
});
