// 08 v1.4.6 Part D §3.4 (08e Phase 3; stories S-2, S-3, S-9), §10.2 tests 51 – 59, 61, 62: any item can be tracked. Real
// commands, real sales (order → bill → its cost row) and real days on the sheet kit, with small inventory keys of its
// own: no test here knows a menu, only ids, units and recipes (R1).
import { type BranchConfig, DailySheetClosedPayload, type InventoryDayResponse } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, post, STAFF, type Reply } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { closeBill } from './fixtures/bills';
import { useInventory } from './fixtures/peak-day';
import { appendFixtureEvent, closeSheetDay, dailySheetClosed, openNextSheetDay, sheetItem, startSheetKit, type SheetKit } from './fixtures/sheet';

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
const SAUCE_FROM_SALT = batch('SAUCE', 1_000, 'g', [['SALT', 1_000]], 'B-SAUCE-2');
const SAUCE_FROM_OIL = batch('SAUCE', 1_000, 'g', [['OIL', 1_000]], 'B-SAUCE-3');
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
const waste = async (id: string, qty: number, stage: 'raw' | 'cooked' = 'cooked', day?: Day) =>
  ok(await post(kit!.hub, day === undefined ? kit!.storeKeeper : kit!.manager, 'record-waste', 'RecordWaste', { stage, stock_item_id: id, unit_name: unitOf(id), qty_num: qty, reason: 'spoiled', confirm_large: true, ...(day === undefined ? {} : { business_day_id: day.business_day_id }) }, cid()));
const undo = async (event_id: string, replacement?: unknown) =>
  ok(await post(kit!.hub, kit!.storeKeeper, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id, note: 'typo', ...(replacement === undefined ? {} : { replacement }) }, cid()));
/** the last event of a type (what the screen's own entry list holds) */
const lastId = (event_type: string) => kit!.hub.deps.db.prepare('SELECT event_id FROM events WHERE event_type = ? ORDER BY seq DESC LIMIT 1').pluck().get(event_type) as string;
/** `quantity` of one menu item, ordered, paid and costed. */
async function sell(quantity: number, item_id: string = FX.naan): Promise<void> {
  const { order_id } = appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `L-${(n += 1)}`, item_id, quantity }] });
  await closeBill(kit!, { order_id });
}
const tryClose = (day: Day, more: Record<string, unknown> = {}) => post(kit!.hub, kit!.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: day.business_day_id, ...more }, cid());

type Sheet = z.infer<typeof DailySheetClosedPayload>;
type Row = Sheet['items'][number];
const sheetOf = (day: Day): Sheet =>
  DailySheetClosedPayload.parse(JSON.parse(kit!.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'DailySheetClosed' AND stream_id = ? ORDER BY seq DESC LIMIT 1`).pluck().get(`sheet:${day.business_day_id}`) as string));
const rowOf = (s: Sheet, id: string): Row => {
  const r = s.items.find((i) => i.stock_item_id === id);
  expect(r, `row ${id}`).toBeDefined();
  return r!;
};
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

async function view(): Promise<{ data: z.infer<typeof InventoryDayResponse>; statements: number; bytes: number }> {
  const counter = statementCounter(kit!.hub.deps.readDb);
  const before = counter.count;
  const res = await kit!.hub.app.inject({ method: 'GET', url: '/queries/inventory-day', headers: { authorization: `Bearer ${kit!.storeKeeper.token}`, 'x-session-token': kit!.storeKeeper.sessionToken } });
  const statements = counter.count - before;
  expect(res.statusCode, res.body).toBe(200);
  return { data: (res.json() as { data: z.infer<typeof InventoryDayResponse> }).data, statements, bytes: res.body.length };
}

// ================================================================================================ tests

describe('[08 #51] a prepared item without a full recipe is counted only', () => {
  it('no recipe, an incomplete one, only unticked ingredients: count and waste taken, in the day set, never asked for, no A-item marked; the sheet names the ones it left out', async () => {
    const i = kitchen({
      items: [stock('GREEN', 'prepared', 'g'), stock('HALF', 'prepared', 'g'), stock('OILY', 'prepared', 'g'), stock('LOST', 'prepared', 'g', false)],
      edit: (x) => x.recipes.push(batch('HALF', 1_000, 'g', [['LOST', 1_000]]), batch('OILY', 1_000, 'g', [['OIL', 1_000]]), SAUCE_FROM_MEAT),
    });
    await start(i);
    const d = (await view()).data;
    expect(d.cooked_items.map((c) => [c.stock_item_id, c.count_only]).sort()).toEqual([['GREEN', 'no_recipe'], ['HALF', 'recipe_incomplete'], ['OILY', 'uses_no_counted_ingredient'], ['SAUCE', null]]);
    await waste('GREEN', 100);
    await count({ GREEN: 2_000, OILY: 300 });
    await waste('GREEN', 500); // a waste after its count asks for nothing
    expect((await view()).data.cooked_items.find((c) => c.stock_item_id === 'GREEN')!.moves_after_count).toBe(false);
    const day = await closeSheetDay(kit!);
    const missing = await tryClose(day);
    expect(missing.error).toEqual({ code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: ['MEAT', 'SALT', 'SAUCE'] } });
    await count({ MEAT: 5_000, SALT: 1_000, SAUCE: 1_000 }, { day });
    ok(await tryClose(day));
    const s = sheetOf(day);
    expect(s.required.cooked_item_ids).toEqual(['GREEN', 'HALF', 'OILY', 'SAUCE']);
    expect(s.required).not.toHaveProperty('cooked_reach');
    expect(s.cooked_reach).toEqual([{ stock_item_id: 'SAUCE', usage: ['MEAT'], partial: [] }]);
    expect(rowOf(s, 'MEAT')).toMatchObject({ closing_raw: 5_000, closing_cooked_equiv: 1_000, unreliable_reasons: ['baseline'] });
    expect(rowOf(s, 'SALT').unreliable_reasons).toEqual(['baseline']);
    expect(s.uncalculated).toEqual([
      { kind: 'prepared', id: 'GREEN', name: 'GREEN', unit: 'g', qty: 2_000, reason: 'no_recipe' },
      { kind: 'prepared', id: 'HALF', name: 'HALF', unit: 'g', qty: null, reason: 'recipe_incomplete' },
    ]); // OILY: its recipe is complete, nothing in it is counted
    expect(s).not.toHaveProperty('excluded');
  });

  it('nothing linked: the stored list is empty, not missing; a linked item with a missing yield still marks its own A-item only', async () => {
    await start(kitchen());
    await endDay({ MEAT: 0, SALT: 0 });
    const first = kit!.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'CountRecorded' ORDER BY seq LIMIT 1`).pluck().get() as string;
    expect((JSON.parse(first) as { required_set: { cooked_reach: unknown } }).required_set.cooked_reach).toEqual([]);
    await nextDay(kitchen({ sauce: batch('SAUCE', 1_000, 'g', [['MEAT', 1_000, 'g', 'EP'], ['OIL', 10]]) }));
    const s = await endDay({ MEAT: 0, SALT: 0, SAUCE: 500 });
    expect(rowOf(s, 'MEAT').unreliable_reasons).toContain('cooked_partial');
    expect(rowOf(s, 'SALT').unreliable_reasons).toEqual([]);
  });
});

describe('[08 #52] the recipe changes between the count and the sheet', () => {
  /** Two calm days (10 kg meat of which 4 kg in sauce), then `change` between the count and the close of day 2. */
  async function changed(change: Inv): Promise<Sheet> {
    await start(kitchen({ sauce: SAUCE_FROM_MEAT }));
    await endDay({ MEAT: 6_000, SALT: 1_000, SAUCE: 4_000 });
    await nextDay();
    await count({ MEAT: 6_000, SALT: 1_000, SAUCE: 4_000 });
    publish(change);
    return endDay();
  }
  it.each([
    ['archived', kitchen(), ['MEAT'], []],
    ['swapped to an uncounted ingredient', kitchen({ sauce: SAUCE_FROM_OIL }), ['MEAT'], []],
    ['swapped to a counted ingredient', kitchen({ sauce: SAUCE_FROM_SALT }), [], ['MEAT', 'SALT']],
  ])('%s: never `over`', async (_name, change, excluded, baseline) => {
    const s = await changed(change);
    for (const r of s.items) expect(r.flag, r.stock_item_id).not.toBe('over');
    expect(s.items.filter((r) => r.unreliable_reasons.includes('cooked_excluded')).map((r) => r.stock_item_id)).toEqual(excluded);
    expect(s.items.filter((r) => r.baseline_cause === 'link_changed').map((r) => r.stock_item_id)).toEqual(['MEAT', ...baseline.filter((x) => x !== 'MEAT')]);
  });

  it('the set frozen before the recipe was published, then published, counted and swapped on one day: every item it ever touched is marked', async () => {
    await start(kitchen());
    await endDay({ MEAT: 6_000, SALT: 1_000 });
    await nextDay();
    await count({ MEAT: 6_000 }); // freezes the set: SAUCE count-only
    publish(kitchen({ sauce: SAUCE_FROM_MEAT }));
    await count({ SAUCE: 4_000 });
    publish(kitchen({ sauce: SAUCE_FROM_OIL }));
    const s = await endDay({ SALT: 1_000 });
    expect(rowOf(s, 'MEAT')).toMatchObject({ flag: 'unreliable', baseline_cause: 'link_changed' });
    expect(rowOf(s, 'MEAT').unreliable_reasons).toContain('cooked_excluded');
    expect(rowOf(s, 'SALT')).toMatchObject({ flag: 'ok' });
  });

  it('unticked during the day: in `excluded`, and what it touched is marked', async () => {
    const off = kitchen({ sauce: SAUCE_FROM_MEAT, edit: (x) => (x.items = x.items.map((i) => (i['stock_item_id'] === 'SAUCE' ? { ...i, is_a_item: false } : i))) });
    const s = await changed(off);
    expect(s.excluded).toEqual([{ stock_item_id: 'SAUCE', reason: 'no_longer_tracked' }]);
    expect(rowOf(s, 'MEAT')).toMatchObject({ flag: 'unreliable', baseline_cause: 'link_changed' });
    expect(rowOf(s, 'SALT').flag).toBe('ok');
  });

  it('events from before v1.4.6 (no cooked_reach, no reach): an item no longer linked is exploded as it is now, as before', async () => {
    await start(kitchen({ sauce: SAUCE_FROM_MEAT }));
    const at = today();
    const old = (stock_item_id: string, qty: number, set?: unknown) =>
      appendFixtureEvent(kit!.hub, {
        event_type: 'CountRecorded',
        stream_id: `sheet:${at.business_day_id}`,
        payload: { ...at, stock_item_id, stock_unit: 'g', kind: 'closing', entered: { unit_name: 'g', qty_num: qty, qty_den: 1, conv_num: 1, conv_den: 1 }, qty_stock_units: qty, is_estimated: false, ...(set === undefined ? {} : { required_set: set }) },
      });
    old('MEAT', 6_000, { a_item_ids: ['MEAT', 'SALT'], cooked_item_ids: ['SAUCE'] });
    old('SALT', 1_000);
    old('SAUCE', 4_000);
    publish(kitchen({ sauce: SAUCE_FROM_OIL }));
    const s = await endDay();
    for (const id of ['MEAT', 'SALT']) expect(rowOf(s, id).unreliable_reasons, id).toEqual(['baseline']); // the recipe now touches neither
  });
});

describe('[08 #53] the recipe changes overnight: 10 kg on hand, nothing used', () => {
  const none = kitchen();
  const fromMeat = kitchen({ sauce: SAUCE_FROM_MEAT });
  const fromSalt = kitchen({ sauce: SAUCE_FROM_SALT });
  const noYield = kitchen({ sauce: batch('SAUCE', 1_000, 'g', [['MEAT', 1_000, 'g', 'EP']]) });
  const withYield = kitchen({ sauce: batch('SAUCE', 1_000, 'g', [['MEAT', 1_000, 'g', 'EP']]), edit: (x) => x.yields.push({ stock_item_id: 'MEAT', yield_bp: 10_000 }) });

  it.each([
    ['published', none, fromMeat, ['MEAT']],
    ['archived', fromMeat, none, ['MEAT']],
    ['swapped', fromMeat, fromSalt, ['MEAT', 'SALT']],
    ['yield filled in', noYield, withYield, ['MEAT']],
  ])('%s: baseline with its cause, the day after normal', async (_name, before, after, changed) => {
    await start(before);
    await endDay({ MEAT: 6_000, SALT: 6_000, SAUCE: 4_000 });
    await nextDay(after);
    const s = await endDay({ MEAT: 6_000, SALT: 6_000, SAUCE: 4_000 });
    expect(s.items.filter((r) => r.baseline_cause === 'link_changed').map((r) => r.stock_item_id)).toEqual(changed);
    for (const id of changed) expect(rowOf(s, id)).toMatchObject({ opening: null, variance_flag: null, flag: 'unreliable' });
    await nextDay();
    const next = await endDay({ MEAT: 6_000, SALT: 6_000, SAUCE: 4_000 });
    for (const r of next.items) expect(r, r.stock_item_id).toMatchObject({ variance_qty: 0, flag: 'ok' });
  });

  it('a final count of 0 says nothing else: still baseline', async () => {
    await start(fromMeat);
    await endDay({ MEAT: 6_000, SALT: 0, SAUCE: 4_000 });
    await nextDay(none);
    const s = await endDay({ MEAT: 6_000, SALT: 0, SAUCE: 0 });
    expect(rowOf(s, 'MEAT')).toMatchObject({ opening: null, baseline_cause: 'link_changed' });
  });

  it('no change and 10 kg gone: `over`; a first sheet has no cause', async () => {
    await start(fromMeat);
    const first = await endDay({ MEAT: 12_000, SALT: 0, SAUCE: 4_000 });
    expect(rowOf(first, 'MEAT').unreliable_reasons).toEqual(['baseline']);
    expect(rowOf(first, 'MEAT')).not.toHaveProperty('baseline_cause');
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 2_000, SALT: 0, SAUCE: 4_000 }), 'MEAT')).toMatchObject({ opening: 16_000, variance_qty: 10_000, flag: 'over' });
  });

  it('a previous sheet from before v1.4.6: baseline for what had prepared food in it, or is in a recipe linked now', async () => {
    await start(fromMeat);
    const d1 = await closeSheetDay(kit!);
    const old = (id: string, cooked: number) => sheetItem(id, { closing: 5_000 + cooked, closing_raw: 5_000, closing_cooked_equiv: cooked, flag: 'ok', unreliable_reasons: [] });
    appendFixtureEvent(kit!.hub, {
      event_type: 'DailySheetClosed',
      stream_id: `sheet:${d1.business_day_id}`,
      payload: dailySheetClosed(d1, { required: { a_item_ids: ['MEAT', 'SALT', 'WHEAT'], cooked_item_ids: ['SAUCE'] }, items: [old('MEAT', 0), old('SALT', 1_000), old('WHEAT', 0)] }),
    });
    await nextDay(kitchen({ sauce: SAUCE_FROM_MEAT, items: [stock('WHEAT', 'ingredient', 'g')] }));
    const s = await endDay({ MEAT: 5_000, SALT: 6_000, WHEAT: 5_000, SAUCE: 0 });
    expect(s.items.map((r) => [r.stock_item_id, r.opening, r.baseline_cause])).toEqual([['MEAT', null, 'link_changed'], ['SALT', null, 'link_changed'], ['WHEAT', 5_000, undefined]]);
  });

  it('ticked after the day\'s first count, then counted: in the closing, baseline, never `over`; its missing count would not be asked for', async () => {
    const off = kitchen({ sauce: SAUCE_FROM_MEAT, edit: (x) => (x.items = x.items.map((i) => (i['stock_item_id'] === 'SAUCE' ? { ...i, is_a_item: false } : i))) });
    await start(off);
    await endDay({ MEAT: 6_000, SALT: 0 });
    await nextDay();
    await count({ MEAT: 2_000 });
    publish(fromMeat);
    await count({ SAUCE: 4_000 });
    const s = await endDay({ SALT: 0 });
    expect(s.required.cooked_item_ids).toEqual([]);
    expect(rowOf(s, 'MEAT')).toMatchObject({ closing: 6_000, closing_cooked_equiv: 4_000, flag: 'unreliable', baseline_cause: 'link_changed' });
  });

  it('unticked when the set froze, ticked again and not counted since: baseline', async () => {
    const off = kitchen({ sauce: SAUCE_FROM_MEAT, edit: (x) => (x.items = x.items.map((i) => (i['stock_item_id'] === 'SAUCE' ? { ...i, is_a_item: false } : i))) });
    await start(fromMeat);
    await endDay({ MEAT: 6_000, SALT: 0, SAUCE: 4_000 });
    await nextDay(off);
    await count({ MEAT: 6_000 });
    publish(fromMeat);
    const s = await endDay({ SALT: 0 }); // SAUCE never counted: tonight's closing does not hold it
    expect(rowOf(s, 'MEAT')).toMatchObject({ flag: 'unreliable', baseline_cause: 'link_changed' });
  });

  it('the same, and counted since: in the closing as last night, so normal', async () => {
    await start(fromMeat);
    await endDay({ MEAT: 6_000, SALT: 0, SAUCE: 4_000 });
    await nextDay(kitchen({ sauce: SAUCE_FROM_MEAT, edit: (x) => (x.items = x.items.map((i) => (i['stock_item_id'] === 'SAUCE' ? { ...i, is_a_item: false } : i))) }));
    await count({ MEAT: 6_000 });
    publish(fromMeat);
    const row = rowOf(await endDay({ SALT: 0, SAUCE: 4_000 }), 'MEAT');
    expect(row).toMatchObject({ opening: 10_000, closing: 10_000, variance_qty: 0, flag: 'ok' });
    expect(row).not.toHaveProperty('baseline_cause');
  });
});

describe('[08 #54, #56] used after the count, and a doubtful night', () => {
  it('10 dishes sold after the count, nothing missing: that night `sales_after_count`, next day 0 to 5 kg, the day after normal', async () => {
    await start(kitchen());
    await count({ MEAT: 20_000, SALT: 0 });
    await sell(10);
    const s1 = await endDay();
    expect(rowOf(s1, 'MEAT')).toMatchObject({ used_after_count_qty: 5_000, sold_after_count_qty: 5_000 });
    expect(rowOf(s1, 'MEAT').unreliable_reasons).toEqual(['baseline', 'sales_after_count']);
    await nextDay();
    const s2 = await endDay({ MEAT: 15_000, SALT: 0 });
    expect(rowOf(s2, 'MEAT')).toMatchObject({ opening: 15_000, variance_qty: 0, high: { opening: 20_000, variance_qty: 5_000, variance_flag: 'over' }, opening_used_after_qty: 5_000, opening_doubt: ['used_after_count'], flag: 'unreliable', unreliable_reasons: [] });
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 15_000, SALT: 0 }), 'MEAT')).toMatchObject({ opening: 15_000, variance_qty: 0, flag: 'ok' });
  });

  it('10 kg stolen on top: `over`, at least 10 kg', async () => {
    await start(kitchen());
    await count({ MEAT: 20_000, SALT: 0 });
    await sell(10);
    await endDay();
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 5_000, SALT: 0 }), 'MEAT')).toMatchObject({ variance_qty: 10_000, flag: 'over', high: { variance_qty: 15_000 } });
  });

  it('a dish with a missing yield sold after the count: how much is not known → open; the next day doubts it', async () => {
    await start(kitchen({ dish: [['MEAT', 500, 'g', 'EP']] }));
    await count({ MEAT: 20_000, SALT: 0 });
    await sell(2);
    const s1 = await endDay();
    expect(rowOf(s1, 'MEAT')).toMatchObject({ used_after_count_qty: 0, used_after_open: true });
    expect(rowOf(s1, 'SALT')).not.toHaveProperty('used_after_open');
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 19_000, SALT: 0 }), 'MEAT')).toMatchObject({ opening_open: true, opening_doubt: ['used_after_count'], flag: 'unreliable' });
  });

  it('an estimated count, 10 kg too high: the next day keeps its figures but is unreliable, for one day only', async () => {
    await start(kitchen());
    await count({ MEAT: 30_000, SALT: 0 }, { estimated: true });
    await endDay();
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 20_000, SALT: 0 }), 'MEAT')).toMatchObject({ variance_qty: 10_000, variance_flag: 'over', opening_doubt: ['estimated'], flag: 'unreliable' });
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 20_000, SALT: 0 }), 'MEAT')).toMatchObject({ variance_qty: 0, flag: 'ok' });
  });

  it('a night with moves after the count, confirmed: the next day `incomplete_closing`', async () => {
    await start(kitchen());
    await count({ MEAT: 20_000, SALT: 0 });
    await receive('MEAT', 5_000);
    const d1 = await closeSheetDay(kit!);
    ok(await tryClose(d1, { confirm_moves_after_count: true }));
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 25_000, SALT: 0 }), 'MEAT')).toMatchObject({ variance_qty: -5_000, opening_doubt: ['incomplete_closing'], flag: 'unreliable' });
  });
});

describe('[08 #55] the time of a count', () => {
  it('the leftover thrown away and counted again, then its waste corrected: the first count\'s time, so the sale between is after it', async () => {
    await start(kitchen({ sauce: SAUCE_FROM_MEAT }));
    await count({ MEAT: 10_000, SALT: 0, SAUCE: 4_000 });
    await sell(2);
    await waste('SAUCE', 3_000);
    await count({ SAUCE: 1_000 });
    await undo(lastId('WasteRecorded'), { stage: 'cooked', stock_item_id: 'SAUCE', unit_name: 'g', qty_num: 2_500, reason: 'spoiled' });
    const day = await closeSheetDay(kit!);
    ok(await tryClose(day));
    expect(rowOf(sheetOf(day), 'MEAT')).toMatchObject({ used_after_count_qty: 1_000, user_waste: 2_500, closing: 11_000 });
  });

  it('one prepared item counted in the afternoon, 20 kg stolen: the wider range still says `over`', async () => {
    await start(kitchen({ sauce: SAUCE_FROM_MEAT }));
    await count({ SAUCE: 1_000 });
    await sell(4); // 2 kg, between the prepared and the raw count
    const s1 = await endDay({ MEAT: 30_000, SALT: 0 });
    expect(rowOf(s1, 'MEAT')).toMatchObject({ used_after_count_qty: 2_000 });
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 10_000, SALT: 0, SAUCE: 1_000 }), 'MEAT')).toMatchObject({ variance_qty: 18_000, flag: 'over', high: { variance_qty: 20_000 } });
  });
});

describe('[08 #57] last night counted this morning', () => {
  it('after Start day: `estimated` with late_count, and today doubts it', async () => {
    await start(kitchen({ sauce: SAUCE_FROM_MEAT }));
    await count({ SAUCE: 1_000, SALT: 0 });
    const d1 = await closeSheetDay(kit!);
    await nextDay();
    await receive('MEAT', 5_000);
    await count({ MEAT: 20_000 }, { day: d1 });
    ok(await tryClose(d1));
    expect(rowOf(sheetOf(d1), 'MEAT')).toMatchObject({ late_count: true });
    expect(rowOf(sheetOf(d1), 'MEAT').unreliable_reasons).toContain('estimated');
    expect(rowOf(sheetOf(d1), 'SALT')).not.toHaveProperty('late_count');
    expect(rowOf(await endDay({ MEAT: 20_000, SALT: 0, SAUCE: 1_000 }), 'MEAT')).toMatchObject({ variance_qty: 5_000, variance_flag: 'over', opening_doubt: ['estimated'], flag: 'unreliable' });
  });

  it('the leftover thrown away at the close, after today\'s first sale: the night\'s count keeps its time, nothing is late', async () => {
    await start(kitchen({ sauce: SAUCE_FROM_MEAT }));
    await count({ MEAT: 20_000, SALT: 0, SAUCE: 1_000 });
    const d1 = await closeSheetDay(kit!);
    await nextDay();
    await sell(1);
    await waste('SAUCE', 1_000, 'cooked', d1);
    await count({ SAUCE: 0 }, { day: d1 });
    ok(await tryClose(d1));
    expect(rowOf(sheetOf(d1), 'MEAT')).toMatchObject({ user_waste: 1_000, closing: 20_000, used_after_count_qty: 0, unreliable_reasons: ['baseline'] });
  });

  it('counted before Start day, the sheet closed after it: normal', async () => {
    await start(kitchen());
    await count({ MEAT: 20_000, SALT: 0 });
    const d1 = await closeSheetDay(kit!);
    await count({ MEAT: 19_000 }, { day: d1 });
    await nextDay();
    ok(await tryClose(d1));
    expect(rowOf(sheetOf(d1), 'MEAT').unreliable_reasons).toEqual(['baseline']);
  });
});

describe('[08 #58] what is not in this calculation', () => {
  it('a dish without a recipe, sold before and after the count; the next sheet names the part after it; a prepared item left last night stays named', async () => {
    const i = kitchen({ sauce: SAUCE_FROM_OIL, items: [stock('GREEN', 'prepared', 'g')] });
    await start(i);
    await sell(2, FX.ready);
    await count({ MEAT: 1_000, SALT: 0, GREEN: 700 });
    await sell(3, FX.ready);
    await sell(1); // with a recipe: never listed
    const s1 = await endDay();
    const name = s1.uncalculated!.find((u) => u.kind === 'dish')!.name;
    expect(s1.uncalculated).toEqual([
      { kind: 'dish', id: FX.ready, name, unit: 'piece', qty: 5, after_count_qty: 3, reason: 'no_recipe' },
      { kind: 'prepared', id: 'GREEN', name: 'GREEN', unit: 'g', qty: 700, reason: 'no_recipe' },
    ]);
    await nextDay();
    const s2 = await endDay({ MEAT: 500, SALT: 0, GREEN: 0 });
    expect(s2.uncalculated).toEqual([
      { kind: 'dish_before', id: FX.ready, name, unit: 'piece', qty: 3, reason: 'no_recipe' },
      { kind: 'prepared', id: 'GREEN', name: 'GREEN', unit: 'g', qty: 0, reason: 'no_recipe' },
    ]);
    await nextDay();
    expect(await endDay({ MEAT: 500, SALT: 0, GREEN: 0 })).not.toHaveProperty('uncalculated');
  });

  it('unticked since: named once more for last night; wasted today at a count of 0: named; the close answers it too', async () => {
    const i = kitchen({ sauce: SAUCE_FROM_OIL, items: [stock('GREEN', 'prepared', 'g'), stock('RED', 'prepared', 'g')] });
    await start(i);
    await endDay({ MEAT: 0, SALT: 0, GREEN: 700, RED: 0 });
    await nextDay(kitchen({ sauce: SAUCE_FROM_OIL, items: [stock('GREEN', 'prepared', 'g', false), stock('RED', 'prepared', 'g')] }));
    await waste('RED', 200);
    await count({ MEAT: 0, SALT: 0, RED: 0 });
    const day = await closeSheetDay(kit!);
    const r = ok(await tryClose(day));
    expect((r.result as { uncalculated: unknown }).uncalculated).toEqual([
      { kind: 'prepared', id: 'GREEN', name: 'GREEN', unit: 'g', qty: null, reason: 'no_recipe' },
      { kind: 'prepared', id: 'RED', name: 'RED', unit: 'g', qty: 0, reason: 'no_recipe' },
    ]);
  });
});

describe('[08 #65; C17, owner D-8] a small delivery order', () => {
  it('Rs 1,900 of food + Rs 150 delivery charge: the sheet reads 100 %, no row says `coverage`; the same day without a charge item set up says it', async () => {
    const setUp = (charge: string | null): void => {
      const entry = currentConfigEntry()!;
      const items = entry.config.items.map((i) => (i.item_id === FX.naan ? { ...i, price_minor: 190_000 } : i.item_id === FX.ready ? { ...i, price_minor: 15_000 } : i));
      const charge_item = charge === null ? null : { item_id: charge, name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' };
      swapBranchConfig({ ...entry, config: { ...entry.config, items, delivery: { enabled: true, default_charge_minor: 15_000, float_max_minor: 200_000, areas: [], charge_rules: [], charge_item } } as BranchConfig });
    };
    await start(kitchen());
    await endDay({ MEAT: 1_000, SALT: 0 });
    await nextDay();
    setUp(FX.ready);
    await sell(1);
    await sell(1, FX.ready);
    const good = await endDay({ MEAT: 500, SALT: 0 });
    expect(good.coverage_bp).toBe(10_000);
    expect(good.items.flatMap((r) => r.unreliable_reasons)).not.toContain('coverage');
    expect(rowOf(good, 'MEAT').flag).toBe('ok');
    // only the kitchen's own SAUCE without a recipe: the charge is no dish (E3-11)
    expect(good.uncalculated).toMatchObject([{ kind: 'prepared', id: 'SAUCE' }]);

    await nextDay();
    setUp(null);
    await sell(1);
    await sell(1, FX.ready);
    const bad = await endDay({ MEAT: 0, SALT: 0 });
    expect(bad.coverage_bp).toBe(9_268);
    expect(rowOf(bad, 'MEAT').unreliable_reasons).toContain('coverage');
  });
});

describe('[08 #59] an ingredient that is not counted daily', () => {
  it('received and wasted: stored, at its menu cost, the sheet unchanged; a prepared item on a raw line refused; ticked the next day: baseline', async () => {
    await start(kitchen());
    const r = await receive('OIL', 5_000, '900000'); // Rs 1.80 a g; the menu says Rs 1
    expect((r.result as { lines: Array<{ todays_cost: unknown }> }).lines[0]!.todays_cost).toMatchObject({ source: 'menu', unit_cost_micro: '100000000' });
    await waste('OIL', 200, 'raw');
    const refused = await post(kit!.hub, kit!.storeKeeper, 'receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: 'SAUCE', unit_name: 'g', qty_num: 1 }] }, cid());
    expect([refused.status, refused.error]).toEqual([422, { code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: 'SAUCE', reason: 'not_a_item' } }]);
    expect((await tryCount({ OIL: 1 })).error).toEqual({ code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: 'OIL', reason: 'not_a_item' } });
    const s1 = await endDay({ MEAT: 0, SALT: 0 });
    expect(s1.items.map((i) => i.stock_item_id)).toEqual(['MEAT', 'SALT']);
    await nextDay(kitchen({ edit: (x) => (x.items = x.items.map((i) => ({ ...i, is_a_item: true }))) }));
    const s2 = await endDay({ MEAT: 0, SALT: 0, OIL: 4_800 });
    expect(rowOf(s2, 'OIL')).toMatchObject({ opening: null, variance_flag: null, flag: 'unreliable' });
    expect(rowOf(s2, 'OIL')).not.toHaveProperty('baseline_cause');
  });
});

describe('[08 #59] a packet that is not counted daily', () => {
  it('transferred in and wasted: stored, the sheet unchanged', async () => {
    await start(kitchen({ items: [stock('BOX', 'packet', 'g', false)] }));
    ok(await post(kit!.hub, kit!.storeKeeper, 'receive-transfer', 'ReceiveTransfer', { from_label: 'CK', lines: [{ stock_item_id: 'BOX', unit_name: 'g', qty_num: 900 }] }, cid()));
    await waste('BOX', 100, 'raw');
    expect((await view()).data.other_items.find((o) => o.stock_item_id === 'BOX')).toMatchObject({ transfer_in: 900, user_waste_raw: 100 });
    const s = await endDay({ MEAT: 0, SALT: 0 });
    expect(s.items.map((i) => [i.stock_item_id, i.transfer_in, i.user_waste])).toEqual([['MEAT', 0, 0], ['SALT', 0, 0]]);
    expect(s.uncalculated!.map((u) => u.id)).toEqual(['SAUCE']); // it has no recipe here and was not counted
  });
});

describe('[08 #60] the average restarts, through the commands', () => {
  const cost = (id: string) => kit!.hub.deps.db.prepare('SELECT avg_micro, on_hand_stock_units AS on_hand FROM inventory_item_cost WHERE stock_item_id = ?').get(id) as { avg_micro: string | null; on_hand: number };

  it('unticked while its price doubled, ticked again: the new price; a correction of last week\'s receipt answers the same number as is stored', async () => {
    const off = kitchen({ edit: (x) => (x.items = x.items.map((i) => (i['stock_item_id'] === 'SALT' ? { ...i, is_a_item: false } : i))) });
    await start(kitchen());
    await receive('SALT', 1_000, '50000');
    await endDay({ MEAT: 0, SALT: 1_000 });
    expect(cost('SALT')).toEqual({ avg_micro: '50000000', on_hand: 1_000 });
    await nextDay(off);
    await receive('SALT', 1_000, '90000');
    await count({ MEAT: 0 });
    expect(cost('SALT')).toEqual({ avg_micro: null, on_hand: 0 }); // not in today's set
    await receive('SALT', 1_000, '100000');
    const typo = lastId('GoodsReceived');
    await closeSheetDay(kit!); // its sheet stays open: the receipt can still be corrected
    await nextDay(kitchen());
    await count({ MEAT: 0, SALT: 1_000 });
    expect(cost('SALT')).toEqual({ avg_micro: '100000000', on_hand: 1_000 });
    const r = await undo(typo, { lines: [{ stock_item_id: 'SALT', unit_name: 'g', qty_num: 1_000, price_total_minor: '110000', from_line_no: 1 }] });
    expect(cost('SALT').avg_micro).toBe('110000000');
    expect((r.result as { items: unknown }).items).toMatchObject([{ stock_item_id: 'SALT', todays_cost: { source: 'mwa', unit_cost_micro: '110000000' } }]);
  });
});

describe('[08 #61] the day view', () => {
  const oil = (d: z.infer<typeof InventoryDayResponse>) => d.other_items.find((o) => o.stock_item_id === 'OIL')!;
  it('the uncounted items by name with today\'s figures and the last delivery: priced ones only, corrected, reversed, in the item\'s unit; next_day_open', async () => {
    await start(kitchen({ items: [stock('BOX', 'packet', 'g', false)] }));
    await receive('OIL', 1_000, '150000');
    const first = lastId('GoodsReceived');
    const v = await view();
    expect(v.statements).toBe(8); // ⚠️ 15 v0.3 O-2: + the weekly items' last counts
    expect(v.data.other_items.map((o) => [o.stock_item_id, o.kind])).toEqual([['BOX', 'packet'], ['OIL', 'ingredient']]);
    expect(v.data.a_items.map((a) => a.kind)).toEqual(['ingredient', 'ingredient']);
    expect(v.data.next_day_open).toBe(false);
    expect(oil(v.data)).toMatchObject({ received: 1_000, user_waste_raw: 0, last_delivery: { display_per: { unit: 'kg', minor: '150000' }, business_date: kit!.business_date } });
    await receive('OIL', 1_000); // no price: the last delivery stays
    expect(oil((await view()).data)).toMatchObject({ received: 2_000, last_delivery: { display_per: { minor: '150000' } } });
    await receive('OIL', 1_000, '990000');
    await undo(lastId('GoodsReceived'), { lines: [{ stock_item_id: 'OIL', unit_name: 'g', qty_num: 1_000, price_total_minor: '190000', from_line_no: 1 }] });
    expect(oil((await view()).data).last_delivery).toMatchObject({ display_per: { minor: '190000' } });
    await undo(lastId('GoodsReceived'));
    expect(oil((await view()).data).last_delivery).toMatchObject({ display_per: { minor: '150000' } });
    await undo(first);
    expect(oil((await view()).data).last_delivery).toBeNull();
    await receive('OIL', 1_000, '150000');
    publish(kitchen({ edit: (x) => (x.items = x.items.map((i) => (i['stock_item_id'] === 'OIL' ? { ...i, stock_unit: 'ml' } : i))) }));
    expect(oil((await view()).data).last_delivery).toBeNull();
  });

  it('200 uncounted items: still 8 statements; the size of the answer is in the plan', async () => {
    await start(kitchen({ items: Array.from({ length: 200 }, (_, i) => stock(`X${String(i).padStart(3, '0')}`, 'ingredient', 'g', false)) }));
    const v = await view();
    expect(v.statements).toBe(8); // ⚠️ 15 v0.3 O-2: + the weekly items' last counts
    expect(v.data.other_items).toHaveLength(201);
    expect(v.bytes).toBeLessThan(150_000);
  });
});

describe('[08 #62] any menu: count → sale → waste → close', () => {
  interface Menu {
    unit: U;
    /** the prepared item: `yield` units from `raw` units of RAW (and other counted items) */
    yield: number;
    raw: number;
    more: Array<{ id: string; kind: 'ingredient' | 'packet'; unit: U; qty: number }>;
    rawUnit: U;
    /** prepared units in one dish */
    per: number;
    prepared: number;
  }
  it.each<[string, Menu]>([
    ['grams: marinated from meat, a second ingredient and a packet', { unit: 'g', yield: 1_200, rawUnit: 'g', raw: 1_000, more: [{ id: 'SECOND', kind: 'ingredient', unit: 'g', qty: 180 }, { id: 'PACK', kind: 'packet', unit: 'g', qty: 24 }], per: 300, prepared: 12_000 }],
    ['pieces: 50 from a batch, one in a dish', { unit: 'piece', yield: 50, rawUnit: 'g', raw: 6_000, more: [], per: 1, prepared: 100 }],
    ['millilitres: 5 000 ml a batch, 30 ml in a drink', { unit: 'ml', yield: 5_000, rawUnit: 'g', raw: 2_500, more: [{ id: 'FLAVOUR', kind: 'ingredient', unit: 'ml', qty: 100 }], per: 30, prepared: 6_000 }],
  ])('%s', async (_name, m) => {
    const parts = [{ id: 'RAW', kind: 'ingredient' as const, unit: m.rawUnit, qty: m.raw }, ...m.more];
    await start({
      items: [...parts.map((p) => stock(p.id, p.kind, p.unit)), stock('MADE', 'prepared', m.unit)],
      units: [],
      prices: parts.map((p) => price(p.id, p.unit)),
      yields: [],
      recipes: [batch('MADE', m.yield, m.unit, parts.map((p): Line => [p.id, p.qty, p.unit])), dish(FX.naan, [['MADE', m.per, m.unit]])],
    });
    const raws = (qty: number) => Object.fromEntries(parts.map((p) => [p.id, qty]));
    /** raw units of a part in `dishes` dishes */
    const used = (p: (typeof parts)[number], dishes: number) => Math.round((p.qty * m.per * dishes) / m.yield);
    await endDay({ ...raws(9_000), MADE: m.prepared });
    await nextDay();
    // 4 dishes, the count, 1 dish more, 10 dishes' worth thrown away and the rest counted again
    await sell(4);
    await count({ ...raws(9_000), MADE: m.prepared - 4 * m.per });
    await sell(1);
    await waste('MADE', 10 * m.per);
    const s2 = await endDay({ MADE: m.prepared - 14 * m.per });
    for (const p of parts) {
      const r = rowOf(s2, p.id);
      expect(r, p.id).toMatchObject({ user_waste: used(p, 10), sold: used(p, 5), used_after_count_qty: used(p, 1), unreliable_reasons: ['sales_after_count'] });
      expect(Math.abs(r.variance_qty! + used(p, 1)), `${p.id}: only the dish after the count is not in it`).toBeLessThanOrEqual(1);
    }
    await nextDay();
    const s3 = await endDay({ ...raws(9_000), MADE: m.prepared - 15 * m.per });
    for (const p of parts) {
      const r = rowOf(s3, p.id);
      expect(Math.abs(r.variance_qty!), `${p.id}: nothing missing`).toBeLessThanOrEqual(1);
      expect(r.high!.variance_qty - r.variance_qty!, p.id).toBe(used(p, 1));
    }
  });
});
