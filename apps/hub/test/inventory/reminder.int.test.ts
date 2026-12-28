// 08 v1.4.7 Part D §3.5 (08e Phase 4, story S-4), E4-1 – E4-5, §10.2 tests #66 – #69: what is not counted yet, on the X
// report (the open day) and on `GET /queries/business-day` (the latest closed day without a sheet). Real commands and
// days on the sheet kit, a small inventory key of its own: ids and units only (R1).
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { costInputsFor } from '../../src/inventory/inputs';
import { trackedSets } from '../../src/inventory/items';
import { notCounted } from '../../src/inventory/not-counted';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { useInventory } from './fixtures/peak-day';
import { KIT_STOCK } from './fixtures/bills';
import { closeSheetDay, currentBusinessDayId, openNextSheetDay, sheetMenu, startSheetKit, withoutInventoryScreen, type SheetKit } from './fixtures/sheet';
import { openDay } from '../voids/fixtures';

let kit: SheetKit | undefined;
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const stock = (id: string, kind: 'ingredient' | 'prepared', stock_unit = 'g', is_a_item = true) => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item });
const MIX = {
  recipe_version_id: 'B-MIX', status: 'published', owner_type: 'stock_item', owner_id: 'MIX', basis: 'per_batch', base_qty: null, measure_unit: null, recipe_archived: false,
  batch_yield_qty: '1000', batch_stock_unit: 'g', misc_allowance_bp: 0, published_at: 1, lines: [{ stock_item_id: 'MEAT', stock_qty_num: '1000', stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' }],
};
/** MEAT, SALT and EGGS counted daily; MIX made of MEAT (linked); AIOLI has no recipe (count-only) */
const inventory = (items = [stock('MEAT', 'ingredient'), stock('SALT', 'ingredient'), stock('EGGS', 'ingredient', 'piece'), stock('MIX', 'prepared'), stock('AIOLI', 'prepared')]) => ({
  items, units: [], prices: [], yields: [], recipes: [MIX],
});

const setting = (value: string | undefined): void => {
  const entry = currentConfigEntry()!;
  const engine_settings: Record<string, unknown> = { ...entry.config.engine_settings, inventory_count_at_close: value };
  if (value === undefined) delete engine_settings['inventory_count_at_close'];
  swapBranchConfig({ ...entry, config: { ...entry.config, engine_settings } as typeof entry.config });
};
async function start(i: unknown = inventory()): Promise<SheetKit> {
  kit = await startSheetKit();
  useInventory(i);
  return kit;
}

async function read(who: Who, resource: 'x-report' | 'business-day'): Promise<{ status: number; data: Record<string, unknown>; statements: number }> {
  const counter = statementCounter(kit!.hub.deps.readDb);
  const before = counter.count;
  const res = await kit!.hub.app.inject({ method: 'GET', url: `/queries/${resource}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  return { status: res.statusCode, data: (res.json() as { data: Record<string, unknown> }).data, statements: counter.count - before };
}
const x = async () => (await read(kit!.manager, 'x-report')).data['inventory_count'];
const sheet = async () => (await read(kit!.storeKeeper, 'business-day')).data['inventory_sheet'];
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
let n = 0;
const cid = () => `rem-${(n += 1)}`;
const count = async (qty: Record<string, number | null>, day = kit!.business_day_id): Promise<void> => {
  ok(await post(kit!.hub, kit!.storeKeeper, 'record-count', 'RecordCount', { business_day_id: day, entries: Object.entries(qty).map(([stock_item_id, q]) => ({ stock_item_id, qty: q === null ? null : { unit_name: stock_item_id === 'EGGS' ? 'piece' : 'g', qty_num: q }, is_estimated: false })) }, cid()));
};
const closeSheet = (day: string): Promise<Reply> => post(kit!.hub, kit!.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: day }, cid());
const eventCount = (): number => kit!.hub.deps.db.prepare('SELECT COUNT(*) FROM events').pluck().get() as number;

describe('[08 #66] E4-2 what is not counted', () => {
  const sets = () => trackedSets(costInputsFor({ inventory: inventory() } as never));
  const at = (stock_item_id: string, qty_stock_units: number | null, stock_unit = 'g') => ({ stock_item_id, qty_stock_units, stock_unit });
  it('no set yet: the set now; what a close needs first, then by name; count-only items are in it and not needed', () => {
    expect(notCounted(null, [], sets())).toEqual({ missing: ['EGGS', 'MEAT', 'MIX', 'SALT', 'AIOLI'], needed: 4, total: 5 });
  });
  it('0 is a count; null and a count in another unit are not', () => {
    expect(notCounted(null, [at('SALT', 0), at('MEAT', null), at('EGGS', 5, 'g'), at('MIX', 1)], sets())).toEqual({ missing: ['EGGS', 'MEAT', 'AIOLI'], needed: 2, total: 5 });
  });
  it('a frozen set wins over the set now; an item no longer tracked leaves it, and the total', () => {
    expect(notCounted({ a_item_ids: ['GONE', 'MEAT'], cooked_item_ids: ['AIOLI'] }, [at('MEAT', 1)], sets())).toEqual({ missing: ['AIOLI'], needed: 0, total: 2 });
    expect(notCounted({ a_item_ids: [], cooked_item_ids: [] }, [], sets())).toEqual({ missing: [], needed: 0, total: 0 });
  });
});

describe('[08 #67] E4-3 the X report', () => {
  it('names three, goes down with the counts, agrees with the close; one statement; nothing written', async () => {
    await start();
    const events = eventCount();
    const first = await read(kit!.manager, 'x-report');
    expect(first.data['inventory_count']).toEqual({ not_counted: 5, needed: 4, names: ['EGGS', 'MEAT', 'MIX'], total: 5 });
    expect(eventCount()).toBe(events);
    setting('off');
    const off = await read(kit!.manager, 'x-report');
    expect(off.data).not.toHaveProperty('inventory_count');
    expect(first.statements - off.statements).toBe(1);
    setting(undefined);
    await count({ EGGS: 12, MEAT: 0, MIX: null });
    expect(await x()).toEqual({ not_counted: 3, needed: 2, names: ['MIX', 'SALT', 'AIOLI'], total: 5 });
    await count({ MIX: 5, SALT: 5 });
    expect(await x()).toEqual({ not_counted: 1, needed: 0, names: ['AIOLI'], total: 5 });
    await count({ AIOLI: 5 });
    expect(await x()).toEqual({ not_counted: 0, needed: 0, names: [], total: 5 });
  });

  it('a person without any inventory right reads the row (their device has no Inventory screen)', async () => {
    await start();
    withoutInventoryScreen(kit!.hub, kit!.manager.deviceId);
    expect(await post(kit!.hub, kit!.manager, 'record-count', 'RecordCount', { business_day_id: kit!.business_day_id, entries: [{ stock_item_id: 'MEAT', qty: { unit_name: 'g', qty_num: 1, qty_den: 1 }, is_estimated: false }] }, cid())).toMatchObject({ status: 403 });
    expect(await x()).toMatchObject({ not_counted: 5 });
  });

  it('the setting: absent or unknown reads as warn', async () => {
    await start();
    for (const v of [undefined, 'warn', 'block']) {
      setting(v);
      expect(await x(), String(v)).toMatchObject({ not_counted: 5 });
    }
  });

  it('nothing to count → no field; entries of which none can be read → unreadable, the X still answers', async () => {
    await start(inventory([stock('MEAT', 'ingredient', 'g', false)]));
    expect(await x()).toBeUndefined();
    useInventory(inventory([]));
    expect(await x()).toBeUndefined();
    useInventory(undefined);
    expect(await x()).toBeUndefined();
    useInventory(inventory([stock('MEAT', 'ingredient', 'bucket')]));
    const r = await read(kit!.manager, 'x-report');
    expect(r.status).toBe(200);
    expect(r.data['inventory_count']).toEqual({ unreadable: true });
    expect(kit!.hub.logs()).toContain('count_reminder.failed');
  });

  it('a failing read never fails the X nor the business day', async () => {
    await start();
    kit!.hub.deps.db.exec('ALTER TABLE inventory_day_sets RENAME TO away');
    const r = await read(kit!.manager, 'x-report');
    const d = await read(kit!.storeKeeper, 'business-day');
    kit!.hub.deps.db.exec('ALTER TABLE away RENAME TO inventory_day_sets');
    expect(r.status).toBe(200);
    expect(r.data['inventory_count']).toEqual({ unreadable: true });
    expect(d.status).toBe(200);
    expect(d.data).not.toHaveProperty('inventory_sheet');
  });
});

describe('[08 #68, #69] E4-4, E4-5 the latest closed day without a sheet', () => {
  it('never counted: the day closes, the business day names it between days and the next day; with its sheet it is gone', async () => {
    await start();
    expect(await sheet()).toBeUndefined(); // no day was ever closed
    const d1 = await closeSheetDay(kit!); // E4-5: closes with nothing counted
    const named = { business_day_id: d1.business_day_id, business_date: d1.business_date };
    expect(await sheet()).toEqual({ ...named, not_counted: 5, needed: 4 });
    await count({ EGGS: 1, MEAT: 1, MIX: 1 }, d1.business_day_id);
    expect(await sheet()).toEqual({ ...named, not_counted: 2, needed: 1 });

    await openNextSheetDay(kit!); // Start day is not stopped
    useInventory(inventory());
    expect(await sheet()).toEqual({ ...named, not_counted: 2, needed: 1 });
    expect(await x()).toMatchObject({ not_counted: 5 }); // today's own
    expect((await closeSheet(d1.business_day_id)).error).toEqual({ code: 'INVENTORY_COUNT_MISSING', details: { stock_item_ids: ['SALT'] } });
    await count({ SALT: 1 }, d1.business_day_id);
    expect(await sheet()).toEqual({ ...named, not_counted: 1, needed: 0 });
    ok(await closeSheet(d1.business_day_id));
    expect(await sheet()).toBeUndefined();
  });

  it('only the latest closed day; a later day with a sheet ends the reminder of an earlier one; one statement, off → none', async () => {
    await start();
    await closeSheetDay(kit!);
    await openNextSheetDay(kit!);
    useInventory(inventory());
    const d2 = await closeSheetDay(kit!);
    const r = await read(kit!.storeKeeper, 'business-day');
    expect(r.data['inventory_sheet']).toMatchObject({ business_day_id: d2.business_day_id });
    setting('off');
    const off = await read(kit!.storeKeeper, 'business-day');
    expect(off.data).not.toHaveProperty('inventory_sheet');
    expect(r.statements - off.statements).toBe(1);
    setting('warn');
    await count({ EGGS: 1, MEAT: 1, MIX: 1, SALT: 1 }, d2.business_day_id);
    ok(await closeSheet(d2.business_day_id));
    expect(await sheet()).toBeUndefined();
  });

  it('two days with one date: the later one, by its report number, between days and also when a third date is open', async () => {
    await start();
    const d1 = await closeSheetDay(kit!);
    expect(await sheet()).not.toHaveProperty('z_no');
    // opened again on the same date
    openDay(kit!.hub, { menu: sheetMenu(), stock: KIT_STOCK });
    useInventory(inventory());
    expect(await sheet()).toMatchObject({ business_day_id: d1.business_day_id, z_no: 1 });
    kit!.business_day_id = currentBusinessDayId(kit!.hub);
    const d2 = await closeSheetDay(kit!);
    expect(d2.business_date).toBe(d1.business_date);
    const second = { business_day_id: d2.business_day_id, business_date: d1.business_date, z_no: 2 };
    expect(await sheet()).toMatchObject(second);
    await openNextSheetDay(kit!);
    useInventory(inventory());
    expect(kit!.business_date).not.toBe(d1.business_date);
    expect(await sheet()).toMatchObject(second);
  });

  it('no readable item: the day is named, its count is not', async () => {
    await start();
    const d1 = await closeSheetDay(kit!);
    useInventory(inventory([stock('MEAT', 'ingredient', 'bucket')]));
    expect(await sheet()).toEqual({ ...d1, not_counted: null });
  });
});
