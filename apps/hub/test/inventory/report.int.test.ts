// 08 v1.4 Part D §6.8 `GET /queries/daily-sheets?from=&to=` and §6.9 `GET /queries/daily-sheet?business_day_id=`,
// S15, §10.2 test 20, §12.2, with the v1.0.1 patch (Dp-5 one-day period; Dp-7 no supersedes history; Dp-9 device
// queries for `close-daily-sheet` or `view-reports`, the last 14 by default; Dp-10 unknown day → 404
// BUSINESS_DAY_NOT_FOUND, a known day without a sheet → 404 INVENTORY_SHEET_NOT_FOUND) and the owner rulings G-7 / G-10
// (the detail never mixes units: only rows in the sheet item's frozen unit). D§11 step 14; 08d plan c2.
// Sheets come from the real CloseDailySheet (c1) or appendSheet (AD-1); statements: the hub db spy meter
// (helpers/statement-counter) on the query db handle.
import { DailySheetClosedPayload, DailySheetResponse, DailySheetsResponse, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, signIn, signInOn, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { append, openDay } from '../voids/fixtures';
import { KIT_STOCK } from './fixtures/bills';
import { useInventory } from './fixtures/peak-day';
import {
  appendFixtureEvent,
  appendSheet,
  closeSheetDay,
  nextSheetDay,
  SHEET_A_ITEMS,
  SHEET_STOCK_UNITS,
  sheetDirectory,
  sheetInventory,
  sheetItem,
  sheetMenu,
  startSheetKit,
  STORE,
  SX,
  type SheetKit,
} from './fixtures/sheet';

let kit: SheetKit | undefined;
let counter: ReturnType<typeof statementCounter> | undefined;
/** The SQL of every statement the query db handle runs, in order (count.int.test.ts's meter pattern). */
let sqlLog: string[] | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
  counter = undefined;
  sqlLog = undefined;
});

type Day = { business_day_id: string; business_date: string };
type Got<T> = { status: number; data: T; error: { code: string; details: Record<string, unknown> } | undefined; statements: number; sql: string[] };

/** Records the SQL of every statement run on `db` (layered over the counter's wrap). */
function recordSql(db: Database.Database): string[] {
  const log: string[] = [];
  const prepare = db.prepare.bind(db);
  db.prepare = ((sql: string) => {
    const st = prepare(sql);
    const logged =
      <A extends unknown[], R>(original: (...args: A) => R) =>
      (...args: A): R => {
        log.push(sql.replace(/\s+/g, ' ').trim());
        return original(...args);
      };
    st.get = logged(st.get.bind(st));
    st.all = logged(st.all.bind(st));
    st.run = logged(st.run.bind(st));
    return st;
  }) as typeof db.prepare;
  return log;
}

async function get<T>(who: Who, path: string): Promise<Got<T>> {
  const hub = kit!.hub;
  counter ??= statementCounter(hub.deps.readDb);
  sqlLog ??= recordSql(hub.deps.readDb);
  counter.reset();
  sqlLog.length = 0;
  const res = await hub.app.inject({ method: 'GET', url: path, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const statements = counter.count;
  const sql = [...sqlLog];
  const body = res.json() as { data: T; error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, data: body.data, error: body.error, statements, sql };
}

const listOf = (who: Who, q: Record<string, string> = {}) => get<DailySheetsResponse>(who, `/queries/daily-sheets${Object.keys(q).length === 0 ? '' : `?${new URLSearchParams(q).toString()}`}`);
const detailOf = (who: Who, business_day_id?: string) =>
  get<DailySheetResponse>(who, business_day_id === undefined ? '/queries/daily-sheet' : `/queries/daily-sheet?business_day_id=${business_day_id}`);

/** §6.8's one statement by shape: the latest 14, or the `daily_sheets_date` range. */
const LIST_SHAPE = /^SELECT business_day_id, business_date, .* FROM daily_sheets (ORDER BY|WHERE business_date BETWEEN \? AND \? ORDER BY)/;
/** §6.9's three statements in order, by shape: the day with its sheet, the day's moves, the day's counts. */
const DETAIL_SHAPE = [
  /^SELECT s\.event_id, .* FROM events o LEFT JOIN daily_sheets s ON s\.business_day_id = o\.event_id WHERE o\.event_id = \? .*BusinessDayOpened/,
  /^SELECT m\.event_id, .* FROM inventory_moves m JOIN events e ON e\.event_id = m\.event_id WHERE m\.business_day_id = \? ORDER BY/,
  /^SELECT c\.stock_item_id, .* FROM inventory_counts c LEFT JOIN inventory_count_history h ON h\.event_id = c\.event_id WHERE c\.business_day_id = \? ORDER BY/,
];

function expectShape(sql: readonly string[], shape: readonly RegExp[]): void {
  expect(sql).toHaveLength(shape.length);
  sql.forEach((q, i) => expect(q).toMatch(shape[i]!));
}

/** 200, the P0.3 wire, 1 statement (§6.8), pinned by shape. */
async function list(who: Who, q: Record<string, string> = {}): Promise<DailySheetsResponse> {
  const r = await listOf(who, q);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  expect(r.statements, '§6.8: 1 statement').toBe(1);
  expectShape(r.sql, [LIST_SHAPE]);
  expect(DailySheetsResponse.safeParse(r.data).success, 'the P0.3 wire').toBe(true);
  return r.data;
}

/** 200, the P0.3 wire, 3 statements (§6.9), pinned in order by shape. */
async function detail(who: Who, business_day_id: string): Promise<DailySheetResponse> {
  const r = await detailOf(who, business_day_id);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  expect(r.statements, '§6.9: 3 statements').toBe(3);
  expectShape(r.sql, DETAIL_SHAPE);
  expect(DailySheetResponse.safeParse(r.data).success, 'the P0.3 wire').toBe(true);
  return r.data;
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

let cmdSeq = 0;
const cid = (p: string) => `rpt-${p}-${(cmdSeq += 1)}`;

/** RecordCount of every A-item and PAYE-COOKED in its stock unit (0 unless given) on `day`, as the store keeper. */
function countAll(day: Day, qty: Partial<Record<string, number>> = {}, estimated: readonly string[] = []): Promise<Reply> {
  const entries = [...SHEET_A_ITEMS, SX.payeCooked].map((id) => ({
    stock_item_id: id,
    qty: { unit_name: SHEET_STOCK_UNITS[id]!, qty_num: qty[id] ?? 0 },
    is_estimated: estimated.includes(id),
  }));
  return post(kit!.hub, kit!.storeKeeper, 'record-count', 'RecordCount', { business_day_id: day.business_day_id, entries }, cid('count'));
}

const receive = (lines: Record<string, unknown>[]) => post(kit!.hub, kit!.storeKeeper, 'receive-goods', 'ReceiveGoods', { lines }, cid('rcv'));

/**
 * A bare day change (as 08c's `nextDay({ raw: true })`): a BusinessDayClosed, the clock to the next local noon, the next
 * day opened, the `inventory` key applied again. No devices are paired (the test hub's tokens repeat after a few).
 */
/** `sameDate`: the next day opens later on the closed day's business date (two days, one date). */
function rawNextDay(o: { sameDate?: boolean } = {}): Day {
  const closed: Day = { business_day_id: kit!.business_day_id, business_date: kit!.business_date };
  append(kit!.hub, [{ stream_type: 'hub', stream_id: kit!.hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: 'S_MGR' });
  const next = new Date(`${closed.business_date}T12:00:00`);
  if (o.sameDate === true) next.setHours(next.getHours() + 6); // a second day on the same business date
  else next.setDate(next.getDate() + 1);
  kit!.hub.clock.set(Math.max(next.getTime(), kit!.hub.clock.branchNow() + 1));
  const { business_date } = openDay(kit!.hub, { menu: sheetMenu(), stock: KIT_STOCK });
  useInventory(sheetInventory());
  kit!.business_day_id = kit!.hub.deps.db.prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
  kit!.business_date = business_date;
  return closed;
}

/** `n` business days, each closed (bare) with a seeded sheet (appendSheet, AD-1); the kit ends on a new open day. */
function sheetedDays(n: number): Day[] {
  const days: Day[] = [];
  for (let i = 0; i < n; i += 1) {
    const closed = rawNextDay();
    appendSheet(kit!.hub, closed);
    days.push(closed);
  }
  return days;
}

/**
 * sheetDirectory() + a role holding only `close-daily-sheet` (S_CLOSER), one holding only `view-reports` (S_REPORTS) and
 * one holding only `view-reports` as requires_approval (S_REPORTS_APPROVAL).
 */
async function reportDirectory(): Promise<void> {
  const dir = await sheetDirectory();
  const store = dir.staff.find((s) => s.staff_id === STORE.staff)!;
  const role = (role_id: string, name: string, permission: 'close-daily-sheet' | 'view-reports', approval = false) => ({
    role_id,
    name,
    session_idle_ttl_ms: 7 * 24 * 3_600_000,
    permissions: [
      approval
        ? { permission, grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: 'branch' as const }
        : { permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const },
    ],
  });
  await seedDirectory(kit!.hub, {
    ...dir,
    directory_version: dir.directory_version + 1,
    roles: [...dir.roles, role('R_CLOSER', 'Closer', 'close-daily-sheet'), role('R_REPORTS', 'Reports', 'view-reports'), role('R_REPORTS_APPROVAL', 'Reports (approval)', 'view-reports', true)],
    staff: [
      ...dir.staff,
      { ...store, staff_id: 'S_CLOSER', display_name: 'Closer', role_ids: ['R_CLOSER'], denied_permissions: [] },
      { ...store, staff_id: 'S_REPORTS', display_name: 'Reports', role_ids: ['R_REPORTS'] },
      { ...store, staff_id: 'S_REPORTS_APPROVAL', display_name: 'Reports (approval)', role_ids: ['R_REPORTS_APPROVAL'] },
    ],
  });
}

/** A staff session on a fresh `everyone` tablet with these screens (08 v1.4.5 S1b-1: `inventory` gives `close-daily-sheet`). */
function onEveryoneDevice(staffId: string, screens: ('inventory' | 'takeaway')[]): Who {
  const device = pairDevice(kit!.hub, { type: 'tablet', name: `everyone ${staffId}`, profile: { access: 'everyone', screens } });
  return signInOn(kit!.hub, staffId, device);
}

// ================================================================================================ §6.8 list

describe('[08d #20] GET /queries/daily-sheets (§6.8, Dp-9)', () => {
  it('[08d #20] one row per sheeted business day, newest first: label, flag_summary, out_of_date, closed_by (name), closed_at; 1 statement', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit));
    const { closed: d1 } = await nextSheetDay(kit);
    ok(await post(kit.hub, kit.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: d1.business_day_id }, cid('close')));
    const closedAt = kit.hub.clock.branchNow();
    const d2 = rawNextDay();
    appendSheet(kit.hub, d2, {
      payload: { items: SHEET_A_ITEMS.map((id) => (id === SX.beef ? sheetItem(id, { opening: 0, flag: 'over', variance_flag: 'over', unreliable_reasons: [] }) : sheetItem(id))) },
      actor_id: 'S_OWNER',
    });
    // a closed day without a sheet is not listed
    rawNextDay();

    const l = await list(kit.manager);
    expect(l.sheets.map((s) => s.business_day_id)).toEqual([d2.business_day_id, d1.business_day_id]);
    const [s2, s1] = l.sheets;
    expect(s1).toEqual({
      business_day_id: d1.business_day_id,
      business_date: d1.business_date,
      flag_summary: { over: 0, under: 0, unreliable: 5, ok: 0 },
      out_of_date: false,
      closed_by: 'Manager',
      closed_at: closedAt,
    });
    expect(s2).toMatchObject({ business_date: d2.business_date, flag_summary: { over: 1, under: 0, unreliable: 4, ok: 0 }, out_of_date: false });
    expect(s2!.closed_by).not.toBe('S_OWNER'); // a name, not the staff id
  });

  it('[08d #20] from / to are business dates (inclusive); one bound alone; nothing sheeted → []', async () => {
    kit = await startSheetKit();
    expect((await list(kit.manager)).sheets).toEqual([]);
    const [a, b, c] = sheetedDays(3);
    const ids = async (q: Record<string, string>) => (await list(kit!.manager, q)).sheets.map((s) => s.business_day_id);
    expect(await ids({ from: b!.business_date, to: b!.business_date })).toEqual([b!.business_day_id]);
    expect(await ids({ from: b!.business_date, to: c!.business_date })).toEqual([c!.business_day_id, b!.business_day_id]);
    expect(await ids({ from: b!.business_date })).toEqual([c!.business_day_id, b!.business_day_id]);
    expect(await ids({ to: b!.business_date })).toEqual([b!.business_day_id, a!.business_day_id]);
  });

  it('[08d #20] two business days on one business date: both listed, the later day first (day_seq DESC), default and range', async () => {
    kit = await startSheetKit();
    const [before] = sheetedDays(1);
    const first = rawNextDay({ sameDate: true }); // the next day opens on first's business date
    const second = rawNextDay();
    appendSheet(kit.hub, second); // the later day's sheet stored first: the order is day_seq, not row order
    appendSheet(kit.hub, first);
    expect(second.business_date).toBe(first.business_date);
    expect(second.business_day_id).not.toBe(first.business_day_id);
    const want = [second.business_day_id, first.business_day_id, before!.business_day_id];
    expect((await list(kit.manager)).sheets.map((s) => s.business_day_id)).toEqual(want);
    expect((await list(kit.manager, { from: before!.business_date, to: first.business_date })).sheets.map((s) => s.business_day_id)).toEqual(want);
  });

  it('[08d #20] the last 14 sheets by default (Dp-9)', async () => {
    kit = await startSheetKit();
    const days = sheetedDays(15);
    const l = await list(signIn(kit.hub, 'S_MGR')); // a fresh session: 15 days outlive the week TTL
    expect(l.sheets.map((s) => s.business_day_id)).toEqual(days.slice(1).reverse().map((d) => d.business_day_id));
  });

  it('[08d #20] 62-day cap: a 62-day range answers, 63 days → 400 VALIDATION_FAILED (0 statements); from after to → 400; a bad date → 400', async () => {
    kit = await startSheetKit();
    expect((await list(kit.manager, { from: '2026-01-01', to: '2026-03-03' })).sheets).toEqual([]); // 62 days
    const wide = await listOf(kit.manager, { from: '2026-01-01', to: '2026-03-04' }); // 63 days
    expect([wide.status, wide.error?.code, wide.statements]).toEqual([400, 'VALIDATION_FAILED', 0]);
    const backwards = await listOf(kit.manager, { from: '2026-03-02', to: '2026-03-01' });
    expect([backwards.status, backwards.error?.code, backwards.statements]).toEqual([400, 'VALIDATION_FAILED', 0]);
    const bad = await listOf(kit.manager, { from: '2026-13-45' });
    expect([bad.status, bad.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
  });
});

// ================================================================================================ §6.9 detail

describe('[08d #20] GET /queries/daily-sheet (§6.9, Dp-9, Dp-10)', () => {
  it('[08d #20] the sheet payload + the day\'s moves (stage, piece_count, cost, recorded by) + counts with counted by; 3 statements', async () => {
    kit = await startSheetKit();
    const day: Day = { business_day_id: kit.business_day_id, business_date: kit.business_date };
    const rcvAt = kit.hub.clock.branchNow();
    ok(await receive([{ stock_item_id: SX.beef, unit_name: 'g', qty_num: 4_000, price_total_minor: '600000' }]));
    ok(await receive([{ stock_item_id: SX.paye, unit_name: 'g', qty_num: 1_000, piece_count: 5 }]));
    ok(await post(kit.hub, kit.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'raw', stock_item_id: SX.beef, unit_name: 'g', qty_num: 200, reason: 'spoiled' }, cid('waste')));
    ok(await countAll(day, { [SX.beef]: 3_500, [SX.paye]: 1_000, [SX.payeCooked]: 2 }, [SX.ghee]));
    await closeSheetDay(kit);
    const closing = ok(await post(kit.hub, kit.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: day.business_day_id }, cid('close')));

    const d = await detail(kit.manager, day.business_day_id);
    const stored = kit.hub.deps.db.prepare(`SELECT event_id, payload FROM events WHERE event_type = 'DailySheetClosed'`).get() as { event_id: string; payload: string };
    expect(d.event_id).toBe(stored.event_id);
    expect(d.sheet).toEqual(DailySheetClosedPayload.parse(JSON.parse(stored.payload)));
    expect(d.sheet.items).toEqual((closing.result as { items: unknown[] }).items);
    expect(d.closed_by).toBe('Manager');
    expect(typeof d.closed_at).toBe('number');

    expect(d.moves.map((m) => [m.event_type, m.stage, m.stock_item_id, m.qty_stock_units, m.piece_count, m.unit_cost_source, m.reversed, m.replaces_event_id, m.recorded_by_name])).toEqual([
      ['GoodsReceived', null, SX.beef, 4_000, null, null, false, null, 'Store keeper'],
      ['GoodsReceived', null, SX.paye, 1_000, 5, null, false, null, 'Store keeper'],
      ['WasteRecorded', 'raw', SX.beef, 200, null, 'mwa', false, null, 'Store keeper'],
    ]);
    expect(d.moves[2]!.unit_cost_micro).toBe('150000000'); // Rs 6,000 = 600 000 minor / 4,000 g = 150 minor = 150 000 000 µ-minor per g
    expect(d.moves[0]!.recorded_at).toBeGreaterThanOrEqual(rcvAt);

    const counts = new Map(d.counts.map((c) => [c.stock_item_id, c]));
    expect(d.counts.map((c) => c.stock_item_id).sort()).toEqual([...SHEET_A_ITEMS, SX.payeCooked].sort());
    expect(counts.get(SX.beef)).toMatchObject({ qty_stock_units: 3_500, is_estimated: false, counted_by_name: 'Store keeper' });
    expect(counts.get(SX.ghee)).toMatchObject({ qty_stock_units: 0, is_estimated: true });
    expect(counts.get(SX.payeCooked)).toMatchObject({ qty_stock_units: 2 });
  });

  it('[08d #20] a reversed receipt is listed and marked reversed; its replacement carries replaces_event_id (S19, Dp-2)', async () => {
    kit = await startSheetKit();
    const day: Day = { business_day_id: kit.business_day_id, business_date: kit.business_date };
    ok(await receive([{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 18_500 }]));
    const original = kit.hub.deps.db.prepare(`SELECT event_id, stream_id, payload FROM events WHERE event_type = 'GoodsReceived'`).get() as { event_id: string; stream_id: string; payload: string };
    const p = JSON.parse(original.payload) as Record<string, unknown> & { lines: Array<Record<string, unknown>> };
    // another receipt (two lines) between the original and its reversal: the replacement sorts before it (order_seq)
    ok(
      await receive([
        { stock_item_id: SX.ghee, unit_name: 'g', qty_num: 700 },
        { stock_item_id: SX.paye, unit_name: 'g', qty_num: 300, piece_count: 2 },
      ]),
    );
    const other = kit.hub.deps.db.prepare(`SELECT event_id FROM events WHERE event_type = 'GoodsReceived' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
    appendFixtureEvent(
      kit.hub,
      { event_type: 'InventoryEntryReversed', stream_id: original.stream_id, payload: { reversed_event_id: original.event_id, reversed_event_type: 'GoodsReceived', business_day_id: day.business_day_id, business_date: day.business_date, note: 'kg for g' } },
      { actor_id: STORE.staff },
    );
    const replacement = appendFixtureEvent(
      kit.hub,
      {
        event_type: 'GoodsReceived',
        stream_id: 'grn:RPL-1',
        payload: { ...p, grn_id: 'RPL-1', replaces_event_id: original.event_id, lines: p.lines.map((l) => ({ ...l, unit_name: 'g', qty_num: 18_500, conv_num: 1, conv_den: 1, qty_stock_units: 18_500 })) },
      },
      { actor_id: STORE.staff },
    );
    appendSheet(kit.hub, day);

    const d = await detail(kit.manager, day.business_day_id);
    expect(d.moves.map((m) => [m.event_id, m.stock_item_id, m.qty_stock_units, m.reversed, m.replaces_event_id])).toEqual([
      [original.event_id, SX.beef, 18_500_000, true, null],
      [replacement.event_id, SX.beef, 18_500, false, original.event_id],
      [other, SX.ghee, 700, false, null],
      [other, SX.paye, 300, false, null],
    ]);
  });

  it('[08d #20] G-7 / G-10: only the rows in the sheet item\'s frozen unit (g and piece never in one list)', async () => {
    kit = await startSheetKit();
    const day: Day = { business_day_id: kit.business_day_id, business_date: kit.business_date };
    ok(await receive([{ stock_item_id: SX.beef, unit_name: 'g', qty_num: 1_000 }]));
    ok(await countAll(day, { [SX.beef]: 900 }));
    const inv = sheetInventory() as Record<string, unknown> & { items: Array<Record<string, unknown>> };
    useInventory({ ...inv, items: inv.items.map((i) => (i['stock_item_id'] === SX.beef ? { ...i, stock_unit: 'piece' } : i)) });
    ok(await receive([{ stock_item_id: SX.beef, unit_name: 'piece', qty_num: 3 }]));
    appendSheet(kit.hub, day); // BEEF's sheet row in g (SHEET_STOCK_UNITS)

    const d = await detail(kit.manager, day.business_day_id);
    expect(d.moves.filter((m) => m.stock_item_id === SX.beef).map((m) => m.qty_stock_units)).toEqual([1_000]);
    expect(d.counts.find((c) => c.stock_item_id === SX.beef)?.qty_stock_units).toBe(900);
  });

  it('[08d #20] G-7 / G-10: a count in piece after the unit change is not shown against the g sheet row', async () => {
    kit = await startSheetKit();
    const day: Day = { business_day_id: kit.business_day_id, business_date: kit.business_date };
    ok(await countAll(day, { [SX.beef]: 900, [SX.ghee]: 50 }));
    const inv = sheetInventory() as Record<string, unknown> & { items: Array<Record<string, unknown>> };
    useInventory({ ...inv, items: inv.items.map((i) => (i['stock_item_id'] === SX.beef ? { ...i, stock_unit: 'piece' } : i)) });
    ok(
      await post(
        kit.hub,
        kit.storeKeeper,
        'record-count',
        'RecordCount',
        { business_day_id: day.business_day_id, entries: [{ stock_item_id: SX.beef, qty: { unit_name: 'piece', qty_num: 3 }, is_estimated: false }] },
        cid('count'),
      ),
    );
    appendSheet(kit.hub, day); // BEEF's sheet row in g (SHEET_STOCK_UNITS)

    const d = await detail(kit.manager, day.business_day_id);
    expect(d.counts.filter((c) => c.stock_item_id === SX.beef)).toEqual([]); // the day's current BEEF count is in piece
    expect(d.counts.find((c) => c.stock_item_id === SX.ghee)?.qty_stock_units).toBe(50);
  });

  it('[08d #20] unknown day → 404 BUSINESS_DAY_NOT_FOUND { business_day_id }; a known day without a sheet → 404 INVENTORY_SHEET_NOT_FOUND; 1 statement each; no id → 400', async () => {
    kit = await startSheetKit();
    const unknown = await detailOf(kit.manager, 'NO-SUCH-DAY');
    expect([unknown.status, unknown.error?.code, unknown.error?.details, unknown.statements]).toEqual([404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: 'NO-SUCH-DAY' }, 1]);
    expectShape(unknown.sql, [DETAIL_SHAPE[0]!]);
    const open = await detailOf(kit.manager, kit.business_day_id);
    expect([open.status, open.error?.code, open.error?.details, open.statements]).toEqual([404, 'INVENTORY_SHEET_NOT_FOUND', { business_day_id: kit.business_day_id }, 1]);
    const { closed } = await nextSheetDay(kit);
    const noSheet = await detailOf(kit.manager, closed.business_day_id);
    expect([noSheet.status, noSheet.error?.code]).toEqual([404, 'INVENTORY_SHEET_NOT_FOUND']);
    const missing = await detailOf(kit.manager);
    expect([missing.status, missing.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
  });
});

// ================================================================================================ permissions

describe('[08d #20] permissions: close-daily-sheet or view-reports (Dp-9, S15); detail as list', () => {
  it('[08d #20] a person denied close-daily-sheet → 403 on both, 0 statements; the Inventory screen → 200 on a listed and an everyone device, without it → 403 whatever the role (08 v1.4.5 S1b-1); view-reports alone → 200 anywhere', async () => {
    kit = await startSheetKit();
    const [day] = sheetedDays(1);
    await reportDirectory();

    for (const r of [await listOf(kit.storeKeeper), await detailOf(kit.storeKeeper, day!.business_day_id)]) {
      expect([r.status, r.error?.code, r.statements]).toEqual([403, 'PERMISSION_DENIED', 0]);
    }

    const closer = signIn(kit.hub, 'S_CLOSER');
    expect((await list(closer)).sheets).toHaveLength(1);
    expect((await detail(closer, day!.business_day_id)).sheet.business_day_id).toBe(day!.business_day_id);

    expect((await list(onEveryoneDevice('S_CLOSER', ['inventory']))).sheets).toHaveLength(1);
    const closerEveryone = onEveryoneDevice('S_CLOSER', ['takeaway']);
    for (const r of [await listOf(closerEveryone), await detailOf(closerEveryone, day!.business_day_id)]) {
      expect([r.status, r.error?.code, r.statements]).toEqual([403, 'PERMISSION_DENIED', 0]);
    }

    const reports = onEveryoneDevice('S_REPORTS', ['takeaway']);
    expect((await list(reports)).sheets).toHaveLength(1);
    expect((await detail(reports, day!.business_day_id)).event_id).toEqual(expect.any(String));
  });

  it('[08d #20] view-reports as requires_approval → 200 on both (as requireViewReports, 00 H-1)', async () => {
    kit = await startSheetKit();
    const [day] = sheetedDays(1);
    await reportDirectory();
    const approval = signIn(kit.hub, 'S_REPORTS_APPROVAL');
    expect((await list(approval)).sheets.map((s) => s.business_day_id)).toEqual([day!.business_day_id]);
    expect((await detail(approval, day!.business_day_id)).sheet.business_day_id).toBe(day!.business_day_id);
  });

  it('[08d #20] no inventory key → 409 INVENTORY_NOT_CONFIGURED (0 statements) on both', async () => {
    kit = await startSheetKit();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, inventory: undefined } as BranchConfig });
    for (const r of [await listOf(kit.manager), await detailOf(kit.manager, kit.business_day_id)]) {
      expect([r.status, r.error?.code, r.statements]).toEqual([409, 'INVENTORY_NOT_CONFIGURED', 0]);
    }
  });
});
