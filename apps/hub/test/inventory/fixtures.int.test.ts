// 08 v1.4 Part C C2; C§11 task 6 (08c plan P0.4): smoke tests of the 08c hub test kit (test/inventory/fixtures/*).
// Each builder runs once on a real test hub and leaves what its doc says.
import { ORDER_COSTED_FIXTURES } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { VX } from '../billing/fixtures';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { carriedOrder, closeBill, closeBusinessDay, crossDayReopen, dealX2GramPart, dineInBill, karahiWithStationlessOption, KX, nextDay, openNextDay, returnedLine, seatingTwoOrders, startKit, weighedGramLine, type Kit } from './fixtures/bills';
import { meterAppend, meterCommand, meterRead } from './fixtures/meters';
import { writeOrderCosted } from './fixtures/order-costed';

let kit: Kit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = () => kit!.hub.deps.db;
const typesOf = (events: Array<{ event_type: string }>) => events.map((e) => e.event_type);
const line = (id: string) => db().prepare('SELECT line_kind, sale_unit, quantity, units, return_of, added_seq FROM order_lines WHERE order_item_id = ?').get(id) as Record<string, unknown> | undefined;

describe('[08c P0.4] fixtures — bill builders', () => {
  it('[08c P0.4] fixtures — a dine-in bill with N lines closed in 1 split: OrdersBilled + BillClosed at that close', async () => {
    kit = await startKit();
    const b = await dineInBill(kit, { prefix: 'D1', lines: 3 });
    expect(b.lines).toHaveLength(3);
    expect(b.closes).toHaveLength(1);
    expect(typesOf(b.closes[0]!.events)).toEqual(expect.arrayContaining(['InvoiceIssued', 'OrdersBilled', 'BillClosed']));
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(b.bill_id)).toBe('closed');
  });

  it('[08c P0.4] fixtures — a dine-in bill closed in k = 3 splits: OrdersBilled at the last close only', async () => {
    kit = await startKit();
    const b = await dineInBill(kit, { prefix: 'D3', lines: 3, splits: 3 });
    expect(b.closes.map((r) => typesOf(r.events).includes('OrdersBilled'))).toEqual([false, false, true]);
    expect(db().prepare('SELECT billed_at IS NOT NULL FROM orders WHERE order_id = ?').pluck().get(b.order_id)).toBe(1);
  });

  it('[08c P0.4] fixtures — a seating with 2 orders on one bill', async () => {
    kit = await startKit();
    const s = await seatingTwoOrders(kit, { prefix: 'S2' });
    expect(db().prepare('SELECT order_id FROM bill_orders WHERE bill_id = ? ORDER BY order_id').pluck().all(s.bill_id)).toEqual([...s.order_ids].sort());
    const open = await seatingTwoOrders(kit, { prefix: 'S3', close: false, table_id: VX.tables.T6 });
    expect(open.bill_id).toBeNull();
  });

  it('[08c P0.4] fixtures — a deal ×2 with a g part: the g part carries 500 g, the naan part 2', async () => {
    kit = await startKit();
    const d = dealX2GramPart(kit);
    expect(line(d.deal)).toMatchObject({ line_kind: 'deal', quantity: 2 });
    expect(line(d.gramPart)).toMatchObject({ line_kind: 'deal_part', sale_unit: 'g', quantity: 2 * KX.gramsPerDeal });
    expect(line(d.naanPart)).toMatchObject({ line_kind: 'deal_part', sale_unit: 'piece', quantity: 2 });
    const { bill_id } = await closeBill(kit, { order_id: d.order_id });
    expect(bill_id).toBeTruthy();
  });

  it('[08c P0.4] fixtures — a weighed karahi (weighedGramLine, FX.gram): LineWeightSet sets the grams', async () => {
    kit = await startKit();
    const w = await weighedGramLine(kit, { grams: 1_250 });
    expect(line(w.line)).toMatchObject({ sale_unit: 'g', quantity: 1_250 });
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'LineWeightSet'`).pluck().get()).toBe(1);
  });

  it('[08c P0.4] fixtures — a remake and a fix return: each a linked Rs 0 line; ItemReturned for the remake only', async () => {
    kit = await startKit();
    const r = await returnedLine(kit, 'remake', { prefix: 'RR' });
    expect(line(r.returned)).toMatchObject({ return_of: r.served });
    const f = await returnedLine(kit, 'fix', { prefix: 'FR' });
    expect(line(f.returned)).toMatchObject({ return_of: f.served });
    expect(db().prepare(`SELECT stream_id FROM events WHERE event_type = 'ItemReturned'`).pluck().all()).toEqual([r.order_id]);
  });

  it('[08c P0.4] fixtures — returnedLine on a given line: a weighed line, a remake (remade again), a deal g part, a karahi with a station-less option child', async () => {
    kit = await startKit();
    const w = await weighedGramLine(kit, { prefix: 'RW' });
    const rw = await returnedLine(kit, 'remake', { served: { order_id: w.order_id, line: w.line } });
    expect(line(rw.returned)).toMatchObject({ return_of: w.line, sale_unit: 'g', quantity: null }); // a weighed remake is weighed again (02b §3.8a)
    const again = await returnedLine(kit, 'remake', { served: { order_id: rw.order_id, line: rw.returned } });
    expect(line(again.returned)).toMatchObject({ return_of: rw.returned });
    const d = dealX2GramPart(kit, { prefix: 'RD' });
    const rd = await returnedLine(kit, 'fix', { served: { order_id: d.order_id, line: d.gramPart } });
    expect(line(rd.returned)).toMatchObject({ return_of: d.gramPart, sale_unit: 'g' });
    const k = karahiWithStationlessOption(kit, { prefix: 'RS' });
    expect(db().prepare(`SELECT json_extract(payload, '$.station_id') FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = ?`).pluck().get(k.child)).toBeNull();
    const rk = await returnedLine(kit, 'remake', { served: { order_id: k.order_id, line: k.item } });
    expect(line(rk.returned)).toMatchObject({ return_of: k.item });
  });

  it('[08c P0.4] fixtures — a dine-in bill closed by item split (closeBill mode item)', async () => {
    kit = await startKit();
    const b = await dineInBill(kit, { prefix: 'IS', lines: 3, splits: { mode: 'item', splits: [[{ order_item_id: 'IS_N1', units: 1 }], [{ order_item_id: 'IS_N2', units: 1 }, { order_item_id: 'IS_N3', units: 1 }]] } });
    expect(b.closes.map((r) => typesOf(r.events).includes('OrdersBilled'))).toEqual([false, true]);
  });

  it('[08c P0.4] fixtures — the real Close day: ZReportIssued before BusinessDayClosed; day D closed and D+1 not opened can be held; openNextDay opens it', async () => {
    kit = await startKit();
    await dineInBill(kit, { prefix: 'CD', lines: 1 });
    const d = (kit.hub.deps.state.get() as { business_day: { business_date: string } }).business_day.business_date;
    const close = await closeBusinessDay(kit);
    expect(close.status, JSON.stringify(close.error)).toBe(200);
    const types = typesOf(close.events);
    expect(types.indexOf('ZReportIssued')).toBeGreaterThan(-1);
    expect(types.indexOf('ZReportIssued')).toBeLessThan(types.indexOf('BusinessDayClosed'));
    expect((kit.hub.deps.state.get() as { business_day: { business_date: string; closed_at: number | null } }).business_day).toMatchObject({ business_date: d, closed_at: expect.any(Number) }); // held: D closed, D+1 not opened
    const next = await openNextDay(kit, d);
    expect(next.business_date > d).toBe(true);
    const raw = await nextDay(kit, { raw: true });
    expect(raw.close).toBeNull();
    expect(raw.business_date > next.business_date).toBe(true);
  });

  it('[08c P0.4] fixtures — a carried order: open on the next day, day_closed_at NULL', async () => {
    kit = await startKit();
    const c = await carriedOrder(kit);
    expect(db().prepare('SELECT billed_at, day_closed_at FROM orders WHERE order_id = ?').get(c.order_id)).toEqual({ billed_at: null, day_closed_at: null });
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'OrdersCarriedOver'`).pluck().get()).toBe(1);
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'ZReportIssued'`).pluck().get()).toBe(1); // the real close
    const today = (kit.hub.deps.state.get() as { business_day: { business_date: string } }).business_day.business_date;
    expect(today > c.carried_from).toBe(true);
  });

  it('[08c P0.4] fixtures — a cross-day reopen: billed day 1, reopened on day 2 (corrections, credit on day 2)', async () => {
    kit = await startKit();
    const x = await crossDayReopen(kit);
    expect(x.day2 > x.day1).toBe(true);
    expect(typesOf(x.reopen.events)).toEqual(expect.arrayContaining(['BillReopened', 'InvoiceCredited', 'OrdersUnbilled']));
    expect(db().prepare(`SELECT business_date FROM invoices WHERE series = 'credit'`).pluck().all()).toEqual([x.day2]);
    expect(db().prepare('SELECT billed_at FROM orders WHERE order_id = ?').pluck().get(x.order_id)).toBeNull();
  });
});

describe('[08c P0.4] fixtures — OrderCosted writer and meters', () => {
  it('[08c P0.4] fixtures — writeOrderCosted only appends the event (C§6.7 payload, order stream)', async () => {
    kit = await startKit();
    const before = db().prepare('SELECT COUNT(*) FROM events').pluck().get() as number;
    const payload = ORDER_COSTED_FIXTURES.dineInBillClose;
    const e = writeOrderCosted(kit.hub, payload);
    expect(e).toMatchObject({ event_type: 'OrderCosted', schema_version: 1, stream_type: 'order', stream_id: payload.order_id, payload });
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before + 1);
    expect(() => writeOrderCosted(kit!.hub, { ...payload, trigger: 'nope' } as never)).toThrow();
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before + 1);
  });

  it('[08c P0.4] fixtures — meterCommand counts handler and folds apart; meterRead / meterAppend count a call', async () => {
    kit = await startKit();
    const meter = meterCommand(kit.hub, 'close-split');
    expect(meter).toMatchObject({ handler: undefined, folds: undefined, calls: 0 });
    await dineInBill(kit, { prefix: 'M1', lines: 1 });
    expect(meter.calls).toBe(1);
    expect(meter.handler).toBeGreaterThan(0);
    expect(meter.folds).toBeGreaterThan(0);
    const read = meterRead(db(), () => db().prepare('SELECT COUNT(*) FROM orders').pluck().get());
    expect(read).toEqual({ result: expect.any(Number), statements: 1 });
    const appended = meterAppend(kit.hub, () => writeOrderCosted(kit!.hub, ORDER_COSTED_FIXTURES.notConfigured));
    expect(appended.statements).toBeGreaterThan(0);
  });
});
