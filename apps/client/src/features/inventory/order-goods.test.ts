import { describe, expect, it } from 'vitest';
import { order } from '../purchase/test-fixtures';
import { billView, boxesOf, goodOf, goodsOfReceipt, isOut } from './bill';
import type { Line, PickedOrder, ReceiveForm, UndoForm } from './draft';
import { buildReceive, buildReplacement, type FormItem } from './forms';
import { atOrderRates, chargedStock, differenceOf, goodStock, leftOf, offItems, orderedItems, pickedOf, restDay, outside, unwritten, withOrders, withRoom } from './order-goods';
import { lastTime, receipt, receiptLine } from './test-fixtures';

// 15 v0.3 §3.4 (O-18 – O-27, O-29): goods against orders, without a screen. Every name and amount is invented.

const KG = [{ unit_name: 'g', num: '1', den: '1' }, { unit_name: 'kg', num: '1000', den: '1' }];
const thing = (stock_item_id: string, name: string, over: Partial<FormItem> = {}): FormItem => ({ stock_item_id, name, stock_unit: 'g', units: KG, track_piece_count: false, last_delivery: null, ...over }) as FormItem;
const ITEMS = [thing('CH', 'Chicken', { last_delivery: lastTime(1_600, 1_000) }), thing('TI', 'Tissue', { stock_unit: 'piece', units: [{ unit_name: 'piece', num: '1', den: '1' }, { unit_name: 'dozen', num: '12', den: '1' }] }), thing('SA', 'Salt')];
const FORM: ReceiveForm = { kind: 'receive', supplier: 'Karim Traders', supplier_id: 'KT', lines: [{ stock_item_id: '', unit: '', qty: '', pieces: '', price: '' }], total: '', day: null } as ReceiveForm;
const unit = (id: string): string => (id === 'TI' ? 'piece' : 'kg');
const row = (over: Partial<Line> = {}): Line => ({ stock_item_id: 'CH', unit: 'kg', qty: '12', pieces: '', price: '', seen: true, ...over });
const picked = (no: number, over: Parameters<typeof order>[1] = {}): PickedOrder => pickedOf(order(no, over));
const form = (orders: PickedOrder[], over: Partial<ReceiveForm> = {}): ReceiveForm => ({ ...withOrders(FORM, orders, ITEMS, unit, 'filled'), ...over });
const real = (f: ReceiveForm): Line[] => f.lines.filter((l) => l.stock_item_id !== '');
const sent = (f: ReceiveForm, confirm: ReadonlySet<string> = new Set()) => {
  const b = buildReceive(f, ITEMS, confirm);
  if (!b.ok) throw new Error(b.error);
  return b.payload;
};

describe('[15 O-18] the picked orders fill the form', () => {
  it('each rest in the usual unit, or in the stock unit when that one cannot hold it', () => {
    expect(real(form([picked(41)]))).toMatchObject([{ stock_item_id: 'CH', qty: '12', unit: 'kg' }, { stock_item_id: 'TI', qty: '20', unit: 'piece' }]);
    const f = withOrders(FORM, [picked(41)], ITEMS, (id) => (id === 'TI' ? 'dozen' : 'kg'), 'filled');
    expect(real(f)[1]).toMatchObject({ qty: '20', unit: 'piece' });
  });
  it('two orders of one item are one row; what came before is not filled again', () => {
    const o41 = order(41);
    const part = picked(41, { lines: [{ ...o41.lines[0]!, arrived: 7_000, rest: 5_000 }, { ...o41.lines[1]!, closed_reason: 'elsewhere' }] });
    const f = form([part, picked(42)]);
    expect(real(f)).toMatchObject([{ stock_item_id: 'CH', qty: '17' }, { stock_item_id: 'TI', qty: '40' }]);
    expect(orderedItems(f.orders!)[0]).toMatchObject({ ordered: 24_000, before: 7_000, rest: 17_000 });
  });
  it('[O-24; QA P8B-39] an item that lacks at most 2 % has arrived: no row asks for it, also when it is switched off', () => {
    const lines = order(41).lines;
    const near = picked(41, { lines: [{ ...lines[0]!, qty: 55_000, arrived: 54_000, rest: 1_000 }, lines[1]!] });
    for (const how of ['write', 'filled'] as const) expect(real(withOrders(FORM, [near], ITEMS, unit, how)).map((l) => l.stock_item_id)).toEqual(['TI']);
    expect(outside(form([near]), ITEMS)).toEqual([]);
    expect(offItems(form([near]), [ITEMS[1]!])).toEqual([]);
    // the same item of another order is asked for, without the kilo that is not coming; also when that order is picked second
    expect(real(form([near, picked(42)]))).toMatchObject([{ stock_item_id: 'CH', qty: '12' }, { stock_item_id: 'TI' }]);
    expect(real(withOrders(form([near]), [near, picked(42)], ITEMS, unit, 'filled')).map((l) => [l.stock_item_id, l.qty])).toContainEqual(['CH', '12']);
    // some more of it does come: against what was still missing
    expect(orderedItems([near])[0]).toMatchObject({ rest: 1_000 });
  });
  it('[O-24; QA P8B-45] two orders, one lacks at most 2 %: "100 g less" and the rest below it say the same', () => {
    const one = (no: number, qty: number, arrived: number) => picked(no, { lines: [{ ...order(no).lines[0]!, qty, arrived, rest: qty - arrived }] });
    const orders = [one(42, 10_000, 9_800), one(45, 10_000, 0)];
    const f = (qty: string) => form(orders, { lines: [row({ qty })] });
    expect(leftOf(f('9.9'), ITEMS)).toEqual({ orders: [], items: [] });
    expect(leftOf(f('9'), ITEMS)).toMatchObject({ orders: [{ order: { order_no: 45 } }], items: [{ of: 10_000, qty: 1_000 }] });
  });
  it('what is typed stays, and answering "yes" adds no row', () => {
    const typed: ReceiveForm = { ...FORM, lines: [row({ qty: '11' })] };
    expect(real(withOrders(typed, [picked(41)], ITEMS, unit))).toMatchObject([{ stock_item_id: 'CH', qty: '11' }, { stock_item_id: 'TI' }]);
    expect(real(withOrders(typed, [picked(41)], ITEMS, unit, 'none'))).toMatchObject([{ stock_item_id: 'CH', qty: '11' }]);
  });
  it('[O-25] a switched-off item, or one in another unit now, is no row but is named', () => {
    const f = withOrders(FORM, [picked(41)], [ITEMS[0]!], unit);
    expect(real(f).map((l) => l.stock_item_id)).toEqual(['CH']);
    expect(offItems(f, [ITEMS[0]!]).map((x) => x.name)).toEqual(['Tissue']);
    expect(offItems(f, [thing('CH', 'Chicken', { stock_unit: 'ml' }), ITEMS[1]!]).map((x) => x.name)).toEqual(['Chicken']);
  });
  it("the order's rate is grey and is not sent alone; the bill total confirms it", () => {
    const f = form([picked(41)], { lines: [row()] });
    const items = atOrderRates(ITEMS, f.orders);
    expect(boxesOf(f.lines[0]!, items[0]!)).toMatchObject({ rate: '', greyRate: '1,700', greyPrice: '20,400' });
    expect(atOrderRates(ITEMS, undefined)[0]!.last_delivery).toEqual(ITEMS[0]!.last_delivery);
    expect(billView({ ...f, total: '20,400' }, items).state).toEqual({ k: 'match', rounded: null });
    expect(sent(f).lines[0]).not.toHaveProperty('price_total_minor');
    const b = buildReceive({ ...f, total: '20,400' }, items, new Set());
    expect(b.ok && b.payload.lines[0]).toMatchObject({ price_total_minor: '2040000' });
  });
});

describe('[15 O-18a, T-10a] the receiver writes the weight', () => {
  const blind = (over: Partial<ReceiveForm> = {}): ReceiveForm => ({ ...withOrders(FORM, [picked(41)], ITEMS, unit), ...over });
  const write = (f: ReceiveForm, id: string, over: Partial<Line>): ReceiveForm => ({ ...f, lines: f.lines.map((l) => (l.stock_item_id === id ? { ...l, ...over } : l)) });
  it('each item stands with an empty box in its usual unit', () => {
    expect(real(blind())).toEqual([row({ qty: '', seen: undefined }), row({ stock_item_id: 'TI', unit: 'piece', qty: '', seen: undefined })]);
    expect(leftOf(blind(), ITEMS)).toBeNull();
  });
  it('nothing is told while a number is typed; once its box is left, only of that item', () => {
    expect(leftOf(write(blind(), 'CH', { qty: '1' }), ITEMS)).toBeNull();
    expect(leftOf(write(blind(), 'CH', { qty: '11', seen: true }), ITEMS)).toMatchObject({ orders: [{ line_ids: ['O41-1'] }], items: [{ name: 'Chicken', qty: 1_000 }] });
    expect(leftOf(write(blind(), 'TI', { absent: true }), ITEMS)!.items).toMatchObject([{ name: 'Tissue', qty: 20 }]);
  });
  it('an empty box is refused by name, until it is written or did not come', () => {
    const f = write(blind(), 'CH', { qty: '11' });
    expect(unwritten(f)).toBe(1);
    expect(buildReceive(f, ITEMS, new Set())).toEqual({ ok: false, error: 'Tissue: write what came, or tap “Did not come”.', at: 'qty.1' });
    expect(sent(write(f, 'TI', { absent: true })).lines).toMatchObject([{ stock_item_id: 'CH', qty_num: 11 }]);
  });
  it('more items than one entry holds: those without a row are named, never weighed or left; a free place goes to the next', () => {
    const [ch] = ITEMS;
    const many = Array.from({ length: 25 }, (_, i) => ({ ...ch!, stock_item_id: `X${i}`, name: `Item ${i}` }));
    const o = picked(41);
    const big: PickedOrder = { ...o, lines: many.map((x, i) => ({ ...o.lines[0]!, order_line_id: `L${i}`, stock_item_id: x.stock_item_id, name: x.name })) };
    const f = withOrders(FORM, [big], many, unit);
    expect(f.lines).toHaveLength(20);
    expect(outside(f, many).map((x) => x.name)).toEqual(['Item 20', 'Item 21', 'Item 22', 'Item 23', 'Item 24']);
    expect(leftOf(f, many)).toBeNull();
    const one = write(f, 'X0', { qty: '11', seen: true });
    expect(leftOf(one, many)!.items.map((x) => x.name)).toEqual(['Item 0']);
    const absent = withRoom(write(one, 'X1', { absent: true }), many, unit, false);
    expect(absent.lines).toHaveLength(21);
    expect(outside(absent, many)).toHaveLength(4);
    expect(withRoom(write(absent, 'X1', { absent: undefined }), many, unit, false).lines).toEqual(one.lines);
    const all = { ...f, lines: f.lines.map((l) => ({ ...l, absent: true as const })) };
    expect(outside(withRoom(all, many, unit, false), many)).toEqual([]);
  });
  it('"Yes, order 41": an item without a row did not come', () => {
    const f = withOrders({ ...FORM, lines: [row()] }, [picked(41)], ITEMS, unit, 'none');
    expect(outside(f, ITEMS)).toEqual([]);
    expect(leftOf(f, ITEMS)!.items).toMatchObject([{ name: 'Tissue' }]);
    expect(withRoom(f, ITEMS, unit, false)).toBe(f);
  });
  it('a second order adds no box for an item that has one, and what is written stays', () => {
    const f = withOrders(write(blind(), 'CH', { qty: '15' }), [picked(41), picked(42)], ITEMS, unit);
    expect(real(f)).toMatchObject([{ stock_item_id: 'CH', qty: '15', seen: true }, { stock_item_id: 'TI', qty: '' }]);
  });
});

describe('[15 O-18, O-23, O-24] what is sent', () => {
  it('the orders as they were seen; the rest only when it is said', () => {
    expect(sent(form([picked(41)])).purchase).toEqual({ orders: [{ order_id: 'O41', seen_seq: 70 }] });
    expect(sent(form([picked(41)], { rest: { close: 'had_none' } })).purchase).toEqual({ orders: [{ order_id: 'O41', seen_seq: 70 }], rest: { close: 'had_none' } });
    expect(sent({ ...FORM, separate: true, lines: [row()] }).purchase).toEqual({ separate: true });
    expect(sent({ ...FORM, lines: [row()] })).not.toHaveProperty('purchase');
  });
  it('an item that did not come is no line of the delivery; nothing at all is not sent', () => {
    const f = form([picked(41)]);
    const lines = f.lines.map((l) => (l.stock_item_id === 'TI' ? { ...l, absent: true as const } : l));
    expect(sent({ ...f, lines }).lines).toMatchObject([{ stock_item_id: 'CH', qty_num: 12 }]);
    expect(buildReceive({ ...f, lines: lines.map((l) => ({ ...l, absent: true as const })) }, ITEMS, new Set())).toMatchObject({ ok: false });
  });
});

describe('[15 O-26, O-27] bad goods', () => {
  const four = (over: Partial<Line> = {}): Line => row({ qty: '4', bad: { qty: '1', charged: false }, ...over });
  it('the stock gets the good; the bad is sent beside it', () => {
    expect(goodOf(row({ qty: '4.5', bad: { qty: '0.25', charged: false } }))).toEqual({ qty_num: 425, qty_den: 100 });
    const p = sent({ ...FORM, lines: [four()] });
    expect(p.lines).toMatchObject([{ qty_num: 3, qty_den: 1, unit_name: 'kg' }]);
    expect(p.refused).toEqual([{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 1, qty_den: 1, charged: false }]);
  });
  it('an amount is for the good, or for all of it when they charged for the bad too', () => {
    expect(boxesOf(four({ rate: '1,700' }), ITEMS[0]!).price).toBe('5,100');
    expect(boxesOf(four({ rate: '1,700', bad: { qty: '1', charged: true } }), ITEMS[0]!).price).toBe('6,800');
    expect(chargedStock(four({ bad: { qty: '1', charged: true } }), ITEMS[0]!)).toBe(4_000);
    expect(goodStock(four({ bad: { qty: '1', charged: true } }), ITEMS[0]!)).toBe(3_000);
  });
  it('all of it bad: no line, and not in this bill', () => {
    const all = four({ bad: { qty: '4', charged: true } });
    expect(isOut(all)).toBe(true);
    const p = sent({ ...FORM, lines: [all, row({ stock_item_id: 'SA', qty: '2' })] });
    expect(p.lines.map((l) => l.stock_item_id)).toEqual(['SA']);
    expect(p.refused).toEqual([{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 4, qty_den: 1, charged: false }]);
  });
  it('a bad number is refused at its row', () => {
    expect(buildReceive({ ...FORM, lines: [four({ bad: { qty: 'x', charged: false } })] }, ITEMS, new Set())).toMatchObject({ ok: false, at: 'qty.0' });
  });
});

describe('[15 O-24] what is left', () => {
  const f41 = (qty: string, over: Partial<Line> = {}) => form([picked(41, { lines: [order(41).lines[0]!] })], { lines: [row({ qty, ...over })] });
  it('5 of 12 kg; 2 % less is enough; more is enough', () => {
    expect(leftOf(f41('7'), ITEMS)).toMatchObject({ orders: [{ line_ids: ['O41-1'] }], items: [{ name: 'Chicken', of: 12_000, qty: 5_000 }] });
    expect(leftOf(f41('11.76'), ITEMS)!.items).toEqual([]);
    expect(leftOf(f41('11.75'), ITEMS)!.items).toMatchObject([{ qty: 250 }]);
    expect(leftOf(f41('14'), ITEMS)!.orders).toEqual([]);
  });
  it('bad goods did not arrive; what did not come is all left; no number yet: not known', () => {
    expect(leftOf(f41('12', { bad: { qty: '2', charged: true } }), ITEMS)!.items).toMatchObject([{ qty: 2_000 }]);
    expect(leftOf(f41('12', { absent: true }), ITEMS)!.items).toMatchObject([{ qty: 12_000 }]);
    expect(leftOf(f41(''), ITEMS)).toBeNull();
    expect(leftOf({ ...FORM, lines: [row()] }, ITEMS)).toEqual({ orders: [], items: [] });
  });
  it('two orders: the older one is filled first', () => {
    const f = form([picked(41, { lines: [order(41).lines[0]!] }), picked(42, { due_date: '2026-12-31', lines: [order(42).lines[0]!] })], { lines: [row({ qty: '15' })] });
    expect(leftOf(f, ITEMS)).toMatchObject({ orders: [{ order: { order_no: 42 } }], items: [{ of: 12_000, qty: 9_000 }] });
  });
  it('tomorrow, or a later day of its own', () => {
    expect(restDay(picked(41), '2026-12-28')).toBe('2026-12-29');
    expect(restDay(picked(41, { due_date: '2027-01-02' }), '2026-12-28')).toBe('2027-01-02');
  });
});

describe('[15 O-19] the difference', () => {
  const o = orderedItems([picked(41)])[0]!;
  it('11 of 12 kg at 50 more: Rs 550; without a typed amount only the weight', () => {
    expect(differenceOf(row({ qty: '11', rate: '1,750' }), ITEMS[0]!, o)).toEqual({ qty: -1_000, rate_minor: 5_000n, minor: 55_000n });
    expect(differenceOf(row({ qty: '11' }), ITEMS[0]!, o)).toEqual({ qty: -1_000, rate_minor: null, minor: null });
    expect(differenceOf(row(), ITEMS[0]!, undefined)).toBeNull();
  });
});

describe('[15 O-29] a correction', () => {
  const bad = { stock_item_id: 'BEEF', name: 'Beef', stock_unit: 'g' as const, unit_name: 'kg', qty_num: 5, qty_den: 1, qty_stock_units: 5_000, charged: true };
  const r = receipt({ refused: [bad], purchase: { orders: [{ order_id: 'O41', order_no: 41, last_seq: 80 }], after: null }, lines: [receiptLine({ price_total_minor: '6650000' })] });
  const items = [thing('BEEF', 'Beef')];
  const goods = (): ReceiveForm => ({ ...FORM, ...goodsOfReceipt(r) });
  it('the row holds what came, the bad with it', () => {
    expect(goods().lines[0]).toMatchObject({ qty: '95', bad: { qty: '5', charged: true } });
  });
  it('the bad goods go with it; the order only when another one was picked', () => {
    const say = (f: ReceiveForm) => buildReplacement({ kind: 'undo', event_id: r.event_id, entry_type: 'GoodsReceived', summary: '', note: 'x', correct: f, receipt: r } as UndoForm, items, new Set());
    const kept = say({ ...goods(), lines: [{ ...goods().lines[0]!, qty: '94' }] });
    expect(kept).toMatchObject({ ok: true, payload: { replacement: { refused: [{ qty_num: 5, charged: true }] } } });
    expect(kept.ok && kept.payload.replacement).not.toHaveProperty('purchase');
    expect(say({ ...goods(), orders: [picked(42)] })).toMatchObject({ payload: { replacement: { purchase: { orders: [{ order_id: 'O42', seen_seq: 70 }] } } } });
    expect(say({ ...goods(), orders: [] })).toMatchObject({ payload: { replacement: { purchase: { separate: true } } } });
    const none = say({ ...goods(), lines: [{ ...goods().lines[0]!, qty: '90', bad: undefined }] });
    expect(none).toMatchObject({ payload: { replacement: { refused: [] } } });
  });
});
