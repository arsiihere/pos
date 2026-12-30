// 15 v0.3 O-2, I-1 (test T-4): an item counted once a week: taken by RecordCount, outside the daily sheet. The kit and steps
// are any-item.int.test.ts's.
import { CountRecordedPayload, DailySheetClosedPayload, type InventoryDayResponse, type PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { inventoryProjection } from '../../src/inventory/projections/inventory';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, post, STAFF, type Reply } from '../billing/fixtures';
import { closeBill } from './fixtures/bills';
import { useInventory } from './fixtures/peak-day';
import { closeSheetDay, openNextSheetDay, startSheetKit, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

// ------------------------------------------------------------------------------------------------ inventory keys

type U = 'g' | 'ml' | 'piece';
type Line = [id: string, qty: number, unit?: U, basis?: 'AP' | 'EP'];
interface Inv {
  items: Array<Record<string, unknown>>;
  units: Array<Record<string, unknown>>;
  prices: Array<Record<string, unknown>>;
  yields: Array<Record<string, unknown>>;
  recipes: Array<Record<string, unknown>>;
}
const stock = (id: string, kind: 'ingredient' | 'packet' | 'prepared', stock_unit: U, is_a_item = true) => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item });
/** 100 000 minor for 1 000 stock units: 100 minor each (Rs 1 000 a kg, a litre or a thousand) */
const price = (id: string, stock_unit: U, minor = 100_000) => ({ price_id: `P-${id}`, stock_item_id: id, branch_id: null, kind: 'manual', unit_name: stock_unit, stock_unit, price_minor: String(minor), stock_qty_num: '1000', stock_qty_den: '1', created_at: 1, valid_until_at: null });
const lines = (l: Line[]) => l.map(([stock_item_id, qty, stock_unit = 'g', qty_basis = 'AP']) => ({ stock_item_id, stock_qty_num: String(qty), stock_qty_den: '1', stock_unit, qty_basis }));
const recipe = (id: string, owner_type: string, owner_id: string, l: Line[], more: Record<string, unknown>) => ({
  recipe_version_id: id,
  status: 'published',
  owner_type,
  owner_id,
  basis: 'per_unit',
  base_qty: null,
  measure_unit: null,
  recipe_archived: false,
  batch_yield_qty: null,
  batch_stock_unit: null,
  misc_allowance_bp: 0,
  published_at: 1,
  lines: lines(l),
  ...more,
});
const batch = (owner: string, yield_qty: number, unit: U, l: Line[], id = `B-${owner}`) => recipe(id, 'stock_item', owner, l, { basis: 'per_batch', batch_yield_qty: String(yield_qty), batch_stock_unit: unit });
const dish = (item_id: string, l: Line[]) => recipe(`D-${item_id}`, 'menu_item', item_id, l, {});

/** MEAT and SALT (g) counted daily, OIL (g) not; SAUCE (g, prepared): 1 000 g from 1 000 g MEAT; the dish: 500 g SAUCE. */
const SAUCE_FROM_MEAT = batch('SAUCE', 1_000, 'g', [['MEAT', 1_000]]);
function kitchen(o: { sauce?: ReturnType<typeof batch>; dish?: Line[] | null; items?: Inv['items']; edit?: (i: Inv) => void } = {}): Inv {
  const inv: Inv = {
    items: [stock('MEAT', 'ingredient', 'g'), stock('SALT', 'ingredient', 'g'), stock('OIL', 'ingredient', 'g', false), stock('SAUCE', 'prepared', 'g'), ...(o.items ?? [])],
    units: [],
    prices: [price('MEAT', 'g'), price('SALT', 'g'), price('OIL', 'g')],
    yields: [],
    recipes: [...(o.sauce === undefined ? [] : [o.sauce]), ...(o.dish === null ? [] : [dish(FX.naan, o.dish ?? [['MEAT', 500]])])],
  };
  o.edit?.(inv);
  return inv;
}

// ------------------------------------------------------------------------------------------------ steps

let n = 0;
const cid = () => `any-${(n += 1)}`;
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
let inv: Inv;
/** The office publishes: the applied config takes this inventory key. */
const publish = (i: Inv) => useInventory((inv = i));

async function start(i: Inv): Promise<void> {
  kit = await startSheetKit();
  publish(i);
}
type Day = { business_day_id: string; business_date: string };
const today = (): Day => ({ business_day_id: kit!.business_day_id, business_date: kit!.business_date });
const unitOf = (id: string) => inv.items.find((i) => i['stock_item_id'] === id)!['stock_unit'] as U;

const tryCount = (counts: Record<string, number | null>, o: { day?: Day; estimated?: boolean } = {}) =>
  post(
    kit!.hub,
    kit!.storeKeeper,
    'record-count',
    'RecordCount',
    { business_day_id: (o.day ?? today()).business_day_id, entries: Object.entries(counts).map(([stock_item_id, q]) => ({ stock_item_id, qty: q === null ? null : { unit_name: unitOf(stock_item_id), qty_num: q }, is_estimated: o.estimated === true })) },
    cid(),
  );
const count = async (counts: Record<string, number | null>, o: { day?: Day; estimated?: boolean } = {}) => ok(await tryCount(counts, o));
const receive = async (id: string, qty: number, price_total_minor?: string) =>
  ok(await post(kit!.hub, kit!.storeKeeper, 'receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: id, unit_name: unitOf(id), qty_num: qty, confirm_large: true, ...(price_total_minor === undefined ? {} : { price_total_minor, confirm_large_price: true }) }] }, cid()));
/** `quantity` of one menu item, ordered, paid and costed. */
async function sell(quantity: number, item_id: string = FX.naan): Promise<void> {
  const { order_id } = appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `L-${(n += 1)}`, item_id, quantity }] });
  await closeBill(kit!, { order_id });
}
const tryClose = (day: Day, more: Record<string, unknown> = {}) => post(kit!.hub, kit!.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: day.business_day_id, ...more }, cid());

type Sheet = z.infer<typeof DailySheetClosedPayload>;
const sheetOf = (day: Day): Sheet =>
  DailySheetClosedPayload.parse(JSON.parse(kit!.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'DailySheetClosed' AND stream_id = ? ORDER BY seq DESC LIMIT 1`).pluck().get(`sheet:${day.business_day_id}`) as string));
/** The day closed (with its counts already in), its sheet closed. */
async function endDay(counts: Record<string, number | null> = {}): Promise<Sheet> {
  if (Object.keys(counts).length > 0) await count(counts);
  const day = await closeSheetDay(kit!);
  ok(await tryClose(day));
  return sheetOf(day);
}
async function nextDay(i: Inv = inv): Promise<void> {
  await openNextSheetDay(kit!);
  publish(i);
}

async function view(): Promise<z.infer<typeof InventoryDayResponse>> {
  const res = await kit!.hub.app.inject({ method: 'GET', url: '/queries/inventory-day', headers: { authorization: `Bearer ${kit!.storeKeeper.token}`, 'x-session-token': kit!.storeKeeper.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: z.infer<typeof InventoryDayResponse> }).data;
}

// ================================================================================================ tests

const weekly = (id: string, count_weekday: number, stock_unit: U = 'g') => ({ ...stock(id, 'ingredient', stock_unit, false), count_weekday });
const shop = () => kitchen({ sauce: SAUCE_FROM_MEAT, items: [weekly('CUPS', 3, 'piece'), weekly('FOIL', 7, 'piece')] });
const counts = () => (kit!.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'CountRecorded' ORDER BY seq`).pluck().all() as string[]).map((p) => CountRecordedPayload.parse(JSON.parse(p)));
const table = (t: string) => kit!.hub.deps.db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all();

describe('[15 T-4] an item counted once a week', () => {
  it('is taken by RecordCount, listed with its weekday and its last count; an unticked one stays refused', async () => {
    await start(shop());
    const refused = await tryCount({ OIL: 5 });
    expect(refused.error).toEqual({ code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: 'OIL', reason: 'not_a_item' } });
    const first = today();
    await count({ CUPS: 900 });
    const d = await view();
    expect(d.weekly_items.map((w) => [w.stock_item_id, w.count_weekday, w.count?.qty_stock_units ?? null, w.last_count])).toEqual([['CUPS', 3, 900, null], ['FOIL', 7, null, null]]);
    expect(d.other_items.map((o) => o.stock_item_id)).toEqual(['CUPS', 'FOIL', 'OIL']);
    await endDay({ MEAT: 1_000, SALT: 100, SAUCE: 0 });
    await nextDay();
    await count({ CUPS: null });
    const next = await view();
    expect(next.weekly_items[0]).toMatchObject({ count: { qty_stock_units: null }, last_count: { business_date: first.business_date, qty_stock_units: 900 } });
  });

  it('freezes no list: the set goes on the first count of another item, on that item\'s own event', async () => {
    await start(shop());
    await count({ CUPS: 900 });
    expect(table('inventory_day_sets')).toEqual([]);
    await count({ FOIL: 10, SALT: 100, MEAT: 1_000 });
    expect(counts().map((c) => [c.stock_item_id, c.required_set?.a_item_ids ?? null])).toEqual([['CUPS', null], ['FOIL', null], ['SALT', ['MEAT', 'SALT']], ['MEAT', null]]);
    expect(counts()[2]!.required_set!.cooked_item_ids).toEqual(['SAUCE']);
  });

  it('is on no sheet: counted before, between and after the daily ones, the sheet, the closing question and the averages are the same as without it', async () => {
    async function twoDays(withWeekly: boolean) {
      const w = async (q: number) => (withWeekly ? void (await count({ CUPS: q, FOIL: q })) : undefined);
      await start(shop());
      await receive('MEAT', 10_000, '1500000');
      await w(100);
      await count({ MEAT: 6_000 });
      await w(90);
      const day = await closeSheetDay(kit!);
      const asked = (await tryClose(day)).error;
      await count({ SALT: 1_000, SAUCE: 4_000 }, { day });
      if (withWeekly) await count({ CUPS: 80 }, { day });
      ok(await tryClose(day));
      const one = sheetOf(day);
      await nextDay();
      await w(70);
      await receive('MEAT', 5_000, '900000');
      await sell(3);
      const two = await endDay({ MEAT: 9_000, SALT: 1_000, SAUCE: 4_000 });
      const avg = (table('inventory_item_cost') as Array<{ stock_item_id: string; avg_micro: string | null; on_hand_stock_units: number }>).filter((r) => r.stock_item_id !== 'CUPS' && r.stock_item_id !== 'FOIL').map((r) => [r.stock_item_id, r.avg_micro, r.on_hand_stock_units]);
      const strip = (s: Sheet) => JSON.stringify({ items: s.items, required: s.required, cooked_reach: s.cooked_reach, uncalculated: s.uncalculated, coverage: s.coverage_bp });
      await kit!.hub.close();
      swapBranchConfig(null);
      resetFiscalAdapters();
      kit = undefined;
      return { asked, one: strip(one), two: strip(two), avg };
    }
    const without = await twoDays(false);
    expect(without.asked).toEqual({ code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: ['SALT', 'SAUCE'] } });
    expect(await twoDays(true)).toEqual(without);
  });

  it('a rebuild gives the same tables', async () => {
    await start(shop());
    await count({ CUPS: 900 });
    await receive('MEAT', 10_000, '1500000');
    await count({ FOIL: 4, MEAT: 6_000, SALT: 5, SAUCE: 0 });
    const tables = ['inventory_counts', 'inventory_count_history', 'inventory_day_sets', 'inventory_item_cost'];
    const live = tables.map(table);
    const p = inventoryProjection();
    const db = kit!.hub.deps.db;
    p.reset!(db);
    for (const e of db.prepare('SELECT * FROM events ORDER BY seq').all() as Array<PosEvent & { payload: unknown }>)
      if (p.eventTypes.includes(e.event_type)) p.apply(db, { ...e, payload: JSON.parse(e.payload as unknown as string) as PosEvent['payload'] }, 'catchup');
    expect(tables.map(table)).toEqual(live);
  });
});
