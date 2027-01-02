import type { Form } from '@pos/domain';
import { BranchConfigSnapshotSchemaV4, BranchForms, formsBytes, FORMS_BYTES_MAX, type BranchFormsData } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 17 v0.4 §3, §6 (C-1 to C-6; C-T2, C-T3, C-T4 and C-T6 in the cloud): the owner makes the forms of one branch.
const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };
const formId = (n: number) => `01J000000000000000000000${String(n).padStart(2, '0')}`;
type Typed = Omit<Form, 'rev'>;
const form = (n: number, more: Partial<Typed> = {}): Typed => ({ form_id: formId(n), name: `F${n}`, when: 'closing', fields: [{ id: 'aaaaaaa1', type: 'tick', label: 'One', required: true }], ...more });

describe('[17 v0.4 §6] the forms of a branch', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let f: RestaurantFixture;
  let here: string;
  let there: string;
  let bumpFails = false;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset(), beforeBump: async () => { if (bumpFails) throw new Error('stopped before the bump'); } } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    bumpFails = false;
    f = await restaurantFixture(cloud);
    [here, there] = f.branches;
  });

  const url = (branch = here) => `/v1/admin/branches/${branch}/forms`;
  const get = (branch?: string, token?: string) => cloud.app.inject({ method: 'GET', url: url(branch), headers: owner(f, token).headers });
  const put = (expected_version: number, forms: unknown, branch?: string, token?: string) =>
    cloud.app.inject({ method: 'PUT', url: url(branch), headers: owner(f, token).headers, payload: { expected_version, forms } as object });
  const saved = async (expected_version: number, forms: unknown[], branch?: string): Promise<BranchFormsData> => {
    const r = await put(expected_version, forms, branch);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data;
  };
  const read = async (branch?: string): Promise<BranchFormsData> => (await get(branch)).json().data;
  const code = (r: { statusCode: number; json: () => { error: { code: string } } }) => [r.statusCode, r.json().error.code];
  const configVersion = async (branch = here) => Number((await cloud.pool.query('SELECT config_version FROM branches WHERE branch_id = $1', [branch])).rows[0].config_version);
  const audits = async () => (await cloud.pool.query(`SELECT branch_id, entity_id, action, before, after FROM config_audit WHERE entity = 'branch_forms' ORDER BY at, audit_id`)).rows;
  const snapshot = async (branch = here) => {
    const client = await cloud.pool.connect();
    try {
      counter.reset();
      const s = await buildSnapshot(client, Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) }), branch, HEADER);
      return { forms: s.forms, statements: counter.count, whole: s };
    } finally {
      client.release();
    }
  };

  it('[C-1] none at the start: version 0, one statement; the hub is told so too', async () => {
    const r = await get();
    expect([r.statusCode, r.json().data, counter.count]).toEqual([200, { forms: [], version: 0 }, 1]);
    expect(await snapshot()).toMatchObject({ forms: [], statements: 36 }); // 20 §4: + 1 type prices; 23 §3: + 1 order_rules
    expect(await saved(0, [])).toEqual({ forms: [], version: 0 });
    expect(await audits()).toEqual([]);
  });

  it('[C-T2] every type comes back letter for letter, in the order given, and goes to the hub of that branch only', async () => {
    const base = { label: 'فریزر 😀', required: false };
    const all = form(1, {
      name: ' صبح 🌅 ',
      when: 'any',
      fields: [
        { ...base, id: 'aaaaaaa1', type: 'tick' },
        { ...base, id: 'aaaaaaa2', type: 'number', unit: '°C', min: -2500, max: 450 },
        { ...base, id: 'aaaaaaa3', type: 'text' },
        { ...base, id: 'aaaaaaa4', type: 'choice', many: true, options: [{ id: 'ooooooo1', label: 'A' }, { id: 'ooooooo2', label: 'B', needs_note: true }] },
        { ...base, id: 'aaaaaaa5', type: 'date' },
        { ...base, id: 'aaaaaaa6', type: 'time' },
      ],
    });
    const stored = [{ ...all, name: 'صبح 🌅', rev: 1 }, { ...form(0), rev: 1 }];
    expect(await saved(0, [{ ...all, rev: 77 }, form(0)])).toEqual({ forms: stored, version: 1 });
    expect(await read()).toEqual({ forms: stored, version: 1 });
    const s = await snapshot();
    expect([s.forms, s.statements]).toEqual([stored, 36]); // 20 §4: + 1 type prices; 23 §3: + 1 order_rules
    expect(BranchForms.safeParse(s.forms).success).toBe(true);
    expect(BranchConfigSnapshotSchemaV4.safeParse(s.whole).error?.issues ?? []).toEqual([]);
    expect(await read(there)).toEqual({ forms: [], version: 0 });
    expect((await snapshot(there)).forms).toEqual([]);
  });

  it('[C-T2] refused at the bounds: 21 forms, half an emoji, unknown keys, an id twice; over 64 KB', async () => {
    const many = (k: number) => Array.from({ length: k }, (_, i) => form(i));
    const long = (label: number) => Array.from({ length: 20 }, (_, i) => form(i, { fields: Array.from({ length: 30 }, (_, n) => ({ id: `f${String(n).padStart(7, '0')}`, type: 'tick' as const, label: 'ک'.repeat(label), required: true })) }));
    expect(formsBytes(long(5))).toBeLessThan(FORMS_BYTES_MAX);
    expect(formsBytes(long(40))).toBeGreaterThan(FORMS_BYTES_MAX);
    for (const bad of [many(21), [form(1, { name: 'a\ud83d' })], [{ ...form(1), more: 1 }], [form(1), form(1)], [form(1, { fields: [] })], long(40)]) {
      expect(code(await put(0, bad))).toEqual([400, 'VALIDATION_FAILED']);
    }
    expect((await saved(0, long(5))).forms).toHaveLength(20);
    expect((await saved(1, many(20))).version).toBe(2);
  });

  it('[C-T3] `rev` moves on the form that changed, not when the order changes; one audit row and one bump a save', async () => {
    const before = [await configVersion(), await configVersion(there)];
    await saved(0, [form(1), form(2)]);
    const revs = (d: BranchFormsData) => d.forms.map((x) => [x.form_id, x.rev]);
    expect(revs(await saved(1, [form(2), form(1)]))).toEqual([[formId(2), 1], [formId(1), 1]]);
    expect(revs(await saved(2, [form(2), form(1, { name: 'New' }), form(3)]))).toEqual([[formId(2), 1], [formId(1), 3], [formId(3), 3]]);
    expect(await saved(3, [])).toEqual({ forms: [], version: 4 });
    expect((await audits()).map((a) => [a.branch_id, a.entity_id, a.action, a.before?.length ?? null, a.after.length])).toEqual([
      [here, here, 'create', null, 2], [here, here, 'update', 2, 2], [here, here, 'update', 2, 3], [here, here, 'update', 3, 0],
    ]);
    expect([await configVersion(), await configVersion(there)]).toEqual([before[0]! + 4, before[1]]);
  });

  it('[C-T3] the same save again is 200 whatever version it names, and writes nothing; another one is CONFIG_STALE', async () => {
    await saved(0, [form(1)]);
    const at = await configVersion();
    expect(await saved(0, [form(1)])).toEqual({ forms: [{ ...form(1), rev: 1 }], version: 1 });
    expect(code(await put(0, [form(2)]))).toEqual([409, 'CONFIG_STALE']);
    expect(code(await put(2, [form(2)]))).toEqual([409, 'CONFIG_STALE']);
    expect([await configVersion(), (await audits()).length]).toEqual([at, 1]);
  });

  it('[C-T3] two first saves at once: one is stored, the other is told', async () => {
    const both = await Promise.all([put(0, [form(1)]), put(0, [form(2)])]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect([(await read()).version, (await audits()).length]).toEqual([1, 1]);
  });

  it('[C-2, C-T2] "when" is chosen once; a deleted form leaves its id free, and what comes under it is a new `rev`', async () => {
    await saved(0, [form(1)]);
    const r = await put(1, [form(1, { when: 'any' })]);
    expect([...code(r), r.json().error.details]).toEqual([400, 'VALIDATION_FAILED', { issues: [{ path: 'forms.0.when', message: 'cannot be changed' }] }]);
    await saved(1, []);
    expect((await saved(2, [form(1, { when: 'any' })])).forms).toEqual([{ ...form(1, { when: 'any' }), rev: 3 }]);
  });

  it('[C-T4] a deleted form is gone from what the hub gets', async () => {
    await saved(0, [form(1), form(2)]);
    await saved(1, [form(2)]);
    expect((await snapshot()).forms).toEqual([{ ...form(2), rev: 1 }]);
  });

  it('nothing is kept when the save stops half way', async () => {
    bumpFails = true;
    expect((await put(0, [form(1)])).statusCode).toBe(500);
    expect([await read(), await audits()]).toEqual([{ forms: [], version: 0 }, []]);
  });

  it('[C-35, C-T3] another branch is refused before any statement on it', async () => {
    await cloud.pool.query('UPDATE owner_users SET allowed_branch_ids = $2 WHERE user_id = $1', [f.userId, [here]]);
    const token = f.tokenFor([here]);
    for (const branch of [there, f.other.branchId]) {
      expect(code(await get(branch, token))).toEqual([404, 'BRANCH_NOT_FOUND']);
      expect(code(await put(0, [form(1)], branch, token))).toEqual([404, 'BRANCH_NOT_FOUND']);
    }
    expect((await cloud.pool.query('SELECT 1 FROM branch_forms')).rowCount).toBe(0);
  });
});
