import type { OwnerDeliveries, OwnerDeliveryLine } from '@pos/domain';
import { BranchConfigSnapshotSchemaV4, type StockOrderingWire } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSnapshot, type SnapshotHeader } from '../../src/modules/config-sync/builder';
import { pgCounter } from '../helpers/pg-counter';
import { owner } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { inventoryFixture, type InventoryFixture } from '../inventory/fixtures';
import { doc, store } from '../owner-view/reads-helpers';

// 15 v0.3 O-1, O-3, O-37, row C-1 (S-7; T-1, T-8): how one item is ordered at one branch, read, written and sent to the hub.
const HEADER: SnapshotHeader = { config_version: 42, currency_code: 'PKR', tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };
const DATE = '2026-12-24';

describe('[15 v0.3 O-1, O-3] limits, safety and suppliers of an item', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let fx: InventoryFixture;
  let beef: string;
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
    cloud.clock.set(1_761_000_000_000);
    fx = await inventoryFixture(cloud);
    beef = fx.ids.beef;
    here = fx.lakeCity;
    there = fx.f.branches.find((b) => b !== here)!;
  }, 60_000);

  const url = (branch = here, item = beef) => `/v1/admin/stock-items/${item}/branches/${branch}/ordering`;
  const get = (branch?: string, item?: string, as = owner(fx.f)) => cloud.app.inject({ method: 'GET', url: url(branch, item), headers: as.headers });
  const read = async (branch?: string, item?: string): Promise<StockOrderingWire> => {
    const r = await get(branch, item);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data.ordering;
  };
  const NONE = { stock_unit: 'g', min_qty: null, max_qty: null, safety_bp: null, keep_days: null, suppliers: [] as object[] };
  const put = async (changes: object, branch?: string, item?: string, version?: string, as = owner(fx.f)) =>
    cloud.app.inject({ method: 'PUT', url: url(branch, item), headers: as.headers, payload: { ...NONE, expected_version: version ?? (await read(branch, item)).version, ...changes } });
  const saved = async (changes: object, branch?: string): Promise<StockOrderingWire> => {
    const r = await put(changes, branch);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data.ordering;
  };
  const supplier = async (name: string, branch = here): Promise<string> => {
    const r = await cloud.app.inject({ method: 'POST', url: '/v1/admin/suppliers', headers: owner(fx.f).headers, payload: { branch_id: branch, name, phone: null, cadence: 'daily', late_after_days: 1 } });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.supplier.supplier_id;
  };
  const retire = (id: string) => cloud.pool.query('UPDATE suppliers SET archived_at = 1 WHERE supplier_id = $1', [id]);
  const versions = async () => Object.fromEntries((await cloud.pool.query('SELECT branch_id, config_version::int AS v FROM branches WHERE tenant_id = $1', [fx.f.tenantId])).rows.map((r) => [r.branch_id, r.v as number]));
  const audits = async () => (await cloud.pool.query(`SELECT branch_id, entity_id, action, before, after FROM config_audit WHERE tenant_id = $1 AND entity = 'stock_item_ordering' ORDER BY at, audit_id`, [fx.f.tenantId])).rows;
  const code = (r: { json: () => { error: { code: string; details: unknown } } }) => r.json().error;
  const snapshot = async (branch = here) => {
    const client = await cloud.pool.connect();
    try {
      counter.reset();
      const s = await buildSnapshot(client, Object.freeze({ tenantId: fx.f.tenantId, branchIds: Object.freeze([...fx.f.branches]) }), branch, HEADER);
      return { ordering: (s as { ordering: { items: unknown[] } }).ordering, statements: counter.count, whole: s };
    } finally {
      client.release();
    }
  };

  // ------------------------------------------------------------------------------------------ write and read

  it('nothing set: every number is null, not 0, and the safety is the preset', async () => {
    const name = await supplier('Karim Meat');
    expect(await read()).toEqual({
      stock_item_id: beef, branch_id: here, stock_unit: 'g', typed_unit: null, unit_changed: false, min_qty: null, max_qty: null, safety_bp: null, keep_days: null,
      suppliers: [], not_listed: [{ supplier_id: name, name: 'Karim Meat', brought: false, last_rate: null }], version: expect.any(String),
    });
  });

  it('limits, safety and suppliers in the order given; audited; only that branch is bumped; the same again writes nothing', async () => {
    const [a, b] = [await supplier('Azam Store'), await supplier('Bilal Store')];
    const before = await versions();
    const body = { min_qty: 5_000, max_qty: 20_000, safety_bp: 1_500, suppliers: [{ supplier_id: b, pack_qty: 5_000, lead_days: 0 }, { supplier_id: a }] };
    const now = await saved(body);
    expect(now).toMatchObject({ typed_unit: 'g', min_qty: 5_000, max_qty: 20_000, safety_bp: 1_500, not_listed: [] });
    // days preset 1; no pack = null
    expect(now.suppliers.map((s) => [s.supplier_id, s.pack_qty, s.lead_days, s.active])).toEqual([[b, 5_000, 0, true], [a, null, 1, true]]);
    expect(await versions()).toEqual({ ...before, [here]: before[here]! + 1 });
    expect(await audits()).toEqual([{ branch_id: here, entity_id: beef, action: 'branch_set', before: null, after: expect.objectContaining({ stock_unit: 'g', min_qty: 5_000 }) }]);

    expect((await saved(body)).version).toBe(now.version);
    expect(await versions()).toEqual({ ...before, [here]: before[here]! + 1 });
    expect(await audits()).toHaveLength(1);
    // the other branch has its own row
    expect(await read(there)).toMatchObject({ min_qty: null, suppliers: [], not_listed: [] });

    // moved: only the order changed
    const moved = await saved({ ...body, suppliers: [...body.suppliers].reverse() });
    expect(moved.suppliers.map((s) => s.supplier_id)).toEqual([a, b]);
    // all empty: the row is gone
    expect(await saved({})).toMatchObject({ typed_unit: null, min_qty: null, suppliers: [] });
    expect((await audits()).map((x) => x.action)).toEqual(['branch_set', 'branch_set', 'branch_removed']);
    expect((await cloud.pool.query('SELECT 1 FROM stock_item_suppliers WHERE tenant_id = $1', [fx.f.tenantId])).rowCount).toBe(0);
  });

  it('a safety of 0 % is a value, not "nothing set"', async () => {
    expect(await saved({ safety_bp: 0 })).toMatchObject({ typed_unit: 'g', safety_bp: 0 });
  });

  it('refuses one limit alone, a top at or below the bottom, and numbers outside the limits', async () => {
    const s = await supplier('Azam Store');
    const eleven = Array.from({ length: 11 }, (_, i) => ({ supplier_id: `s${i}` }));
    for (const bad of [
      { min_qty: 5 }, { max_qty: 5 }, { min_qty: 5, max_qty: 5 }, { min_qty: 6, max_qty: 5 }, { min_qty: -1, max_qty: 5 }, { min_qty: 1.5, max_qty: 5 },
      { safety_bp: -1 }, { safety_bp: 5_001 }, { suppliers: eleven }, { suppliers: [{ supplier_id: s }, { supplier_id: s }] },
      { suppliers: [{ supplier_id: s, pack_qty: 0 }] }, { suppliers: [{ supplier_id: s, lead_days: 15 }] }, { suppliers: [{ supplier_id: s, lead_days: -1 }] },
    ]) {
      const r = await put(bad);
      expect([r.statusCode, code(r).code], JSON.stringify(bad)).toEqual([400, 'VALIDATION_FAILED']);
    }
    expect(await saved({ min_qty: 0, max_qty: 1, safety_bp: 5_000, suppliers: [{ supplier_id: s, pack_qty: 1, lead_days: 14 }] })).toMatchObject({ min_qty: 0, max_qty: 1 });
  });

  it('an old version is refused, and of two savers one', async () => {
    const { version } = await read();
    const both = await Promise.all([put({ safety_bp: 100 }, here, beef, version), put({ safety_bp: 200 }, here, beef, version)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(code(both.find((r) => r.statusCode === 409)!)).toMatchObject({ code: 'CONFIG_STALE', details: { entity: 'stock_item_ordering', id: beef } });
  });

  it('a stop before the bump leaves nothing behind', async () => {
    const before = await versions();
    const { version } = await read();
    bumpFails = true;
    expect((await put({ safety_bp: 100 }, here, beef, version)).statusCode).toBe(500);
    bumpFails = false;
    expect([await versions(), (await read()).version, await audits()]).toEqual([before, version, []]);
  });

  it('another branch, another tenant and an unknown item', async () => {
    const only = owner(fx.f, fx.f.tokenFor([here]));
    await cloud.pool.query('UPDATE owner_users SET allowed_branch_ids = $2 WHERE user_id = $1', [fx.f.userId, [here]]);
    expect(code(await get(there, beef, only)).code).toBe('BRANCH_NOT_FOUND');
    expect(code(await put({ safety_bp: 1 }, there, beef, 'x', only)).code).toBe('BRANCH_NOT_FOUND');
    expect((await get(here, beef, only)).statusCode).toBe(200); // his own branch needs no right for every branch
    expect((await put({ safety_bp: 1 }, here, beef, (await get(here, beef, only)).json().data.ordering.version, only)).statusCode).toBe(200);
    expect(code(await get(here, 'nope', only)).code).toBe('STOCK_ITEM_NOT_FOUND');
    expect(code(await put({ safety_bp: 1 }, here, 'nope', 'x', only)).code).toBe('STOCK_ITEM_NOT_FOUND');
  });

  it('an item made in the kitchen, or put away, is not ordered', async () => {
    const made = (await cloud.pool.query(`SELECT stock_item_id FROM stock_items WHERE tenant_id = $1 AND kind = 'prepared' LIMIT 1`, [fx.f.tenantId])).rows[0].stock_item_id as string;
    const unit = (await read(here, made)).stock_unit;
    expect(code(await put({ stock_unit: unit, safety_bp: 1 }, here, made))).toMatchObject({ code: 'CONFIG_REFERENCE_INVALID', details: { reason: 'wrong_kind' } });
    await saved({ safety_bp: 100 });
    await cloud.pool.query('UPDATE stock_items SET archived_at = 1 WHERE stock_item_id = $1', [beef]);
    expect(code(await put({ safety_bp: 200 }))).toMatchObject({ code: 'CONFIG_REFERENCE_INVALID', details: { reason: 'archived' } });
    expect((await snapshot()).ordering).toEqual({ items: [] });
    expect((await put({})).statusCode).toBe(200); // taking it away is always allowed
  });

  // ------------------------------------------------------------------------------------------ suppliers

  it('only suppliers of this branch; one no longer used is no new choice, but keeps his place until he is removed (14 P-4)', async () => {
    const [a, b, far] = [await supplier('Azam Store'), await supplier('Bilal Store'), await supplier('Far Store', there)];
    for (const id of [far, 'nope']) expect(code(await put({ suppliers: [{ supplier_id: id }] }))).toMatchObject({ code: 'SUPPLIER_NOT_FOUND', details: { supplier_id: id } });
    await saved({ suppliers: [{ supplier_id: a }] });
    await retire(a);
    await retire(b);
    const now = await read();
    expect(now.suppliers).toEqual([{ supplier_id: a, name: 'Azam Store', active: false, pack_qty: null, lead_days: 1, last_rate: null }]);
    expect(now.not_listed).toEqual([]);
    expect(code(await put({ suppliers: [{ supplier_id: a }, { supplier_id: b }] }))).toMatchObject({ code: 'SUPPLIER_INACTIVE', details: { supplier_id: b } });
    expect((await saved({ safety_bp: 500, suppliers: [{ supplier_id: a, lead_days: 2 }] })).suppliers).toHaveLength(1);
    await saved({ safety_bp: 500 });
    expect(code(await put({ suppliers: [{ supplier_id: a }] })).code).toBe('SUPPLIER_INACTIVE');
  });

  // ------------------------------------------------------------------------------------------ last rates

  const line = (amount_minor: number, name: string | null, more: Partial<OwnerDeliveryLine> = {}): OwnerDeliveryLine => ({ receipt_event_id: 'E1', line_no: 1, business_date: DATE, amount_minor, qty_stock_units: 1_000, supplier: name, ...more });
  const push = async (items: OwnerDeliveries['items']) => {
    await cloud.pool.query('DELETE FROM owner_days WHERE tenant_id = $1', [fx.f.tenantId]);
    await store(cloud, fx.f.tenantId, doc(here, { date: '2026-12-25', id: 'DAY' }, (d) => { d.deliveries = { unpriced_receipts: 0, items }; }));
  };

  it('each supplier his own last rate and its date; who brought it and is not on the list comes first; none known = null', async () => {
    const [a, b, c] = [await supplier('Azam Store'), await supplier('Bilal Store'), await supplier('Cheema Store')];
    await saved({ suppliers: [{ supplier_id: a }] });
    await push([{ stock_item_id: beef, stock_unit: 'g', newest: line(200_000, 'cheema store'), before: line(184_000, 'Azam Store', { receipt_event_id: 'E0', business_date: '2026-12-20', qty_stock_units: 2_000 }), before_same_supplier: false }]);
    const now = await read();
    expect(now.suppliers[0]!.last_rate).toEqual({ business_date: '2026-12-20', display_per: { unit: 'kg', minor: '92000', below_one_minor: false } });
    expect(now.not_listed).toEqual([
      { supplier_id: c, name: 'Cheema Store', brought: true, last_rate: { business_date: DATE, display_per: { unit: 'kg', minor: '200000', below_one_minor: false } } },
      { supplier_id: b, name: 'Bilal Store', brought: false, last_rate: null },
    ]);
    // the same supplier twice: the newest wins
    await push([{ stock_item_id: beef, stock_unit: 'g', newest: line(200_000, 'Azam Store'), before: line(184_000, 'Azam Store', { receipt_event_id: 'E0' }), before_same_supplier: true }]);
    expect((await read()).suppliers[0]!.last_rate!.display_per.minor).toBe('200000');
  });

  it('a delivery in another unit, without a name, or of another item or branch is nobody\'s rate', async () => {
    const a = await supplier('Azam Store');
    await saved({ suppliers: [{ supplier_id: a }] });
    const known = async () => (await read()).suppliers[0]!.last_rate;
    await push([{ stock_item_id: beef, stock_unit: 'piece', newest: line(1, 'Azam Store'), before: null, before_same_supplier: false }]);
    expect(await known()).toBeNull();
    await push([{ stock_item_id: beef, stock_unit: 'g', newest: line(1, null), before: null, before_same_supplier: false }]);
    expect(await known()).toBeNull();
    await push([{ stock_item_id: fx.ids.ghee, stock_unit: 'g', newest: line(1, 'Azam Store'), before: null, before_same_supplier: false }]);
    expect(await known()).toBeNull();
    expect((await read(there)).not_listed).toEqual([]);
  });

  // ------------------------------------------------------------------------------------------ the unit

  it('a unit that changed: the read says so, numbers in the old unit are refused, the hub still gets the old row, new numbers mend it', async () => {
    const a = await supplier('Azam Store');
    await saved({ min_qty: 5_000, max_qty: 20_000, suppliers: [{ supplier_id: a, pack_qty: 5_000 }] });
    await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'piece' WHERE stock_item_id = $1`, [beef]);
    expect(await read()).toMatchObject({ stock_unit: 'piece', typed_unit: 'g', unit_changed: true, min_qty: 5_000 });
    expect((await snapshot()).ordering).toEqual({ items: [{ stock_item_id: beef, stock_unit: 'g', min_qty: 5_000, max_qty: 20_000, suppliers: [{ supplier_id: a, pack_qty: 5_000, lead_days: 1 }] }] });
    expect(code(await put({ min_qty: 5_000, max_qty: 20_000 })).code).toBe('CONFIG_STALE');
    expect(await saved({ stock_unit: 'piece', min_qty: 5, max_qty: 20, suppliers: [{ supplier_id: a }] })).toMatchObject({ typed_unit: 'piece', unit_changed: false, max_qty: 20 });
  });

  // ------------------------------------------------------------------------------------------ "Enough for how many days?"

  it('[15 v0.4 O-45, T-27] 1 to 90 days or none: alone in a row, in the version and the audit; cleared, the row is gone', async () => {
    for (const keep_days of [0, 91, 1.5, '3']) expect([(await put({ keep_days })).statusCode, keep_days]).toEqual([400, keep_days]);
    const old = Object.fromEntries(Object.entries(NONE).filter(([key]) => key !== 'keep_days'));
    // a page of before that does not know the field must not wipe it
    expect((await cloud.app.inject({ method: 'PUT', url: url(), headers: owner(fx.f).headers, payload: { ...old, expected_version: (await read()).version } })).statusCode).toBe(400);
    const before = await read();
    const three = await saved({ keep_days: 3 });
    expect(three).toMatchObject({ keep_days: 3, min_qty: null, max_qty: null, safety_bp: null, suppliers: [], unit_changed: false });
    expect(code(await put({ keep_days: 4 }, here, beef, before.version))).toMatchObject({ code: 'CONFIG_STALE', details: { entity: 'stock_item_ordering', id: beef } });
    expect((await saved({ keep_days: 90 })).version).not.toBe(three.version);
    expect((await saved({ keep_days: 1 })).keep_days).toBe(1);
    expect((await read(there)).keep_days).toBeNull();
    expect(await saved({})).toMatchObject({ keep_days: null, typed_unit: null });
    expect((await audits()).map((a) => [a.action, a.before?.keep_days ?? null, a.after?.keep_days ?? null])).toEqual([['branch_set', null, 3], ['branch_set', 3, 90], ['branch_set', 90, 1], ['branch_removed', 1, null]]);
    expect((await cloud.pool.query('SELECT 1 FROM stock_item_ordering WHERE tenant_id = $1', [fx.f.tenantId])).rowCount).toBe(0);
  });

  it('[15 v0.4 §5, C-2, T-27] the hub does not get it: the snapshot is byte for byte the same; only the version moves', async () => {
    const whole = async () => JSON.stringify((await snapshot()).whole);
    const [bare, v] = [await whole(), (await versions())[here]!];
    await saved({ keep_days: 3 });
    expect(await whole()).toBe(bare);
    expect((await versions())[here]).toBe(v + 1);
    const a = await supplier('Azam Store');
    for (const more of [{ min_qty: 5_000, max_qty: 20_000 }, { safety_bp: 0 }, { suppliers: [{ supplier_id: a }] }]) {
      await saved(more);
      const without = await whole();
      expect(without).toContain(beef);
      expect(JSON.parse(without).ordering.items).toHaveLength(1);
      await saved({ ...more, keep_days: 3 });
      expect(await whole()).toBe(without);
    }
  });

  it('[15 v0.4 §5] the days say nothing about a unit: they survive its change, and alone they ask nothing again', async () => {
    await saved({ keep_days: 3 });
    await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'piece' WHERE stock_item_id = $1`, [beef]);
    expect(await read()).toMatchObject({ keep_days: 3, unit_changed: false, typed_unit: 'g' });
    await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'g' WHERE stock_item_id = $1`, [beef]);
    for (const more of [{ min_qty: 5, max_qty: 20 }, { safety_bp: 0 }, { suppliers: [{ supplier_id: await supplier('Azam Store') }] }]) {
      await saved({ ...more, keep_days: 3 });
      await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'piece' WHERE stock_item_id = $1`, [beef]);
      expect(await read()).toMatchObject({ keep_days: 3, unit_changed: true });
      await cloud.pool.query(`UPDATE stock_items SET stock_unit = 'g' WHERE stock_item_id = $1`, [beef]);
    }
  });

  // ------------------------------------------------------------------------------------------ the snapshot and the statements

  it('the snapshot: this branch only, absent instead of null, the schema takes it; fixed statements with 1 and with 10 suppliers', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) ids.push(await supplier(`Store ${i}`));
    expect((await snapshot()).ordering).toEqual({ items: [] });
    await saved({ suppliers: [{ supplier_id: ids[3] }] });
    const one = await snapshot();
    expect(one.ordering).toEqual({ items: [{ stock_item_id: beef, stock_unit: 'g', suppliers: [{ supplier_id: ids[3], lead_days: 1 }] }] });
    expect((await snapshot(there)).ordering).toEqual({ items: [] });
    await get();
    const readOne = counter.count;
    const { version } = await read();
    await put({ suppliers: [{ supplier_id: ids[4] }] }, here, beef, version);
    const putOne = counter.count;

    const next = (await read()).version;
    expect((await put({ safety_bp: 0, suppliers: [...ids].reverse().map((supplier_id) => ({ supplier_id })) }, here, beef, next)).statusCode).toBe(200);
    expect(counter.count).toBe(putOne);
    await get();
    expect(counter.count).toBe(readOne);
    expect(readOne).toBe(3);
    const ten = await snapshot();
    expect(ten.statements).toBe(one.statements);
    expect(ten.statements).toBe(36); // 23 v0.2 §3: + 1 order_rules; 20 §4: + 1 type prices; 17 v0.4 §3: + 1 forms; 02q §5.3: + 1 table_qr; 15 v0.3 C-1: + 1 ordering
    expect(BranchConfigSnapshotSchemaV4.parse(ten.whole).ordering!.items[0]!.suppliers.map((s) => s.supplier_id)).toEqual([...ids].reverse());
  });
});
