import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedTenant } from '../../src/cli/seed-tenant';
import { SystemContext } from '../../src/cli/system-context';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { testIdGen } from '../../src/lib/ids';
import { assertTenantContext } from '../../src/db/tenant-scoped-repository';
import { syncConfig } from '../../src/modules/config-sync/service';
import { dropScratchDatabases, scratchDatabaseAt } from '../helpers/scratch-db';

// 08 v1.4 Part D §5.1, §10.4 test 31 (01c row C-1, 01a row A-1, 01b row B-1) and test 32's delivery half: a scratch
// database migrated to 0028 (the DB before 0029) with five tenants — seeded with every default role (the five 08d keys
// removed again, the state of a tenant seeded before 08d) plus a custom role and an archived custom role; seeded with
// its Manager archived; one with only a custom role; seeded with an Owner that already holds two of the five keys;
// seeded with Owner and Manager archived — and branches with engine settings rows; then the real folder (with
// 0029_inventory_receiving.sql). Re-applying the whole file is refused by the runner (schema_migrations + checksum,
// src/db/migrate.ts), so only the backfill statement's own idempotency is tested here.

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const migrationFile = fileURLToPath(new URL('../../src/db/migrations/0029_inventory_receiving.sql', import.meta.url));
const T = 1_761_000_000_000;
const KEYS = ['receive-stock', 'record-waste', 'count-inventory', 'close-daily-sheet', 'reverse-inventory-entry'];

let pool: pg.Pool;
const tenants: Record<'full' | 'archived' | 'custom' | 'partial' | 'gone', string> = { full: '', archived: '', custom: '', partial: '', gone: '' };
let preDirectory: Record<string, number> = {};
let preConfig: Record<string, number> = {};
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);

const directoryVersions = async (): Promise<Record<string, number>> =>
  Object.fromEntries((await q(`SELECT tenant_id, directory_version FROM tenants ORDER BY tenant_id`)).rows.map((r) => [r.tenant_id, Number(r.directory_version)]));
const configVersions = async (): Promise<Record<string, number>> =>
  Object.fromEntries((await q(`SELECT branch_id, config_version FROM branches ORDER BY branch_id`)).rows.map((r) => [r.branch_id, Number(r.config_version)]));

/** The five keys' grants of a tenant as `<default_key or name>:<permission>:<grant_type>:<scope>:<approver>`, sorted. */
async function grants(tenantId: string): Promise<string[]> {
  const { rows } = await q(
    `SELECT concat_ws(':', coalesce(r.default_key, r.name), rp.permission, rp.grant_type, rp.scope, coalesce(rp.approver_role_id, '-')) AS line
       FROM role_permissions rp JOIN roles r ON r.tenant_id = rp.tenant_id AND r.role_id = rp.role_id
      WHERE rp.tenant_id = $1 AND rp.permission = ANY($2)`,
    [tenantId, KEYS],
  );
  return rows.map((row) => row.line as string).sort();
}

const expected = (...keys: string[]): string[] => keys.flatMap((k) => KEYS.map((p) => `${k}:${p}:allowed:branch:-`)).sort();

async function refused(constraint: string, sql: string, params: unknown[] = []): Promise<void> {
  await expect(q(sql, params)).rejects.toMatchObject({ code: '23514', constraint });
}

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(28));
  // ⚠️ 12 v1.3 B-1 (0034): seed-tenant writes the Rider role; widen the default_key CHECK as 0034 does, so the seed
  // runs on this 0028 database (the Rider role holds none of the keys tested here)
  await pool.query(`ALTER TABLE roles DROP CONSTRAINT roles_default_key_check; ALTER TABLE roles ADD CONSTRAINT roles_default_key_check CHECK (default_key IN ('owner','manager','cashier','order_taker','waiter','cook','pass','rider'))`);
  const ids = testIdGen();
  const ctx = new SystemContext(pool);
  const seed = async (n: number): Promise<string> =>
    (await seedTenant(ctx, { name: `Pilot ${n}`, currency: 'PKR', ownerEmail: `o${n}@example.test`, ownerName: 'Ada', password: 'password-1', pin: '1234' }, { clock: fixedClock(T), ids })).tenant_id;
  tenants.full = await seed(1);
  tenants.archived = await seed(2);
  tenants.partial = await seed(3);
  tenants.gone = await seed(4);
  // Before 0029: no role holds the 08d keys (the seed of this release grants them; remove them again).
  await q(`DELETE FROM role_permissions WHERE permission = ANY($1)`, [KEYS]);
  // An Owner that already holds two of the five (one with a scope the owner chose, which the backfill keeps).
  await q(
    `INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, scope)
     SELECT tenant_id, role_id, p, 'allowed', s FROM roles, (VALUES ('receive-stock', 'own_tables'), ('count-inventory', 'branch')) v(p, s)
      WHERE tenant_id = $1 AND default_key = 'owner'`,
    [tenants.partial],
  );
  // Owner and Manager archived: nothing to grant, no bump.
  await q(`UPDATE roles SET archived_at = $2 WHERE tenant_id = $1 AND default_key IN ('owner', 'manager')`, [tenants.gone, T]);
  // An archived custom role (no default_key).
  await q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, archived_at) VALUES ($1, 'r_custom_old', 'Old keeper', 900000, $2)`, [tenants.full, T]);
  // A custom role (no default_key) holding an older key, and an archived Manager.
  for (const t of [tenants.full, tenants.archived]) {
    await q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms) VALUES ($1, $2, 'Store keeper', 900000)`, [t, `custom_${t}`]);
    await q(`INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, scope) VALUES ($1, $2, 'manage-stock', 'allowed', 'branch')`, [t, `custom_${t}`]);
  }
  await q(`UPDATE roles SET archived_at = $2 WHERE tenant_id = $1 AND default_key = 'manager'`, [tenants.archived, T]);
  // A tenant with only a custom role (no Owner / Manager by default_key): nothing to grant, no bump.
  tenants.custom = 't_custom';
  await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, 'Custom', 'PKR', $2)`, [tenants.custom, T]);
  await q(`INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms) VALUES ($1, 'r_custom', 'Boss', 900000)`, [tenants.custom]);
  // Branches (one per tenant, two on the first) with their engine settings rows; a stock item per unit / kind.
  const branches: Array<[string, string]> = [[tenants.full, 'b_full_1'], [tenants.full, 'b_full_2'], [tenants.archived, 'b_arch'], [tenants.custom, 'b_custom']];
  for (const [t, b] of branches) {
    await q(`INSERT INTO branches (tenant_id, branch_id, name, status, created_at) VALUES ($1, $2, $2, 'pending_hub', $3)`, [t, b, T]);
    await q(`INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at) VALUES ($1, $2, $3, $3)`, [t, b, T]);
  }
  await q(`UPDATE branches SET config_version = 7 WHERE branch_id = 'b_full_2'`);
  const items: Array<[string, string, string]> = [['si_g', 'g', 'ingredient'], ['si_ml', 'ml', 'ingredient'], ['si_piece', 'piece', 'prepared'], ['si_packet', 'g', 'packet']];
  for (const [id, unit, kind] of items) {
    await q(`INSERT INTO stock_items (tenant_id, stock_item_id, name, stock_unit, kind, created_at, updated_at) VALUES ($1, $2, $2, $3, $4, $5, $5)`, [tenants.full, id, unit, kind, T]);
  }
  preDirectory = await directoryVersions();
  preConfig = await configVersions();
  await migrate(pool, migrationsDir, fixedClock(T));
}, 60_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

describe('[08d #31] cloud migration 0029_inventory_receiving.sql on an 08b-era database', () => {
  it('[08d #31] defaults: stock items false / false, branch settings 300 / 50 000 (and on a row inserted later)', async () => {
    const items = await q(`SELECT DISTINCT must_weigh_on_receipt, track_piece_count FROM stock_items`);
    expect(items.rows).toEqual([{ must_weigh_on_receipt: false, track_piece_count: false }]);
    await q(`INSERT INTO branches (tenant_id, branch_id, name, status, created_at) VALUES ($1, 'b_new', 'b_new', 'pending_hub', $2)`, [tenants.full, T]);
    await q(`INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at) VALUES ($1, 'b_new', $2, $2)`, [tenants.full, T]);
    const settings = await q(`SELECT DISTINCT inventory_variance_pct_bp, inventory_variance_value_minor::int AS value FROM branch_engine_settings`);
    expect(settings.rows).toEqual([{ inventory_variance_pct_bp: 300, value: 50_000 }]);
    await q(`DELETE FROM branch_engine_settings WHERE branch_id = 'b_new'`);
    await q(`DELETE FROM branches WHERE branch_id = 'b_new'`);
  });

  it('[08d #31] the backfill grants the five keys to the active Owner + Manager by default_key only', async () => {
    expect(await grants(tenants.full)).toEqual(expected('owner', 'manager'));
    expect(await grants(tenants.archived)).toEqual(expected('owner')); // archived Manager: none
    expect(await grants(tenants.custom)).toEqual([]); // custom roles: none (the roles editor ticks them)
    expect((await grants(tenants.full)).filter((g) => g.startsWith('Store keeper') || g.startsWith('Old keeper'))).toEqual([]); // archived custom too
    expect(await grants(tenants.gone)).toEqual([]); // archived Owner (and Manager): none
  });

  it('[08d #31] an Owner already holding some of the five gets only the missing ones; its own rows are kept', async () => {
    expect(await grants(tenants.partial)).toEqual(
      [...expected('owner', 'manager').filter((g) => !g.startsWith('owner:receive-stock:')), 'owner:receive-stock:allowed:own_tables:-'].sort(),
    );
  });

  it('[08d #31] directory_version + 1 once per tenant that changed; every branch config_version + 1 once', async () => {
    expect(await directoryVersions()).toEqual({
      ...preDirectory,
      [tenants.full]: preDirectory[tenants.full]! + 1,
      [tenants.archived]: preDirectory[tenants.archived]! + 1,
      [tenants.partial]: preDirectory[tenants.partial]! + 1, // once, though it gained only some of the keys
      // ⚠️ 12 v1.3 B-1: the whole folder runs; 0034 gives the hand-made tenant (no seed) its Rider role → + 1; the seeded
      // tenants already have it from seed-tenant
      [tenants.custom]: preDirectory[tenants.custom]! + 1,
    });
    // 0029 bumps every branch once; the whole folder runs, and 0031 (03b v1.0.46 KR3-18/KR3-20) bumps every branch once more;
    // 0032 (01a v2.19 CR-1, QA28-3) bumps every branch once more.
    // 0038 (08 v1.4.7 E4-1, 01a v2.23 A-5) bumps every branch once more. [08 v1.4.7 release bump]
    // 0052 (03b v1.0.55 KR4-3) bumps every branch once more. [03b v1.0.55 release bump]
    expect(await configVersions()).toEqual(Object.fromEntries(Object.entries(preConfig).map(([b, v]) => [b, v + 5])));
  });

  it('[08d #31] a re-run of the backfill statement changes nothing', async () => {
    const text = readFileSync(migrationFile, 'utf8');
    const start = text.indexOf('WITH defaults');
    const end = text.indexOf(';', text.indexOf('UPDATE tenants SET directory_version', start)) + 1;
    expect(start).toBeGreaterThan(0);
    const before = { d: await directoryVersions(), g: await q(`SELECT count(*)::int AS n FROM role_permissions`) };
    await q(text.slice(start, end));
    expect(await directoryVersions()).toEqual(before.d);
    expect((await q(`SELECT count(*)::int AS n FROM role_permissions`)).rows).toEqual(before.g.rows);
    expect(await configVersions()).toEqual(Object.fromEntries(Object.entries(preConfig).map(([b, v]) => [b, v + 5]))); // 0029 + 0031 + 0032 + 0038 + 0052, as above
  });

  it('[08d #32] delivery half: a hub on the pre-0029 version gets the new body — items carry the two fields, engine_settings the two keys', async () => {
    const directory = Number((await q(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [tenants.full])).rows[0].directory_version);
    const result = await syncConfig(pool, fixedClock(T), assertTenantContext(Object.freeze({ tenantId: tenants.full, branchIds: Object.freeze(['b_full_1']) })), {
      config_version: preConfig.b_full_1!,
      directory_version: directory,
    });
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    const snapshot = result.data.config!.snapshot as {
      config_version: number;
      engine_settings: Record<string, unknown>;
      inventory: { items: Array<Record<string, unknown>> };
    };
    expect(snapshot.config_version).toBe(preConfig.b_full_1! + 5); // 0029 + 0031 (03b v1.0.46 release bump) + 0032 (01a v2.19 CR-1, QA28-3) + 0038 (08 v1.4.7 E4-1) + 0052 (03b v1.0.55 KR4-3)
    expect(snapshot.engine_settings).toMatchObject({ inventory_variance_pct_bp: 300, inventory_variance_value_minor: 50_000 });
    expect(snapshot.inventory.items).toHaveLength(4);
    for (const item of snapshot.inventory.items) expect(item).toMatchObject({ must_weigh_on_receipt: false, track_piece_count: false });
  });

  it('[08d #31] the CHECKs: weigh only on g items; piece count only on g / ml items that are not packets; ranges', async () => {
    const set = (col: string, id: string) => `UPDATE stock_items SET ${col} = true WHERE tenant_id = $1 AND stock_item_id = '${id}'`;
    await refused('stock_items_weigh_unit', set('must_weigh_on_receipt', 'si_ml'), [tenants.full]);
    await refused('stock_items_weigh_unit', set('must_weigh_on_receipt', 'si_piece'), [tenants.full]);
    await refused('stock_items_piece_count', set('track_piece_count', 'si_packet'), [tenants.full]);
    await refused('stock_items_piece_count', set('track_piece_count', 'si_piece'), [tenants.full]);
    await q(set('must_weigh_on_receipt', 'si_g'), [tenants.full]);
    await q(set('must_weigh_on_receipt', 'si_packet'), [tenants.full]);
    await q(set('track_piece_count', 'si_g'), [tenants.full]);
    await q(set('track_piece_count', 'si_ml'), [tenants.full]);
    await expect(q(`UPDATE branch_engine_settings SET inventory_variance_pct_bp = 0 WHERE branch_id = 'b_arch'`)).rejects.toMatchObject({ code: '23514' });
    await expect(q(`UPDATE branch_engine_settings SET inventory_variance_pct_bp = 10001 WHERE branch_id = 'b_arch'`)).rejects.toMatchObject({ code: '23514' });
    await expect(q(`UPDATE branch_engine_settings SET inventory_variance_value_minor = -1 WHERE branch_id = 'b_arch'`)).rejects.toMatchObject({ code: '23514' });
    await expect(q(`UPDATE branch_engine_settings SET inventory_variance_value_minor = 100000001 WHERE branch_id = 'b_arch'`)).rejects.toMatchObject({ code: '23514' });
    await q(`UPDATE branch_engine_settings SET inventory_variance_pct_bp = 10000, inventory_variance_value_minor = 100000000 WHERE branch_id = 'b_arch'`);
    await q(`UPDATE branch_engine_settings SET inventory_variance_pct_bp = 1, inventory_variance_value_minor = 0 WHERE branch_id = 'b_arch'`);
  });
});
