import type { RulesData } from '@pos/events';
import { BranchConfigSnapshotSchemaV4 } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { syncConfig } from '../../src/modules/config-sync/service';
import { SyncConfigQuery } from '../../src/modules/config-sync/schemas';
import { fixedClock } from '../../src/lib/clock';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, seedMenu, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 23 v0.2 §3, §7: the order settings in the cloud: the owner's rows, what a branch gets, and the old key (E-12).
const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };
type Value = number | string | null;
type Change = { key: string; category_id: string | null; item_id: string | null; value: Value };
const all = (key: string, value: Value): Change => ({ key, category_id: null, item_id: null, value });
const cat = (key: string, category_id: string, value: Value): Change => ({ key, category_id, item_id: null, value });
const dish = (key: string, item_id: string, value: Value): Change => ({ key, category_id: null, item_id, value });
const PCT = 'late.orange_pct';

describe('[23 v0.2 §3] /v1/admin/rules', () => {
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
  const seed = async (items = 4) => {
    f = await restaurantFixture(cloud);
    [here, there] = f.branches;
    await seedMenu(cloud.pool, f, { items });
  };
  beforeEach(async () => {
    bumpFails = false;
    await seed();
  });

  const q = (sql: string, params: unknown[] = []) => cloud.pool.query(sql, params);
  const url = (branch: string | null) => `/v1/admin/rules${branch === null ? '' : `?branch_id=${branch}`}`;
  const get = (branch: string | null, token?: string) => cloud.app.inject({ method: 'GET', url: url(branch), headers: owner(f, token).headers });
  const read = async (branch: string | null = null): Promise<RulesData> => {
    const r = await get(branch);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data;
  };
  const put = (branch_id: string | null, expected_version: string, changes: unknown[], token?: string, headers?: Record<string, string>) =>
    cloud.app.inject({ method: 'PUT', url: '/v1/admin/rules', headers: headers ?? owner(f, token).headers, payload: { branch_id, expected_version, changes } });
  const save = async (branch: string | null, ...changes: Change[]): Promise<string> => {
    const r = await put(branch, (await read(branch)).version, changes);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data.version;
  };
  const error = (r: { statusCode: number; json: () => { error: { code: string } } }) => [r.statusCode, r.json().error.code];
  const versions = async () => (await q('SELECT branch_id, config_version::int AS v FROM branches WHERE tenant_id = $1 ORDER BY branch_id', [f.tenantId])).rows.map((r) => r.v as number);
  const audits = async () => (await q(`SELECT branch_id, entity_id, action, before, after FROM config_audit WHERE tenant_id = $1 AND entity = 'order_rule' ORDER BY audit_id`, [f.tenantId])).rows;
  const snapshot = async (branch = here) => {
    const client = await cloud.pool.connect();
    try {
      counter.reset();
      const s = await buildSnapshot(client, Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([...f.branches]) }), branch, HEADER);
      return { whole: s, rules: s['order_rules'], old: (s['engine_settings'] as { dish_late_pct: number }).dish_late_pct, statements: counter.count };
    } finally {
      client.release();
    }
  };

  it('nothing set: no row, no key in the snapshot, the old key at 125; the same save twice writes nothing', async () => {
    const d = await read();
    expect([d.rows, counter.count, Object.hasOwn((await snapshot()).whole, 'order_rules'), (await snapshot()).old]).toEqual([[], 2, false, 125]);
    const before = await versions();
    expect(await save(null, all(PCT, null))).toBe(d.version);
    expect([await versions(), await audits()]).toEqual([before, []]);
    const set = await save(null, all(PCT, 140));
    const after = await versions();
    expect(after).toEqual(before.map((v) => v + 1));
    expect(await save(null, all(PCT, 140))).toBe(set);
    expect([await versions(), (await audits()).length, (await read()).version]).toEqual([after, 1, set]);
  });

  it('[E-1, E-2] all branches, one branch, a category and a dish; the hub gets them worked out, and the old key has the branch\'s base', async () => {
    await save(null, all(PCT, 150), cat(PCT, 'CT-1', 200), dish('late.alert_pct', 'IT-0001', 'off'));
    await save(here, all(PCT, 140), dish(PCT, 'IT-0002', 300), dish(PCT, 'IT-B', 310));
    const s = await snapshot();
    expect(BranchConfigSnapshotSchemaV4.safeParse(s.whole).error?.issues ?? []).toEqual([]);
    expect([s.rules, s.old]).toEqual([{ [PCT]: { base: 140, categories: { 'CT-1': 200 }, items: { 'IT-0002': 300 } }, 'late.alert_pct': { items: { 'IT-0001': 'off' } } }, 140]);
    expect(await snapshot(there)).toMatchObject({ old: 150, rules: { [PCT]: { base: 150 } } });
    expect((await read(here)).rows).toHaveLength(6);
    expect((await read()).rows).toHaveLength(3);
    // a sleeping dish waits with its values
    await q(`UPDATE menu_items SET archived_at = 1 WHERE tenant_id = $1 AND item_id = 'IT-0002'`, [f.tenantId]);
    expect((await snapshot()).rules).toMatchObject({ [PCT]: { base: 140, categories: { 'CT-1': 200 } } });
    expect((await snapshot()).rules).not.toMatchObject({ [PCT]: { items: expect.anything() } });
  });

  it('one audit row per setting, with its level and both values; one branch raises only its own version', async () => {
    const before = await versions();
    await save(here, all(PCT, 140), dish('late.stands_min', 'IT-0001', 9));
    await save(here, all(PCT, 145), dish('late.stands_min', 'IT-0001', null));
    const at = (await q('SELECT branch_id FROM branches WHERE tenant_id = $1 ORDER BY branch_id', [f.tenantId])).rows.map((r) => r.branch_id as string);
    expect(await versions()).toEqual(before.map((v, i) => (at[i] === here ? v + 2 : v)));
    const wide = (value: unknown) => ({ category_id: null, item_id: null, value });
    const one = (value: unknown) => ({ category_id: null, item_id: 'IT-0001', value });
    expect(await audits()).toEqual([
      { branch_id: here, entity_id: PCT, action: 'update', before: null, after: wide(140) },
      { branch_id: here, entity_id: 'late.stands_min', action: 'update', before: null, after: one(9) },
      { branch_id: here, entity_id: PCT, action: 'update', before: wide(140), after: wide(145) },
      { branch_id: here, entity_id: 'late.stands_min', action: 'update', before: one(9), after: null },
    ]);
  });

  it('what is refused: an old version, a value out of range, an unknown key, both levels, the same row twice, a strange id, 501 changes', async () => {
    const { version } = await read(here);
    const bad = async (...changes: unknown[]) => error(await put(here, version, changes));
    const no = [400, 'VALIDATION_FAILED'];
    expect(await bad(all(PCT, 109))).toEqual(no);
    expect(await bad(all(PCT, 'off'))).toEqual(no);
    expect(await bad(all(PCT, 125.5))).toEqual(no);
    expect(await bad(all('late.nothing', 3))).toEqual(no);
    expect(await bad({ ...cat(PCT, 'CT-1', 130), item_id: 'IT-0001' })).toEqual(no);
    expect(await bad(all(PCT, 130), all(PCT, 140))).toEqual(no);
    expect(await bad(...Array.from({ length: 501 }, (_, i) => dish(PCT, `I${i}`, 130)))).toEqual(no);
    expect(error(await put(here, version, [dish(PCT, 'IT-NONE', 130)]))[1]).toBe('CONFIG_REFERENCE_INVALID');
    expect(error(await put(here, version, [cat(PCT, 'CT-NONE', 130)]))[1]).toBe('CONFIG_REFERENCE_INVALID');
    await save(null, all(PCT, 150));
    expect(error(await put(here, version, [all(PCT, 130)]))).toEqual([409, 'CONFIG_STALE']);
    expect((await read(here)).rows).toHaveLength(1);
  });

  it('two first saves at once: one wins, the other is told; a save that breaks off leaves nothing', async () => {
    const { version } = await read();
    const both = await Promise.all([put(null, version, [all(PCT, 140)]), put(null, version, [all(PCT, 160)])]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const before = [await read(), await versions(), (await audits()).length];
    bumpFails = true;
    expect((await put(null, (await read()).version, [all(PCT, 200)])).statusCode).toBe(500);
    bumpFails = false;
    expect([await read(), await versions(), (await audits()).length]).toEqual(before);
  });

  it('[E-9] one branch needs that branch, "All branches" every branch of the owner', async () => {
    const { version } = await read(here);
    await q('UPDATE owner_users SET allowed_branch_ids = $2 WHERE tenant_id = $1', [f.tenantId, [here]]);
    expect(error(await put(null, (await read()).version, [all(PCT, 140)]))).toEqual([403, 'PERMISSION_DENIED']);
    expect((await put(here, version, [all(PCT, 140)])).statusCode).toBe(200);
    expect(error(await get('BR-NOT-MINE'))[0]).toBeGreaterThanOrEqual(403);
  });

  // 24 v0.3 T-8: settings with words and with roles, for the restaurant and a branch only
  it('[24 T-8] roles and yes/no: saved, sent to the hub, the same roles again write nothing; a category, a dish, a strange role are refused', async () => {
    const roles = (await q('SELECT role_id FROM roles WHERE tenant_id = $1 ORDER BY role_id', [f.tenantId])).rows.map((r) => r.role_id as string);
    expect(roles.length).toBeGreaterThanOrEqual(2);
    const [a, b] = roles as [string, string];
    const put1 = async (...changes: unknown[]) => put(null, (await read()).version, changes);
    const row = (key: string, value: unknown, o: object = {}) => ({ key, category_id: null, item_id: null, value, ...o });
    expect((await put1(row('handover.back_who', [a, b]), row('handover.back_ok', 'yes'), row('handover.back_paid', 'no'))).statusCode).toBe(200);
    expect((await snapshot()).rules).toEqual({ 'handover.back_who': { base: [a, b] }, 'handover.back_ok': { base: 'yes' }, 'handover.back_paid': { base: 'no' } });
    const [stood, rows] = [await versions(), (await audits()).length];
    expect((await put1(row('handover.back_who', [b, a]), row('handover.back_ok', 'yes'))).statusCode).toBe(200);
    expect([await versions(), (await audits()).length]).toEqual([stood, rows]);

    expect(error(await put1(row('handover.back_ok', 'no', { category_id: 'c' })))).toEqual([400, 'VALIDATION_FAILED']);
    expect(error(await put1(row('handover.back_who', [a], { item_id: 'i' })))).toEqual([400, 'VALIDATION_FAILED']);
    for (const bad of [[], [a, a], 'off', 3]) expect(error(await put1(row('handover.back_who', bad))), JSON.stringify(bad)).toEqual([400, 'VALIDATION_FAILED']);
    expect(error(await put1(row('handover.back_who', [a, 'nobody'])))).toEqual([422, 'CONFIG_REFERENCE_INVALID']);

    // one branch goes back to "everybody" although all branches have roles
    expect((await put(here, (await read(here)).version, [row('handover.back_who', 'all')])).statusCode).toBe(200);
    expect(Object.keys((await snapshot(here)).rules as object)).not.toContain('handover.back_who');
    expect((await snapshot(there)).rules).toMatchObject({ 'handover.back_who': { base: [a, b] } });
  });

  it('[E-7] the hub says what it can with its config request; the page is told which hubs cannot', async () => {
    const ask = (raw: object) => syncConfig(cloud.pool, fixedClock(5), Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([here]) }), SyncConfigQuery.parse({ config_version: 0, directory_version: 0, ...raw }));
    expect((await read()).old_hubs.sort()).toEqual([...f.branches].sort());
    await ask({ features: 'type_prices,order_rules,Odd name' });
    expect([(await read(here)).old_hubs, (await read()).old_hubs.sort()]).toEqual([[], f.branches.slice(1).sort()]);
    await ask({});
    expect((await read(here)).old_hubs).toEqual([here]);
  });

  it('the number of statements does not grow with the menu: 300 dishes with their own values', async () => {
    const before = (await snapshot()).statements;
    await save(here, dish(PCT, 'IT-0001', 130));
    const few = counter.count;
    await seed(300);
    const many = Array.from({ length: 300 }, (_, i) => dish(PCT, `IT-${String(i).padStart(4, '0')}`, 130 + (i % 50)));
    await save(here, ...many);
    expect(counter.count).toBe(few);
    const s = await snapshot();
    expect([s.statements, Object.keys((s.rules as { [PCT]: { items: object } })[PCT].items)]).toEqual([before, many.map((c) => c.item_id)]);
  });

  describe('[E-4] a new size', () => {
    const group = async () => {
      await q(`INSERT INTO variant_groups (tenant_id, variant_group_id, category_id, name, created_at, updated_at) VALUES ($1, 'VG', 'CT-1', 'Karahi sizes', 0, 0)`, [f.tenantId]);
      await q(`UPDATE menu_items SET variant_group_id = 'VG', variant_name = item_id WHERE tenant_id = $1 AND item_id IN ('IT-0001', 'IT-0002')`, [f.tenantId]);
    };
    const patchItem = (id: string, payload: object) => cloud.app.inject({ method: 'PATCH', url: `/v1/admin/menu-items/${id}`, headers: owner(f).headers, payload });
    const own = async (id: string) => (await read(here)).rows.filter((r) => r.item_id === id).map((r) => [r.key, r.branch_id, r.value]);

    it('joined to the group, and restored in it: it takes what all the others agree on, each branch for itself; where they differ its own stays', async () => {
      await group();
      await save(null, dish(PCT, 'IT-0001', 200), dish(PCT, 'IT-0002', 200), dish('late.alert_min', 'IT-0001', 5), dish('late.alert_min', 'IT-0002', 6), dish('late.stands_min', 'IT-0001', 7), dish('late.alert_min', 'IT-0003', 9));
      await save(here, dish('late.press_start_min', 'IT-0001', 'off'), dish('late.press_start_min', 'IT-0002', 'off'));
      const r = await patchItem('IT-0003', { variant_group_id: 'VG', variant_name: 'Third' });
      expect(r.statusCode, r.body).toBe(200);
      const taken = [['late.alert_min', null, 9], [PCT, null, 200], ['late.press_start_min', here, 'off']];
      expect(await own('IT-0003')).toEqual(taken);
      expect((await audits()).slice(-2).map((a) => [a.entity_id, a.branch_id, a.after.value])).toEqual([[PCT, null, 200], ['late.press_start_min', here, 'off']]);

      expect((await patchItem('IT-0003', { archived: true })).statusCode).toBe(200);
      await save(null, dish(PCT, 'IT-0001', 250), dish(PCT, 'IT-0002', 250));
      expect(await own('IT-0003')).toEqual(taken);
      expect((await patchItem('IT-0003', { archived: false })).statusCode).toBe(200);
      expect((await own('IT-0003'))[1]).toEqual([PCT, null, 250]);
      // another write of a size copies nothing
      await save(null, dish(PCT, 'IT-0003', 300));
      expect((await patchItem('IT-0003', { price_minor: 777 })).statusCode).toBe(200);
      expect((await own('IT-0003'))[1]).toEqual([PCT, null, 300]);
    });
  });

  describe('[E-12] the old percent of a branch', () => {
    const branch = async () => (await cloud.app.inject({ method: 'GET', url: `/v1/admin/branches/${here}/settings`, headers: owner(f).headers })).json().data.branch;
    const patchOld = async (dish_late_pct: number) => cloud.app.inject({ method: 'PATCH', url: `/v1/admin/branches/${here}/settings`, headers: owner(f).headers, payload: { expected_version: (await branch()).version, dish_late_pct } });

    it('an old page writes the branch\'s row, 125 deletes it, and it reads the base value; the Rules page sees the same', async () => {
      const r = await patchOld(140);
      expect(r.statusCode, r.body).toBe(200);
      expect([(await branch()).dish_late_pct, (await read(here)).rows.map((x) => x.value), (await snapshot()).old]).toEqual([140, [140], 140]);
      expect((await patchOld(125)).statusCode).toBe(200);
      expect([(await branch()).dish_late_pct, (await read(here)).rows]).toEqual([125, []]);
      await save(null, all(PCT, 160));
      expect((await branch()).dish_late_pct).toBe(160);
      // 125 here while all branches have 160 is a value of its own
      expect((await patchOld(125)).statusCode).toBe(200);
      expect([(await branch()).dish_late_pct, (await snapshot()).old, (await snapshot(there)).old]).toEqual([125, 125, 160]);
    });
  });
});
