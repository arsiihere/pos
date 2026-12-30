// 15 v0.3 §3.2, O-12, §6 (tests T-2, T-3): `order-needs`. Every name and number is invented. The hub's clock and the days are
// driven by hand (Karachi time): Monday 22 and Tuesday 23 December 2025 are "last week".
import type { OwnerStock } from '@pos/domain';
import type { BranchConfig, OrderNeedsResponse, PosEvent } from '@pos/events';
import { payloadSchema } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, post, signInOn, STAFF, type Reply, type Who } from '../billing/fixtures';
import { closeBill, KIT_STOCK, KX, kitMenu } from '../inventory/fixtures/bills';
import { startSheetKit, STORE, type SheetKit } from '../inventory/fixtures/sheet';
import { statementCounter } from '../helpers/statement-counter';
import { keptDays } from '../../src/purchase/queries/order-needs';
import { theoreticalUsage } from '../../src/inventory/usage';
import { stockReader } from '../../src/owner-view/stock';
import { append, openDay } from '../voids/fixtures';

let kit: SheetKit | undefined;
let n = 0;
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

// ------------------------------------------------------------------------------------------------ the kitchen

type U = 'g' | 'ml' | 'piece';
type Line = [id: string, qty: number, unit?: U];
const stock_ = (id: string, kind: 'ingredient' | 'packet' | 'prepared', stock_unit: U = 'g', more: Record<string, unknown> = {}) => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item: true, ...more });
const stockOf = (id: string) => stock_(id, 'ingredient');
const price = (id: string, stock_unit: U = 'g') => ({ price_id: `P-${id}`, stock_item_id: id, branch_id: null, kind: 'manual', unit_name: stock_unit, stock_unit, price_minor: '100000', stock_qty_num: '1000', stock_qty_den: '1', created_at: 1, valid_until_at: null });
const recipe = (owner_type: string, owner_id: string, l: Line[], more: Record<string, unknown> = {}) => ({
  recipe_version_id: `R-${owner_id}`, status: 'published', owner_type, owner_id, basis: 'per_unit', base_qty: null, measure_unit: null, recipe_archived: false, batch_yield_qty: null, batch_stock_unit: null, misc_allowance_bp: 0, published_at: 1,
  lines: l.map(([stock_item_id, qty, stock_unit = 'g']) => ({ stock_item_id, stock_qty_num: String(qty), stock_qty_den: '1', stock_unit, qty_basis: 'AP' })),
  ...more,
});
/** 1 000 g SAUCE from 2 000 g MEAT; the naan: 100 g MEAT + 100 g SAUCE, so 300 g of raw MEAT a plate. */
const kitchen = () => ({
  items: [stock_('MEAT', 'ingredient'), stock_('SAUCE', 'prepared'), stock_('CUPS', 'ingredient', 'piece', { is_a_item: false, count_weekday: 1 })],
  units: [],
  prices: [price('MEAT'), price('CUPS', 'piece')],
  yields: [],
  recipes: [recipe('stock_item', 'SAUCE', [['MEAT', 2_000]], { basis: 'per_batch', batch_yield_qty: '1000', batch_stock_unit: 'g' }), recipe('menu_item', FX.naan, [['MEAT', 100], ['SAUCE', 100]])],
});
type Kitchen = Omit<ReturnType<typeof kitchen>, 'items' | 'recipes'> & { items: Array<Record<string, unknown>>; recipes: Array<Record<string, unknown>> };
let inventory: Kitchen;
let ordering: BranchConfig['ordering'];
function publish(): void {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, inventory, ...(ordering === undefined ? {} : { ordering }) } as BranchConfig });
}

// ------------------------------------------------------------------------------------------------ days and entries

const at = (local: string) => kit!.hub.clock.set(new Date(local).getTime());
const closeDay = () => void append(kit!.hub, [{ stream_type: 'hub', stream_id: kit!.hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: STAFF.manager });
let day = '';
function open(local: string): void {
  at(local);
  openDay(kit!.hub, { menu: kitMenu(), stock: KIT_STOCK });
  publish();
  day = kit!.hub.deps.db.prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
}
async function start(o: { inventory?: Kitchen; ordering?: BranchConfig['ordering'] } = {}): Promise<void> {
  kit = await startSheetKit();
  inventory = o.inventory ?? kitchen();
  ordering = o.ordering;
  closeDay();
}
/** fresh sessions on the devices the kit paired: the days are weeks apart */
const as = (who: Who): Who => {
  kit!.hub.deps.db.prepare('DELETE FROM staff_sessions WHERE device_id = ?').run(who.deviceId);
  return signInOn(kit!.hub, who.staffId, who);
};
const store = (): Who => as(kit!.storeKeeper);
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
/** the last delivery's own event */
const lastReceipt = () => kit!.hub.deps.db.prepare(`SELECT event_id FROM events WHERE event_type = 'GoodsReceived' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
const cid = () => `on-${(n += 1)}`;
const unitOf = (id: string) => inventory.items.find((i) => i['stock_item_id'] === id)!['stock_unit'] as string;
/** `quantity` of one dish, put in now; not paid */
function sell(quantity: number, item_id: string = FX.naan, more: Record<string, unknown> = {}): string {
  return appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `L-${(n += 1)}`, item_id, quantity, ...more }] }).order_id;
}
/** a closed day with its sales, each at its time */
function past(date: string, sales: Array<[time: string, quantity: number, item?: string]>, opened = '12:00'): void {
  open(`${date}T${opened}:00`);
  for (const [time, q, item] of sales) {
    at(time.includes('T') ? time : `${date}T${time}:00`);
    sell(q, item);
  }
  closeDay();
}
const count = async (counts: Record<string, number>, business_day_id = day) =>
  ok(await post(kit!.hub, store(), 'record-count', 'RecordCount', { business_day_id, entries: Object.entries(counts).map(([stock_item_id, q]) => ({ stock_item_id, qty: { unit_name: unitOf(stock_item_id), qty_num: q }, is_estimated: false, confirm_large: true })) }, cid()));
const receive = async (id: string, qty: number, more: Record<string, unknown> = {}) =>
  ok(await post(kit!.hub, store(), 'receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: id, unit_name: unitOf(id), qty_num: qty, confirm_large: true, price_total_minor: String(qty * 100), confirm_large_price: true }], ...more }, cid()));
const waste = async (id: string, qty: number, state: 'raw' | 'cooked') =>
  ok(await post(kit!.hub, store(), 'record-waste', 'RecordWaste', { stock_item_id: id, stage: state, unit_name: unitOf(id), qty_num: qty, reason: 'spoiled', confirm_large: true }, cid()));
function purchase(event_type: string, payload: { order_id: string } & Record<string, unknown>): PosEvent {
  return kit!.hub.deps.writer.run((tx) => tx.append([{ stream_type: 'purchase', stream_id: payload.order_id, event_type, schema_version: 1, payload: payloadSchema(event_type, 1).parse(payload) as PosEvent['payload'], occurred_at: kit!.hub.clock.branchNow(), actor_id: STORE.staff, device_id: 'D1' }])).appended[0]!;
}
const order = (order_id: string, order_no: number, due_date: string, qty: number, more: Record<string, unknown> = {}) =>
  purchase('PurchaseOrderSent', { order_id, order_no, version: 1, supplier_id: 'KARIM', due_date, lines: [{ order_line_id: `${order_id}-1`, stock_item_id: 'MEAT', name: 'MEAT', stock_unit: 'g', proposed_qty: null, qty }], by: 'copy', waits: false, ...more });

async function get(until?: string, who: Who = store()) {
  const res = await kit!.hub.app.inject({ method: 'GET', url: `/queries/order-needs${until === undefined ? '' : `?until=${until}`}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  return { status: res.statusCode, body: res.json() as { data: OrderNeedsResponse; error?: { code: string } } };
}
async function needs(until?: string, who: Who = store()): Promise<OrderNeedsResponse> {
  const r = await get(until, who);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  // §6: what is kept of the days that are over never says anything else than working all of it out again
  keptDays.delete(kit!.hub.deps.db);
  expect((await get(until, who)).body.data).toEqual(r.body.data);
  // [15 T-24, O-44] the owner's stock says the same "there now", read day by day on the owner's own connection
  const owner = await stock();
  for (const i of r.body.data.items) {
    const s = owner.items.find((x) => x.stock_item_id === i.stock_item_id)!;
    if (i.there !== null) expect(s).toMatchObject(i.there.qty < 0 ? { there: null, why: 'below' } : { there: i.there.qty });
    else if (i.why_not !== 'used_not_known') expect(s).toMatchObject({ there: null, why: i.why_not });
  }
  return r.body.data;
}
const warned: unknown[] = [];
const owners = () => stockReader({ warn: (x: unknown) => void warned.push(x) } as never);
/** a new reader each time: nothing kept, unless one is given */
async function stock(read = owners()): Promise<OwnerStock> {
  const { deps, clock } = kit!.hub;
  const s = await read(deps.ownerReadDb, branchConfig()!, deps.state.get().business_day, clock.branchNow());
  expect(warned).toEqual([]);
  return s!;
}
const held = (s: OwnerStock, id = 'MEAT') => s.items.find((i) => i.stock_item_id === id)!;
/** without forgetting: the next read answers from what this one kept */
const warm = async (until?: string) => void expect((await get(until)).status).toBe(200);
const item = (d: OrderNeedsResponse, id: string) => d.items.find((i) => i.stock_item_id === id)!;
const plates = (d: OrderNeedsResponse) => Object.fromEntries(d.dishes.map((x) => [x.item_id, x.plates]));

// ================================================================================================ the plates

describe('[15 T-3, O-4] what will be prepared', () => {
  /** Monday 22: 100, of them 3 after midnight; Tuesday 23: 60 */
  async function lastWeek(o?: Parameters<typeof start>[0]): Promise<void> {
    await start(o);
    past('2025-12-22', [['13:00', 57], ['20:00', 40], ['2025-12-23T00:40:00', 3]]);
    past('2025-12-23', [['14:00', 60]]);
  }

  it('16:00 with the day open: the rest of today, and tomorrow whole; one number a dish, its usage exact', async () => {
    await lastWeek();
    open('2025-12-29T12:00:00');
    at('2025-12-29T16:00:00');
    const d = await needs();
    expect(d).toMatchObject({ today: '2025-12-29', until: '2025-12-30', stale_day: null, left_out: [] });
    expect(d.choices).toEqual(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05']);
    expect(d.days).toEqual([{ date: '2025-12-29', rest: true, copied_from: '2025-12-22' }, { date: '2025-12-30', rest: false, copied_from: '2025-12-23' }]);
    // 40 + 3 of Monday evening, 60 of Tuesday
    expect(d.dishes).toEqual([{ item_id: FX.naan, name: expect.any(String), sale_unit: 'piece', plates: 103, usage_plates: 103, usage: [{ stock_item_id: 'MEAT', num: String(103 * 300), den: '1' }] }]);
  });

  it('23:30: what last Monday sold after 23:30, not what is left of its 100', async () => {
    await lastWeek();
    open('2025-12-29T12:00:00');
    sell(60);
    at('2025-12-29T23:30:00');
    expect(plates(await needs())).toEqual({ [FX.naan]: 3 + 60 }); // 3 after midnight, and all of Tuesday
  });

  it('00:30 with yesterday still open: only what last Monday sold after 00:30 that night', async () => {
    await lastWeek();
    open('2025-12-29T12:00:00');
    at('2025-12-30T00:30:00');
    const d = await needs();
    expect(d.today).toBe('2025-12-29');
    expect(plates(d)).toEqual({ [FX.naan]: 63 });
  });

  it('no day open: 01:00 and 09:00 buy for the whole coming day; a date that has its day already is passed over', async () => {
    await lastWeek();
    past('2025-12-29', [['13:00', 5]]);
    for (const t of ['01:00', '09:00']) {
      at(`2025-12-30T${t}:00`);
      const d = await needs();
      expect([d.today, d.until, d.days]).toEqual(['2025-12-30', '2025-12-30', [{ date: '2025-12-30', rest: false, copied_from: '2025-12-23' }]]);
      expect(plates(d)).toEqual({ [FX.naan]: 60 });
    }
    past('2025-12-30', [['13:00', 5]], '10:00');
    at('2025-12-30T23:00:00');
    expect((await needs()).choices[0]).toBe('2025-12-31');
  });

  it('a stale open day: today is the calendar date; 00:30 is all of Tuesday, Wednesday at 16:00 its evening', async () => {
    await start();
    past('2025-12-23', [['14:00', 60]]);
    past('2025-12-24', [['13:00', 30], ['19:00', 20]]);
    open('2025-12-29T08:00:00');
    at('2025-12-30T00:30:00');
    const night = await needs();
    expect(night).toMatchObject({ today: '2025-12-30', stale_day: '2025-12-29', until: '2025-12-31' });
    expect(night.days[0]).toEqual({ date: '2025-12-30', rest: true, copied_from: '2025-12-23' });
    expect(plates(night)).toEqual({ [FX.naan]: 60 + 50 });
    at('2025-12-31T09:00:00');
    expect(plates(await needs('2026-01-01'))).toEqual({ [FX.naan]: 50 });
    at('2025-12-31T16:00:00');
    expect(plates(await needs('2026-01-01'))).toEqual({ [FX.naan]: 20 });
  });

  it('until the same weekday next week with the day open: the week before, never the half day; the plates of several days in one number', async () => {
    await lastWeek();
    open('2025-12-29T12:00:00');
    at('2025-12-29T15:00:00');
    sell(9);
    const d = await needs('2026-01-05');
    expect(d.days.at(-1)).toEqual({ date: '2026-01-05', rest: false, copied_from: '2025-12-22' });
    expect(d.days.map((x) => x.copied_from).slice(2, 7)).toEqual([null, null, null, null, null]);
    expect(plates(d)).toEqual({ [FX.naan]: 43 + 60 + 100 });
    expect(d.dishes[0]!.usage).toEqual([{ stock_item_id: 'MEAT', num: String(203 * 300), den: '1' }]);
  });

  it('last week closed or without a sale: the week before it; two days of one date together; nothing in 4 weeks: to be written, never 0', async () => {
    await start();
    past('2025-12-01', [['13:00', 7]]); // more than 4 weeks before 30 Dec's Tuesday, 4 weeks before Monday 29
    past('2025-12-16', [['13:00', 11]]);
    past('2025-12-16', [['21:00', 4]], '18:00');
    past('2025-12-23', []);
    open('2025-12-29T10:00:00');
    const d = await needs();
    expect(d.days).toEqual([{ date: '2025-12-29', rest: true, copied_from: '2025-12-01' }, { date: '2025-12-30', rest: false, copied_from: '2025-12-16' }]);
    expect(plates(d)).toEqual({ [FX.naan]: 22 });
    closeDay();
    at('2026-02-10T09:00:00');
    const none = await needs();
    expect(none.days).toEqual([{ date: '2026-02-10', rest: false, copied_from: null }]);
    expect(none.dishes).toEqual([{ item_id: FX.naan, name: expect.any(String), sale_unit: 'piece', plates: null, usage_plates: 1, usage: [{ stock_item_id: 'MEAT', num: '300', den: '1' }] }]);
  });

  it('a dish without a recipe and one with a gap are named with their plates; a weighed dish and a deal\'s parts are in', async () => {
    const inv: Kitchen = kitchen();
    inv.recipes.push(recipe('menu_item', KX.karahiG, [['MEAT', 1_100]], { basis: 'per_measure', base_qty: 1_000, measure_unit: 'g' }), recipe('menu_item', FX.ready, [['GONE', 5]]));
    await start({ inventory: inv });
    open('2025-12-23T12:00:00');
    sell(4, FX.optionItem);
    sell(6, FX.ready);
    sell(2_500, KX.karahiG);
    appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [
      { order_item_id: 'DEAL', deal_id: KX.gramDeal, quantity: 2 },
      { order_item_id: 'DEAL-KG', deal_part_id: KX.gramDealParts[0], parent_order_item_id: 'DEAL' },
      { order_item_id: 'DEAL-N', deal_part_id: KX.gramDealParts[1], parent_order_item_id: 'DEAL' },
    ] });
    closeDay();
    at('2025-12-30T09:00:00');
    const d = await needs();
    expect(d.left_out.map((l) => [l.plates, l.reason])).toEqual([[6, 'recipe_incomplete'], [4, 'no_recipe']]);
    expect(plates(d)).toEqual({ [KX.karahiG]: 2_500 + 2 * KX.gramsPerDeal, [FX.naan]: 2 });
    const kg = d.dishes.find((x) => x.item_id === KX.karahiG)!;
    expect([kg.sale_unit, kg.usage]).toEqual(['g', [{ stock_item_id: 'MEAT', num: '3300', den: '1' }]]);
  });

  it('given free and staff meals are in; thrown away, cancelled and made again are not', async () => {
    await start();
    open('2025-12-23T12:00:00');
    const order_id = sell(10);
    const line = kit!.hub.deps.db.prepare('SELECT order_item_id FROM order_lines WHERE order_id = ?').pluck().get(order_id) as string;
    kit!.hub.deps.db.prepare('UPDATE order_lines SET comped_units = 2, voided_units = 3 WHERE order_item_id = ?').run(line);
    closeDay();
    at('2025-12-30T09:00:00');
    // 10 − 3 taken off the bill; the 2 given free stay
    expect(plates(await needs())).toEqual({ [FX.naan]: 7 });
  });
});

// ================================================================================================ there now

describe('[15 T-2, O-6] what is there now', () => {
  it('counted + came − wasted − used; food on a bill that is not paid is used, the same before and after it is paid', async () => {
    await start();
    open('2025-12-29T12:00:00');
    sell(1); // before the count: in it already
    await count({ MEAT: 50_000 });
    await receive('MEAT', 3_000);
    await waste('MEAT', 500, 'raw');
    const orders = [sell(36), sell(1)];
    const there = { qty: 50_000 + 3_000 - 500 - 37 * 300, came: 3_000, wasted: 500, used: 37 * 300, prepared: 0, about: false };
    expect(item(await needs(), 'MEAT')).toMatchObject({ in_recipe: true, there, why_not: null, last_count: { business_date: '2025-12-29', qty: 50_000 } });
    kit!.cashier = as(kit!.cashier);
    for (const order_id of orders) await closeBill(kit!, { order_id });
    expect(item(await needs(), 'MEAT').there).toEqual(there);
  });

  it('last night\'s count typed at 13:00 takes the whole of today; an undone delivery is out', async () => {
    await start();
    open('2025-12-28T12:00:00');
    const sunday = day;
    closeDay();
    open('2025-12-29T11:00:00');
    sell(10);
    await receive('MEAT', 2_000);
    ok(await post(kit!.hub, as(kit!.owner), 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: lastReceipt(), note: 'not ours' }, cid()));
    await receive('MEAT', 1_000);
    at('2025-12-29T13:00:00');
    await count({ MEAT: 20_000 }, sunday);
    expect(item(await needs(), 'MEAT').there).toMatchObject({ qty: 20_000 + 1_000 - 3_000, came: 1_000, used: 3_000 });
  });

  it('prepared goods: their raw part when counted the same day, less what was thrown away of them after their own count; else named', async () => {
    await start();
    open('2025-12-28T12:00:00');
    await count({ SAUCE: 5_000 });
    closeDay();
    open('2025-12-29T12:00:00');
    await count({ MEAT: 10_000 });
    await waste('SAUCE', 1_000, 'cooked');
    const apart = item(await needs(), 'MEAT');
    expect(apart.not_included).toEqual([{ name: 'SAUCE', stock_unit: 'g', qty: 5_000, business_date: '2025-12-28' }]);
    expect(apart.there).toMatchObject({ qty: 10_000 - 2_000, prepared: 0, wasted: 2_000 });
    await count({ SAUCE: 3_000 });
    const same = item(await needs(), 'MEAT');
    expect(same.not_included).toEqual([]);
    expect(same.there).toMatchObject({ qty: 10_000 + 6_000, prepared: 6_000, wasted: 0 }); // the waste was before the sauce's own count
  });

  it('not known: never counted, older than 14 days, in another unit, or used by no recipe once its day is over', async () => {
    await start();
    open('2025-12-15T12:00:00');
    expect(item(await needs(), 'MEAT')).toMatchObject({ there: null, why_not: 'never', last_count: null });
    await count({ MEAT: 9_000, CUPS: 400 });
    expect(item(await needs(), 'CUPS')).toMatchObject({ in_recipe: false, why_not: null, there: { qty: 400, used: null } });
    closeDay();
    open('2025-12-29T12:00:00');
    expect(item(await needs(), 'MEAT').there).toMatchObject({ qty: 9_000 }); // 14 days
    expect(item(await needs(), 'CUPS')).toMatchObject({ there: null, why_not: 'used_not_known', last_count: { business_date: '2025-12-15', qty: 400 } });
    closeDay();
    open('2025-12-30T12:00:00');
    expect(item(await needs(), 'MEAT')).toMatchObject({ there: null, why_not: 'old' });
    await count({ MEAT: 5 });
    inventory.items[0]!['stock_unit'] = 'piece';
    publish();
    expect(item(await needs(), 'MEAT')).toMatchObject({ there: null, why_not: 'unit', last_count: null });
  });

  it('a transfer in counts as goods that came; a bill for goods already in the count does not, for a weekly item too', async () => {
    const inv: Kitchen = kitchen();
    inv.recipes[1] = recipe('menu_item', FX.naan, [['MEAT', 100], ['SAUCE', 100], ['CUPS', 1, 'piece']]);
    inv.items[0] = stock_('MEAT', 'packet'); // only a packet is transferred (08 S8)
    await start({ inventory: inv });
    open('2025-12-28T12:00:00');
    const sunday = day;
    await count({ MEAT: 10_000, CUPS: 300 });
    closeDay();
    open('2025-12-29T12:00:00');
    await receive('MEAT', 4_000, { counted_day_id: sunday });
    await receive('CUPS', 100, { counted_day_id: sunday });
    expect(item(await needs(), 'MEAT').there).toMatchObject({ qty: 10_000, came: 0 });
    expect(item(await needs(), 'CUPS').there).toMatchObject({ qty: 300, came: 0 });
    ok(await post(kit!.hub, store(), 'receive-transfer', 'ReceiveTransfer', { from_label: 'CK', lines: [{ stock_item_id: 'MEAT', unit_name: 'g', qty_num: 2_000 }] }, cid()));
    expect(item(await needs(), 'MEAT').there).toMatchObject({ qty: 12_000, came: 2_000 });
  });

  it('what was used since the count is what the sheet of that day says', async () => {
    await start();
    open('2025-12-28T12:00:00');
    await count({ MEAT: 90_000 });
    closeDay();
    open('2025-12-29T12:00:00');
    const orders = [sell(7), sell(5)];
    const open_bill = item(await needs(), 'MEAT').there!.used;
    kit!.cashier = as(kit!.cashier);
    for (const order_id of orders) {
      await closeBill(kit!, { order_id });
      expect(item(await needs(), 'MEAT').there!.used).toBe(open_bill); // one bill paid, one open; then both
    }
    const { sold } = theoreticalUsage(kit!.hub.deps.db, { business_day_id: day, count_seq_by_item: new Map() }).items.get('MEAT')!;
    expect(sold.num / sold.den).toBe(BigInt(open_bill!));
    expect(open_bill).toBe(12 * 300);
  });

  it('[§6] what is kept of a day that is over goes when one of its lines is given back, given free or costed, or a recipe or the date changes', async () => {
    await start();
    open('2025-12-28T12:00:00');
    await count({ MEAT: 90_000 });
    const late = sell(10);
    closeDay();
    open('2025-12-29T12:00:00');
    const line = kit!.hub.deps.db.prepare('SELECT order_item_id FROM order_lines WHERE order_id = ?').pluck().get(late) as string;
    const there = async () => item(await needs('2026-01-04'), 'MEAT').there!.used; // Sunday 4 January copies the 28th
    await warm('2026-01-04');
    expect(await there()).toBe(3_000);
    await warm('2026-01-04');
    append(kit!.hub, [{ stream_type: 'order', stream_id: late, event_type: 'ItemVoided', payload: { order_item_id: line, units: 4 } }], { actor: STAFF.manager });
    expect(plates(await needs('2026-01-04'))).toEqual({ [FX.naan]: 6 });
    await warm('2026-01-04');
    expect(await there()).toBe(1_800);
    await warm('2026-01-04');
    inventory = { ...inventory, recipes: [inventory.recipes[0]!, recipe('menu_item', FX.naan, [['MEAT', 50]], { recipe_version_id: 'R-2' })] };
    publish();
    expect(await there()).toBe(300);
  });

  it('says "about" when a dish sold since has an incomplete recipe', async () => {
    const inv: Kitchen = kitchen();
    inv.recipes.push(recipe('menu_item', FX.ready, [['MEAT', 10], ['GONE', 5]]));
    await start({ inventory: inv });
    open('2025-12-29T12:00:00');
    await count({ MEAT: 10_000 });
    sell(2, FX.ready);
    expect(item(await needs(), 'MEAT').there).toMatchObject({ about: true });
  });
});

describe('[15 O-6, QA P8A-01] a dish bought for has a gap in its recipe', () => {
  it('what it uses is needed in an amount nobody knows, through prepared goods too; a dish not bought for says nothing', async () => {
    const inv: Kitchen = kitchen();
    inv.items.push(stock_('HONEY', 'ingredient'), stock_('GINGER', 'ingredient'));
    inv.recipes.push(recipe('menu_item', FX.ready, [['SAUCE', 10], ['HONEY', 5], ['GONE', 5]]), recipe('menu_item', KX.karahiG, [['GINGER', 5], ['GONE', 5]], { basis: 'per_measure', base_qty: 1_000, measure_unit: 'g' }));
    await start({ inventory: inv });
    past('2025-12-23', [['20:00', 8, FX.ready], ['20:10', 10]]);
    at('2025-12-30T09:00:00');
    const d = await needs();
    expect(d.left_out).toMatchObject([{ plates: 8, reason: 'recipe_incomplete' }]);
    expect(Object.fromEntries(d.items.map((i) => [i.stock_item_id, i.need_about]))).toEqual({ CUPS: false, GINGER: false, HONEY: true, MEAT: true });
    expect(d.dishes.map((x) => x.plates)).toEqual([10]);
  });
});

// ================================================================================================ orders, suppliers

describe('[15 O-1, O-3, O-7, O-12] orders, suppliers and limits', () => {
  it('the open lines, those that wait beside them; goods that came since are asked about, not those from before', async () => {
    await start();
    open('2025-12-29T12:00:00');
    await receive('MEAT', 700);
    order('PO1', 41, '2025-12-30', 24_000);
    order('PO2', 42, '2025-12-31', 6_000, { waits: true });
    const before = await needs();
    expect(before.open_lines).toMatchObject([
      { order_no: 41, qty: 24_000, due_date: '2025-12-30', waits: false, came: null },
      { order_no: 42, qty: 6_000, waits: true, came: null },
    ]);
    expect(before.open_lines[0]!.by_name).toEqual(expect.any(String));
    await receive('MEAT', 12_000);
    const after = await needs();
    expect(after.open_lines.map((l) => l.came?.event_id ?? null)).toEqual([lastReceipt(), null]);
    expect(after.open_lines[0]!.came).toMatchObject({ qty: 12_000, supplier_id: null });
    expect(after.as_of_seq).toBeGreaterThan(before.as_of_seq);
    purchase('PurchaseOrderLinesClosed', { order_id: 'PO1', line_ids: ['PO1-1'], reason: 'came' });
    expect((await needs()).open_lines.map((l) => l.order_no)).toEqual([42]);
  });

  it('[P9-02] "At least" 0 from the owner is a limit, not a missing one', async () => {
    await start({ ordering: { items: [{ stock_item_id: 'MEAT', stock_unit: 'g', min_qty: 0, max_qty: 5_000, suppliers: [] }] } });
    open('2025-12-29T12:00:00');
    expect(item(await needs(), 'MEAT').limits).toEqual({ min: 0, max: 5_000 });
  });

  it('the owner\'s list first with packs and days, then who brought it or was sent an order; each with its own last rate', async () => {
    const suppliers = [{ supplier_id: 'BILAL', pack_qty: 5_000, lead_days: 2 }, { supplier_id: 'KARIM', lead_days: 0 }];
    await start({ ordering: { items: [{ stock_item_id: 'MEAT', stock_unit: 'g', min_qty: 5_000, max_qty: 20_000, safety_bp: 500, suppliers }, { stock_item_id: 'CUPS', stock_unit: 'g', min_qty: 1, max_qty: 2, suppliers: [] }] } });
    open('2025-12-29T12:00:00');
    const names = [] as string[];
    for (const name of ['Naveed Store', 'Rahim Meat']) names.push((ok(await post(kit!.hub, as(kit!.owner), 'add-supplier', 'AddSupplier', { name }, cid())).result as { supplier_id: string }).supplier_id);
    await receive('MEAT', 2_000, { supplier_id: names[0], settle: 'later' });
    order('PO1', 41, '2025-12-30', 24_000, { supplier_id: names[1] });
    const d = await needs();
    expect(item(d, 'MEAT')).toMatchObject({ limits: { min: 5_000, max: 20_000 }, safety_bp: 500 });
    expect(item(d, 'MEAT').suppliers).toEqual([
      { supplier_id: 'BILAL', listed: true, pack_qty: 5_000, lead_days: 2, last_rate: null },
      { supplier_id: 'KARIM', listed: true, pack_qty: null, lead_days: 0, last_rate: null },
      { supplier_id: names[0], listed: false, pack_qty: null, lead_days: 1, last_rate: { rate_minor: 100_000, business_date: '2025-12-29' } },
      { supplier_id: names[1], listed: false, pack_qty: null, lead_days: 1, last_rate: null },
    ]);
    // typed in another unit: ignored
    expect(item(d, 'CUPS')).toMatchObject({ limits: null, safety_bp: 1_000 });
    expect(d.suppliers.map((s) => s.name)).toEqual(['Naveed Store', 'Rahim Meat']);
  });

  it('writes nothing and runs the same number of statements for one item, order and day or many; refuses without the right, a bad day and without an inventory', async () => {
    await start();
    past('2025-12-23', [['13:00', 5]]);
    open('2025-12-29T12:00:00');
    await count({ MEAT: 1_000 });
    const last = () => kit!.hub.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get();
    const who = store();
    const seq = last();
    const counter = statementCounter(kit!.hub.deps.readDb);
    await needs(undefined, who);
    const one = counter.count;
    expect(last()).toBe(seq);
    for (let i = 0; i < 8; i += 1) {
      sell(1);
      order(`PO${i}`, 50 + i, '2025-12-30', 10);
    }
    await count({ SAUCE: 5, CUPS: 5 });
    const again = store();
    counter.reset();
    await needs('2026-01-05', again);
    expect(counter.count).toBe(one);
    expect((await get('2025-12-29')).body.error).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((await get(undefined, as(kit!.cashier))).body.error).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(branchConfig()).not.toBeNull();
  });
});

describe('[15 v0.4 T-24, O-44, O-46] the owner\'s stock', () => {
  /** `days` closed days before 29 December, one naan (300 g MEAT) more each day than `quantity` says */
  async function weeks(days: number, quantity = 10, o?: Parameters<typeof start>[0]): Promise<void> {
    await start(o);
    for (let d = days; d >= 1; d -= 1) past(new Date(Date.UTC(2025, 11, 29 - d)).toISOString().slice(0, 10), [['13:00', quantity]]);
    open('2025-12-29T12:00:00');
    at('2025-12-29T16:00:00');
  }

  it('what the dishes used on the sale days: 6 and 7 of them; today is not one; a day without a sale and one older than 14 dates are not', async () => {
    await weeks(6);
    sell(50);
    expect(held(await stock())).toEqual({ stock_item_id: 'MEAT', stock_unit: 'g', there: null, why: 'never', counted: null, used: 6 * 3_000, sale_days: 6 });
    closeDay();
    past('2025-12-30', []);
    open('2025-12-31T12:00:00');
    expect(held(await stock())).toMatchObject({ used: 6 * 3_000 + 50 * 300, sale_days: 7 });
    closeDay();
    open('2026-01-08T12:00:00');
    // 25 December to 7 January: four of the ten a day, and the 50
    expect(held(await stock())).toMatchObject({ used: 4 * 3_000 + 50 * 300, sale_days: 5 });
  });

  it('two days of one date are one sale day', async () => {
    await start();
    past('2025-12-27', [['13:00', 10]]);
    past('2025-12-27', [['20:00', 5]], '19:00');
    open('2025-12-29T12:00:00');
    expect(held(await stock())).toMatchObject({ used: 15 * 300, sale_days: 1 });
  });

  it('an item\'s days begin with the first one that used it; one no dish used has them all; the figure is of all days, rounded up once', async () => {
    const k = kitchen();
    k.items.push(stockOf('RICE'), stockOf('SALT'));
    k.recipes.push(recipe('menu_item', FX.ready, [['RICE', 1]]), recipe('menu_item', FX.optionItem, [['SALT', 5]]));
    await start({ inventory: k as unknown as Kitchen });
    past('2025-12-25', [['13:00', 1]]);
    past('2025-12-26', [['13:00', 1]]);
    past('2025-12-27', [['13:00', 1], ['14:00', 3, FX.ready]]);
    past('2025-12-28', [['13:00', 1]]);
    open('2025-12-29T12:00:00');
    const s = await stock();
    expect(held(s)).toMatchObject({ used: 1_200, sale_days: 4 });
    expect(held(s, 'RICE')).toMatchObject({ used: 3, sale_days: 2 });
    expect(held(s, 'SALT')).toMatchObject({ used: 0, sale_days: 4 });
    expect(held(s, 'CUPS')).toMatchObject({ used: null });
  });

  it('an item no recipe uses: its count and what came, less what was thrown away, the same that night and the next noon', async () => {
    await weeks(1);
    await count({ CUPS: 5 });
    await receive('CUPS', 40);
    await waste('CUPS', 15, 'raw');
    expect(held(await stock(), 'CUPS')).toEqual({ stock_item_id: 'CUPS', stock_unit: 'piece', there: 30, counted: '2025-12-29', used: null, sale_days: 1 });
    closeDay();
    open('2025-12-30T12:00:00');
    expect(held(await stock(), 'CUPS')).toMatchObject({ there: 30, counted: '2025-12-29', used: null });
    closeDay();
    open('2026-01-13T12:00:00');
    expect(held(await stock(), 'CUPS')).toMatchObject({ there: null, why: 'old', counted: null });
  });

  it('less than nothing is no figure; it says the day of the count', async () => {
    await weeks(1);
    await count({ MEAT: 1_000 });
    sell(10);
    expect(held(await stock())).toMatchObject({ there: null, why: 'below', counted: '2025-12-29' });
  });

  it('dishes without a whole recipe are counted once each, and what one with a gap uses is "more"', async () => {
    const k = kitchen();
    k.recipes.push(recipe('menu_item', FX.ready, [['MEAT', 50], ['GONE', 10]]));
    await start({ inventory: k as unknown as Kitchen });
    past('2025-12-27', [['13:00', 2], ['14:00', 1, FX.ready], ['15:00', 1, FX.optionItem]]);
    past('2025-12-28', [['13:00', 2], ['14:00', 1, FX.ready]]);
    open('2025-12-29T12:00:00');
    const s = await stock();
    expect(s.dishes_left_out).toBe(2);
    expect(held(s)).toMatchObject({ used: 1_200, more_used: true });
    expect(held(s, 'CUPS')).not.toHaveProperty('more_used');
  });

  it('worked out once an hour; at once after a count, a delivery, its undo, a new day, a new config', async () => {
    await weeks(2);
    const read = owners();
    const first = await stock(read);
    sell(3);
    at('2025-12-29T16:59:59');
    expect(await stock(read)).toBe(first);
    at('2025-12-29T17:00:00');
    const second = await stock(read);
    expect(second.at).toBe(first.at + 3_600_000);
    await count({ MEAT: 9_000 });
    const third = await stock(read);
    expect(held(third)).toMatchObject({ there: 9_000 });
    await receive('MEAT', 4_000);
    expect(held(await stock(read))).toMatchObject({ there: 13_000 });
    ok(await post(kit!.hub, store(), 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: lastReceipt(), note: 'x' }, cid()));
    expect(held(await stock(read))).toMatchObject({ there: 9_000 });
    const before = await stock(read);
    publish();
    expect(await stock(read)).not.toBe(before);
    closeDay();
    open('2025-12-30T12:00:00');
    expect(held(await stock(read))).toMatchObject({ sale_days: 3 });
  });

  it('writes nothing; no inventory: no answer; one that throws is a warning', async () => {
    await weeks(2);
    const { deps, clock } = kit!.hub;
    const events = () => deps.db.prepare('SELECT COUNT(*) FROM events').pluck().get();
    const was = events();
    await stock();
    expect(events()).toBe(was);
    expect(await owners()(deps.ownerReadDb, { ...branchConfig()!, inventory: undefined }, null, clock.branchNow())).toBeUndefined();
    const said: unknown[] = [];
    expect(await stockReader({ warn: (x: unknown) => void said.push(x) } as never)({ prepare: () => { throw new Error('gone'); } } as never, branchConfig()!, null, clock.branchNow())).toBeUndefined();
    expect(said).toHaveLength(1);
  });
});

it('[QA P8B-43; O-6] each item says when it last moved or was counted: a delivery, waste, a count, not a sale', async () => {
  const last = () => kit!.hub.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
  await start();
  open('2025-12-29T12:00:00');
  const changed = async () => item(await needs(), 'CUPS').changed_seq;
  expect(await changed()).toBe(0);
  const written = last();
  sell(3);
  expect(await changed()).toBe(0);
  await receive('CUPS', 40);
  const came = await changed();
  expect(came).toBeGreaterThan(written);
  await waste('CUPS', 1, 'raw');
  const thrown = await changed();
  expect(thrown).toBeGreaterThan(came);
  expect(item(await needs(), 'MEAT').changed_seq).toBe(0);
  await count({ CUPS: 39 });
  expect(await changed()).toBeGreaterThan(thrown);
});
