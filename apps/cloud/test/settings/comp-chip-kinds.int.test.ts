import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { dropScratchDatabases, migrationsUpTo, scratchDatabaseAt } from '../helpers/scratch-db';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 08 v1.4 Part C §5.2 (rows A-0, A-1, A-2, C10, C11a), §10.3 tests 31 and 37 (migration halves): a scratch database
// migrated to 0027 (the base) with branches holding the old 5-label default, only "Other", custom labels, and an owner;
// then the real folder up to 0028_comp_chips_meal_people.sql (⚠️ 01a v2.19 CR-1, QA28-3: only up to 0028, as 0032 rewrites
// 0028's untouched default; its own test is test/db/comp-reasons-owner-list-migration.int.test.ts).
const T = 1_761_000_000_000;
const TN = 't1';

let pool: pg.Pool;
let preVersions: Record<string, number> = {};
let preEntities: string[] = [];
const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);
const entityList = async (): Promise<string[]> =>
  [...((await q(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'config_audit_entity_check'`)).rows[0]!.def as string).matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]!);

beforeAll(async () => {
  ({ pool } = await scratchDatabaseAt(27));
  await q(`INSERT INTO tenants (tenant_id, name, currency_code, created_at) VALUES ($1, 'Pilot', 'PKR', $2)`, [TN, T]);
  for (const b of ['b_default', 'b_other', 'b_custom', 'b_none']) {
    await q(`INSERT INTO branches (tenant_id, branch_id, name, status, created_at) VALUES ($1, $2, $2, 'pending_hub', $3)`, [TN, b, T]);
  }
  await q(
    `INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at)
     SELECT tenant_id, branch_id, $2, $2 FROM branches WHERE tenant_id = $1 AND branch_id <> 'b_none'`,
    [TN, T],
  );
  await q(`UPDATE branch_engine_settings SET comp_reason_chips = ARRAY['other'] WHERE branch_id = 'b_other'`);
  await q(`UPDATE branch_engine_settings SET comp_reason_chips = ARRAY['Staff khana','Late','OTHER'] WHERE branch_id = 'b_custom'`);
  await q(
    `INSERT INTO owner_users (tenant_id, user_id, email, display_name, password_hash, allowed_branch_ids, created_at)
     VALUES ($1, 'u1', 'owner@example.test', 'Owner', 'x', ARRAY['b_default','b_other','b_custom','b_none'], $2)`,
    [TN, T],
  );
  preVersions = Object.fromEntries((await q(`SELECT branch_id, config_version FROM branches ORDER BY branch_id`)).rows.map((r) => [r.branch_id, Number(r.config_version)]));
  preEntities = await entityList();
  await migrate(pool, migrationsUpTo(28), fixedClock(T));
}, 40_000);

afterAll(async () => {
  await dropScratchDatabases();
}, 40_000);

async function refused(code: string, constraint: string | null, sql: string, params: unknown[] = []): Promise<void> {
  await expect(q(sql, params)).rejects.toMatchObject(constraint === null ? { code } : { code, constraint });
}

const settings = async (branch: string) =>
  (await q(`SELECT comp_reason_chips, comp_reason_chip_kinds FROM branch_engine_settings WHERE branch_id = $1`, [branch])).rows[0] as { comp_reason_chips: string[]; comp_reason_chip_kinds: string[] };

describe('[08c #31] cloud migration 0028: chips (A-0) and their kinds (A-1, C10)', () => {
  it('[08c #31] the old 5-label default → "Other" removed, 4 categories', async () => {
    expect(await settings('b_default')).toEqual({
      comp_reason_chips: ['Late', 'Wrong item', 'Quality', 'Guest'],
      comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp'],
    });
  });

  it('[08c #31] only "Other" → the new default; custom "Staff khana", "Late" → other, guest_comp (any-case "Other" dropped)', async () => {
    expect(await settings('b_other')).toEqual({
      comp_reason_chips: ['Late', 'Wrong item', 'Quality', 'Guest'],
      comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp'],
    });
    expect(await settings('b_custom')).toEqual({ comp_reason_chips: ['Staff khana', 'Late'], comp_reason_chip_kinds: ['other', 'guest_comp'] });
  });

  it('[08c #31, AD-6] a branch row inserted with every default (the issue-registration-code.ts insert) passes the CHECK', async () => {
    await q(
      `INSERT INTO branch_engine_settings (tenant_id, branch_id, created_at, updated_at) VALUES ($1, 'b_none', $2, $2)`,
      [TN, T],
    );
    expect(await settings('b_none')).toEqual({
      comp_reason_chips: ['Late', 'Wrong item', 'Quality', 'Guest'],
      comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp'],
    });
  });

  it('[08c #31] the CHECK refuses a length mismatch and an unknown category', async () => {
    await refused('23514', 'comp_reason_chip_kinds_valid', `UPDATE branch_engine_settings SET comp_reason_chip_kinds = ARRAY['other'] WHERE branch_id = 'b_default'`);
    await refused('23514', 'comp_reason_chip_kinds_valid', `UPDATE branch_engine_settings SET comp_reason_chips = ARRAY['Late'] WHERE branch_id = 'b_default'`);
    await refused('23514', 'comp_reason_chip_kinds_valid', `UPDATE branch_engine_settings SET comp_reason_chip_kinds = ARRAY['other','birthday'] WHERE branch_id = 'b_custom'`);
    await q(`UPDATE branch_engine_settings SET comp_reason_chips = ARRAY['Staff khana','Abbu'], comp_reason_chip_kinds = ARRAY['staff_meal','owner_meal'] WHERE branch_id = 'b_custom'`);
  });

  it('[08c #31] the release bump raises config_version of every branch (+1)', async () => {
    const { rows } = await q(`SELECT branch_id, config_version FROM branches ORDER BY branch_id`);
    // Only up to 0028 runs (01a v2.19 CR-1, QA28-3): 0028's own bump, once. [08c §5.2 release bump]
    expect(Object.fromEntries(rows.map((r) => [r.branch_id, Number(r.config_version)]))).toEqual(Object.fromEntries(Object.entries(preVersions).map(([b, v]) => [b, v + 1])));
  });
});

describe('[08c #37] cloud migration 0028: meal_people (C11a) and config_audit', () => {
  const insert = (o: { id?: string; name?: string; phone?: string; by?: string; tenant?: string } = {}) =>
    q(
      `INSERT INTO meal_people (tenant_id, meal_person_id, name, phone, archived_at, created_by, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NULL, $5, $6, $6)`,
      [o.tenant ?? TN, o.id ?? `mp${Math.random()}`, o.name ?? 'Abbu', o.phone ?? '+923001234567', o.by ?? 'u1', T],
    );

  it('[08c #37] a valid row; TEXT ids, BIGINT times; PK (tenant_id, meal_person_id)', async () => {
    await insert({ id: 'MP1' });
    const cols = (await q(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'meal_people' ORDER BY ordinal_position`)).rows;
    expect(cols).toEqual([
      { column_name: 'tenant_id', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'meal_person_id', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'name', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'phone', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'archived_at', data_type: 'bigint', is_nullable: 'YES' },
      { column_name: 'created_by', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'created_at', data_type: 'bigint', is_nullable: 'NO' },
      { column_name: 'updated_at', data_type: 'bigint', is_nullable: 'NO' },
    ]);
    await refused('23505', 'meal_people_pkey', `INSERT INTO meal_people SELECT * FROM meal_people WHERE meal_person_id = 'MP1'`);
  });

  it('[08c #37] CHECKs: name 1–60 after btrim; phone ^\\+?[0-9]{7,19}$', async () => {
    await insert({ name: 'x'.repeat(60) });
    await refused('23514', 'meal_people_name_check', `INSERT INTO meal_people VALUES ('${TN}', 'n1', '   ', '+923001234567', NULL, 'u1', ${T}, ${T})`);
    await refused('23514', 'meal_people_name_check', `INSERT INTO meal_people VALUES ('${TN}', 'n2', '${'x'.repeat(61)}', '+923001234567', NULL, 'u1', ${T}, ${T})`);
    for (const phone of ['123456', '1'.repeat(20), '0300-1234567', '92+3001234567']) {
      await refused('23514', 'meal_people_phone_check', `INSERT INTO meal_people VALUES ('${TN}', 'p-${phone}', 'Abbu', '${phone}', NULL, 'u1', ${T}, ${T})`);
    }
    await insert({ phone: '1234567' });
    await insert({ phone: '+' + '1'.repeat(19) });
  });

  it('[08c #37] FKs: tenants and owner_users (tenant_id, created_by)', async () => {
    await refused('23503', 'meal_people_tenant_id_created_by_fkey', `INSERT INTO meal_people VALUES ('${TN}', 'f1', 'Abbu', '+923001234567', NULL, 'nobody', ${T}, ${T})`);
    await refused('23503', null, `INSERT INTO meal_people VALUES ('t-missing', 'f2', 'Abbu', '+923001234567', NULL, 'u1', ${T}, ${T})`);
  });

  it("[08c #37] config_audit entity CHECK = the live list (0019's) + 'meal_person'", async () => {
    expect(preEntities).toContain('recipe_version');
    expect(await entityList()).toEqual([...preEntities, 'meal_person']);
  });
});

// 08 v1.4 Part C §4.5 row B-1 (01b v1.18 §6.10), §10.3 test 32 (PATCH half): comp_reason_chip_kinds on the owner
// settings PATCH — chips + kinds as sent (lengths match); chips alone: the stored row's kinds kept for unchanged labels
// (trim(lower()), first match), 'other' for new ones; kinds alone: length checked against the stored chips. A mismatch
// → 400 VALIDATION_FAILED at path comp_reason_chip_kinds, nothing written. GET carries the kinds.
describe('[08c #32 PATCH half; 01b B-1] settings PATCH: comp_reason_chip_kinds, three shapes', () => {
  let cloud: TestCloud;
  let f: RestaurantFixture;
  let counter: ReturnType<typeof pgCounter>;
  const DEFAULT_CHIPS = ['Guest (free)', 'Remake / quality', 'Staff meal', 'Owner meal']; // ⚠️ 01a v2.19 CR-1 (QA28-3): the owner app's reasons (0032's default)
  const DEFAULT_KINDS = ['guest_comp', 'remake_quality', 'staff_meal', 'owner_meal']; // ⚠️ 01a v2.19 CR-1 (QA28-3): the owner app's reasons

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    f = await restaurantFixture(cloud);
  });

  const url = () => `/v1/admin/branches/${f.branches[0]}/settings`;
  const headers = () => ({ authorization: `Bearer ${f.token}` });
  const getBranch = async () => (await cloud.app.inject({ method: 'GET', url: url(), headers: headers() })).json().data.branch as Record<string, unknown> & { version: string };
  const patch = async (changes: object) =>
    cloud.app.inject({ method: 'PATCH', url: url(), headers: headers(), payload: { expected_version: (await getBranch()).version, ...changes } });
  const stored = async () =>
    (await cloud.pool.query(`SELECT comp_reason_chips, comp_reason_chip_kinds FROM branch_engine_settings WHERE branch_id = $1`, [f.branches[0]])).rows[0] as {
      comp_reason_chips: string[];
      comp_reason_chip_kinds: string[];
    };
  const refusedAtKinds = async (changes: object) => {
    const before = await stored();
    const response = await patch(changes);
    expect(response.statusCode, response.body).toBe(400);
    const { error } = response.json();
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details.issues).toEqual([{ path: 'comp_reason_chip_kinds', message: expect.any(String) }]);
    expect(await stored()).toEqual(before);
  };

  it('[08c #32] GET carries comp_reason_chip_kinds (the default; 0032: the owner app\'s reasons)', async () => {
    expect(await getBranch()).toMatchObject({ comp_reason_chips: DEFAULT_CHIPS, comp_reason_chip_kinds: DEFAULT_KINDS });
  });

  it('[08c #32] chips + kinds of equal length are taken as sent', async () => {
    const response = await patch({ comp_reason_chips: ['Late', 'Staff khana'], comp_reason_chip_kinds: ['guest_comp', 'staff_meal'] });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().data.branch).toMatchObject({ comp_reason_chips: ['Late', 'Staff khana'], comp_reason_chip_kinds: ['guest_comp', 'staff_meal'] });
    expect(await stored()).toEqual({ comp_reason_chips: ['Late', 'Staff khana'], comp_reason_chip_kinds: ['guest_comp', 'staff_meal'] });
  });

  it('[08c #32] chips + kinds of different lengths → 400 VALIDATION_FAILED at comp_reason_chip_kinds, nothing written', async () => {
    await refusedAtKinds({ comp_reason_chips: ['Late', 'Staff khana'], comp_reason_chip_kinds: ['guest_comp'] });
  });

  it('[08c #32] chips alone: unchanged labels keep their kinds (trim, lower), new labels get other; statements pinned', async () => {
    const response = await patch({ comp_reason_chips: [' remake / quality ', 'Staff khana', 'OWNER MEAL'] }); // ⚠️ 01a v2.19 CR-1 (QA28-3): the owner app's reasons (0032's default chips)
    expect(response.statusCode, response.body).toBe(200);
    // [08c B-1] 01b §6.10's write is 7 statements; the stored row the merge reads is the branch wire read under the
    // lock (it carries the kinds since B-1), so chips alone costs no statement beyond the 7.
    expect(counter.count).toBe(7);
    expect(await stored()).toEqual({ comp_reason_chips: [' remake / quality ', 'Staff khana', 'OWNER MEAL'], comp_reason_chip_kinds: ['remake_quality', 'other', 'owner_meal'] });
  });

  it('[08c #32, C9] chips alone: a reordered list keeps each label kind; a renamed label gets other', async () => {
    expect((await patch({ comp_reason_chips: ['Late', 'Staff khana'], comp_reason_chip_kinds: ['owner_meal', 'staff_meal'] })).statusCode).toBe(200);
    expect((await patch({ comp_reason_chips: ['Staff Khana', 'Late ', 'Owner'] })).statusCode).toBe(200);
    expect((await stored()).comp_reason_chip_kinds).toEqual(['staff_meal', 'owner_meal', 'other']);
  });

  it('[08c #32] kinds alone: the length of the stored chips is taken; another length → 400 at comp_reason_chip_kinds', async () => {
    const kinds = ['staff_meal', 'owner_meal', 'remake_quality', 'other'];
    const response = await patch({ comp_reason_chip_kinds: kinds });
    expect(response.statusCode, response.body).toBe(200);
    expect(await stored()).toEqual({ comp_reason_chips: DEFAULT_CHIPS, comp_reason_chip_kinds: kinds });
    await refusedAtKinds({ comp_reason_chip_kinds: ['staff_meal'] });
  });
});
