// 08 v1.4.8 Part D §3.6 (08e Phase 5; stories S-5, S-7), §10.2 tests 73 – 79: the bill of a delivery. Real commands and
// real days on the sheet kit, with a small inventory key of its own. The set price of every item that has one is 100
// minor a stock unit (Rs 1 a gram, Rs 1,000 a kg).
import { DailySheetClosedPayload, type InventoryDayResponse, type ReceiptsResponse } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { INVENTORY_TABLES } from '../../src/inventory/projections/inventory';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, post, STAFF, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { closeBill } from './fixtures/bills';
import { meterCommand } from './fixtures/meters';
import { useInventory } from './fixtures/peak-day';
import { closeSheetDay, openNextSheetDay, startSheetKit, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

type U = 'g' | 'ml' | 'piece';
const stock = (id: string, stock_unit: U, is_a_item: boolean, kind = 'ingredient') => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item });
const price = (id: string, stock_unit: U, more: Record<string, unknown> = {}) => ({ price_id: `P-${id}`, stock_item_id: id, branch_id: null, kind: 'manual', unit_name: stock_unit, stock_unit, price_minor: '100000', stock_qty_num: '1000', stock_qty_den: '1', created_at: 1, valid_until_at: null, ...more });
/** MEAT and SALT counted daily; BARE has no set price; EGG comes in a crate of 30; MILK in ml; BOX is a packet. */
function key() {
  return {
    items: [stock('MEAT', 'g', true), stock('SALT', 'g', true), stock('OIL', 'g', false), stock('BARE', 'g', false), stock('MILK', 'ml', false), stock('EGG', 'piece', false), stock('BOX', 'g', false, 'packet')],
    units: [{ stock_item_id: 'EGG', unit_name: 'crate', factor_num: '30', factor_den: '1' }],
    prices: [price('MEAT', 'g'), price('SALT', 'g'), price('OIL', 'g'), price('MILK', 'ml'), price('EGG', 'piece')] as Record<string, unknown>[],
    yields: [],
    recipes: [
      {
        recipe_version_id: 'D', status: 'published', owner_type: 'menu_item', owner_id: FX.naan, basis: 'per_unit', base_qty: null, measure_unit: null, recipe_archived: false,
        batch_yield_qty: null, batch_stock_unit: null, misc_allowance_bp: 0, published_at: 1,
        lines: [{ stock_item_id: 'MEAT', stock_qty_num: '500', stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' }],
      },
    ],
  };
}
let inv: ReturnType<typeof key>;
const publish = (edit: (i: typeof inv) => void = () => undefined) => {
  inv = key();
  edit(inv);
  useInventory(inv);
};
async function start(edit?: (i: typeof inv) => void): Promise<void> {
  kit = await startSheetKit();
  publish(edit);
}

// ------------------------------------------------------------------------------------------------ steps

let n = 0;
const cid = () => `bill-${(n += 1)}`;
const db = () => kit!.hub.deps.db;
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const refused = (r: Reply): [number, string | undefined, unknown] => [r.status, r.error?.code, (r.error as { details?: unknown } | null)?.details];
type L = { id: string; qty: number; amount?: string | null; unit?: string; sure?: boolean; from?: number | null };
const wire = ({ id, qty, amount, unit, sure, from }: L) => ({
  stock_item_id: id,
  unit_name: unit ?? inv.items.find((i) => i.stock_item_id === id)!.stock_unit,
  qty_num: qty,
  ...(amount == null ? {} : { price_total_minor: amount }),
  ...(sure === undefined ? {} : { confirm_large_price: sure }),
  ...(from === undefined ? {} : { from_line_no: from }),
});
const tryReceive = (lines: L[], more: Record<string, unknown> = {}, who: Who = kit!.storeKeeper) => post(kit!.hub, who, 'receive-goods', 'ReceiveGoods', { lines: lines.map(wire), ...more }, cid());
const lastId = (type: string) => db().prepare('SELECT event_id FROM events WHERE event_type = ? ORDER BY seq DESC LIMIT 1').pluck().get(type) as string;
const payloadOf = (event_id: string) => JSON.parse(db().prepare('SELECT payload FROM events WHERE event_id = ?').pluck().get(event_id) as string) as Record<string, unknown>;
/** a receipt; its event id */
async function receive(lines: L[], more: Record<string, unknown> = {}, who?: Who): Promise<string> {
  ok(await tryReceive(lines, more, who));
  return lastId('GoodsReceived');
}
const seen = (event_id: string) => (db().prepare('SELECT price_event_id FROM inventory_receipts WHERE event_id = ?').pluck().get(event_id) ?? null) as string | null;
/** lines: line_no → amount */
const tryPrice = (event_id: string, lines: Record<number, string | null>, more: Record<string, unknown> = {}, who: Who = kit!.manager, id = cid()) =>
  post(kit!.hub, who, 'price-receipt', 'PriceReceipt', { event_id, seen_price_event_id: seen(event_id), lines: Object.entries(lines).map(([no, a]) => ({ line_no: Number(no), price_total_minor: a })), ...more }, id);
const priceIt = async (...a: Parameters<typeof tryPrice>) => ok(await tryPrice(...a));
const tryUndo = (event_id: string, replacement?: Record<string, unknown> & { lines: L[] }, who: Who = kit!.storeKeeper) =>
  post(kit!.hub, who, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id, note: 'typo', ...(replacement === undefined ? {} : { replacement: { ...replacement, lines: replacement.lines.map(wire) } }) }, cid());
const undo = async (...a: Parameters<typeof tryUndo>) => ok(await tryUndo(...a));
type Day = { business_day_id: string; business_date: string };
const today = (): Day => ({ business_day_id: kit!.business_day_id, business_date: kit!.business_date });
const count = async (counts: Record<string, number>, day = today()) =>
  ok(await post(kit!.hub, kit!.storeKeeper, 'record-count', 'RecordCount', { business_day_id: day.business_day_id, entries: Object.entries(counts).map(([stock_item_id, q]) => ({ stock_item_id, qty: { unit_name: 'g', qty_num: q }, is_estimated: false })) }, cid()));
const waste = async (id: string, qty: number) => ok(await post(kit!.hub, kit!.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'raw', stock_item_id: id, unit_name: 'g', qty_num: qty, reason: 'spoiled', confirm_large: true }, cid()));
const tryClose = (day: Day, more: Record<string, unknown> = {}) => post(kit!.hub, kit!.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: day.business_day_id, ...more }, cid());
const sheetBytes = (day: Day) => db().prepare('SELECT payload_json FROM daily_sheets WHERE business_day_id = ?').pluck().get(day.business_day_id) as string;
const rowOf = (day: Day, id: string) => DailySheetClosedPayload.parse(JSON.parse(sheetBytes(day))).items.find((i) => i.stock_item_id === id)!;
/** counts, then the day and its sheet closed */
async function endDay(counts: Record<string, number>): Promise<Day> {
  await count(counts);
  const day = await closeSheetDay(kit!);
  ok(await tryClose(day));
  return day;
}
async function nextDay(): Promise<void> {
  await openNextSheetDay(kit!);
  useInventory(inv);
}
const cost = (id: string) => db().prepare('SELECT avg_micro, on_hand_stock_units AS on_hand, unpriced_qty FROM inventory_item_cost WHERE stock_item_id = ?').get(id) as { avg_micro: string | null; on_hand: number; unpriced_qty: number } | undefined;
/** Rs a kg of the item's average */
const rs = (id: string) => Number(cost(id)?.avg_micro ?? NaN) / 100_000;
async function read<T>(url: string, who: Who = kit!.storeKeeper): Promise<{ status: number; data: T; statements: number; error: { code: string } | null }> {
  const counter = statementCounter(kit!.hub.deps.readDb);
  const before = counter.count;
  const res = await kit!.hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { data: T; error: { code: string } | null };
  return { status: res.statusCode, data: body.data, statements: counter.count - before, error: body.error };
}
const receipts = async (q = '', who?: Who) => {
  const r = await read<ReceiptsResponse>(`/queries/receipts${q}`, who);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.data;
};
const dayView = async () => (await read<z.infer<typeof InventoryDayResponse>>('/queries/inventory-day')).data;
const tables = () => Object.fromEntries(INVENTORY_TABLES.map((t) => [t, db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2, 3`).all()]));
/** rebuild = live, byte for byte (but the bookkeeping `updated_seq` is in there too) */
function rebuilds(): void {
  const live = tables();
  db().prepare("DELETE FROM projection_checkpoints WHERE projection = 'inventory'").run();
  kit!.hub.deps.projections.catchUp(db(), 'branch-1');
  expect(tables()).toEqual(live);
}

// ================================================================================================ 73

describe('[08 #73] a delivery with its bill', () => {
  it('a match, an open bill, a rounding; a different one is asked, then stored with the confirm; the difference is nobody\'s rate', async () => {
    await start();
    const match = await receive([{ id: 'MEAT', qty: 20_000, amount: '1680000' }, { id: 'SALT', qty: 1_000, amount: '100000' }], { bill_total_minor: '1780200' }); // Rs 2 on two lines
    expect(payloadOf(match)).toMatchObject({ bill_total_minor: '1780200' });
    await receive([{ id: 'MEAT', qty: 1_000, amount: '100000' }, { id: 'SALT', qty: 1_000 }], { bill_total_minor: '190000' });
    const off = [{ id: 'MEAT', qty: 1_000, amount: '100000' }, { id: 'SALT', qty: 1_000, amount: '100000' }];
    const before = db().prepare('SELECT MAX(seq) FROM events').pluck().get();
    expect(refused(await tryReceive(off, { bill_total_minor: '197000' }))).toEqual([422, 'INVENTORY_BILL_MISMATCH', { bill_total_minor: '197000', items_total_minor: '200000', unpriced: 0 }]);
    expect(db().prepare('SELECT MAX(seq) FROM events').pluck().get()).toBe(before);
    expect(refused(await tryReceive([off[0]!, { id: 'SALT', qty: 1_000 }], { bill_total_minor: '100000' }))).toEqual([422, 'INVENTORY_BILL_MISMATCH', { bill_total_minor: '100000', items_total_minor: '100000', unpriced: 1 }]);
    expect(payloadOf(await receive(off, { bill_total_minor: '197000', rounded: true }))).toMatchObject({ rounded: true });
    expect((await tryReceive(off, { bill_total_minor: '180000', rounded: true })).status).toBe(400);
    expect((await tryReceive(off, { rounded: true })).status).toBe(400);
    const sure = await receive(off, { bill_total_minor: '150000', confirm_bill_difference: true });
    expect(payloadOf(sure)).toMatchObject({ bill_total_minor: '150000', confirm_bill_difference: true, lines: [{ price_total_minor: '100000' }, { price_total_minor: '100000' }] });
    rebuilds();
  });

  it('700 typed as 7,000: against the last delivery, the set price, both, neither; 50 % exactly and just past, up and down', async () => {
    await start();
    // the set price alone (Rs 1,000 a kg)
    expect(refused(await tryReceive([{ id: 'OIL', qty: 1_000, amount: '700000' }]))).toEqual([
      422, 'INVENTORY_LARGE_PRICE', { line_no: 1, stock_item_id: 'OIL', display_per: { unit: 'kg', minor: '700000' }, reference: { kind: 'set_price', display_per: { unit: 'kg', minor: '100000' } } },
    ]);
    for (const [amount, status] of [['150000', 200], ['150001', 422], ['50000', 200], ['49999', 422]] as const) {
      const r = await tryReceive([{ id: 'OIL', qty: 1_000, amount }]);
      expect([amount, r.status]).toEqual([amount, status]);
      if (r.status === 200) await undo(lastId('GoodsReceived')); // leaves the set price the only reference
    }
    // an old set price, a last delivery that agrees: nothing is asked
    await receive([{ id: 'OIL', qty: 1_000, amount: '300000', sure: true }]);
    await receive([{ id: 'OIL', qty: 2_000, amount: '640000' }]);
    // both exist and both are far: the last delivery is named
    expect(refused(await tryReceive([{ id: 'OIL', qty: 1_000, amount: '3000000' }]))[2]).toMatchObject({ reference: { kind: 'last_delivery', business_date: kit!.business_date, display_per: { unit: 'kg', minor: '320000' } } });
    // the last delivery alone; and no reference at all
    await receive([{ id: 'BARE', qty: 1_000, amount: '70000' }]);
    expect(refused(await tryReceive([{ id: 'BARE', qty: 1_000, amount: '700000' }]))[1]).toBe('INVENTORY_LARGE_PRICE');
    expect(payloadOf(await receive([{ id: 'BARE', qty: 1_000, amount: '700000', sure: true }]))).toMatchObject({ lines: [{ confirm_large_price: true }] });
  });

  it('a millilitre, a crate; an expired market rate and a delivery in another unit are no reference; the large quantity is asked first', async () => {
    await start();
    expect(refused(await tryReceive([{ id: 'MILK', qty: 2_000, amount: '20000' }]))[2]).toMatchObject({ display_per: { unit: 'l', minor: '10000' } });
    await receive([{ id: 'EGG', qty: 2, unit: 'crate', amount: '6000' }]);
    expect(refused(await tryReceive([{ id: 'EGG', qty: 1, unit: 'crate', amount: '30000' }]))[1]).toBe('INVENTORY_LARGE_PRICE');
    publish((i) => (i.prices = [price('OIL', 'g', { kind: 'market', valid_until_at: 2 })]));
    await receive([{ id: 'OIL', qty: 1_000, amount: '9000000' }]);
    publish((i) => {
      i.prices = [];
      i.items.find((x) => x.stock_item_id === 'OIL')!.stock_unit = 'ml';
    });
    await receive([{ id: 'OIL', qty: 1_000, amount: '1000' }]);
    expect(refused(await tryReceive([{ id: 'OIL', qty: 900_000, amount: '1' }]))[1]).toBe('INVENTORY_LARGE_QUANTITY');
  });
});

// ================================================================================================ 74

describe('[08 #74] the amount of a delivery, added later', () => {
  it('after the sheet closed: today\'s cost moves as if typed on the day; the sheet, the waste and the sale\'s cost do not', async () => {
    await start((i) => (i.prices = []));
    const open = await receive([{ id: 'MEAT', qty: 10_000 }]);
    await waste('MEAT', 100);
    const { order_id } = appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'L1', item_id: FX.naan, quantity: 1 }] });
    await closeBill(kit!, { order_id });
    const day = await endDay({ MEAT: 9_400, SALT: 0 });
    await nextDay();
    await receive([{ id: 'MEAT', qty: 10_000, amount: '900000' }]);
    const frozen = () => [sheetBytes(day), ...db().prepare("SELECT payload FROM events WHERE event_type IN ('WasteRecorded', 'OrderCosted', 'DailySheetClosed') ORDER BY seq").pluck().all()];
    const before = frozen();
    const r = await priceIt(open, { 1: '700000' });
    // 9 400 g left at Rs 700, 10 000 g at Rs 900 → Rs 803.0928
    expect(cost('MEAT')).toMatchObject({ avg_micro: String(Math.round((9_400 * 70e6 + 900_000 * 1e6) / 19_400)), on_hand: 19_400, unpriced_qty: 0 });
    expect(r.result).toMatchObject({ event_id: open, price_event_id: lastId('ReceiptPriced'), items: [{ stock_item_id: 'MEAT', before: { source: 'mwa' }, after: { source: 'mwa', unit_cost_micro: cost('MEAT')!.avg_micro } }] });
    expect(frozen()).toEqual(before);
    expect((await dayView()).a_items.find((a) => a.stock_item_id === 'MEAT')!.last_delivery).toEqual({ display_per: { unit: 'kg', minor: '90000' }, business_date: kit!.business_date, price_total_minor: '900000', qty_stock_units: 10_000 });
    rebuilds();
  });

  it('priced on its day or priced after two newer ones: the same average', async () => {
    const run = async (late: boolean) => {
      await start();
      const first = await receive([{ id: 'MEAT', qty: 1_000, ...(late ? {} : { amount: '70000' }) }]);
      await receive([{ id: 'MEAT', qty: 2_000, amount: '160000' }]);
      await count({ MEAT: 2_500, SALT: 0 });
      await receive([{ id: 'MEAT', qty: 1_000, amount: '110000' }]);
      if (late) await priceIt(first, { 1: '70000' });
      const c = cost('MEAT');
      await kit!.hub.close();
      return c;
    };
    const typed = await run(false);
    expect(typed!.avg_micro).not.toBeNull();
    expect(await run(true)).toEqual(typed);
    kit = undefined;
  });

  it('an item ticked again takes the amount of the delivery its average restarts from; an unticked item and a packet; no day is open', async () => {
    await start((i) => (i.items.find((x) => x.stock_item_id === 'SALT')!.is_a_item = false));
    const salt = await receive([{ id: 'SALT', qty: 1_000 }, { id: 'BOX', qty: 500 }]);
    await count({ MEAT: 0 });
    await closeSheetDay(kit!);
    expect((await priceIt(salt, { 1: '90000', 2: '1000' })).result).toMatchObject({ items: [{ stock_item_id: 'SALT', after: { source: 'menu' } }, { stock_item_id: 'BOX', before: null, after: null }] });
    publish();
    await openNextSheetDay(kit!);
    useInventory(inv);
    const again = await receive([{ id: 'SALT', qty: 1_000 }]);
    await count({ MEAT: 0, SALT: 1_000 });
    await priceIt(again, { 1: '120000' });
    expect(rs('SALT')).toBe(1_200);
    rebuilds();
  });

  it('refused: an unknown id, a waste, a reversed one, an unknown line, a line twice, nothing at all', async () => {
    await start();
    expect(refused(await tryPrice('NOPE', { 1: '1' }))).toEqual([404, 'INVENTORY_ENTRY_NOT_FOUND', { event_id: 'NOPE' }]);
    const r = await receive([{ id: 'MEAT', qty: 1_000 }]);
    await waste('MEAT', 1);
    expect(refused(await tryPrice(lastId('WasteRecorded'), { 1: '1' }))[1]).toBe('INVENTORY_ENTRY_NOT_FOUND');
    expect((await tryPrice(r, { 2: '100000' })).status).toBe(400);
    expect((await tryPrice(r, {})).status).toBe(400);
    expect((await tryPrice(r, {}, { lines: [{ line_no: 1, price_total_minor: '1' }, { line_no: 1, price_total_minor: '2' }] })).status).toBe(400);
    expect((await tryPrice(r, { 1: null }, { note: 'x' })).status).toBe(400); // nothing to take away
    await undo(r);
    expect(refused(await tryPrice(r, { 1: '100000' }))[1]).toBe('INVENTORY_ENTRY_REVERSED');
    expect(db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'ReceiptPriced'").pluck().get()).toBe(0);
  });

  it('a changed amount needs a note; amounts and a bill total are taken away again, on a day with a sheet too; the bill and the rate are asked of what would stand', async () => {
    await start();
    const r = await receive([{ id: 'MEAT', qty: 1_000, amount: '100000' }, { id: 'SALT', qty: 1_000 }], { bill_total_minor: '200000' });
    await endDay({ MEAT: 1_000, SALT: 1_000 });
    expect(refused(await tryPrice(r, { 1: '110000' }))).toEqual([400, 'VALIDATION_FAILED', { issues: [{ path: 'note', message: 'a changed amount needs a note' }] }]);
    expect((await tryPrice(r, { 1: '100000' })).status).toBe(200); // the same value is no change
    expect(refused(await tryPrice(r, { 2: '900000' }))[1]).toBe('INVENTORY_LARGE_PRICE');
    expect(refused(await tryPrice(r, { 2: '120000' }))).toEqual([422, 'INVENTORY_BILL_MISMATCH', { bill_total_minor: '200000', items_total_minor: '220000', unpriced: 0 }]);
    await priceIt(r, { 2: '100000' });
    expect(cost('SALT')).toMatchObject({ avg_micro: '100000000', unpriced_qty: 0 });
    await priceIt(r, { 1: null, 2: null }, { bill_total_minor: null, note: 'wrong delivery' });
    expect(cost('SALT')).toMatchObject({ avg_micro: null, unpriced_qty: 1_000 });
    const [w] = (await receipts()).receipts;
    expect(w).toMatchObject({ event_id: r, bill_total_minor: null, amount_minor: null, rounded: false, priced_by_name: expect.any(String) as string, lines: [{ price_total_minor: null }, { price_total_minor: null }] });
    rebuilds();
  });

  it('sent twice, stored once; the note is not in the hash; statements', async () => {
    await start();
    const r = await receive([{ id: 'MEAT', qty: 1_000 }, { id: 'SALT', qty: 1_000 }]);
    const meter = meterCommand(kit!.hub, 'price-receipt');
    const body = { event_id: r, seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: '100000' }], bill_total_minor: '250000' };
    const send = (note: string) => post(kit!.hub, kit!.manager, 'price-receipt', 'PriceReceipt', { ...body, note }, 'bill-twice');
    const first = ok(await send('one'));
    expect(meter.handler).toBe(3 + 2 + 1); // ⚠️ 14 v0.3 P-15: + its bill, on the first amount
    const projections = db().prepare('SELECT COUNT(*) FROM projection_checkpoints').pluck().get() as number;
    // seq, event, checkpoints; the bill, the line, the history, and per item its steps (2) and its cost
    expect(meter.folds).toBe(1 + 1 + projections + 1 + 1 + 1 + 3 + 2); // ⚠️ 14 v0.3: + its bill in the suppliers projection, read and written
    expect(ok(await send('two')).result).toEqual(first.result);
    expect(db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'ReceiptPriced'").pluck().get()).toBe(1);
  });
});

// ================================================================================================ 75

describe('[08 #75] two people at one delivery', () => {
  it('one line or two lines: the second is told; against an undo, a correction and the sheet\'s close exactly one order wins, and rebuild = live', async () => {
    await start();
    const pair = (a: Promise<Reply>, b: Promise<Reply>) => Promise.all([a, b]);
    const r = await receive([{ id: 'MEAT', qty: 1_000 }, { id: 'SALT', qty: 1_000 }]);
    const [a, b] = await pair(tryPrice(r, { 1: '100000' }), tryPrice(r, { 2: '110000' }, {}, kit!.storeKeeper));
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(refused(a.status === 409 ? a : b)).toEqual([409, 'INVENTORY_PRICE_CHANGED', { event_id: r }]);

    for (const fix of [undefined, { lines: [{ id: 'MEAT', qty: 900, from: 1 }] }]) {
      const s = await receive([{ id: 'MEAT', qty: 1_000 }]);
      const [p, u] = await pair(tryPrice(s, { 1: '100000' }), tryUndo(s, fix));
      // the undo asks nothing of the amounts; a correction that has not seen the new amount is told
      if (fix === undefined) expect([p.status, u.status]).toEqual([p.status === 200 ? 200 : 409, 200]);
      else expect([p.status, u.status].sort()).toEqual([200, 409]);
    }
    const t = await receive([{ id: 'MEAT', qty: 1_000 }]);
    await count({ MEAT: 5_000, SALT: 1_000 });
    const day = await closeSheetDay(kit!);
    const both = await pair(tryPrice(t, { 1: '100000' }), tryClose(day));
    expect(both.map((x) => x.status)).toEqual([200, 200]);
    rebuilds();
  });
});

// ================================================================================================ 76

describe('[08 #76] a correction keeps the amounts', () => {
  it('only the weight changed; the item changed; a row taken out; an amount and the bill total emptied: asked, then confirmed', async () => {
    await start();
    const first = await receive([{ id: 'MEAT', qty: 1_000, amount: '100000' }, { id: 'SALT', qty: 1_000, amount: '100000' }], { bill_total_minor: '200000' });
    await undo(first, { bill_total_minor: '200000', lines: [{ id: 'MEAT', qty: 1_100, amount: '100000', from: 1 }, { id: 'SALT', qty: 1_000, amount: '100000', from: 2 }] });
    const second = lastId('GoodsReceived');
    expect(payloadOf(second)).toMatchObject({ bill_total_minor: '200000', lines: [{ qty_stock_units: 1_100, price_total_minor: '100000' }, { price_total_minor: '100000' }] });

    const lost = async (r: Record<string, unknown> & { lines: L[] }) => refused(await tryUndo(second, r));
    expect(await lost({ bill_total_minor: '200000', lines: [{ id: 'MEAT', qty: 1_100, amount: '100000', from: 1 }] })).toEqual([409, 'INVENTORY_PRICE_LOST', { line_nos: [2], bill_total: false }]);
    expect(await lost({ lines: [{ id: 'MEAT', qty: 1_100, from: 1 }, { id: 'SALT', qty: 1_000, amount: '100000', from: 2 }] })).toEqual([409, 'INVENTORY_PRICE_LOST', { line_nos: [1], bill_total: true }]);
    // an older screen names no old line
    expect(await lost({ lines: [{ id: 'MEAT', qty: 1_100, amount: '100000' }, { id: 'SALT', qty: 1_000, amount: '100000' }] })).toEqual([409, 'INVENTORY_PRICE_LOST', { line_nos: [1, 2], bill_total: true }]);
    expect((await tryUndo(second, { lines: [{ id: 'MEAT', qty: 1, from: 3 }] })).status).toBe(400);
    expect((await tryUndo(second, { lines: [{ id: 'MEAT', qty: 1, from: 1 }, { id: 'SALT', qty: 1, from: 1 }] })).status).toBe(400);
    // the item was the wrong one: its amount goes along
    await undo(second, { confirm_price_removed: true, lines: [{ id: 'OIL', qty: 1_100, amount: '100000', from: 1 }, { id: 'SALT', qty: 1_000, from: 2 }] });
    expect(payloadOf(lastId('GoodsReceived'))).not.toHaveProperty('bill_total_minor');
    expect(cost('SALT')).toMatchObject({ avg_micro: null, unpriced_qty: 1_000 });
    rebuilds();
  });

  it('a form older than the last amount is told; the corrected one starts without a price event; a second correction', async () => {
    await start();
    const r = await receive([{ id: 'MEAT', qty: 1_000 }]);
    await priceIt(r, { 1: '100000' });
    const lines = (from: number, qty = 900): L[] => [{ id: 'MEAT', qty, amount: '100000', from }];
    expect(refused(await tryUndo(r, { lines: lines(1) }))).toEqual([409, 'INVENTORY_PRICE_CHANGED', { event_id: r }]);
    await undo(r, { seen_price_event_id: seen(r), lines: lines(1) });
    const next = lastId('GoodsReceived');
    expect(seen(next)).toBeNull();
    await undo(next, { lines: lines(1, 950) });
    expect(cost('MEAT')).toMatchObject({ on_hand: 950, unpriced_qty: 0 });
    rebuilds();
  });

  it('an unpriced receipt from an older screen is taken; a line that stays asks no rate question, a changed one does', async () => {
    await start();
    await undo(await receive([{ id: 'MEAT', qty: 1_000 }]), { lines: [{ id: 'MEAT', qty: 900 }] });
    const odd = await receive([{ id: 'OIL', qty: 1_000, amount: '700000', sure: true }, { id: 'SALT', qty: 1_000 }]);
    await undo(odd, { lines: [{ id: 'OIL', qty: 1_000, amount: '700000', from: 1 }, { id: 'SALT', qty: 900, from: 2 }] });
    expect(refused(await tryUndo(lastId('GoodsReceived'), { lines: [{ id: 'OIL', qty: 1_001, amount: '700000', from: 1 }, { id: 'SALT', qty: 900, from: 2 }] }))[1]).toBe('INVENTORY_LARGE_PRICE');
  });
});

// ================================================================================================ 77

describe('[08 #77] the sheet says that an amount was missing', () => {
  it('Monday\'s unpriced delivery on Tuesday\'s sheet, also after a priced one; gone with the amount', async () => {
    await start();
    await receive([{ id: 'MEAT', qty: 1_000, amount: '100000' }]);
    const open = await receive([{ id: 'MEAT', qty: 2_000 }]);
    const mon = await endDay({ MEAT: 3_000, SALT: 0 });
    expect([rowOf(mon, 'MEAT').unpriced_qty, rowOf(mon, 'SALT').unpriced_qty]).toEqual([2_000, undefined]);
    await nextDay();
    await receive([{ id: 'MEAT', qty: 1_000, amount: '110000' }]);
    const tue = await endDay({ MEAT: 4_000, SALT: 0 });
    expect(rowOf(tue, 'MEAT')).toMatchObject({ unpriced_qty: 2_000, variance_flag: 'ok' });
    await priceIt(open, { 1: '200000' });
    await nextDay();
    expect(rowOf(await endDay({ MEAT: 4_000, SALT: 0 }), 'MEAT')).not.toHaveProperty('unpriced_qty');
    rebuilds();
  });

  it('gone with the undo, and when a priced delivery comes to an empty stock; no note at the set price', async () => {
    await start();
    await receive([{ id: 'MEAT', qty: 1_000, amount: '100000' }]);
    const open = await receive([{ id: 'MEAT', qty: 2_000 }, { id: 'SALT', qty: 500 }]);
    expect([cost('MEAT')!.unpriced_qty, cost('SALT')!.unpriced_qty]).toEqual([2_000, 500]);
    await undo(open);
    expect(cost('MEAT')!.unpriced_qty).toBe(0);
    await receive([{ id: 'MEAT', qty: 2_000 }, { id: 'SALT', qty: 500 }]);
    const day = await endDay({ MEAT: 0, SALT: 500 });
    expect(rowOf(day, 'SALT')).toMatchObject({ unit_cost_source: 'menu' });
    expect(rowOf(day, 'SALT')).not.toHaveProperty('unpriced_qty');
    await nextDay();
    await receive([{ id: 'MEAT', qty: 1_000, amount: '100000' }]);
    expect(cost('MEAT')).toMatchObject({ unpriced_qty: 0, avg_micro: '100000000' });
    rebuilds();
  });
});

// ================================================================================================ 78

describe('[08 #78] GET /queries/receipts', () => {
  it('missing: oldest first, in pages, gone when priced or undone; all: newest first; one by its id; the one amount of each', async () => {
    await start();
    const a = await receive([{ id: 'MEAT', qty: 1_000 }], { supplier_name_freetext: 'Ali' });
    const b = await receive([{ id: 'MEAT', qty: 1_000, amount: '100000' }, { id: 'EGG', qty: 2, unit: 'crate' }], { bill_total_minor: '120000' }, kit!.manager);
    const c = await receive([{ id: 'MEAT', qty: 1_000, amount: '110000' }, { id: 'SALT', qty: 1_000, amount: '100000' }]);
    await count({ MEAT: 0, SALT: 0 });
    await closeSheetDay(kit!);
    await nextDay();
    const d = await receive([{ id: 'OIL', qty: 1_000 }]);

    const all = await receipts('?show=all');
    expect(all.receipts.map((r) => [r.event_id, r.amount_minor])).toEqual([[d, null], [c, '210000'], [b, '120000'], [a, null]]);
    const one = await receipts('?limit=2');
    expect([one.total, one.receipts.map((r) => r.event_id)]).toEqual([3, [a, b]]);
    const two = await receipts(`?limit=2&cursor=${one.next_cursor}`);
    expect([two.total, two.receipts.map((r) => r.event_id), two.next_cursor]).toEqual([3, [d], null]);
    expect((await receipts(`?show=all&limit=3&cursor=${(await receipts('?show=all&limit=3')).next_cursor}`)).receipts.map((r) => r.event_id)).toEqual([a]);
    expect((await read('/queries/receipts?cursor=zzz')).status).toBe(400);

    expect(one.receipts[0]).toMatchObject({ supplier: 'Ali', already_counted: false, price_event_id: null, priced_by_name: null, priced_at: null, reversible: true });
    // the keeper may not undo the manager's; the last delivery is never the receipt itself
    expect(one.receipts[1]).toMatchObject({ reversible: false, lines: [{ last_delivery: { price_total_minor: '110000' } }, { stock_item_id: 'EGG', stock_unit: 'piece', unit_name: 'crate', qty_num: 2, qty_den: 1, conv_num: 30, conv_den: 1, qty_stock_units: 60, last_delivery: null }] });
    expect((await receipts(`?event_id=${c}`)).receipts[0]!.lines.map((l) => l.last_delivery?.price_total_minor)).toEqual(['100000', undefined]);
    expect((await receipts('', kit!.manager)).receipts[1]!.reversible).toBe(true);

    await priceIt(a, { 1: '100000' });
    await undo(b, undefined, kit!.manager);
    const left = await receipts();
    expect([left.total, left.receipts.map((r) => r.event_id)]).toEqual([1, [d]]);
    expect((await receipts(`?event_id=${a}`)).receipts[0]).toMatchObject({ event_id: a, amount_minor: '100000', price_event_id: lastId('ReceiptPriced') });
    for (const id of [b, 'NOPE']) expect(await read(`/queries/receipts?event_id=${id}`)).toMatchObject({ status: 404, error: { code: 'INVENTORY_ENTRY_NOT_FOUND' } });
    await undo(d);
    expect(await receipts()).toEqual({ total: 0, receipts: [], next_cursor: null });
  });

  it('403 without the five; 7 statements for one receipt and for fifty (⚠️ 14 v0.3 I-2: + the bills, the lines of their suppliers, the names; ⚠️ 15 v0.3 I-3: + their orders)', async () => {
    await start();
    expect((await read('/queries/receipts', kit!.cashier)).status).toBe(403);
    await receive([{ id: 'MEAT', qty: 1_000 }]);
    const few = await read<ReceiptsResponse>('/queries/receipts?limit=50');
    for (let i = 1; i < 50; i += 1) await receive([{ id: 'MEAT', qty: 1_000 }, { id: 'SALT', qty: 1_000 }]);
    const many = await read<ReceiptsResponse>('/queries/receipts?limit=50');
    expect([few.data.receipts.length, few.statements, many.data.receipts.length, many.statements]).toEqual([1, 7, 50, 7]);
  });
});

// ================================================================================================ 79

describe('[08 #79] a bill whose goods are already counted', () => {
  const bill = (day: Day, lines: L[]) => tryReceive(lines, { counted_day_id: day.business_day_id });

  it('no sheet yet: that day\'s received and its rate, no recount asked, today\'s stock as it was', async () => {
    await start();
    await count({ MEAT: 20_000, SALT: 0 });
    const day = await closeSheetDay(kit!);
    const r = ok(await bill(day, [{ id: 'MEAT', qty: 20_000, amount: '1400000' }])); // before Start day
    expect((r.result as { lines: unknown[] }).lines).toMatchObject([{ todays_cost: { source: 'mwa', unit_cost_micro: '70000000' } }]);
    expect(cost('MEAT')).toMatchObject({ avg_micro: '70000000', on_hand: 20_000 });
    expect(payloadOf(lastId('GoodsReceived'))).toMatchObject({ business_day_id: day.business_day_id, already_counted: true });
    ok(await tryClose(day));
    expect(rowOf(day, 'MEAT')).toMatchObject({ received: 20_000, closing: 20_000 });
    expect(rowOf(day, 'MEAT').unreliable_reasons).toEqual(['baseline']);
    rebuilds();
  });

  it('with a sheet: its bytes, today\'s received and tomorrow\'s opening stay; undone while no sheet of its own is newer', async () => {
    await start();
    const day = await endDay({ MEAT: 20_000, SALT: 0 });
    const bytes = sheetBytes(day);
    await nextDay();
    ok(await bill(day, [{ id: 'MEAT', qty: 20_000, amount: '1400000' }]));
    const id = lastId('GoodsReceived');
    expect([rs('MEAT'), cost('MEAT')!.on_hand, sheetBytes(day)]).toEqual([700, 20_000, bytes]);
    expect((await dayView()).a_items.find((a) => a.stock_item_id === 'MEAT')!.received).toBe(0);
    const later = await endDay({ MEAT: 20_000, SALT: 0 });
    expect(rowOf(later, 'MEAT')).toMatchObject({ opening: 20_000, received: 0, variance_qty: 0 });
    // the later sheet never held it: a bill saved twice can still be taken back, and corrected to another item
    expect((await receipts('?show=all')).receipts[0]).toMatchObject({ already_counted: true, reversible: true });
    await undo(id, { lines: [{ id: 'SALT', qty: 20_000, amount: '1400000', from: 1 }] });
    expect(payloadOf(lastId('GoodsReceived'))).toMatchObject({ already_counted: true, business_day_id: day.business_day_id });
    expect([cost('MEAT')!.avg_micro, cost('SALT')!.on_hand]).toEqual([null, 0]);
    await undo(lastId('GoodsReceived'));
    rebuilds();
  });

  it('undo: refused once its own day\'s sheet holds it; taken with a later day\'s sheet and none of its own', async () => {
    await start();
    await count({ MEAT: 20_000, SALT: 0 });
    const day = await closeSheetDay(kit!);
    ok(await bill(day, [{ id: 'MEAT', qty: 1_000, amount: '70000' }]));
    const held = lastId('GoodsReceived');
    ok(await tryClose(day));
    expect(refused(await tryUndo(held))).toEqual([409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: day.business_day_id, reason: 'has_sheet' }]);
    expect((await receipts('?show=all')).receipts[0]!.reversible).toBe(false);
    await nextDay();
    await count({ MEAT: 20_000, SALT: 0 });
    const skipped = await closeSheetDay(kit!);
    await nextDay();
    await endDay({ MEAT: 20_000, SALT: 0 });
    ok(await bill(skipped, [{ id: 'MEAT', qty: 1_000, amount: '70000' }]));
    await undo(lastId('GoodsReceived'));
    rebuilds();
  });

  it('the day before was counted late: the rate enters as if typed on the day (5 kg at Rs 700 + 20 kg at Rs 1,000 → Rs 940)', async () => {
    await start();
    await receive([{ id: 'MEAT', qty: 5_000, amount: '350000' }]);
    const d1 = await closeSheetDay(kit!);
    await nextDay();
    await count({ MEAT: 5_000, SALT: 0 }, d1); // after d2 opened
    await count({ MEAT: 25_000, SALT: 0 });
    const d2 = await closeSheetDay(kit!);
    await nextDay();
    ok(await bill(d2, [{ id: 'MEAT', qty: 20_000, amount: '2000000' }]));
    expect([rs('MEAT'), cost('MEAT')!.on_hand]).toEqual([940, 25_000]);
    ok(await bill(d1, [{ id: 'SALT', qty: 100, amount: '10000' }])); // an older closed day
    rebuilds();
  });

  it('an item without a count is refused when it is counted daily, else it stands at its own time; the open day, an unknown one, both ids', async () => {
    await start((i) => (i.items.find((x) => x.stock_item_id === 'SALT')!.is_a_item = false));
    await count({ MEAT: 0 });
    const day = await closeSheetDay(kit!);
    publish();
    await openNextSheetDay(kit!);
    useInventory(inv);
    expect(refused(await bill(day, [{ id: 'MEAT', qty: 1_000 }, { id: 'SALT', qty: 1_000 }]))).toEqual([409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: day.business_day_id, reason: 'item_not_counted', stock_item_ids: ['SALT'] }]);
    ok(await bill(day, [{ id: 'OIL', qty: 1_000, amount: '100000' }]));
    expect((await dayView()).other_items.find((o) => o.stock_item_id === 'OIL')).toMatchObject({ received: 0, last_delivery: { business_date: day.business_date } });
    expect(refused(await bill(today(), [{ id: 'MEAT', qty: 1_000 }]))[2]).toEqual({ business_day_id: kit!.business_day_id, reason: 'day_open' });
    expect(refused(await bill({ ...day, business_day_id: 'NOPE' }, [{ id: 'MEAT', qty: 1_000 }]))[1]).toBe('BUSINESS_DAY_NOT_FOUND');
    expect((await tryReceive([{ id: 'MEAT', qty: 1_000 }], { counted_day_id: day.business_day_id, expected_open_day_id: kit!.business_day_id })).status).toBe(400);
    rebuilds();
  });

  it('the first count night, two items in one batch: neither average leaves the bill out', async () => {
    await start((i) => (i.prices = []));
    await count({ SALT: 2_000, MEAT: 1_000 });
    const day = await closeSheetDay(kit!);
    ok(await bill(day, [{ id: 'MEAT', qty: 1_000, amount: '70000' }, { id: 'SALT', qty: 2_000, amount: '20000' }]));
    expect([rs('MEAT'), rs('SALT')]).toEqual([700, 100]);
    rebuilds();
  });
});
