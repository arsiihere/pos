// 15 v0.4 O-38 to O-42 (tests T-21, T-22, T-23, T-26, T-29): `buying` in the owner document, through the real hub: the
// goods, bills and orders are written by the real commands. Every name and amount is invented.
import type { ReceiveGoodsPayload, SendPurchaseOrderPayload } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { foldOwnerDay } from '@pos/domain';
import { OwnerDaySchemaV1 } from '@pos/events';
import { buyingReader } from '../../src/owner-view/buying';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { stockReader } from '../../src/owner-view/stock';
import { addDays } from '../../src/purchase/today';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, STAFF, type Reply } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { KIT_STOCK, kitMenu } from '../inventory/fixtures/bills';
import { append, openDay } from '../voids/fixtures';
import { startSheetKit, SX, type SheetKit } from '../inventory/fixtures/sheet';

let kit: SheetKit;
let n = 0;
const db = () => kit.hub.deps.db;
beforeEach(async () => {
  kit = await startSheetKit();
  const entry = currentConfigEntry()!;
  const supplier = (supplier_id: string) => ({ supplier_id, name: `Supplier ${supplier_id}`, cadence: 'weekly', late_after_days: 7, active: true });
  swapBranchConfig({ ...entry, config: { ...entry.config, suppliers: ['A', 'B', 'C'].map(supplier) } as never });
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit.hub.close();
});

const good = async (route: string, type: string, payload: unknown): Promise<Record<string, unknown>> => {
  kit.hub.clock.advance(60_000);
  const r: Reply = await post(kit.hub, kit.storeKeeper, route, type, payload as never, `by-${(n += 1)}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result as Record<string, unknown>;
};
const today = () => kit.business_date;
const day = (d: number) => addDays(today(), d);
const seq = () => db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
const last = (id: string) => db().prepare('SELECT last_seq FROM purchase_orders WHERE order_id = ?').pluck().get(id) as number;
type RL = ReceiveGoodsPayload['lines'][number];
const kg = (q: number, rs?: number, stock_item_id: string = SX.beef): RL => ({ stock_item_id, unit_name: 'g', qty_num: q * 1000, qty_den: 1, confirm_large: true, ...(rs === undefined ? {} : { price_total_minor: String(rs * 100), confirm_large_price: true }) });
const goods = async (supplier_id: string | null, lines: RL[], more: Record<string, unknown> = {}): Promise<string> => {
  await good('receive-goods', 'ReceiveGoods', { lines, ...(supplier_id === null ? {} : { supplier_id, settle: 'later' }), ...more });
  return db().prepare("SELECT event_id FROM events WHERE event_type = 'GoodsReceived' ORDER BY seq DESC LIMIT 1").pluck().get() as string;
};
const bad = (q: number, charged: boolean) => ({ refused: [{ stock_item_id: SX.beef, unit_name: 'g', qty_num: q * 1000, qty_den: 1, charged }] });
const order = (order_id: string, supplier_id: string, due_date: string, q = 12, more: Partial<SendPurchaseOrderPayload> = {}) =>
  good('send-purchase-order', 'SendPurchaseOrder', { order_id, supplier_id, due_date, lines: [{ order_line_id: `${order_id}-1`, stock_item_id: SX.beef, stock_unit: 'g', qty: q * 1000, proposed_qty: null }], as_of_seq: seq(), by: 'phone', confirm_changed: true, ...more });
const pick = (order_id: string, rest?: Record<string, unknown>) => ({ purchase: { orders: [{ order_id, seen_seq: last(order_id) }], ...(rest === undefined ? {} : { rest }) } });
const nextDay = async () => {
  const entry = currentConfigEntry()!;
  append(kit.hub, [{ stream_type: 'hub', stream_id: kit.hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: STAFF.manager });
  kit.hub.clock.advance(86_400_000);
  openDay(kit.hub, { menu: kitMenu(), stock: KIT_STOCK });
  swapBranchConfig(entry);
  kit.business_date = addDays(kit.business_date, 1);
};
const warn = vi.fn();
const read = (to = today()) => buyingReader({ warn } as never)(db(), branchConfig()!, to)!;
const beef = (to?: string) => read(to).items.find((i) => i.stock_item_id === SX.beef);
const of = (supplier_id: string, to?: string) => beef(to)?.suppliers.find((s) => s.supplier_id === supplier_id);

describe('[15 v0.4 O-39, O-40] the deliveries', () => {
  it('two suppliers of one item: what was asked, came, was bad; one supplier alone is not in the list', async () => {
    await goods('A', [kg(6, 10_500)]);
    expect(read()).toEqual({ to: today(), items: [] });
    await goods('A', [kg(4, 7_500)]);
    await goods('C', [kg(3, 6_800)], bad(1, true));
    await goods('B', [kg(2, 4_000)], bad(1, false));
    await goods(null, [kg(1, 1_000)]);
    expect(beef()).toMatchObject({ stock_unit: 'g', no_supplier: 1 });
    expect(of('A')).toMatchObject({ deliveries: 2, amount_minor: 1_800_000, came_qty: 10_000, good_qty: 10_000, last: { business_date: today(), amount_minor: 750_000, qty: 4000 } });
    expect(of('C')).toMatchObject({ came_qty: 4000, good_qty: 3000, bad_charged_qty: 1000, bad_not_charged_qty: 0, last: { qty: 4000 } });
    expect(of('B')).toMatchObject({ came_qty: 2000, good_qty: 2000, bad_charged_qty: 0, bad_not_charged_qty: 1000 });
  });

  it('money back for the bad goods, and its undo; a price let off', async () => {
    await goods('A', [kg(1, 1_000)]);
    const receipt = await goods('C', [kg(3, 6_800)], bad(1, true));
    const bill_id = db().prepare('SELECT bill_id FROM supplier_bills WHERE receipt_event_id = ?').pluck().get(receipt) as string;
    const reduce = (rs: number, reason: string) => good('reduce-supplier-bill', 'ReduceSupplierBill', { bill_id, amount_minor: rs * 100, reason, date: today(), note: 'x' });
    await reduce(850, 'sent_back');
    expect(of('C')).toMatchObject({ amount_minor: 680_000, back_minor: 85_000, bad_charged_qty: 500, let_off_minor: 0 });
    await reduce(100, 'let_off');
    expect(of('C')).toMatchObject({ back_minor: 85_000, let_off_minor: 10_000 });
  });

  it('no amount yet, undone, another supplier since, day 30 and 31', async () => {
    await goods('A', [kg(2)]);
    const wrong = await goods('B', [kg(2, 3_000)]);
    expect(of('A')).toMatchObject({ deliveries: 0, unpriced: 1, amount_minor: 0, last: null });
    await good('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id: wrong, supplier_id: 'C', note: 'theirs' });
    expect(beef()!.suppliers.map((s) => s.supplier_id)).toEqual(['A', 'C']);
    expect(beef(day(29))?.suppliers).toHaveLength(2);
    expect(beef(day(30))).toBeUndefined();
    await good('reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: wrong, note: 'x' });
    expect(beef()).toBeUndefined();
  });

  it('typed in a unit the item no longer has: not there', async () => {
    await goods('A', [kg(1, 1_000)]);
    await goods('B', [kg(1, 1_000)]);
    const entry = currentConfigEntry()!;
    const inventory = entry.config.inventory as { items: Array<{ stock_item_id: string }> };
    swapBranchConfig({ ...entry, config: { ...entry.config, inventory: { ...inventory, items: inventory.items.map((i) => (i.stock_item_id === SX.beef ? { ...i, stock_unit: 'piece' } : i)) } } as never });
    expect(beef()).toBeUndefined();
  });
});

describe('[15 v0.4 O-42] the orders', () => {
  it('in full, late, short, not yet due; and one nobody answered', async () => {
    await goods('B', [kg(1, 1_000)]);
    const first = today();
    await order('P1', 'A', first);
    await goods('A', [kg(12, 12_000)], pick('P1'));
    await order('P2', 'A', first);
    await goods('A', [kg(7, 7_000)], pick('P2'));
    await order('P3', 'A', first, 10);
    await goods('A', [kg(8, 8_000)], pick('P3', { close: 'had_none' }));
    await order('P4', 'A', first);
    expect(of('A')).toMatchObject({ orders: 2, short: 1, late: 0, no_answer: 0 });
    await nextDay();
    await goods('A', [kg(5, 5_000)], pick('P2'));
    expect(of('A')).toMatchObject({ orders: 3, short: 1, late: 1, no_answer: 1 });
  });

  it('asked for another day before it: that day counts; on the day itself it does not', async () => {
    await goods('B', [kg(1, 1_000)]);
    await order('P1', 'A', day(2));
    await good('move-purchase-order', 'MovePurchaseOrder', { order_id: 'P1', due_date: day(3), seen_seq: last('P1') });
    await order('P2', 'C', day(0));
    await good('move-purchase-order', 'MovePurchaseOrder', { order_id: 'P2', due_date: day(3), seen_seq: last('P2') });
    for (let i = 0; i < 3; i += 1) await nextDay();
    await goods('A', [kg(12, 12_000)], pick('P1'));
    await goods('C', [kg(12, 12_000)], pick('P2'));
    expect([of('A'), of('C')]).toMatchObject([{ orders: 1, late: 0, short: 0 }, { orders: 1, late: 1, short: 0 }]);
  });

  it('a supplier who was asked and never came has a row without a rate', async () => {
    await goods('B', [kg(1, 1_000)]);
    await order('P1', 'A', today());
    await good('close-purchase-order-lines', 'ClosePurchaseOrderLines', { order_id: 'P1', line_ids: ['P1-1'], reason: 'had_none', seen_seq: last('P1') });
    expect(of('A')).toMatchObject({ deliveries: 0, came_qty: 0, last: null, orders: 1, short: 1 });
  });
});

it('[O-38, T-29] 3 statements whatever there is, none while nothing happened; it writes nothing; a failure leaves the day alone', async () => {
  await goods('A', [kg(1, 1_000)]);
  await goods('B', [kg(1, 1_000)]);
  const before = seq();
  const reader = buyingReader({ warn } as never);
  const counted = statementCounter(db());
  reader(db(), branchConfig()!, today());
  const first = counted.count;
  reader(db(), branchConfig()!, today());
  expect([first, counted.count - first]).toEqual([4, 1]);
  expect(seq()).toBe(before);
  expect(reader({ prepare: () => { throw new Error('x'); } } as never, branchConfig()!, today())).toBeUndefined();
  expect(warn).toHaveBeenCalled();
});

describe('[15 v0.4 T-26, O-38] in the document of the day', () => {
  const doc = async (business_day_id: string, buying = buyingReader({ warn } as never), stock = stockReader({ warn } as never)) => {
    const { deps, clock } = kit.hub;
    const r = await readOwnerInputs(deps.ownerReadDb, branchConfig()!, business_day_id, { now: clock.branchNow(), utc_offset_ms: 0, buying, stock, day: deps.state.get().business_day });
    return OwnerDaySchemaV1.parse(JSON.parse(JSON.stringify(foldOwnerDay(r!.inputs))));
  };
  const newest = () => db().prepare("SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1").pluck().get() as string;

  it('the newest day carries both, ids and numbers only; an older one none; one that could not be read leaves the day\'s money', async () => {
    await goods('A', [kg(6, 10_500)]);
    await goods('B', [kg(2, 4_000)]);
    const was = newest();
    const d = await doc(was);
    expect(d.buying!.items).toHaveLength(1);
    expect(d.stock!.items.map((i) => i.stock_item_id)).toContain(SX.beef);
    expect(JSON.stringify([d.buying, d.stock])).not.toMatch(/Supplier |"name"|phone/);
    const none = await doc(was, () => undefined, async () => undefined);
    expect(none).toEqual({ ...d, buying: undefined, stock: undefined });
    await nextDay();
    expect(await doc(was)).not.toHaveProperty('buying');
    expect(await doc(was)).not.toHaveProperty('stock');
    expect(await doc(newest())).toHaveProperty('stock');
  });
});
