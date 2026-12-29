// 15 v0.3 §3.3, §6, §9 (T-6 – T-9): the order commands and queries through the real hub. Names and amounts are invented.
import { orderText } from '@pos/domain';
import type { PurchaseOrderResponse, PurchaseOrdersResponse, SendPurchaseOrderPayload } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, signInOn, type Reply, type Who } from '../billing/fixtures';
import { closeSheetDay, startSheetKit, SX, type SheetKit } from '../inventory/fixtures/sheet';

let kit: SheetKit;
let n = 0;
const db = () => kit.hub.deps.db;

function useConfig(limit?: number, more: Record<string, unknown> = {}): void {
  const entry = currentConfigEntry()!;
  swapBranchConfig({
    ...entry,
    config: {
      ...entry.config,
      suppliers: [
        { supplier_id: 'A', name: 'Karim Meat', cadence: 'weekly', late_after_days: 7, active: true },
        { supplier_id: 'B', name: 'Lahore Dairy', cadence: 'daily', late_after_days: null, active: true },
        { supplier_id: 'OLD', name: 'Old Shop', cadence: null, late_after_days: null, active: false },
      ],
      ordering: { items: [{ stock_item_id: SX.anday, stock_unit: 'piece', suppliers: [{ supplier_id: 'A', pack_qty: 12 }] }] },
      engine_settings: { ...entry.config.engine_settings, ...(limit === undefined ? {} : { order_approval_over_minor: limit }) },
      ...more,
    } as never,
  });
}
beforeEach(async () => {
  kit = await startSheetKit();
  useConfig();
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit.hub.close();
});

const send = (route: string, type: string, payload: unknown, who: Who = kit.storeKeeper): Promise<Reply> => {
  kit.hub.clock.advance(60_000);
  return post(kit.hub, who, route, type, payload as never, `po-${(n += 1)}`);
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
  const body = res.json() as { data: T; error?: { code: string } };
  if (res.statusCode !== 200) throw new Error(body.error!.code);
  return body.data;
};
const orders = async (q = '') => (await get<PurchaseOrdersResponse>(`purchase-orders${q}`)).orders;
const one = (id: string, who?: Who) => get<PurchaseOrderResponse>(`purchase-order?order_id=${id}`, who);
const seq = () => db().prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
const last = (id: string) => db().prepare('SELECT last_seq FROM purchase_orders WHERE order_id = ?').pluck().get(id) as number;
const events = () => db().prepare(`SELECT COUNT(*) FROM events WHERE stream_type = 'purchase'`).pluck().get() as number;
const plus = (days: number) => new Date(Date.parse(`${kit.business_date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

type L = SendPurchaseOrderPayload['lines'][number];
const beef = (id: string, qty = 12_000, rate: number | null = 1_700): L => ({ order_line_id: `${id}-1`, stock_item_id: SX.beef, stock_unit: 'g', qty, proposed_qty: 24_000, ...(rate === null ? {} : { rate_minor: rate, rate_per: 'kg' as const }) });
const eggs = (id: string, qty = 24): L => ({ order_line_id: `${id}-2`, stock_item_id: SX.anday, stock_unit: 'piece', qty, proposed_qty: null });
const body = (order_id: string, more: Partial<SendPurchaseOrderPayload> = {}): SendPurchaseOrderPayload => ({ order_id, supplier_id: 'A', due_date: plus(1), lines: [beef(order_id)], as_of_seq: seq(), by: 'copy', ...more });
const order = (order_id: string, more: Partial<SendPurchaseOrderPayload> = {}, who?: Who) => send('send-purchase-order', 'SendPurchaseOrder', body(order_id, more), who);
const move = (order_id: string, due_date: string, seen_seq = last(order_id)) => send('move-purchase-order', 'MovePurchaseOrder', { order_id, due_date, seen_seq });
const close = (order_id: string, line_ids: string[], reason: string, who?: Who, seen_seq = last(order_id)) => send('close-purchase-order-lines', 'ClosePurchaseOrderLines', { order_id, line_ids, reason, seen_seq }, who);
const receive = (id: string, qty: number) => good(send('receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: id, unit_name: 'kg', qty_num: qty, confirm_large: true, price_total_minor: '100', confirm_large_price: true }] }));

describe('sending [15 T-6, O-9, O-14]', () => {
  it('an order comes to be with its number, its sum and its words; stock and debt stay', async () => {
    const moves = () => [db().prepare('SELECT COUNT(*) FROM inventory_moves').pluck().get(), db().prepare('SELECT COUNT(*) FROM supplier_bills').pluck().get()];
    const before = moves();
    expect(await good(order('P1', { lines: [beef('P1'), eggs('P1')] }))).toEqual({ order_id: 'P1', order_no: 1, version: 1, waits: false });
    expect(await good(order('P2', { supplier_id: 'B', lines: [eggs('P2')], confirm_changed: true }))).toMatchObject({ order_no: 2 });
    expect(moves()).toEqual(before);
    const { order: o, versions, replaces_at, may_approve } = await one('P1');
    expect(o).toMatchObject({ order_no: 1, supplier_name: 'Karim Meat', state: 'sent', late: false, sent_by: 'copy', total_minor: 20_400, without_rate: 1, lines: [{ qty: 12_000, proposed_qty: 24_000, pack_qty: null }, { qty: 24, pack_qty: 12, rate_minor: null }] });
    expect([versions.length, replaces_at, may_approve]).toEqual([1, null, false]);
    expect((await orders()).map((x) => x.order_id)).toEqual(['P1', 'P2']);
  });

  it('the same order twice is one order; the draft changed after a lost answer is said', async () => {
    const first = await good(order('P1'));
    expect(await good(order('P1'))).toEqual(first);
    expect(events()).toBe(1);
    expect(await bad(order('P1', { lines: [beef('P1', 13_000)] }))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED', details: { order_id: 'P1', last_seq: last('P1') } });
    expect(events()).toBe(1);
  });

  it('two people, the same item: the second is asked once; a split over two suppliers asks nothing', async () => {
    const as_of_seq = seq();
    await good(order('P1', { as_of_seq }));
    const asked = await bad(order('P2', { as_of_seq, supplier_id: 'B' }));
    expect(asked).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED', details: { orders: [{ order_id: 'P1', order_no: 1, stock_item_id: SX.beef, qty: 12_000, waits: false }], receipts: [] } });
    expect((asked.details!['orders'] as Array<{ by_name: string }>)[0]!.by_name).toEqual(expect.any(String));
    await good(order('P2', { as_of_seq, supplier_id: 'B', confirm_changed: true }));
    // this tablet's own two of one sum
    await good(order('P3', { as_of_seq: seq() }));
    const mine = last('P2');
    await good(order('P4', { as_of_seq: mine, supplier_id: 'B', sent_here: ['P3'] }));
    // another item is not in the way
    await good(order('P5', { as_of_seq, lines: [eggs('P5')] }));
  });

  it('goods that came since are said; a closed order is not in the way, a moved one is', async () => {
    const as_of_seq = seq();
    await receive(SX.beef, 5);
    expect(await bad(order('P1', { as_of_seq }))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED', details: { orders: [], receipts: [{ stock_item_id: SX.beef, qty: 5_000 }] } });
    await good(order('P1'));
    const from = seq();
    await good(move('P1', plus(3)));
    expect(await bad(order('P2', { as_of_seq: from }))).toMatchObject({ details: { orders: [{ order_id: 'P1' }] } });
    await good(close('P1', ['P1-1'], 'not_needed'));
    await good(order('P2', { as_of_seq: from }));
  });

  it('refused: before today, an archived supplier, an unknown item, another unit, one item twice, no line, too many', async () => {
    expect(await bad(order('X', { due_date: plus(-1) }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(order('X', { due_date: '2026-02-31' }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((await bad(order('X', { supplier_id: 'OLD' }))).code).toMatch(/^SUPPLIER_/);
    expect((await bad(order('X', { supplier_id: 'NOBODY' }))).code).toMatch(/^SUPPLIER_/);
    expect(await bad(order('X', { lines: [{ ...beef('X'), stock_item_id: 'GONE' }] }))).toMatchObject({ code: 'STOCK_ITEM_NOT_FOUND' });
    expect(await bad(order('X', { lines: [{ ...eggs('X'), stock_unit: 'g' }] }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(order('X', { lines: [beef('X'), { ...beef('X'), order_line_id: 'X-9' }] }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(order('X', { lines: [] }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(order('X', { lines: [beef('X', 0)] }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(order('X', {}, kit.cashier))).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(events()).toBe(0);
  });

  it('no open day is needed [O-16]', async () => {
    await closeSheetDay(kit);
    await good(order('P1'));
    expect(await orders()).toHaveLength(1);
  });
});

describe('a new version [O-11]', () => {
  it('same number, version + 1, the earlier one stays readable; it does not count against itself', async () => {
    await good(order('P1'));
    const at = (await one('P1')).order.sent_at;
    expect(await good(order('P1', { replaces_seen_seq: last('P1'), lines: [beef('P1', 10_000)], due_date: plus(2) }))).toEqual({ order_id: 'P1', order_no: 1, version: 2, waits: false });
    const got = await one('P1');
    expect(got.order).toMatchObject({ version: 2, due_date: plus(2), first_due_date: plus(1), total_minor: 17_000 });
    expect(got.versions.map((v) => v.lines[0]!.qty)).toEqual([12_000, 10_000]);
    expect(got.replaces_at).toBe(at);
    expect(await bad(order('P1', { replaces_seen_seq: last('P1') - 1 }))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED' });
    expect(await bad(order('NONE', { replaces_seen_seq: 1 }))).toMatchObject({ code: 'PURCHASE_ORDER_NOT_FOUND' });
  });
  it('not after a line was closed', async () => {
    await good(order('P1', { lines: [beef('P1'), eggs('P1')] }));
    await good(close('P1', ['P1-2'], 'had_none'));
    expect(await bad(order('P1', { replaces_seen_seq: last('P1') }))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED' });
  });
});

describe('its day and its end [T-7, O-12, O-13]', () => {
  it('moved, not before today; the first day stays; the same day again writes nothing', async () => {
    await good(order('P1', { due_date: plus(0) }));
    await good(move('P1', plus(2)));
    expect((await one('P1')).order).toMatchObject({ due_date: plus(2), first_due_date: plus(0), late: false });
    const was = events();
    await good(move('P1', plus(2)));
    expect(events()).toBe(was);
    expect(await bad(move('P1', plus(-1)))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(move('P1', plus(1), 1))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED' });
    expect(await bad(move('NONE', plus(1), 1))).toMatchObject({ code: 'PURCHASE_ORDER_NOT_FOUND' });
  });
  it('late once its day is past', async () => {
    await good(order('P1', { due_date: plus(0) }));
    expect((await orders())[0]!.late).toBe(false);
    await closeSheetDay(kit);
    kit.hub.clock.advance(2 * 86_400_000);
    db().prepare('DELETE FROM staff_sessions WHERE device_id = ?').run(kit.storeKeeper.deviceId);
    kit.storeKeeper = signInOn(kit.hub, kit.storeKeeper.staffId, kit.storeKeeper);
    expect((await orders())[0]).toMatchObject({ late: true, state: 'sent', due_date: plus(0) });
    // yesterday's order gets a new day
    const today = (await get<PurchaseOrdersResponse>('purchase-orders')).today;
    await good(move('P1', today));
    expect((await orders())[0]!.late).toBe(false);
  });
  it('closed line by line, with each reason; then it is finished', async () => {
    const reasons = ['had_none', 'elsewhere', 'not_needed', 'was_bad', 'came'] as const;
    for (const [i, reason] of reasons.entries()) {
      await good(order(`P${i}`, { lines: [beef(`P${i}`), eggs(`P${i}`)], confirm_changed: true }));
      await good(close(`P${i}`, [`P${i}-1`], reason));
      expect((await one(`P${i}`)).order).toMatchObject({ state: 'sent', lines: [{ closed_reason: reason }, { closed_reason: null }] });
      await good(close(`P${i}`, [`P${i}-2`], 'not_needed'));
    }
    expect(await orders()).toEqual([]);
    expect((await orders('?state=done')).map((o) => o.state)).toEqual(reasons.map(() => 'done'));
    expect(await orders(`?state=done&to=${plus(-5)}`)).toEqual([]);
    expect(await orders('?state=done&supplier_id=B')).toEqual([]);
    expect(await bad(close('P0', ['P0-1'], 'came'))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED' });
    expect(await bad(close('P0', ['OTHER'], 'came'))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await bad(move('P0', plus(3)))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED' });
  });
});

describe('approval [T-8, O-10]', () => {
  const LIMIT = 20_000;
  it('off: nothing waits; on: above it, or without a rate, it waits; below it does not', async () => {
    expect(await good(order('P0', { lines: [beef('P0', 900_000, null)] }))).toMatchObject({ waits: false });
    useConfig(LIMIT);
    expect(await good(order('P1', { confirm_changed: true }))).toMatchObject({ waits: true });
    expect(await good(order('P2', { confirm_changed: true, lines: [beef('P2', 1_000, null)] }))).toMatchObject({ waits: true });
    expect(await good(order('P3', { confirm_changed: true, lines: [beef('P3', 11_000)] }))).toMatchObject({ waits: false });
    expect(await good(order('P4', { confirm_changed: true }, kit.manager))).toMatchObject({ waits: false });
    expect((await one('P1')).order.state).toBe('waiting');
    expect([(await one('P1')).may_approve, (await one('P1', kit.manager)).may_approve]).toEqual([false, true]);
    expect(await bad(send('print-purchase-order', 'PrintPurchaseOrder', { order_id: 'P1', lang: 'en' }))).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED' });
  });
  it('sent by a holder = approved; what others ordered since is asked first', async () => {
    useConfig(LIMIT);
    await good(order('P1'));
    await good(order('P2', { confirm_changed: true, lines: [beef('P2', 5_000)] }));
    const approve = (more = {}) => order('P1', { replaces_seen_seq: last('P1'), by: 'phone', ...more }, kit.manager);
    expect(await bad(approve())).toMatchObject({ code: 'PURCHASE_ORDER_CHANGED', details: { orders: [{ order_id: 'P2', qty: 5_000 }] } });
    expect(await good(approve({ confirm_changed: true }))).toEqual({ order_id: 'P1', order_no: 1, version: 2, waits: false });
    const got = await one('P1');
    expect(got.order).toMatchObject({ state: 'sent', sent_by: 'phone' });
    // the supplier heard of no earlier one
    expect(got.replaces_at).toBeNull();
  });
  it('declined by a holder only, and the whole of it', async () => {
    useConfig(LIMIT);
    await good(order('P1', { lines: [beef('P1'), eggs('P1')] }));
    expect(await bad(close('P1', ['P1-1', 'P1-2'], 'declined'))).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(await bad(close('P1', ['P1-1'], 'declined', kit.manager))).toMatchObject({ code: 'VALIDATION_FAILED' });
    await good(close('P1', ['P1-1', 'P1-2'], 'declined', kit.manager));
    expect((await orders('?state=done'))[0]).toMatchObject({ state: 'done' });
    await good(order('P2', { lines: [beef('P2', 1_000)] }));
    expect(await bad(close('P2', ['P2-1'], 'declined', kit.manager))).toMatchObject({ code: 'VALIDATION_FAILED' });
  });
  it('a sent order changed above the limit: 403 and the old one stands; one that waits may be changed by anybody', async () => {
    useConfig(LIMIT);
    await good(order('P1', { lines: [beef('P1', 5_000)] }));
    expect(await bad(order('P1', { replaces_seen_seq: last('P1'), lines: [beef('P1', 50_000)] }))).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect((await one('P1')).order).toMatchObject({ version: 1, state: 'sent', lines: [{ qty: 5_000 }] });
    await good(order('P2', { confirm_changed: true }));
    expect(await good(order('P2', { replaces_seen_seq: last('P2'), lines: [beef('P2', 30_000)] }))).toMatchObject({ version: 2, waits: true });
  });
});

describe('the paper [T-9, O-17] and the record [A-1]', () => {
  it('prints in both languages, with what it replaces and nothing internal; no printer is said', async () => {
    await good(order('P1', { lines: [beef('P1'), eggs('P1')] }));
    await good(order('P1', { replaces_seen_seq: last('P1'), lines: [beef('P1', 10_000), eggs('P1')] }));
    const print = (lang: string) => good(send('print-purchase-order', 'PrintPurchaseOrder', { order_id: 'P1', lang }));
    const paper = () => db().prepare("SELECT payload FROM print_jobs WHERE json_extract(payload, '$.kind_label') = 'Purchase order' ORDER BY rowid DESC LIMIT 1").pluck().get() as string;
    const was = events();
    expect(await print('en')).toMatchObject({ printed: false });
    db().prepare(`INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR_R', 'Office', 'lan', '192.168.1.50:9100', 80, NULL, 1)`).run();
    db().prepare(`INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('report', '', 'PR_R')`).run();
    expect(await print('en')).toMatchObject({ printed: true });
    for (const w of ['Karim Meat', '10 kg', '2 packs (24 pcs)', 'Replaces the order of']) expect(paper()).toContain(w);
    expect(paper()).not.toContain((await one('P1')).order.by_name!);
    expect(await print('ur')).toMatchObject({ printed: true });
    expect(paper()).toContain('کب چاہیے');
    // 14 P-42: the 58 mm paper takes no picture; it says where words typed in Urdu are left out
    db().prepare("UPDATE printers SET paper_width_mm = 58 WHERE printer_id = 'PR_R'").run();
    db().prepare("UPDATE purchase_order_lines SET name = 'مرغی' WHERE order_id = 'P1'").run();
    await print('en');
    expect(paper()).toContain('(Urdu)');
    expect(events()).toBe(was);
    // the screen copies the same words
    const { order: o, shop } = await one('P1');
    expect(orderText({ shop, order_no: o.order_no, supplier_name: o.supplier_name!, due_date: o.due_date, lines: o.lines, replaces: null }, { lang: 'en', number: String, money: (m) => `Rs ${m}` })).toContain('2 packs (24 pcs)');
  });
  it('[QA P8A-03] printed on a later day: the day of the order it replaces stands before its time', async () => {
    await good(order('P1'));
    await good(order('P1', { replaces_seen_seq: last('P1'), lines: [beef('P1', 10_000)] }));
    db().prepare(`INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR_R', 'Office', 'lan', '192.168.1.50:9100', 80, NULL, 1)`).run();
    db().prepare(`INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('report', '', 'PR_R')`).run();
    const line = async () => {
      await good(send('print-purchase-order', 'PrintPurchaseOrder', { order_id: 'P1', lang: 'en' }));
      const doc = db().prepare("SELECT payload FROM print_jobs WHERE json_extract(payload, '$.kind_label') = 'Purchase order' ORDER BY rowid DESC LIMIT 1").pluck().get() as string;
      return /Replaces the order of ([^"]*)"/.exec(doc)![1];
    };
    expect(await line()).toMatch(/^\d+:\d\d [AP]M$/);
    await closeSheetDay(kit);
    kit.hub.clock.advance(2 * 86_400_000);
    db().prepare('DELETE FROM staff_sessions WHERE device_id = ?').run(kit.storeKeeper.deviceId);
    kit.storeKeeper = signInOn(kit.hub, kit.storeKeeper.staffId, kit.storeKeeper);
    expect(await line()).toMatch(/^\d+ [A-Z][a-z]{2}, \d+:\d\d [AP]M$/);
  });

  it('each step is in the audit log, without a name', async () => {
    await good(order('P1'));
    await good(move('P1', plus(4)));
    await good(close('P1', ['P1-1'], 'elsewhere'));
    const rows = db().prepare(`SELECT * FROM audit_entries WHERE subject_type = 'purchase_order' ORDER BY seq`).all() as Array<Record<string, unknown>>;
    expect(rows.map((r) => [r['action'], r['amount_minor'], r['reason']])).toEqual([['purchase_order_sent', 20_400, null], ['purchase_order_moved', null, null], ['purchase_order_lines_closed', null, 'elsewhere']]);
    expect(JSON.stringify(rows)).not.toContain('Karim');
  });
  it('an order nobody knows: 404; who neither orders nor receives: 403', async () => {
    await expect(one('NONE')).rejects.toThrow('PURCHASE_ORDER_NOT_FOUND');
    await expect(get('purchase-orders', kit.cashier)).rejects.toThrow('PERMISSION_DENIED');
  });
});
