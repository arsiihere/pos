// 08 v1.4 Part D §6.7 CloseDailySheet, S2, S12, S13, S14, §5.3 DailySheetClosed, §9, §10.2 test 16, with the v1.0.1 patch
// (Dp-3 `cooked_partial` from `partial_items` and its empty-set fallback; Dp-4 a cooked waste after its count needs the
// recount; Dp-5 one-day period, a gap → baseline, `theoreticalUsage` once; Dp-7 no corrections; Dp-10 unknown day → 404)
// and the owner rulings G-7 / G-10 (`stock_unit` on every sheet item; only same-unit figures; a unit change → baseline).
// D§11 step 13; 08d plan c1. Real commands through the hub pipeline on the sheet kit (P0.6).
//
// 08c's `theoreticalUsage` is the real one, wrapped by a pass-through spy (calls recorded); test 16's "08c stub" (Part D
// §10.2, plan Global rules) is a per-test override of its answer, applied AFTER the real call, so its 3 statements are
// always run and metered. The inventory projection's apply is wrapped by a pass-through statement meter (the fold).
import { DailySheetClosedPayload, type BranchConfig } from '@pos/events';
import type { Fraction } from '@pos/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import type { TheoreticalUsage, UsageItem } from '../../src/inventory/usage';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { meterCommand } from './fixtures/meters';
import { useInventory } from './fixtures/peak-day';
import {
  appendFixtureEvent,
  appendSheet,
  closeSheetDay,
  nextSheetDay,
  openNextSheetDay,
  SHEET_A_ITEMS,
  SHEET_STOCK_UNITS,
  sheetInventory,
  sheetItem,
  startSheetKit,
  SX,
  type SheetKit,
} from './fixtures/sheet';

// ------------------------------------------------------------------------------------------------ spies

const spy = vi.hoisted(() => ({
  /** statements counted so far on the test hub's db (set per test) */
  count: (): number => 0,
  /** the last fold's statements */
  fold: undefined as number | undefined,
  /** theoreticalUsage calls: the query and its statements */
  usageCalls: [] as Array<{ business_day_id: string; count_seq_by_item: Map<string, number>; statements: number }>,
  /** test 16's 08c stub: rewrites the real answer */
  usage: undefined as undefined | ((real: TheoreticalUsage) => TheoreticalUsage),
}));

vi.mock('../../src/inventory/usage', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/inventory/usage')>();
  return {
    ...m,
    theoreticalUsage: (db: Parameters<typeof m.theoreticalUsage>[0], q: Parameters<typeof m.theoreticalUsage>[1]) => {
      const before = spy.count();
      const real = m.theoreticalUsage(db, q);
      spy.usageCalls.push({ business_day_id: q.business_day_id, count_seq_by_item: new Map(q.count_seq_by_item), statements: spy.count() - before });
      return spy.usage === undefined ? real : spy.usage(real);
    },
  };
});

vi.mock('../../src/inventory/projections/inventory', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/inventory/projections/inventory')>();
  return {
    ...m,
    registerInventoryProjection: (projections: Parameters<typeof m.registerInventoryProjection>[0]) => {
      const p = m.inventoryProjection();
      projections.register({
        ...p,
        apply(tx, e, mode) {
          const before = spy.count();
          try {
            p.apply(tx, e, mode);
          } finally {
            spy.fold = spy.count() - before;
          }
        },
      });
    },
  };
});

let kit: SheetKit | undefined;

beforeEach(() => {
  spy.usageCalls.length = 0;
  spy.usage = undefined;
  spy.fold = undefined;
  spy.count = () => 0;
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

// ------------------------------------------------------------------------------------------------ helpers

const db = () => kit!.hub.deps.db;
type Day = { business_day_id: string; business_date: string };
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const A_SORTED = [...SHEET_A_ITEMS].sort(byCodePoint);

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

let cmdSeq = 0;
const cid = (p: string) => `${p}-${(cmdSeq += 1)}`;

function close(who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> {
  return post(kit!.hub, who, 'close-daily-sheet', 'CloseDailySheet', payload, commandId ?? cid('close'));
}

/** RecordCount of every A-item and PAYE-COOKED (in its stock unit) on `day`; `qty` overrides per item (null = "not counted", absent from `only` = not sent). */
function countAll(day: Day, qty: Partial<Record<string, number | null>> = {}, o: { only?: readonly string[]; who?: Who; estimated?: readonly string[] } = {}): Promise<Reply> {
  const ids = o.only ?? [...SHEET_A_ITEMS, SX.payeCooked];
  const entries = ids.map((id) => {
    const q = id in qty ? qty[id]! : 0;
    return { stock_item_id: id, qty: q === null ? null : { unit_name: SHEET_STOCK_UNITS[id]!, qty_num: q }, is_estimated: o.estimated?.includes(id) === true };
  });
  return post(kit!.hub, o.who ?? kit!.storeKeeper, 'record-count', 'RecordCount', { business_day_id: day.business_day_id, entries }, cid('count'));
}

function receiveG(stock_item_id: string, grams: number, price_total_minor?: string): Promise<Reply> {
  const line: Record<string, unknown> = { stock_item_id, unit_name: 'g', qty_num: grams };
  if (price_total_minor !== undefined) line['price_total_minor'] = price_total_minor;
  return post(kit!.hub, kit!.storeKeeper, 'receive-goods', 'ReceiveGoods', { lines: [line] }, cid('rcv'));
}

const sheetEvents = (): Array<{ event_id: string; stream_id: string; actor_id: string | null; payload: DailySheetClosedPayload }> =>
  (db().prepare(`SELECT event_id, stream_id, actor_id, payload FROM events WHERE event_type = 'DailySheetClosed' ORDER BY seq`).all() as Array<{ event_id: string; stream_id: string; actor_id: string | null; payload: string }>).map(
    (r) => ({ ...r, payload: DailySheetClosedPayload.parse(JSON.parse(r.payload)) }),
  );

/** The `i`th DailySheetClosed payload (guarded: an assertion, never a TypeError, when it is missing). */
function sheetPayload(i: number): DailySheetClosedPayload {
  const events = sheetEvents();
  expect(events.length, `DailySheetClosed #${i}`).toBeGreaterThan(i);
  return events[i]!.payload;
}

type Item = DailySheetClosedPayload['items'][number];
function itemOf(r: Reply, id: string): Item {
  const items = (r.result as { items: Item[] }).items;
  const it = items.find((i) => i.stock_item_id === id);
  expect(it, `sheet item ${id}`).toBeDefined();
  return it!;
}

const F = (n: number): Fraction => ({ num: BigInt(n), den: 1n });
const usageItem = (o: Partial<UsageItem> = {}): UsageItem => ({ sold: F(0), comp: F(0), void_waste: F(0), staff_meal: F(0), sold_after_count: F(0), used_after_count: o.sold_after_count ?? F(0), used_after_open: false, status: 'costed', ...o });
/** test 16's 08c stub: the real answer with these items / coverage */
function stubUsage(items: Record<string, Partial<UsageItem>>, coverage_bp?: number): void {
  spy.usage = (real) => ({ ...real, items: new Map(Object.entries(items).map(([k, v]) => [k, usageItem(v)])), ...(coverage_bp === undefined ? {} : { coverage_bp }) });
}

/** The applied inventory key with `edit` applied to its items. */
function editItems(edit: (items: Array<Record<string, unknown>>) => Array<Record<string, unknown>>, more: (inv: Record<string, unknown>) => Record<string, unknown> = (x) => x): void {
  const inv = sheetInventory() as Record<string, unknown> & { items: Array<Record<string, unknown>> };
  useInventory(more({ ...inv, items: edit(inv.items) }));
}
const tick = (id: string, on: boolean) => editItems((items) => items.map((i) => (i['stock_item_id'] === id ? { ...i, is_a_item: on } : i)));

/** The SQL (whitespace-collapsed) of every statement run while the command at `path` handles, in order, the append and
 * its folds included (layered over the meters' wraps, as count.int.test's meterRecordCount does). */
function logCommandSql(path: string): { sql: string[] } {
  const def = commandRegistry(kit!.hub.app).byPath(path) as CommandDef;
  const last = { sql: [] as string[] };
  let logging = false;
  const dbx = db();
  const prepare = dbx.prepare.bind(dbx);
  dbx.prepare = ((sql: string) => {
    const st = prepare(sql);
    const logged =
      <A extends unknown[], R>(original: (...args: A) => R) =>
      (...args: A): R => {
        if (logging) last.sql.push(sql.replace(/\s+/g, ' ').trim());
        return original(...args);
      };
    st.get = logged(st.get.bind(st));
    st.all = logged(st.all.bind(st));
    st.run = logged(st.run.bind(st));
    return st;
  }) as typeof dbx.prepare;
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    last.sql = [];
    logging = true;
    try {
      return original.call(def, ctx, payload, cmd);
    } finally {
      logging = false;
    }
  };
  return last;
}

/** A closed day with every required item counted (0 unless given). */
async function countedClosedDay(qty: Partial<Record<string, number | null>> = {}): Promise<Day> {
  ok(await countAll({ business_day_id: kit!.business_day_id, business_date: kit!.business_date }, qty));
  return closeSheetDay(kit!);
}

// ================================================================================================ test 16

describe('[08d #16] CloseDailySheet — day rule (S14, Dp-7, Dp-10)', () => {
  it('[08d #16] the day still open → 409 not_closed; an unknown day → 404 BUSINESS_DAY_NOT_FOUND; nothing appended', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit));
    const open = await close(kit.manager, { business_day_id: kit.business_day_id });
    expect([open.status, open.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: kit.business_day_id, reason: 'not_closed' } }]);
    const unknown = await close(kit.manager, { business_day_id: 'NO-SUCH-DAY' });
    expect([unknown.status, unknown.error]).toEqual([404, { code: 'BUSINESS_DAY_NOT_FOUND', details: { business_day_id: 'NO-SUCH-DAY' } }]);
    expect(sheetEvents()).toHaveLength(0);
    expect(spy.usageCalls).toHaveLength(0);
  });

  it('[08d #16] yesterday\'s day, closed, no sheet, today already open → closes: one DailySheetClosed on sheet:<day>, the result, the daily_sheets row', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit));
    const { closed, opened } = await nextSheetDay(kit);
    const r = ok(await close(kit.manager, { business_day_id: closed.business_day_id }));
    const events = sheetEvents();
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.stream_id).toBe(`sheet:${closed.business_day_id}`);
    expect(e.actor_id).toBe(kit.manager.staffId);
    expect(r.events.map((x) => [x.event_type, x.stream_id])).toEqual([['DailySheetClosed', e.stream_id]]); // event_ids of the response
    expect(e.payload).toMatchObject({
      business_day_id: closed.business_day_id,
      business_date: closed.business_date,
      period_business_day_ids: [closed.business_day_id],
      required: { a_item_ids: A_SORTED, cooked_item_ids: [SX.payeCooked] },
      settings: { pct_bp: 300, value_minor: '50000' },
      coverage_bp: 10_000,
    });
    expect(e.payload).not.toHaveProperty('excluded');
    expect(e.payload).not.toHaveProperty('supersedes');
    expect(e.payload.items.map((i) => [i.stock_item_id, i.stock_unit])).toEqual(A_SORTED.map((id) => [id, SHEET_STOCK_UNITS[id]]));
    expect(r.result).toEqual({ event_id: e.event_id, business_day_id: closed.business_day_id, items: e.payload.items, flag_summary: { over: 0, under: 0, unreliable: 5, ok: 0 } });
    const row = db().prepare('SELECT event_id, flag_summary, out_of_date, closed_by, business_date FROM daily_sheets WHERE business_day_id = ?').get(closed.business_day_id);
    expect(row).toEqual({ event_id: e.event_id, flag_summary: JSON.stringify({ over: 0, under: 0, unreliable: 5, ok: 0 }), out_of_date: 0, closed_by: kit.manager.staffId, business_date: closed.business_date });
    expect(opened.business_day_id).not.toBe(closed.business_day_id);
  });

  it('[08d #16] a second close → 409 has_sheet; D−2 after D−1\'s sheet → 409 later_sheet; nothing more appended', async () => {
    kit = await startSheetKit();
    const d1 = await countedClosedDay();
    await openNextSheetDay(kit);
    const d2 = await countedClosedDay();
    ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    const again = await close(kit.manager, { business_day_id: d2.business_day_id });
    expect([again.status, again.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: d2.business_day_id, reason: 'has_sheet' } }]);
    const earlier = await close(kit.manager, { business_day_id: d1.business_day_id });
    expect([earlier.status, earlier.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: d1.business_day_id, reason: 'later_sheet' } }]);
    expect(sheetEvents()).toHaveLength(1);
  });

  it('[08d #16] each shared error: store keeper (no close-daily-sheet) → 403 before any read; not configured → 409; supersedes → 400', async () => {
    kit = await startSheetKit();
    const day = await countedClosedDay();
    const handler = meterCommand(kit.hub, 'close-daily-sheet');
    const sk = await close(kit.storeKeeper, { business_day_id: day.business_day_id });
    expect([sk.status, sk.error?.code]).toEqual([403, 'PERMISSION_DENIED']);
    expect([handler.calls, handler.handler]).toEqual([0, undefined]); // refused by the pipeline: the handler never ran, 0 reads
    const bad = await close(kit.manager, { business_day_id: day.business_day_id, supersedes: 'E1', note: 'n' });
    expect([bad.status, bad.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const entry = currentConfigEntry()!;
    const config: Record<string, unknown> = { ...entry.config };
    delete config['inventory'];
    swapBranchConfig({ ...entry, config: config as unknown as BranchConfig });
    const nc = await close(kit.manager, { business_day_id: day.business_day_id });
    expect([nc.status, nc.error]).toEqual([409, { code: 'INVENTORY_NOT_CONFIGURED', details: {} }]);
    expect(sheetEvents()).toHaveLength(0);
  });

  it('[08d #16] retransmit → the stored result, one event', async () => {
    kit = await startSheetKit();
    const day = await countedClosedDay();
    const first = ok(await close(kit.manager, { business_day_id: day.business_day_id }, 'close-same'));
    const again = ok(await close(kit.manager, { business_day_id: day.business_day_id }, 'close-same'));
    expect(again.result).toEqual(first.result);
    expect(sheetEvents()).toHaveLength(1);
    expect(spy.usageCalls).toHaveLength(1);
  });
});

describe('[08d #16] CloseDailySheet — required set and counts (S2, S14)', () => {
  it('[08d #16] a missing raw count and a missing cooked count → 409 INVENTORY_COUNT_MISSING; a null count is missing', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit, { [SX.ghee]: null }, { only: [SX.beef, SX.ghee, SX.paye, SX.packet] }));
    const day = await closeSheetDay(kit);
    const r = await close(kit.manager, { business_day_id: day.business_day_id });
    expect([r.status, r.error]).toEqual([409, { code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: [SX.anday, SX.ghee, SX.payeCooked] } }]);
    ok(await countAll(day, {}, { only: [SX.ghee, SX.anday] }));
    const cooked = await close(kit.manager, { business_day_id: day.business_day_id });
    expect([cooked.status, cooked.error]).toEqual([409, { code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: [SX.payeCooked] } }]);
    expect(sheetEvents()).toHaveLength(0);
  });

  it('[08d #16] a day with no count yet takes the snapshot\'s set now: every item missing', async () => {
    kit = await startSheetKit();
    const day = await closeSheetDay(kit);
    const r = await close(kit.manager, { business_day_id: day.business_day_id });
    expect([r.status, r.error]).toEqual([409, { code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: [...SHEET_A_ITEMS, SX.payeCooked].sort(byCodePoint) } }]);
  });

  it('[08d #16] BIRYANI ticked after the day\'s first count → not required that day (the frozen set); `required` is the frozen set', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit));
    tick(SX.biryani, true); // "Count daily" at 15:00, after the first count
    const day = await closeSheetDay(kit);
    const r = ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    expect(sheetPayload(0).required).toEqual({ a_item_ids: A_SORTED, cooked_item_ids: [SX.payeCooked] });
    expect((r.result as { items: Item[] }).items.map((i) => i.stock_item_id)).toEqual(A_SORTED);
  });

  it('[08d #16] v1.0 n-e: an unticked A-item closes without its count and is listed in `excluded`; an unticked PAYE-COOKED → paye and ghee `cooked_excluded`, flag unreliable', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit, {}, { only: [SX.beef, SX.ghee, SX.paye, SX.packet] }));
    const day = await closeSheetDay(kit);
    editItems((items) => items.map((i) => (i['stock_item_id'] === SX.anday || i['stock_item_id'] === SX.payeCooked ? { ...i, is_a_item: false } : i)));
    const r = ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    const p = sheetPayload(0);
    expect(p.required).toEqual({ a_item_ids: A_SORTED, cooked_item_ids: [SX.payeCooked] });
    expect(p.excluded).toEqual([
      { stock_item_id: SX.anday, reason: 'no_longer_tracked' },
      { stock_item_id: SX.payeCooked, reason: 'no_longer_tracked' },
    ]);
    expect(p.items.map((i) => i.stock_item_id)).toEqual([SX.beef, SX.ghee, SX.paye, SX.packet]);
    expect(itemOf(r, SX.paye).unreliable_reasons).toContain('cooked_excluded');
    expect(itemOf(r, SX.ghee).unreliable_reasons).toContain('cooked_excluded');
    expect(itemOf(r, SX.beef).unreliable_reasons).not.toContain('cooked_excluded');
    expect(itemOf(r, SX.paye).flag).toBe('unreliable');
  });
});

describe('[08d #16] CloseDailySheet — moves after count (S14, v0.4 N-1, Dp-4)', () => {
  it('[08d #16] a beef receipt after beef\'s count → 409 INVENTORY_MOVES_AFTER_COUNT; confirm → closes with reason moves_after_count and the confirm stored', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit, { [SX.beef]: 1_000 }));
    ok(await receiveG(SX.beef, 2_000));
    const day = await closeSheetDay(kit);
    const r = await close(kit.manager, { business_day_id: day.business_day_id });
    expect([r.status, r.error]).toEqual([409, { code: 'INVENTORY_MOVES_AFTER_COUNT', details: { stock_item_ids: [SX.beef] } }]);
    const c = ok(await close(kit.manager, { business_day_id: day.business_day_id, confirm_moves_after_count: true }));
    expect(itemOf(c, SX.beef).unreliable_reasons).toEqual(['baseline', 'moves_after_count']);
    expect(itemOf(c, SX.beef).received).toBe(2_000);
    expect(itemOf(c, SX.ghee).unreliable_reasons).not.toContain('moves_after_count');
    expect(sheetPayload(0).confirm_moves_after_count).toBe(true);
  });

  it('[08d #16] a recount after the move clears it: no 409, no moves_after_count', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit, { [SX.beef]: 1_000 }));
    ok(await receiveG(SX.beef, 2_000));
    ok(await countAll(kit, { [SX.beef]: 3_000 }, { only: [SX.beef] }));
    const day = await closeSheetDay(kit);
    const r = ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    expect(itemOf(r, SX.beef)).toMatchObject({ closing_raw: 3_000, received: 2_000, unreliable_reasons: ['baseline'] });
  });

  it('[08d #16] Dp-4: a cooked waste after PAYE-COOKED\'s count → 409 even with confirm; the recount (count − wasted) closes; the leftover is in user_waste, never also in closing', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit, { [SX.payeCooked]: 14 }));
    const day = await closeSheetDay(kit);
    ok(await post(kit.hub, kit.manager, 'record-waste', 'RecordWaste', { stage: 'cooked', stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 4, reason: 'burnt', business_day_id: day.business_day_id }, cid('waste')));
    for (const confirm of [false, true]) {
      const r = await close(kit.manager, { business_day_id: day.business_day_id, confirm_moves_after_count: confirm });
      expect([r.status, r.error], `confirm ${confirm}`).toEqual([409, { code: 'INVENTORY_MOVES_AFTER_COUNT', details: { stock_item_ids: [SX.payeCooked] } }]);
    }
    ok(await countAll(day, { [SX.payeCooked]: 10 }, { only: [SX.payeCooked] }));
    const r = ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    // PAYE-COOKED: 10 pieces from 2 000 g PAYE + 200 g GHEE → 200 g paye, 20 g ghee per piece
    expect(itemOf(r, SX.paye)).toMatchObject({ closing_raw: 0, closing_cooked_equiv: 2_000, closing: 2_000, user_waste: 800 });
    expect(itemOf(r, SX.ghee)).toMatchObject({ closing_cooked_equiv: 200, closing: 200, user_waste: 80 });
  });
});

describe('[08d #16] CloseDailySheet — the sheet (S12, S13, Dp-3, Dp-5)', () => {
  /** D1 counted (beef 10 kg) and closed with its sheet; D2 open. */
  async function sheetedDayThenNext(): Promise<{ d1: Day }> {
    const d1 = await countedClosedDay({ [SX.beef]: 10_000 });
    ok(await close(kit!.manager, { business_day_id: d1.business_day_id }));
    await openNextSheetDay(kit!);
    return { d1 };
  }

  it('[08d #16] opening = the previous business day\'s closing; actual, theoretical (sold + comp + void_waste + staff_meal), variance; beef +33 % and +Rs 1 600 → over', async () => {
    kit = await startSheetKit();
    await sheetedDayThenNext();
    ok(await receiveG(SX.beef, 5_000, '800000')); // Rs 8 000 for 5 kg: Rs 1.60/g
    const d2 = await countedClosedDay({ [SX.beef]: 11_000 });
    // 08c stub: 2 600 sold + 200 comp + 100 void waste + 100 staff meal = 3 000 g theoretical
    stubUsage({ [SX.beef]: { sold: F(2_600), comp: F(200), void_waste: F(100), staff_meal: F(100) } });
    const r = ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    expect(itemOf(r, SX.beef)).toMatchObject({
      stock_unit: 'g',
      opening: 10_000,
      received: 5_000,
      closing: 11_000,
      actual_usage: 4_000,
      sold: 2_600,
      comp: 200,
      void_waste: 100,
      staff_meal: 100,
      theoretical_usage: 3_000,
      variance_qty: 1_000,
      variance_bp: 3_333,
      unit_cost_micro: '160000000',
      variance_value_minor: '160000',
      variance_flag: 'over',
      flag: 'over',
      unreliable_reasons: [],
      cost_from: 'close',
    });
    // the others: opening 0 from D1, nothing moved, nothing sold → ok
    expect(itemOf(r, SX.ghee)).toMatchObject({ opening: 0, actual_usage: 0, variance_qty: 0, variance_flag: 'ok', flag: 'ok' });
    expect(sheetPayload(1).period_business_day_ids).toEqual([d2.business_day_id]);
  });

  it('[08d #16] Dp-5: a skipped closed day (previous business day without a sheet) → baseline for every item', async () => {
    kit = await startSheetKit();
    await sheetedDayThenNext();
    await closeSheetDay(kit); // D2 closed, never sheeted
    await openNextSheetDay(kit);
    const d3 = await countedClosedDay({ [SX.beef]: 9_000 });
    const r = ok(await close(kit.manager, { business_day_id: d3.business_day_id }));
    for (const id of SHEET_A_ITEMS) expect(itemOf(r, id), id).toMatchObject({ opening: null, actual_usage: null, variance_qty: null, variance_flag: null, flag: 'unreliable' });
    expect(itemOf(r, SX.beef).unreliable_reasons).toContain('baseline');
    expect(sheetPayload(1).period_business_day_ids).toEqual([d3.business_day_id]);
  });

  it('[08d #16] sales_after_count with the stub\'s sold_after_count (sold_after_count_qty, flag unreliable, variance_flag kept); usage_partial; coverage; staff_meal column', async () => {
    kit = await startSheetKit();
    await sheetedDayThenNext();
    const d2 = await countedClosedDay({ [SX.beef]: 6_000 });
    stubUsage({ [SX.beef]: { sold: F(4_000), sold_after_count: { num: 2_401n, den: 2n }, used_after_count: { num: 2_401n, den: 2n } }, [SX.ghee]: { staff_meal: F(50), status: 'partial' } }, 9_200);
    const r = ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    expect(itemOf(r, SX.beef)).toMatchObject({ sold_after_count_qty: 1_201, actual_usage: 4_000, variance_qty: 0, variance_flag: 'ok', flag: 'unreliable', unreliable_reasons: ['coverage', 'sales_after_count'] });
    expect(itemOf(r, SX.ghee)).toMatchObject({ staff_meal: 50, theoretical_usage: 50, unreliable_reasons: ['coverage', 'usage_partial'] });
    expect(sheetPayload(1).coverage_bp).toBe(9_200);
  });

  it('[08d #16] theoreticalUsage is called exactly once, for the day, with count_seq_by_item = the earliest of the raw count and the counts of the cooked items using it', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit, {}, { only: [SX.payeCooked] }));
    ok(await countAll(kit, {}, { only: [...SHEET_A_ITEMS] }));
    const day = await closeSheetDay(kit);
    ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    expect(spy.usageCalls).toHaveLength(1);
    const seqOf = (id: string) => db().prepare('SELECT seq FROM inventory_counts WHERE business_day_id = ? AND stock_item_id = ?').pluck().get(day.business_day_id, id) as number;
    const call = spy.usageCalls[0]!;
    expect(call.business_day_id).toBe(day.business_day_id);
    expect(Object.fromEntries(call.count_seq_by_item)).toEqual({
      [SX.beef]: seqOf(SX.beef),
      [SX.anday]: seqOf(SX.anday),
      [SX.packet]: seqOf(SX.packet),
      [SX.paye]: seqOf(SX.payeCooked), // PAYE-COOKED uses paye and ghee; its count came first
      [SX.ghee]: seqOf(SX.payeCooked),
    });
    expect(seqOf(SX.payeCooked)).toBeLessThan(seqOf(SX.paye));
  });

  it('[08d #16] settings frozen from the applied engine_settings; costs frozen with their source (mwa, menu) or null → no_cost', async () => {
    kit = await startSheetKit();
    ok(await receiveG(SX.beef, 1_000, '200000')); // Rs 2.00/g
    const day = await countedClosedDay();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, engine_settings: { ...entry.config.engine_settings, inventory_variance_pct_bp: 500, inventory_variance_value_minor: 1_000 } } as BranchConfig });
    editItems((items) => items, (inv) => ({ ...inv, prices: (inv['prices'] as Array<Record<string, unknown>>).filter((p) => p['stock_item_id'] !== SX.ghee) }));
    const r = ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    expect(sheetPayload(0).settings).toEqual({ pct_bp: 500, value_minor: '1000' });
    expect(itemOf(r, SX.beef)).toMatchObject({ unit_cost_micro: '200000000', unit_cost_source: 'mwa' });
    expect(itemOf(r, SX.packet)).toMatchObject({ unit_cost_micro: '150000000', unit_cost_source: 'menu' });
    expect(itemOf(r, SX.ghee)).toMatchObject({ unit_cost_micro: null, unit_cost_source: null, variance_value_minor: null });
    expect(itemOf(r, SX.ghee).unreliable_reasons).toEqual(['baseline', 'no_cost']);
  });

  it('[08d #16] Dp-3: a cooked explosion partial naming paye (EP line, no yield) → paye `cooked_partial` only; partial with an empty partial_items → every A-item', async () => {
    kit = await startSheetKit();
    const day = await countedClosedDay({ [SX.payeCooked]: 5 });
    const recipe = (lines: (l: Array<Record<string, unknown>>) => Array<Record<string, unknown>>) => (inv: Record<string, unknown>) => ({
      ...inv,
      recipes: (inv['recipes'] as Array<Record<string, unknown>>).map((v) => (v['owner_id'] === SX.payeCooked ? { ...v, lines: lines(v['lines'] as Array<Record<string, unknown>>) } : v)),
    });
    editItems((items) => items, recipe((lines) => lines.map((l) => (l['stock_item_id'] === SX.paye ? { ...l, qty_basis: 'EP' } : l))));
    const named = ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    expect(itemOf(named, SX.paye).unreliable_reasons).toContain('cooked_partial');
    for (const id of [SX.ghee, SX.beef, SX.anday, SX.packet]) expect(itemOf(named, id).unreliable_reasons, id).not.toContain('cooked_partial');
  });

  it('[08d #16] Dp-3 / AD-26: a cooked explosion partial with an EMPTY partial_items (a prepared line with no recipe) → `cooked_partial` on every A-item', async () => {
    kit = await startSheetKit();
    const day = await countedClosedDay({ [SX.payeCooked]: 5 });
    editItems(
      (items) => [...items, { stock_item_id: 'MASALA', kind: 'prepared', name: 'MASALA', code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false }],
      (inv) => ({
        ...inv,
        recipes: (inv['recipes'] as Array<Record<string, unknown>>).map((v) =>
          v['owner_id'] === SX.payeCooked ? { ...v, lines: [...(v['lines'] as unknown[]), { stock_item_id: 'MASALA', stock_qty_num: '100', stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' }] } : v,
        ),
      }),
    );
    const r = ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    for (const id of SHEET_A_ITEMS) expect(itemOf(r, id).unreliable_reasons, id).toContain('cooked_partial');
  });
});

describe('[08d #16] CloseDailySheet — G-7 / G-10: one unit per sheet row', () => {
  it('[08d #16] G-7 (b): the previous sheet\'s row in another unit → that item baseline, the others open from it', async () => {
    kit = await startSheetKit();
    const d1 = await closeSheetDay(kit);
    appendSheet(kit.hub, d1, { payload: { items: SHEET_A_ITEMS.map((id) => sheetItem(id, { closing: 12, closing_raw: 12, ...(id === SX.anday ? { stock_unit: 'g' as const } : {}) })) } });
    await openNextSheetDay(kit);
    const d2 = await countedClosedDay({ [SX.anday]: 12 });
    const r = ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    expect(itemOf(r, SX.anday)).toMatchObject({ stock_unit: 'piece', opening: null, actual_usage: null });
    expect(itemOf(r, SX.anday).unreliable_reasons).toContain('baseline');
    expect(itemOf(r, SX.beef)).toMatchObject({ stock_unit: 'g', opening: 12, actual_usage: 12 });
  });

  it('[08d #16] G-7 / G-10: a move of the day in another unit is left out of the sums and the item closes as baseline', async () => {
    kit = await startSheetKit();
    const d1 = await countedClosedDay();
    ok(await close(kit.manager, { business_day_id: d1.business_day_id }));
    await openNextSheetDay(kit);
    appendFixtureEvent(kit.hub, {
      event_type: 'GoodsReceived',
      stream_id: 'grn:G-PIECE',
      payload: {
        grn_id: 'G-PIECE',
        business_day_id: kit.business_day_id,
        business_date: kit.business_date,
        mode: 'quick_receive',
        lines: [{ line_no: 1, stock_item_id: SX.beef, stock_unit: 'piece', unit_name: 'piece', qty_num: 3, qty_den: 1, conv_num: 1, conv_den: 1, qty_stock_units: 3 }],
      },
    });
    const d2 = await countedClosedDay({ [SX.beef]: 500 });
    const r = ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    expect(itemOf(r, SX.beef)).toMatchObject({ stock_unit: 'g', received: 0, opening: null, closing: 500 });
    expect(itemOf(r, SX.beef).unreliable_reasons).toContain('baseline');
    expect(itemOf(r, SX.ghee)).toMatchObject({ opening: 0 });
  });

  /** A cooked WasteRecorded of PAYE-COOKED on the open day in `unit` (fixture: the hub would freeze the current unit). */
  const cookedWasteIn = (unit: 'g' | 'piece', qty: number, waste_id: string) =>
    appendFixtureEvent(kit!.hub, {
      event_type: 'WasteRecorded',
      stream_id: `waste:${waste_id}`,
      payload: {
        waste_id,
        business_day_id: kit!.business_day_id,
        business_date: kit!.business_date,
        stage: 'cooked',
        stock_item_id: SX.payeCooked,
        stock_unit: unit,
        unit_name: unit,
        qty_num: qty,
        qty_den: 1,
        conv_num: 1,
        conv_den: 1,
        qty_stock_units: qty,
        reason: 'burnt',
        unit_cost_micro: null,
        unit_cost_source: null,
      },
    });

  it('[08d #16] G-7 / AD-15: a cooked waste of the day in another unit (PAYE-COOKED waste in g, PAYE-COOKED now piece) → every A-item of its explosion closes baseline with its reason; the others open', async () => {
    kit = await startSheetKit();
    const d1 = await countedClosedDay();
    ok(await close(kit.manager, { business_day_id: d1.business_day_id }));
    await openNextSheetDay(kit);
    cookedWasteIn('g', 4, 'W-G');
    const d2 = await countedClosedDay({ [SX.payeCooked]: 10 });
    const r = ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    for (const id of [SX.paye, SX.ghee]) {
      expect(itemOf(r, id), id).toMatchObject({ stock_unit: 'g', opening: null, actual_usage: null, user_waste: 0, flag: 'unreliable' });
      expect(itemOf(r, id).unreliable_reasons, id).toContain('baseline');
    }
    expect(itemOf(r, SX.paye)).toMatchObject({ closing_cooked_equiv: 2_000 }); // the piece count still enters (10 × 200 g)
    for (const id of [SX.beef, SX.anday, SX.packet]) expect(itemOf(r, id), id).toMatchObject({ opening: 0, unreliable_reasons: [] });
  });

  it('[08d #16] S14 / Dp-4: a cooked waste in another unit ordered after the count is not hidden → 409 INVENTORY_MOVES_AFTER_COUNT even with confirm; the recount closes (baseline)', async () => {
    kit = await startSheetKit();
    const d1 = await countedClosedDay();
    ok(await close(kit.manager, { business_day_id: d1.business_day_id }));
    await openNextSheetDay(kit);
    ok(await countAll(kit, { [SX.payeCooked]: 10 }));
    cookedWasteIn('g', 4, 'W-G-AFTER');
    const d2 = await closeSheetDay(kit);
    for (const confirm of [false, true]) {
      const r = await close(kit.manager, { business_day_id: d2.business_day_id, confirm_moves_after_count: confirm });
      expect([r.status, r.error], `confirm ${confirm}`).toEqual([409, { code: 'INVENTORY_MOVES_AFTER_COUNT', details: { stock_item_ids: [SX.payeCooked] } }]);
    }
    ok(await countAll(d2, { [SX.payeCooked]: 10 }, { only: [SX.payeCooked] }));
    const r = ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    expect(itemOf(r, SX.paye).unreliable_reasons).toContain('baseline');
  });

  it('[08d #16] G-7 / G-10: only a count in the item\'s current unit counts — the latest beef count in piece (beef is g) → 409 INVENTORY_COUNT_MISSING { BEEF }', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit));
    appendFixtureEvent(kit.hub, {
      event_type: 'CountRecorded',
      stream_id: `sheet:${kit.business_day_id}`,
      payload: {
        business_day_id: kit.business_day_id,
        business_date: kit.business_date,
        stock_item_id: SX.beef,
        stock_unit: 'piece',
        kind: 'closing',
        entered: { unit_name: 'piece', qty_num: 3, qty_den: 1, conv_num: 1, conv_den: 1 },
        qty_stock_units: 3,
        is_estimated: false,
      },
    });
    const day = await closeSheetDay(kit);
    const r = await close(kit.manager, { business_day_id: day.business_day_id });
    expect([r.status, r.error]).toEqual([409, { code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: [SX.beef] } }]);
    expect(sheetEvents()).toHaveLength(0);
  });

  it('[08d #16] G-10: the item\'s cost row (the fold) in another unit → that item baseline, the others open', async () => {
    kit = await startSheetKit();
    ok(await receiveG(SX.beef, 1_000, '200000'));
    const d1 = await countedClosedDay();
    ok(await close(kit.manager, { business_day_id: d1.business_day_id }));
    await openNextSheetDay(kit);
    const d2 = await countedClosedDay();
    // the fold restarted in another unit (AD-15 `unitRun`): the row's unit is not beef's current g
    expect(db().prepare("UPDATE inventory_item_cost SET stock_unit = 'piece' WHERE stock_item_id = ?").run(SX.beef).changes).toBe(1);
    const r = ok(await close(kit.manager, { business_day_id: d2.business_day_id }));
    expect(itemOf(r, SX.beef)).toMatchObject({ stock_unit: 'g', opening: null, actual_usage: null, flag: 'unreliable' });
    expect(itemOf(r, SX.beef).unreliable_reasons).toContain('baseline');
    expect(itemOf(r, SX.ghee)).toMatchObject({ opening: 0 });
  });
});

describe('[08d #16] CloseDailySheet — statements (D§6.7: 8 reads + 3 per business day + 1 event + 2)', () => {
  it('[08d #16] handler 11 = 8 reads + theoreticalUsage 3 (one call); fold 2 (day_seq + daily_sheets upsert); the writer: seq read + 1 event row + 1 checkpoint UPDATE per projection', async () => {
    kit = await startSheetKit();
    const day = await countedClosedDay();
    const handler = meterCommand(kit.hub, 'close-daily-sheet');
    const log = logCommandSql('close-daily-sheet');
    const counter = statementCounter(db());
    spy.count = () => counter.count;
    spy.fold = undefined;
    ok(await close(kit.manager, { business_day_id: day.business_day_id }));
    const projections = db().prepare("SELECT COUNT(*) FROM projection_checkpoints WHERE branch_id = 'branch-1'").pluck().get() as number;
    expect(spy.usageCalls.map((c) => c.statements)).toEqual([3]);
    expect(handler.handler).toBe(8 + 3);
    expect(spy.fold).toBe(2);
    expect(handler.folds! - spy.fold!).toBe(1 + 1 + projections); // the writer's own: seq read, event row, checkpoints

    // by SQL shape, in order: the 8 handler reads (6 before theoreticalUsage, its 3, then the cost rows), the writer's seq
    // read and event row, h1's fold (day_seq, daily_sheets upsert), then 1 checkpoint UPDATE per projection
    const shape = [
      /^SELECT o\.seq AS day_seq, .*AS next_open_seq,.*FROM events o LEFT JOIN daily_sheets s ON s\.business_day_id = o\.event_id/,
      /^SELECT EXISTS \(SELECT 1 FROM daily_sheets WHERE day_seq > \?\) AS later$/,
      /^SELECT business_day_id, payload_json FROM daily_sheets WHERE day_seq < \? ORDER BY day_seq DESC LIMIT 1$/,
      /^SELECT event_id FROM events WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' AND seq < \?/,
      /^SELECT a_item_ids, cooked_item_ids, cooked_reach_json FROM inventory_day_sets WHERE business_day_id = \?$/,
      /^SELECT stock_item_id, qty_stock_units, is_estimated, seq, stock_unit, reach_json FROM inventory_count_history WHERE business_day_id = \? ORDER BY seq$/, // ⚠️ 08 v1.4.6 E3-6, E3-7
      /^SELECT stock_item_id, move, stock_unit, qty_stock_units, order_seq, seq, reversed FROM inventory_moves WHERE business_day_id = \?$/, // ⚠️ 08 v1.4.6 E3-7
      /^WITH RECURSIVE d AS MATERIALIZED/, // theoreticalUsage: day lines
      /^SELECT i\.invoice_id, i\.bill_id/, // theoreticalUsage: invoice lines
      /^SELECT seq, stream_id, event_type, payload FROM events WHERE stream_type = 'order'/, // theoreticalUsage: order events
      /^SELECT stock_item_id, avg_micro, max_seen, stock_unit, unpriced_qty FROM inventory_item_cost WHERE stock_item_id IN/,
      /^SELECT COALESCE\(MAX\(seq\), 0\) AS seq FROM events/,
      /^INSERT INTO events /,
      /^SELECT seq FROM events WHERE event_id = \? AND event_type = 'BusinessDayOpened'$/,
      /^INSERT INTO daily_sheets /,
      ...Array.from({ length: projections }, () => /^UPDATE projection_checkpoints SET last_seq = \?/),
    ];
    expect(log.sql).toHaveLength(shape.length);
    log.sql.forEach((q, i) => expect(q, `statement ${i}`).toMatch(shape[i]!));
  });

  it('[08d #16] refused at the counts → 6 reads, no theoreticalUsage, no append', async () => {
    kit = await startSheetKit();
    const day = await closeSheetDay(kit);
    const handler = meterCommand(kit.hub, 'close-daily-sheet');
    const r = await close(kit.manager, { business_day_id: day.business_day_id });
    expect([r.status, r.error]).toEqual([409, { code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: [...SHEET_A_ITEMS, SX.payeCooked].sort(byCodePoint) } }]);
    expect(handler.handler).toBe(6);
    expect(handler.folds).toBe(0);
    expect(spy.usageCalls).toHaveLength(0);
  });
});
