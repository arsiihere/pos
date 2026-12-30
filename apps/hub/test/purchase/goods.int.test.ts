// 15 v0.3 §3.4 (O-18 – O-29), §9 (T-10 – T-16): goods against orders through the real hub. Names and amounts are invented.
import type { OrderNeedsResponse, PosEvent, PurchaseOrderResponse, PurchaseOrdersResponse, ReceiptsResponse, ReceiveGoodsPayload, SendPurchaseOrderPayload, SupplierStatementResponse } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { deliveriesReader } from '../../src/owner-view/deliveries';
import { PURCHASE_TABLES, purchaseProjection } from '../../src/purchase/projection';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { startSheetKit, SX, type SheetKit } from '../inventory/fixtures/sheet';

let kit: SheetKit;
let n = 0;
const db = () => kit.hub.deps.db;
const SUPPLIERS = [
  { supplier_id: 'A', name: 'Karim Meat', cadence: 'weekly', late_after_days: 7, active: true },
  { supplier_id: 'B', name: 'Lahore Dairy', cadence: 'daily', late_after_days: null, active: true },
];
function useSuppliers(suppliers = SUPPLIERS): void {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, suppliers } as never });
}
beforeEach(async () => {
  kit = await startSheetKit();
  useSuppliers();
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit.hub.close();
});

const send = (route: string, type: string, payload: unknown, who: Who = kit.storeKeeper): Promise<Reply> => {
  kit.hub.clock.advance(60_000);
  return post(kit.hub, who, route, type, payload as never, `pg-${(n += 1)}`);
};
const good = async (r: Promise<Reply>): Promise<Record<string, unknown>> => {
  const got = await r;
  expect(got.status, JSON.stringify(got.error)).toBe(200);
  return got.result as Record<string, unknown>;
};
const bad = async (r: Promise<Reply>): Promise<{ code: string; details?: Record<string, unknown> }> => {
  const got = await r;
  expect(got.status).not.toBe(200);
  return got.error as never;
};
const get = async <T>(path: string, who: Who = kit.storeKeeper): Promise<T> => {
  const res = await kit.hub.app.inject({ method: 'GET', url: `/queries/${path}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
};
const ids = async (state: string): Promise<string[]> => (await get<PurchaseOrdersResponse>(`purchase-orders?state=${state}`)).orders.map((o) => o.order_id);
const one = async (id: string) => get<PurchaseOrderResponse>(`purchase-order?order_id=${id}`);
const lineOf = async (id: string, i = 0) => {
  const l = (await one(id)).order.lines[i]!;
  return [l.arrived, l.rest, l.closed_reason];
};
const last = (id: string) => db().prepare('SELECT last_seq FROM purchase_orders WHERE order_id = ?').pluck().get(id) as number;
const seq = () => db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
const plus = (days: number) => new Date(Date.parse(`${kit.business_date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const payload = (event_id: string) => JSON.parse(db().prepare('SELECT payload FROM events WHERE event_id = ?').pluck().get(event_id) as string) as Record<string, unknown> & { lines: Array<Record<string, unknown>> };
const newest = () => db().prepare(`SELECT event_id FROM events WHERE event_type = 'GoodsReceived' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
const stock = (id: string) => db().prepare(`SELECT COALESCE(SUM(qty_stock_units), 0) FROM inventory_moves WHERE stock_item_id = ? AND move = 'received' AND reversed = 0`).pluck().get(id);
const tables = () => Object.fromEntries(PURCHASE_TABLES.map((t) => [t, db().prepare(`SELECT * FROM ${t} `).all().map((r) => JSON.stringify(r)).sort()]));

type OL = SendPurchaseOrderPayload['lines'][number];
const beefLine = (id: string, kg = 12, rate: number | null = 170_000): OL => ({ order_line_id: `${id}-1`, stock_item_id: SX.beef, stock_unit: 'g', qty: kg * 1000, proposed_qty: null, ...(rate === null ? {} : { rate_minor: rate, rate_per: 'kg' as const }) });
const eggLine = (id: string, qty = 24): OL => ({ order_line_id: `${id}-2`, stock_item_id: SX.anday, stock_unit: 'piece', qty, proposed_qty: null });
const order = (order_id: string, more: Partial<SendPurchaseOrderPayload> = {}) =>
  good(send('send-purchase-order', 'SendPurchaseOrder', { order_id, supplier_id: 'A', due_date: plus(0), lines: [beefLine(order_id)], as_of_seq: seq(), by: 'phone', confirm_changed: true, ...more }));

type RL = ReceiveGoodsPayload['lines'][number];
const kg = (stock_item_id: string, q: number, rs?: number): RL => ({ stock_item_id, unit_name: 'g', qty_num: q * 1000, qty_den: 1, confirm_large: true, ...(rs === undefined ? {} : { price_total_minor: String(rs * 100), confirm_large_price: true }) });
const eggs = (q: number): RL => ({ stock_item_id: SX.anday, unit_name: 'piece', qty_num: q, qty_den: 1, confirm_large: true });
const pick = (...order_ids: string[]) => ({ orders: order_ids.map((order_id) => ({ order_id, seen_seq: last(order_id) })) });
const goods = (lines: RL[], more: Record<string, unknown> = {}) => send('receive-goods', 'ReceiveGoods', { lines, supplier_id: 'A', settle: 'later', ...more });
const undo = (event_id: string, replacement?: Record<string, unknown>) => send('reverse-inventory-entry', 'ReverseInventoryEntry', { event_id, note: 'typed wrong', ...(replacement === undefined ? {} : { replacement }) });

describe('goods for an order [O-18, O-19, O-21, O-24; T-10, T-11]', () => {
  it('12 at 1,700, 11 came for 19,250: the rest stays, for tomorrow; stock, debt and the order know the same goods', async () => {
    await order('P1');
    await good(goods([kg(SX.beef, 11, 19_250)], { purchase: pick('P1') }));
    const { order: o, deliveries } = await one('P1');
    expect(o).toMatchObject({ state: 'part', late: false, due_date: plus(1), lines: [{ qty: 12_000, arrived: 11_000, rest: 1_000 }] });
    expect(deliveries).toMatchObject([{ lines: [{ order_line_id: 'P1-1', qty: 11_000, came: 11_000, charged: 11_000, price_total_minor: 1_925_000 }], refused: [] }]);
    expect(deliveries[0]!.by_name).toEqual(expect.any(String));
    expect(stock(SX.beef)).toBe(11_000);
    expect(db().prepare('SELECT amount_minor FROM supplier_bills').pluck().all()).toEqual([1_925_000]);
    const [receipt] = (await get<ReceiptsResponse>(`receipts?event_id=${newest()}`)).receipts;
    expect(receipt).toMatchObject({ purchase: { orders: [{ order_id: 'P1', order_no: 1 }], after: null }, refused: [] });
  });
  it('the rest: another day, or the end of it, in the same step; a later own day is kept; at most 2 % is all of it', async () => {
    await order('P1');
    await good(goods([kg(SX.beef, 7)], { purchase: { ...pick('P1'), rest: { due_date: plus(4) } } }));
    expect((await one('P1')).order.due_date).toBe(plus(4));
    await good(goods([kg(SX.beef, 1)], { purchase: pick('P1') }));
    expect((await one('P1')).order.due_date).toBe(plus(4));
    await good(goods([kg(SX.beef, 2)], { purchase: { ...pick('P1'), rest: { close: 'had_none' } } }));
    expect((await one('P1')).order).toMatchObject({ state: 'done', lines: [{ arrived: 10_000, rest: 0, closed_reason: 'had_none' }] });
    await order('P2');
    await good(goods([kg(SX.beef, 11.8)], { purchase: pick('P2') }));
    expect((await one('P2')).order).toMatchObject({ state: 'done', due_date: plus(0), lines: [{ arrived: 11_800, rest: 0, closed_reason: null }] });
    await order('P3');
    expect(await bad(goods([kg(SX.beef, 1)], { purchase: { ...pick('P3'), rest: { due_date: plus(-1) } } }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(goods([kg(SX.beef, 1)], { purchase: { ...pick('P3'), rest: { close: 'came' } } }))).toMatchObject({ code: 'VALIDATION_FAILED' });
  });
  it('13 of 12 is one kg more; an item nobody ordered stands on the order without a line', async () => {
    const entry = currentConfigEntry()!;
    const inventory = entry.config.inventory as { items: Array<{ stock_item_id: string; name: string }> };
    swapBranchConfig({ ...entry, config: { ...entry.config, inventory: { ...inventory, items: inventory.items.map((x) => (x.stock_item_id === SX.anday ? { ...x, name: 'Eggs' } : x)) } } as never });
    await order('P1');
    await good(goods([kg(SX.beef, 13), eggs(30)], { purchase: pick('P1') }));
    const { order: o, deliveries } = await one('P1');
    expect(o).toMatchObject({ state: 'done', lines: [{ arrived: 13_000, rest: 0 }] });
    expect(deliveries[0]!.lines.map((l) => [l.order_line_id, l.stock_item_id, l.qty])).toEqual([['P1-1', SX.beef, 13_000], [null, SX.anday, 30]]);
    expect(deliveries[0]!.lines[1]!.name).toBe('Eggs'); // QA P8B-37
  });
  it('one delivery for two orders, one of them closed 2 short: 7 kg fills 2 and 5', async () => {
    await order('P1');
    await good(goods([kg(SX.beef, 10)], { purchase: { ...pick('P1'), rest: { close: 'had_none' } } }));
    await order('P2', { due_date: plus(2), lines: [beefLine('P2', 5)] });
    expect(await ids('receive')).toEqual(['P1', 'P2']);
    await good(goods([kg(SX.beef, 7)], { purchase: pick('P2', 'P1') }));
    expect(payload(newest())['purchase']).toEqual({ orders: ['P1', 'P2'] });
    expect([await lineOf('P1'), await lineOf('P2')]).toEqual([[12_000, 0, null], [5_000, 0, null]]);
  });
  it('goods for a closed line open it again with what is left', async () => {
    await order('P1');
    await good(goods([kg(SX.beef, 5)], { purchase: { ...pick('P1'), rest: { close: 'elsewhere' } } }));
    await good(goods([kg(SX.beef, 2)], { purchase: pick('P1') }));
    expect(await lineOf('P1')).toEqual([7_000, 5_000, null]);
    expect((await one('P1')).order.due_date).toBe(plus(1));
  });
  it('refused: an unknown order, one of another supplier, one that waits, without a supplier; after goods no new version', async () => {
    await order('P1');
    expect(await bad(goods([kg(SX.beef, 1)], { purchase: { orders: [{ order_id: 'NONE', seen_seq: 1 }] } }))).toMatchObject({ code: 'PURCHASE_ORDER_NOT_FOUND' });
    expect(await bad(goods([kg(SX.beef, 1)], { purchase: pick('P1'), supplier_id: 'B' }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(send('receive-goods', 'ReceiveGoods', { lines: [kg(SX.beef, 1)], purchase: pick('P1') }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    await good(goods([kg(SX.beef, 1)], { purchase: pick('P1') }));
    expect(await bad(send('send-purchase-order', 'SendPurchaseOrder', { order_id: 'P1', supplier_id: 'A', due_date: plus(1), lines: [beefLine('P1', 9)], as_of_seq: seq(), by: 'phone', replaces_seen_seq: last('P1') }))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED' });
  });
  it('[S-1] a supplier switched off since: its sent order can still come, a new delivery cannot', async () => {
    await order('P1');
    useSuppliers(SUPPLIERS.map((s) => (s.supplier_id === 'A' ? { ...s, active: false } : s)));
    await good(goods([kg(SX.beef, 12)], { purchase: pick('P1') }));
    expect(await bad(goods([eggs(12)]))).toMatchObject({ code: 'SUPPLIER_INACTIVE' });
  });
});

describe('two tablets, and an order not picked [O-22, O-23; T-12]', () => {
  it('the second hears that something came; nothing is written twice', async () => {
    await order('P1');
    const purchase = pick('P1');
    await good(goods([kg(SX.beef, 12)], { purchase }));
    expect(await bad(goods([kg(SX.beef, 12)], { purchase }))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED', details: { order_id: 'P1', last_seq: last('P1') } });
    expect(stock(SX.beef)).toBe(12_000);
  });
  it('goods of an open order without saying so: asked; separate: not asked, and the order stays open', async () => {
    await order('P1');
    expect(await bad(goods([kg(SX.beef, 12)]))).toMatchObject({ code: 'PURCHASE_ORDER_OPEN', details: { orders: [{ order_id: 'P1', order_no: 1, due_date: plus(0), last_seq: last('P1') }] } });
    await good(goods([eggs(12)]));
    await good(goods([kg(SX.beef, 3)], { purchase: { separate: true } }));
    expect(await lineOf('P1')).toEqual([0, 12_000, null]);
    // it is known not to be of this order: the Order page does not ask "is it order 1?" either
    const open = (await get<OrderNeedsResponse>(`order-needs?until=${plus(1)}`)).open_lines;
    expect(open.map((l) => l.came)).toEqual([null]);
  });
});

describe('an order made afterwards [O-20; T-13]', () => {
  it('takes the next number, stands on the delivery alone, and is never on the way', async () => {
    await order('P1', { lines: [eggLine('P1')] });
    expect(await good(goods([kg(SX.beef, 3)]))).toMatchObject({ after_order_no: 2 }); // the saved line names it
    expect(payload(newest())['purchase']).toEqual({ after: { order_id: expect.any(String) as string, order_no: 2 } });
    await good(send('receive-goods', 'ReceiveGoods', { lines: [kg(SX.beef, 1)] })); // no supplier
    expect(payload(newest())['purchase']).toMatchObject({ after: { order_no: 3 } });
    expect(await order('P2', { supplier_id: 'B' })).toMatchObject({ order_no: 4 });
    expect([await ids('open'), await ids('did_not_come'), await ids('done')]).toEqual([['P1', 'P2'], [], []]);
    expect((await get<ReceiptsResponse>(`receipts?event_id=${newest()}`)).receipts[0]!.purchase).toMatchObject({ orders: [], after: { order_no: 3 } });
  });
});

describe('bad goods [O-26, O-27; T-14]', () => {
  const kilo = (q: number, charged: boolean) => [{ stock_item_id: SX.beef, unit_name: 'g', qty_num: q * 1000, qty_den: 1, charged }];
  it('4 came, 1 bad and not charged: 3 in stock at 1,700; charged: 3 in stock for 6,800, and no rate is called dearer', async () => {
    await order('P1', { lines: [beefLine('P1', 4)] });
    await good(goods([kg(SX.beef, 3, 5_100)], { purchase: pick('P1'), refused: kilo(1, false) }));
    expect(stock(SX.beef)).toBe(3_000);
    expect(await lineOf('P1')).toEqual([3_000, 1_000, null]);
    expect((await one('P1')).deliveries[0]).toMatchObject({ lines: [{ came: 3_000, charged: 3_000 }], refused: [{ stock_item_id: SX.beef, qty: 1_000, charged: false }] });
    await good(goods([kg(SX.beef, 3, 6_800)], { purchase: { separate: true }, refused: kilo(1, true) }));
    expect(stock(SX.beef)).toBe(6_000);
    expect(db().prepare('SELECT charged_qty FROM inventory_moves ORDER BY seq').pluck().all()).toEqual([null, 4_000]);
    const day = (await get<{ receipts: ReceiptsResponse['receipts'] }>('receipts?show=all')).receipts;
    expect(day.map((r) => r.refused)).toMatchObject([[{ qty_stock_units: 1_000, charged: true, unit_name: 'g' }], [{ charged: false }]]);
    // O-28: the bills say it too, so nobody takes it off again
    const page = await get<SupplierStatementResponse>(`supplier-statement?supplier_id=A&from=${plus(-7)}&to=${plus(0)}`, kit.manager);
    expect(page.bills.map((b) => b.refused).sort((a, b) => Number(a[0]!.charged) - Number(b[0]!.charged))).toMatchObject([[{ stock_unit: 'g', qty: 1_000, charged: false }], [{ qty: 1_000, charged: true }]]);
    const warned: unknown[] = [];
    const owner = await deliveriesReader({ warn: (x: unknown) => void warned.push(x) } as never)(db(), currentConfigEntry()!.config);
    expect(warned).toEqual([]);
    expect(owner!.items.find((i) => i.stock_item_id === SX.beef)).toMatchObject({ newest: { amount_minor: 680_000, qty_stock_units: 3_000, billed_qty: 4_000 }, before: { qty_stock_units: 3_000 } });
    expect(owner!.items.find((i) => i.stock_item_id === SX.beef)!.before).not.toHaveProperty('billed_qty');
  });
  it('the wrong-rate question goes by what was charged', async () => {
    await good(goods([kg(SX.beef, 4, 6_800)]));
    const line = { ...kg(SX.beef, 1, 6_800), confirm_large_price: undefined };
    expect(await bad(goods([line]))).toMatchObject({ code: 'INVENTORY_LARGE_PRICE' });
    await good(goods([line], { refused: kilo(3, true), confirm_same: true }));
  });
  it('charged needs a good line of it; an unknown item is refused', async () => {
    expect(await bad(goods([eggs(12)], { refused: kilo(1, true) }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    await good(goods([eggs(12)], { refused: kilo(1, false) }));
    expect(stock(SX.beef)).toBe(0);
    expect(await bad(goods([eggs(12)], { refused: [{ ...kilo(1, false)[0], stock_item_id: 'GONE' }] }))).toMatchObject({ code: 'STOCK_ITEM_NOT_FOUND' });
  });
});

describe('correction and undo [O-29; T-15]', () => {
  it('undone: the rest is open again, closed or not; corrected: the order stays and is filled anew', async () => {
    await order('P1');
    await good(goods([kg(SX.beef, 7)], { purchase: { ...pick('P1'), rest: { close: 'had_none' } } }));
    await good(undo(newest(), { lines: [{ ...kg(SX.beef, 6), from_line_no: 1 }] }));
    expect(await lineOf('P1')).toEqual([6_000, 0, 'had_none']);
    expect(payload(newest())['purchase']).toEqual({ orders: ['P1'] });
    await good(undo(newest()));
    expect(await lineOf('P1')).toEqual([0, 12_000, null]);
    expect((await one('P1')).deliveries).toEqual([]);
  });
  it('corrected with bad goods kept, then taken away', async () => {
    await good(goods([kg(SX.beef, 3, 6_800)], { refused: [{ stock_item_id: SX.beef, unit_name: 'g', qty_num: 1_000, charged: true }] }));
    const after = payload(newest())['purchase'];
    await good(undo(newest(), { lines: [{ ...kg(SX.beef, 2, 6_800), from_line_no: 1 }] }));
    expect(payload(newest())).toMatchObject({ purchase: after, refused: [{ qty_stock_units: 1_000, charged: true }] });
    await good(undo(newest(), { lines: [{ ...kg(SX.beef, 2, 6_800), from_line_no: 1 }], refused: [] }));
    expect(payload(newest())).not.toHaveProperty('refused');
  });
  it('moved to another order, and to none', async () => {
    await order('P1');
    await order('P2', { lines: [beefLine('P2', 5)], due_date: plus(3) });
    await good(goods([kg(SX.beef, 5)], { purchase: pick('P1') }));
    const lines = [{ ...kg(SX.beef, 5), from_line_no: 1 }];
    await good(undo(newest(), { lines, purchase: pick('P2') }));
    expect([await lineOf('P1'), await lineOf('P2')]).toEqual([[0, 12_000, null], [5_000, 0, null]]);
    await good(undo(newest(), { lines, purchase: { separate: true } }));
    expect(await lineOf('P2')).toEqual([0, 5_000, null]);
    expect(payload(newest())['purchase']).toMatchObject({ after: { order_no: 3 } });
    await good(undo(newest(), { lines, purchase: pick('P1') }));
    expect(await lineOf('P1')).toEqual([5_000, 7_000, null]);
  });
  it('the supplier was another one: by a correction or on the supplier page, the old order waits again', async () => {
    await order('P1');
    await good(goods([kg(SX.beef, 12)], { purchase: pick('P1') }));
    await good(undo(newest(), { lines: [{ ...kg(SX.beef, 12), from_line_no: 1 }], supplier_id: 'B' }));
    expect(await lineOf('P1')).toEqual([0, 12_000, null]);
    expect(payload(newest())['purchase']).toMatchObject({ after: { order_no: 2 } });

    await good(goods([kg(SX.beef, 12)], { purchase: pick('P1') }));
    await good(undo(newest(), { lines: [{ ...kg(SX.beef, 11), from_line_no: 1 }] })); // its bill keeps the first delivery's id
    const bill_id = db().prepare('SELECT bill_id FROM supplier_bills WHERE receipt_event_id = ?').pluck().get(newest()) as string;
    expect(bill_id).not.toBe(newest());
    kit.hub.deps.writer.run((tx) => tx.append([{ stream_type: 'supplier', stream_id: 'M1', event_type: 'DeliverySupplierChanged', schema_version: 1, payload: { entry_id: 'M1', bill_id, from_supplier_id: 'A', supplier_id: 'B', settle: null }, occurred_at: kit.hub.clock.branchNow(), actor_id: kit.storeKeeper.staffId, device_id: kit.storeKeeper.deviceId } as never]));
    expect(await lineOf('P1')).toEqual([0, 12_000, null]);
  });
  it('a rebuild gives the same tables', async () => {
    await order('P1');
    await good(goods([kg(SX.beef, 7), eggs(6)], { purchase: { ...pick('P1'), rest: { close: 'had_none' } }, refused: [{ stock_item_id: SX.beef, unit_name: 'g', qty_num: 500, charged: true }] }));
    await good(undo(newest(), { lines: [{ ...kg(SX.beef, 6), from_line_no: 1 }] }));
    await good(goods([kg(SX.beef, 1)], { purchase: { separate: true } }));
    const was = tables();
    const p = purchaseProjection();
    p.reset!(db());
    expect(tables()).not.toEqual(was);
    for (const e of db().prepare('SELECT * FROM events ORDER BY seq').all() as Array<PosEvent & { payload: unknown }>)
      if (p.eventTypes.includes(e.event_type)) p.apply(db(), { ...e, payload: JSON.parse(e.payload as unknown as string) as PosEvent['payload'] }, 'catchup');
    expect(tables()).toEqual(was);
  });
});

describe('ordered, did not come [O-24; T-16]', () => {
  it('late ones and those closed short; not what came without its order', async () => {
    await order('P1', { due_date: plus(2) });
    await order('P2');
    await good(send('close-purchase-order-lines', 'ClosePurchaseOrderLines', { order_id: 'P2', line_ids: ['P2-1'], reason: 'elsewhere', seen_seq: last('P2') }));
    await order('P3');
    await good(send('close-purchase-order-lines', 'ClosePurchaseOrderLines', { order_id: 'P3', line_ids: ['P3-1'], reason: 'came', seen_seq: last('P3') }));
    expect(await ids('did_not_come')).toEqual(['P2']);
    db().prepare('UPDATE purchase_orders SET due_date = ? WHERE order_id = ?').run(plus(-1), 'P1');
    expect(await ids('did_not_come')).toEqual(['P1', 'P2']);
    expect(await ids('receive')).toEqual(['P1', 'P2']);
  });
});
