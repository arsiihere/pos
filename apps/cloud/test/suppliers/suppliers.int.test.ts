import type { OwnerLoweredData, OwnerStatementData, OwnerSupplier, OwnerSuppliersData, SupplierPushLine } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { body, ownerDoc, push as pushDays, pushDoc, reset } from '../owner-view/helpers';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 14 v0.3 §9 T-1 (cloud side), T-10, T-14, T-15: the owner's list of suppliers, what the hub sends of them, and the owner's
// pages. Names are invented; amounts are in minor units.
const T = Date.parse('2026-12-20T09:00:00Z');
const PHONE = '+923001234567';

describe('14 v0.3 suppliers in the cloud', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let f: RestaurantFixture;
  let here: string;
  let generation: number;

  beforeAll(async () => {
    cloud = await createTestCloud({ captureLogs: true, testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    f = await restaurantFixture(cloud);
    here = f.branches[0];
    generation = (await reset(cloud, f.branchKey)).json().data.generation as number;
  });

  const as = (token?: string) => owner(f, token ?? f.tokenFor([...f.branches])).headers;
  const post = (payload: object, headers = as()) => cloud.app.inject({ method: 'POST', url: '/v1/admin/suppliers', headers, payload: { branch_id: here, phone: null, cadence: 'weekly', late_after_days: 7, ...payload } });
  const patch = (id: string, payload: object) => cloud.app.inject({ method: 'PATCH', url: `/v1/admin/suppliers/${id}`, headers: as(), payload: { branch_id: here, ...payload } });
  const create = async (name: string, more: object = {}): Promise<OwnerSupplier> => {
    const r = await post({ name, ...more });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.supplier as OwnerSupplier;
  };
  const get = async <D>(path: string): Promise<D> => {
    const r = await cloud.app.inject({ method: 'GET', url: `/v1/admin/suppliers${path}`, headers: as() });
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data as D;
  };
  const list = (branch = here) => get<OwnerSuppliersData>(`?branch_id=${branch}`);
  const statement = (id: string, from = '2026-12-01', to = '2026-12-31') => get<OwnerStatementData>(`/statement?branch_id=${here}&supplier_id=${id}&from=${from}&to=${to}`);
  const lowered = (from = '2026-12-01', to = '2026-12-31') => get<OwnerLoweredData>(`/lowered?branch_id=${here}&from=${from}&to=${to}`);
  const version = async () => Number((await cloud.pool.query('SELECT config_version FROM branches WHERE branch_id = $1', [here])).rows[0].config_version);

  let seq = 0;
  const line = (supplier_id: string, kind: SupplierPushLine['kind'], debt_minor: number, more: Partial<SupplierPushLine> = {}): SupplierPushLine => {
    seq += 1;
    const makes = ['delivery', 'bill', 'opening'].includes(kind);
    return {
      line_id: `${seq}:0`, supplier_id, kind, debt_minor, date: '2026-12-10', recorded_at: T, written_on: '2026-12-10', actor_id: null, source: null, entry_id: `E${seq}`, undoes_entry_id: null, undoes_kind: null,
      bill_id: makes ? `E${seq}` : null, bill_date: makes ? '2026-12-10' : null, settle: makes ? 'later' : null, amount_minor: makes ? debt_minor : null, picks: [], reason: null, approved: false,
      corrects_entry_id: null, drawer: false, note: null, what: null, ...more,
    };
  };
  const push = async (lines: unknown[], o: { added?: unknown[]; head?: string | null; docs?: unknown[]; generation?: number } = {}) => {
    const last = lines.at(-1) as SupplierPushLine | undefined;
    const r = await pushDays(cloud, f.branchKey, { ...body(o.generation ?? generation, o.docs ?? [], { hub_time: cloud.clock.branchNow() - 5 }), suppliers: { added: o.added ?? [], lines, head: o.head === undefined ? (last?.line_id ?? null) : o.head } });
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data as { status: string; results: Array<{ result: string }>; supplier_ack?: { up_to: string | null } | null };
  };

  // ------------------------------------------------------------------------------------------------ the list

  it('[T-10, P-1, P-3, P-4] add, the same name again, rename, set inactive; the phone is only in the answer', async () => {
    const before = await version();
    counter.reset();
    const r = await post({ name: '  Karim Meat ', phone: '+92 300-1234567' });
    expect(r.statusCode, r.body).toBe(201);
    expect(counter.count).toBe(7); // key, the name, row, audit, the branch's version, key response, prune
    const karim = r.json().data.supplier as OwnerSupplier;
    expect(karim).toEqual({ supplier_id: karim.supplier_id, name: 'Karim Meat', phone: PHONE, cadence: 'weekly', late_after_days: 7, active: true });
    expect(await version()).toBe(before + 1);

    const taken = await post({ name: 'karim  MEAT' });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().error).toMatchObject({ code: 'SUPPLIER_NAME_TAKEN', details: { supplier_id: karim.supplier_id } });
    const dairy = await create('Lahore Dairy');
    expect((await patch(dairy.supplier_id, { name: 'KARIM meat' })).json().error.code).toBe('SUPPLIER_NAME_TAKEN');

    const off = await patch(karim.supplier_id, { active: false, name: 'Karim Meat Shop' });
    expect(off.json().data.supplier).toEqual({ ...karim, name: 'Karim Meat Shop', active: false });
    expect((await post({ name: 'Karim Meat Shop' })).json().error.code).toBe('SUPPLIER_NAME_TAKEN'); // inactive counts
    expect((await patch(karim.supplier_id, { active: true })).json().data.supplier.active).toBe(true);
    expect((await patch('NOPE', { active: true })).json().error.code).toBe('SUPPLIER_NOT_FOUND');

    const { rows } = await cloud.pool.query(`SELECT action, before, after FROM config_audit WHERE entity = 'supplier' ORDER BY audit_id`);
    expect(rows.map((x) => x.action)).toEqual(['create', 'create', 'archive', 'restore']);
    expect(rows[0]!.after).toMatchObject({ name: 'Karim Meat', has_phone: true });
    expect(JSON.stringify(rows)).not.toContain('3001234567');
    expect(cloud.logs()).not.toContain('3001234567');
  });

  it('[P-1] values that are not allowed are refused; a branch that is not the owner’s is not found', async () => {
    for (const bad of [{ name: ' ' }, { name: 'x'.repeat(61) }, { name: 'A', phone: '12' }, { name: 'A', late_after_days: 0 }, { name: 'A', late_after_days: 366 }, { name: 'A', cadence: 'yearly' }]) {
      expect((await post(bad)).statusCode, JSON.stringify(bad)).toBe(400);
    }
    const r = await cloud.app.inject({ method: 'GET', url: `/v1/admin/suppliers?branch_id=${f.branches[1]}`, headers: as(f.tokenFor([here])) });
    expect(r.json().error.code).toBe('BRANCH_NOT_FOUND');
  });

  it('[P-1, P-2] the snapshot has every supplier of this branch, also inactive, without its phone', async () => {
    const karim = await create('Karim Meat', { phone: PHONE });
    await patch(karim.supplier_id, { active: false });
    expect((await post({ branch_id: f.branches[1], name: 'Elsewhere' })).statusCode).toBe(201);
    const r = await cloud.app.inject({ method: 'GET', url: '/v1/sync/config?config_version=0&directory_version=0', headers: { authorization: `Bearer ${f.branchKey}` } });
    expect(r.json().data.config.snapshot.suppliers).toEqual([{ supplier_id: karim.supplier_id, name: 'Karim Meat', cadence: 'weekly', late_after_days: 7, active: false }]);
    expect(r.body).not.toContain('3001234567');
  });

  // ------------------------------------------------------------------------------------------------ the push

  it('[T-14, P-2] lines and a door supplier are stored once; the version moves only for a new one; the owner’s row is never overwritten', async () => {
    const added = [{ supplier_id: 'DOOR', name: 'Bashir Chickpeas' }];
    const lines = [line('DOOR', 'bill', 2_600, { what: 'Chickpeas' }), line('DOOR', 'paid', -600, { source: 'owner' })];
    const before = await version();
    expect((await push(lines, { added })).supplier_ack).toEqual({ up_to: lines[1]!.line_id });
    expect(await version()).toBe(before + 1);
    expect((await push(lines, { added })).supplier_ack).toEqual({ up_to: lines[1]!.line_id });
    expect(await version()).toBe(before + 1);
    expect((await patch('DOOR', { name: 'Bashir Pulses', cadence: 'monthly', late_after_days: 30 })).statusCode).toBe(200);
    await push([], { added, head: lines[1]!.line_id });
    expect((await list()).suppliers).toMatchObject([{ supplier_id: 'DOOR', name: 'Bashir Pulses', cadence: 'monthly', balance_minor: 2_000, open_bills: 1 }]);
  });

  it('[T-14] one bad line: nothing of the batch is confirmed or stored, the days are; the log has ids only', async () => {
    const good = line('A', 'bill', 500);
    const bad = { ...line('A', 'bill', 700, { note: 'SECRET WORDS' }), debt_minor: 'x' };
    const data = await push([good, bad], { docs: [pushDoc(ownerDoc(here, 'BD-1'))] });
    expect(data.results).toMatchObject([{ result: 'stored' }]);
    expect(data.supplier_ack).toBeNull();
    expect((await cloud.pool.query('SELECT count(*)::int AS n FROM supplier_lines')).rows[0].n).toBe(0);
    const logs = cloud.logs();
    expect(logs).toContain('suppliers.push_refused');
    expect(logs).not.toContain('SECRET WORDS');
    expect((await push([good])).supplier_ack).toEqual({ up_to: good.line_id });
  });

  it('[T-14] a push without suppliers gets no ack; an old generation stores nothing', async () => {
    const r = await pushDays(cloud, f.branchKey, body(generation, []));
    expect(r.json().data).toEqual({ status: 'ok', results: [] });
    const was = generation;
    generation = (await reset(cloud, f.branchKey)).json().data.generation as number;
    const old = await push([line('A', 'bill', 500)], { generation: was });
    expect(old.status).toBe('reset_required');
    expect(old.supplier_ack).toBeUndefined();
  });

  it('[T-14, P-33] loading until the hub’s last line is here; after an hour it says so; a reset starts again', async () => {
    expect(await list()).toMatchObject({ state: 'loading', as_of: null });
    const { supplier_id } = await create('Karim Meat');
    const [a, b] = [line(supplier_id, 'bill', 500), line(supplier_id, 'bill', 700)];
    await push([a], { head: b!.line_id });
    expect(await list()).toMatchObject({ state: 'loading', as_of: null, total_owed_minor: 500 });
    cloud.clock.set(cloud.clock.branchNow() + 61 * 60_000);
    expect(await list()).toMatchObject({ state: 'behind' });
    await push([b]);
    const asOf = cloud.clock.branchNow() - 5;
    expect(await list()).toMatchObject({ state: 'ok', as_of: asOf, total_owed_minor: 1_200 });
    // behind again: "as of" stays at the last time all of it was here
    cloud.clock.set(cloud.clock.branchNow() + 1_000);
    await push([], { head: '999999:0' });
    expect(await list()).toMatchObject({ state: 'ok', as_of: asOf });

    generation = (await reset(cloud, f.branchKey)).json().data.generation as number;
    expect(await list()).toMatchObject({ state: 'loading', total_owed_minor: 0 });
    await push([a, b]);
    expect(await list()).toMatchObject({ state: 'ok', total_owed_minor: 1_200 });
  });

  it('[P-32] a hub restored from a backup that wrote on is asked for a reset, never mixed with the old lines', async () => {
    const { supplier_id } = await create('Karim Meat');
    const [a, b, c] = [line(supplier_id, 'bill', 500), line(supplier_id, 'bill', 700), line(supplier_id, 'bill', 900)];
    await push([a, b, c]);
    // a lost answer: the same lines again, one with its day known now
    expect((await push([{ ...b!, written_on: '2026-12-11' }, c])).supplier_ack).toEqual({ up_to: c!.line_id });
    // after the restore the same place holds something else
    expect((await push([{ ...b!, debt_minor: 50, amount_minor: 50 }, line(supplier_id, 'bill', 10)])).supplier_ack).toBeNull();
    expect((await list()).total_owed_minor).toBe(2_100);
    expect((await push([], { head: null })).status).toBe('reset_required');
    generation = (await reset(cloud, f.branchKey)).json().data.generation as number;
    await push([a, { ...b!, debt_minor: 50, amount_minor: 50 }]);
    expect(await list()).toMatchObject({ state: 'ok', total_owed_minor: 550 });
  });

  it('[P-34] a phone number typed with the name is cut', async () => {
    expect((await create('Ali 0300 1234567')).name).toBe('Ali');
  });

  it('[P-32] 2,000 lines in one push are stored', async () => {
    const lines = Array.from({ length: 2_000 }, () => line('A', 'bill', 1));
    expect((await push(lines)).supplier_ack).toEqual({ up_to: lines.at(-1)!.line_id });
    expect((await cloud.pool.query('SELECT count(*)::int AS n FROM supplier_lines')).rows[0].n).toBe(2_000);
  });

  // ------------------------------------------------------------------------------------------------ the pages

  it('[P-33, P-14, P-3] whom we owe: total, late, an advance apart, two with one name; the statements do not grow', async () => {
    const karim = await create('Karim Meat');
    const dairy = await create('Lahore Dairy');
    await push(
      [
        line(karim.supplier_id, 'delivery', 14_000), // 10 Dec, late after 7 days on the 20th
        line(karim.supplier_id, 'delivery', 8_000, { date: '2026-12-19', bill_date: '2026-12-19' }),
        line(dairy.supplier_id, 'paid', -5_000, { source: 'owner' }),
        line('DOOR', 'delivery', 0, { settle: 'later', amount_minor: null }),
      ],
      { added: [{ supplier_id: 'DOOR', name: 'KARIM MEAT' }] },
    );
    const data = await list();
    expect(counter.count).toBe(3);
    expect(data).toMatchObject({ today: '2026-12-20', total_owed_minor: 22_000, total_advance_minor: 5_000, to_follow: 1 });
    expect(data.suppliers.map((s) => [s.name, s.balance_minor, s.open_bills, s.late_minor, s.same_name, s.cadence])).toEqual([
      ['KARIM MEAT', 0, 0, 0, true, null],
      ['Karim Meat', 22_000, 2, 14_000, true, 'weekly'],
      ['Lahore Dairy', -5_000, 0, 0, false, 'weekly'],
    ]);
    expect((await list(f.branches[1])).suppliers).toEqual([]);
  });

  it('[P-39, P-8] the statement: balance before, each row, the bills; an undone one stays; who by name', async () => {
    const karim = await create('Karim Meat', { phone: PHONE });
    const staff = (await cloud.pool.query('SELECT staff_id, display_name FROM staff WHERE tenant_id = $1', [f.tenantId])).rows[0] as { staff_id: string; display_name: string };
    const s = karim.supplier_id;
    const old = line(s, 'delivery', 14_000, { date: '2026-11-30', bill_date: '2026-11-30' });
    const bill = line(s, 'bill', 8_000, { what: 'Gas cylinder', actor_id: staff.staff_id });
    await push([
      old,
      bill,
      line(s, 'paid', -15_000, { source: 'counter', date: '2026-12-12', written_on: '2026-12-13', picks: [bill.entry_id], note: 'on account' }),
      line(s, 'undone', -8_000, { date: '2026-12-14', written_on: '2026-12-14', undoes_entry_id: bill.entry_id, undoes_kind: 'bill', bill_id: bill.entry_id, bill_date: '2026-12-10' }),
    ]);
    const data = await statement(s);
    expect(counter.count).toBe(4);
    expect(data).toMatchObject({ before_minor: 14_000, after_minor: -1_000, balance_minor: -1_000, supplier: { phone: PHONE } });
    expect(data.rows.map((r) => [r.kind, r.debt_minor, r.balance_minor, r.by_name, r.what, r.undone, r.written_on])).toEqual([
      ['bill', 8_000, 22_000, staff.display_name, 'Gas cylinder', true, null],
      ['paid', -15_000, 7_000, null, null, false, '2026-12-13'],
      ['undone', -8_000, -1_000, null, 'Gas cylinder', false, null],
    ]);
    expect((await get<OwnerStatementData>(`/statement?branch_id=${here}&supplier_id=${s}&from=2026-12-14&to=2026-12-14`)).before_minor).toBe(7_000);
    const none = await cloud.app.inject({ method: 'GET', url: `/v1/admin/suppliers/statement?branch_id=${here}&supplier_id=NOPE&from=2026-12-01&to=2026-12-31`, headers: as() });
    expect(none.json().error.code).toBe('SUPPLIER_NOT_FOUND');
  });

  it('[P-39, D-11] the agreed line and its undo carry the amount that was agreed', async () => {
    const s = (await create('Gulab Sweets')).supplier_id;
    const agreed = line(s, 'agreed', 0, { date: '2026-12-11', amount_minor: 12_200 });
    await push([line(s, 'bill', 12_200), agreed, line(s, 'undone', 0, { date: '2026-12-11', undoes_entry_id: agreed.entry_id, undoes_kind: 'agreed' }), line(s, 'bill', 500, { date: '2026-12-12' })]);
    expect((await statement(s)).rows.slice(1, 3).map((r) => [r.kind, r.amount_minor, r.balance_minor])).toEqual([['agreed', 12_200, 12_200], ['undone', 12_200, 12_200]]);
  });

  it('[T-15, KR-28] debt lowered without cash from the drawer: by the day written, newest first; a counter payment is not in it', async () => {
    const { supplier_id: s } = await create('Al-Noor Flour');
    await push([
      line(s, 'delivery', 200_000),
      line(s, 'paid', -1_000, { source: 'counter' }),
      line(s, 'paid', -100_000, { source: 'owner', date: '2026-12-08', written_on: '2026-12-11', note: 'given at the shop' }),
      line(s, 'reduced', -500, { reason: 'let_off', bill_id: `E${seq}`, bill_date: '2026-12-10' }),
      line(s, 'paid', -7_000, { source: 'bank', date: '2026-11-30', written_on: '2026-11-30' }),
    ]);
    const data = await lowered();
    expect(counter.count).toBe(5);
    expect(data.rows).toMatchObject([
      { what: 'let_off', amount_minor: 500, supplier_name: 'Al-Noor Flour' },
      { what: 'owner_paid', amount_minor: 100_000, written_on: '2026-12-11', date: '2026-12-08', note: 'given at the shop' },
    ]);
    expect(data.rows.map((r) => r.undone)).toEqual([false, false]);
    // [P7-11] taken back later, also on another month's list
    const gave = `E${seq - 2}`;
    await push([line(s, 'undone', 100_000, { undoes_entry_id: gave, undoes_kind: 'paid', source: 'owner', written_on: '2027-01-02', date: '2026-12-08' })]);
    expect((await lowered()).rows.map((r) => [r.what, r.undone])).toEqual([['let_off', false], ['owner_paid', true]]);
    expect((await lowered('2026-11-01', '2026-11-30')).rows).toMatchObject([{ what: 'bank_paid', amount_minor: 7_000 }]);
  });
});
