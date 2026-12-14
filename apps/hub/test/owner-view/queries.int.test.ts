// 07 v0.9.3 §6.1 (A1, A4, G-8), T8: the hub owner reads — requireViewReports before any statement (403, 0 statements);
// 2 statements each; > 31 dates → 400 { field: 'to' }; unknown session → 404; not built → { building: true, left }.
// The docs here are the real build's, stored as the worker stores them; earlier dates are copies of that doc.
import type { OwnerDay } from '@pos/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { statementCounter } from '../helpers/statement-counter';
import { ownerWorker } from '../../src/owner-view/worker';
import { openSession, pairDevice, type TestHub } from '../helpers/test-hub';
import { aPaymentAdded, anInvoiceCredited } from '@pos/events/testing';
import { build, closeDay, closeShift, on, openDay, openShift, plainTotals, put, sale, sessionId, startOwnerHub, STAFF, today } from './fixtures';

let hub: TestHub;
let counter: ReturnType<typeof statementCounter>;
beforeEach(async () => {
  hub = await startOwnerHub();
  counter = statementCounter(hub.deps.readDb);
});
afterEach(async () => {
  await hub.close();
});

async function get<T = Record<string, unknown>>(resource: string, staffId: string = STAFF.manager): Promise<{ status: number; data: T; error: { code: string; details: Record<string, unknown> } | undefined; statements: number }> {
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'admin', staffId, deviceId: device.deviceId });
  counter.reset();
  const res = await hub.app.inject({ method: 'GET', url: `/admin/queries/${resource}`, headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token } });
  const statements = counter.count;
  const body = res.json() as { data: T; error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, data: body.data, error: body.error, statements };
}

function store(doc: OwnerDay, built_seq = 1, push: { pushed_hash?: string | null; push_error?: string | null; built_at?: number } = {}): void {
  const hash = `H_${doc.meta.business_day_id}`;
  hub.deps.db
    .prepare(
      `INSERT INTO owner_days (business_day_id, business_date, open_seq, opened_at, closed, schema_version, doc_json, doc_hash, built_seq, built_at, pushed_hash, push_error)
       VALUES (@id, @date, @open_seq, @opened_at, @closed, 1, @json, @hash, @built_seq, @built_at, @pushed, @error)`,
    )
    .run({ id: doc.meta.business_day_id, date: doc.meta.business_date, open_seq: doc.meta.open_seq, opened_at: doc.meta.opened_at, closed: doc.meta.closed ? 1 : 0, json: JSON.stringify(doc), hash, built_seq, built_at: push.built_at ?? 1, pushed: push.pushed_hash === undefined ? null : push.pushed_hash === 'same' ? hash : push.pushed_hash, error: push.push_error ?? null });
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A closed copy of `doc` on `date` (an earlier session: open_seq below the real ones). */
function copyOn(doc: OwnerDay, date: string, open_seq: number, sales_minor: number, id: string): OwnerDay {
  const c = structuredClone(doc);
  c.meta = { ...c.meta, business_day_id: id, business_date: date, weekday: new Date(`${date}T00:00:00Z`).getUTCDay(), open_seq, closed: true, closed_at: c.meta.opened_at + 1, z_no: 1 };
  c.sums.money = { ...c.sums.money, sales_minor };
  c.live = null;
  return c;
}

describe('[07 §6.1, T8] hub owner reads', () => {
  it('without view-reports → 403 before any statement, for every read', async () => {
    for (const r of ['owner-days', 'owner-home', 'owner-sales?from=2026-01-01&to=2026-01-02', 'owner-leaks?from=2026-01-01&to=2026-01-02', 'owner-sync-status']) {
      const res = await get(r, STAFF.cashier);
      expect(res.status, r).toBe(403);
      expect(res.error?.code).toBe('PERMISSION_DENIED');
      expect(res.statements, r).toBe(0);
    }
  });

  it('owner-home: the open session not built → { building: true, left }; built → .home; unknown → 404; 2 statements', async () => {
    const id = sessionId(hub);
    const building = await get('owner-home');
    expect(building.status).toBe(200);
    expect(building.data).toEqual({ building: true, left: 1 });
    expect(building.statements).toBe(2);

    openShift(hub);
    sale(hub, 'B1', 10_000);
    store((await build(hub, id)).doc);
    const home = await get<{ branch_id: string; open: boolean; money: { sales_minor: number }; sessions: Array<{ business_day_id: string }> }>('owner-home');
    expect(home.status, JSON.stringify(home.error)).toBe(200);
    expect(home.statements).toBe(2);
    expect(home.data).toMatchObject({ open: true, money: { sales_minor: 10_000 } });
    expect(home.data.sessions.map((s) => s.business_day_id)).toEqual([id]);
    expect((await get(`owner-home?business_day_id=${id}`)).data).toMatchObject({ open: true });

    const missing = await get('owner-home?business_day_id=BD_NOPE');
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe('BUSINESS_DAY_NOT_FOUND');
    expect(missing.statements).toBe(2);
  });

  it('[Q07-44] owner-home / owner-sales: as_of = the open doc\'s build time (the data time), never now; still 2 statements', async () => {
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const id = sessionId(hub);
    const doc = (await build(hub, id)).doc;
    const builtAt = hub.clock.branchNow() - 240_000;
    store(doc, 1, { built_at: builtAt });
    const home = await get<{ now: number; as_of: number | null; not_live_since: number | null }>('owner-home');
    expect(home.statements).toBe(2);
    expect(home.data).toMatchObject({ now: hub.clock.branchNow(), as_of: builtAt, not_live_since: null });
    const date = today(hub).business_date;
    const sales = await get<{ as_of: number | null }>(`owner-sales?from=${date}&to=${date}`);
    expect(sales.statements).toBe(2);
    expect(sales.data.as_of).toBe(builtAt);
  });

  it('[v0.9.6 Q-3] owner-home / owner-sales: the open session\'s as_of = the worker\'s last check (built or found current), like the cloud\'s open_as_of; still 2 statements', async () => {
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const tick = () => ownerWorker(hub.app).tick();
    await tick(); // builds the open doc
    const builtAt = hub.clock.branchNow();
    hub.clock.advance(180_000);
    await tick(); // nothing new: the doc is found current at this time
    const checkedAt = hub.clock.branchNow();
    expect(checkedAt).toBeGreaterThan(builtAt);
    hub.clock.advance(30_000);
    const home = await get<{ as_of: number | null }>('owner-home');
    expect(home.statements).toBe(2);
    expect(home.data.as_of).toBe(checkedAt);
    const date = today(hub).business_date;
    const sales = await get<{ as_of: number | null }>(`owner-sales?from=${date}&to=${date}`);
    expect(sales.statements).toBe(2);
    expect(sales.data.as_of).toBe(checkedAt);
  });

  it('owner-home: one statement brings the weekday baseline and the previous closed session (G-8)', async () => {
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const id = sessionId(hub);
    const doc = (await build(hub, id)).doc;
    const date = today(hub).business_date;
    store(doc);
    // 5 earlier same-weekday dates (the newest 4 are the baseline) and the day before (the previous closed session)
    for (let w = 1; w <= 5; w += 1) store(copyOn(doc, addDays(date, -7 * w), 0, 1_000 * w, `BD_BASE_${w}`));
    expect(doc.meta.open_seq).toBeGreaterThan(2);
    store(copyOn(doc, addDays(date, -1), 2, 7_000, 'BD_PREV'));
    const home = await get<{ baseline: { dates: string[]; n: number }; yesterday: unknown }>('owner-home');
    expect(home.status, JSON.stringify(home.error)).toBe(200);
    expect(home.statements).toBe(2);
    expect(home.data.baseline.dates).toEqual([4, 3, 2, 1].map((w) => addDays(date, -7 * w)));
    expect(home.data.yesterday).toMatchObject({ business_date: addDays(date, -1), sessions: [{ business_day_id: 'BD_PREV' }] });
  });

  it('[Q07-5, Q07-26, Q07-50] owner-home: the whole date merged by default; a picked session alone (no usual with 2 sessions); Yesterday = the previous date merged; 2 statements', async () => {
    openShift(hub, 'SH1');
    sale(hub, 'B1', 10_000, { shift: 'SH1' });
    closeShift(hub, 'SH1');
    const day1 = sessionId(hub);
    await closeDay(hub);
    await openDay(hub); // Day 2 on the same business date
    openShift(hub, 'SH2');
    sale(hub, 'B2', 2_500, { shift: 'SH2' });
    const day2 = sessionId(hub);
    const date = today(hub).business_date;
    const d1 = (await build(hub, day1)).doc;
    store(d1);
    // Day 2 not built yet: the whole date is still building
    expect((await get('owner-home')).data).toMatchObject({ building: true });
    store((await build(hub, day2)).doc);
    // the previous business date with two sessions, and baselines for both weekdays
    store(copyOn(d1, addDays(date, -1), 1, 7_000, 'BD_Y1'));
    store(copyOn(d1, addDays(date, -1), 2, 3_000, 'BD_Y2'));
    for (let w = 1; w <= 2; w += 1) store(copyOn(d1, addDays(date, -7 * w), 0, 1_000, `BD_BASE_${w}`));

    const whole = await get<{ scope: string; sessions: Array<{ business_day_id: string }>; money: { sales_minor: number }; sales_usual: { usual_minor: number | null }; yesterday: { business_date: string; sessions: Array<{ business_day_id: string }>; sales_minor: number } | null }>('owner-home');
    expect(whole.status, JSON.stringify(whole.error)).toBe(200);
    expect(whole.statements).toBe(2);
    expect(whole.data.scope).toBe('date');
    expect(whole.data.sessions.map((x) => x.business_day_id)).toEqual([day2, day1]);
    expect(whole.data.money.sales_minor).toBe(12_500);
    expect(whole.data.yesterday).toMatchObject({ business_date: addDays(date, -1), sales_minor: 10_000 });
    expect(whole.data.yesterday!.sessions.map((x) => x.business_day_id)).toEqual(['BD_Y2', 'BD_Y1']);

    const picked = await get<{ scope: string; sessions: Array<{ business_day_id: string }>; money: { sales_minor: number }; sales_usual: { usual_minor: number | null }; leak_usual_minor: number | null }>(`owner-home?business_day_id=${day1}`);
    expect(picked.statements).toBe(2);
    expect(picked.data.scope).toBe('session');
    expect(picked.data.sessions.map((x) => x.business_day_id)).toEqual([day1]);
    expect(picked.data.money.sales_minor).toBe(10_000);
    expect([picked.data.sales_usual.usual_minor, picked.data.leak_usual_minor]).toEqual([null, null]); // 2 sessions on its date
  });

  it('owner-sales / owner-leaks: > 31 dates or from > to → 400 { field: to }; a range → the view; 2 statements', async () => {
    for (const r of ['owner-sales?from=2026-01-01&to=2026-02-01', 'owner-leaks?from=2026-01-01&to=2026-02-01', 'owner-sales?from=2026-01-02&to=2026-01-01']) {
      const res = await get(r);
      expect(res.status, r).toBe(400);
      expect(res.error?.code).toBe('VALIDATION_FAILED');
      expect(res.error?.details).toMatchObject({ field: 'to' });
    }
    expect((await get('owner-sales?from=2026-01-01&to=2026-01-31')).status).toBe(200); // 31 dates

    openShift(hub);
    sale(hub, 'B1', 10_000);
    const date = today(hub).business_date;
    const none = await get(`owner-sales?from=${date}&to=${date}`);
    expect(none.data).toEqual({ building: true, left: 1 });
    expect(none.statements).toBe(2);

    store((await build(hub, sessionId(hub))).doc);
    const sales = await get<{ dates: string[]; money: { sales_minor: number } }>(`owner-sales?from=${addDays(date, -2)}&to=${date}`);
    expect(sales.status, JSON.stringify(sales.error)).toBe(200);
    expect(sales.statements).toBe(2);
    expect(sales.data).toMatchObject({ dates: [date], money: { sales_minor: 10_000 } });
    const leaks = await get<{ dates: string[]; kinds: unknown }>(`owner-leaks?from=${date}&to=${date}`);
    expect(leaks.statements).toBe(2);
    expect(leaks.data.dates).toEqual([date]);
  });

  it('[v0.9.7 §21 Q07-63] owner-sales over 7 dates with a cash refund each day: Σ staff = Σ payment methods', async () => {
    openShift(hub);
    sale(hub, 'B1', 60_000);
    sale(hub, 'B2', 50_000, { taker: STAFF.manager });
    put(hub, [on(aPaymentAdded(), 'B2', { payment_id: 'P_OUT_B2', bill_id: 'B2', split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'out', amount_minor: 15_000, tendered_minor: null, change_minor: null, taken_by_staff_id: STAFF.cashier, shift_id: 'SH1' })]);
    put(hub, [on(anInvoiceCredited(), 'B2', { invoice_id: 'CR_B2', number: 900, invoice_ref: 'AC1-C000900', bill_id: 'B2', business_date: today(hub).business_date, issued_at: hub.clock.branchNow(), ...plainTotals(15_000), payment_ids: ['P_OUT_B2'], ref_invoice_id: 'INV_B2', ref_invoice_ref: 'AC1-S000900', closed_by: STAFF.manager, return_id: 'RET_B2' })], STAFF.manager);
    const doc = (await build(hub, sessionId(hub))).doc;
    const x = addDays(today(hub).business_date, -1);
    for (let d = 0; d < 7; d += 1) store(copyOn(doc, addDays(x, -d), 0, doc.sums.money.sales_minor, `BD_R_${d}`));
    const res = await get<{ money: { by_mode: Array<{ net_minor: number }>; takings: Array<{ net_minor: number }> } }>(`owner-sales?from=${addDays(x, -6)}&to=${x}`);
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    const sum = (rows: ReadonlyArray<{ net_minor: number }>) => rows.reduce((n, r) => n + r.net_minor, 0);
    expect(sum(res.data.money.by_mode)).toBe(7 * 95_000);
    expect(sum(res.data.money.takings)).toBe(sum(res.data.money.by_mode));
  });

  it('[Q07-7] owner-sales over 28 dates: each date\'s usual uses the history pool, the range\'s own earlier dates included', async () => {
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const doc = (await build(hub, sessionId(hub))).doc;
    const x = addDays(today(hub).business_date, -1);
    // the same weekday 5 times: x and 3 earlier inside the range, the 5th just before it
    for (let w = 0; w <= 4; w += 1) store(copyOn(doc, addDays(x, -7 * w), 0, 1_000 * (w + 1), `BD_W_${w}`));
    const res = await get<{ by_date: Array<{ business_date: string; usual_minor: number | null; baseline: { dates: string[] } }> }>(`owner-sales?from=${addDays(x, -27)}&to=${x}`);
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    expect(res.statements).toBe(2);
    const row = res.data.by_date.find((r) => r.business_date === x)!;
    expect(row.baseline.dates).toEqual([4, 3, 2, 1].map((w) => addDays(x, -7 * w)));
    expect(row.usual_minor).toBe((2_000 + 3_000 + 4_000 + 5_000) / 4);
  });

  it('owner-days: newest 62 sessions with status, Sales, bills, z_no, push state, building; 2 statements', async () => {
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const first = sessionId(hub);
    const doc = (await build(hub, first)).doc;
    store(doc, 1, { pushed_hash: 'same' });
    const days = await get<{ sessions: Array<Record<string, unknown>>; names: { staff: Record<string, string> } }>('owner-days');
    expect(days.status, JSON.stringify(days.error)).toBe(200);
    expect(days.statements).toBe(2);
    expect(days.data.sessions).toEqual([{ business_day_id: first, business_date: doc.meta.business_date, closed: false, building: false, z_no: null, sales_minor: 10_000, bills: 1, push: { state: 'pushed' } }]);
    expect(Object.keys(days.data.names.staff).length).toBeGreaterThan(0);

    closeShift(hub);
    await closeDay(hub);
    hub.deps.db.prepare("UPDATE owner_days SET push_error = 'DOC_INVALID'").run();
    const after = await get<{ sessions: Array<Record<string, unknown>> }>('owner-days');
    expect(after.data.sessions[0]).toMatchObject({ business_day_id: first, closed: true, push: { state: 'set_aside', error: 'DOC_INVALID' } });
  });

  it('owner-sync-status (A1, G-8): no row → starting; a row → status, status_at, last_ok_at, set_aside, stale_count, generation; 2 statements', async () => {
    const starting = await get('owner-sync-status');
    expect(starting.data).toEqual({ status: 'starting' });
    expect(starting.statements).toBe(2);
    hub.deps.db.prepare("INSERT INTO owner_sync_state (k, generation, status, status_at, last_ok_at) VALUES (1, 3, 'offline', 100, 50)").run();
    openShift(hub);
    sale(hub, 'B1', 10_000);
    store((await build(hub, sessionId(hub))).doc, 1, { push_error: 'HTTP_413' });
    const s = await get('owner-sync-status');
    expect(s.data).toEqual({ status: 'offline', status_at: 100, last_ok_at: 50, set_aside: 1, stale_count: 0, generation: 3 });
    hub.deps.db.prepare("UPDATE owner_days SET push_error = 'STALE'").run(); // G-8: §7.2 sets a stale doc aside as STALE
    const stale = await get('owner-sync-status');
    expect(stale.data).toMatchObject({ set_aside: 1, stale_count: 1 });
    expect(stale.statements).toBe(2);
    expect(s.statements).toBe(2);
  });
});
