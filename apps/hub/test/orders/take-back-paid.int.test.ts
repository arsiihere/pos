import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, VX, type Reply, type Who } from '../billing/fixtures';
import { startDoor, type DoorHub } from '../delivery/door-fixtures';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { handOver, kitchen, ok, PASS, serve, setTakeBack, takeBack, takeBackDirectory, typesOf } from './take-back-fixtures';

// 24 v0.3 T-1a, T-1b, §7: the owner's tests for paid bills, each on its own. Whatever the bill is, taking back moves the
// food only: everything else in the whole database stays byte by byte (bill, payments, invoice, drawer, reports' rows,
// stock). After it the dish is served as any other; or its money is given back by the normal return, never by this.
type K = ReturnType<typeof kitchen>;
const state = (k: K) => ({ rest: k.rest(), money: k.money(), stock: k.stock() });

describe('[24 T-1a] paid at the counter and at the table', () => {
  let hub: TestHub;
  let k: K;
  let cashier: Who;
  let manager: Who;
  let waiter: Who;
  let pass: Who;

  const menu = (): BranchConfig => {
    const m = voidsMenu();
    const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
    const billing = {
      ...pk.settings,
      payment_modes: [pk.settings.payment_modes[0]!],
      service_charge_bp: 0,
      service_charge_tax_profile_id: null,
      receipt: { ...pk.settings.receipt, invoice_prefix: '' },
      jurisdiction: pk.jurisdiction,
      tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: rateBpRates(1_600) }] }],
    } as SnapshotBilling;
    return { ...m, tax_enabled: true, tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }], billing };
  };

  beforeEach(async () => {
    registerFiscalAdapter(noneAdapter);
    hub = await createTestHub();
    await seedDirectory(hub, await takeBackDirectory());
    openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    k = kitchen(hub);
    cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
    ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
    manager = signIn(hub, STAFF.manager);
    waiter = signIn(hub, STAFF.orderTaker);
    pass = signIn(hub, PASS);
  });
  afterEach(async () => {
    swapBranchConfig(null);
    resetFiscalAdapters();
    await hub.close();
  });

  async function pay(bill_ref: Record<string, unknown>, split_no = 1): Promise<string> {
    const [name, id] = Object.entries(bill_ref)[0]!;
    const view = await hub.app.inject({ method: 'GET', url: `/queries/bill?${name}=${String(id)}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    const split = (view.json() as { data: { splits: Array<{ split_no: number; totals: { cash: { total_minor: number } } }> } }).data.splits.find((s) => s.split_no === split_no)!;
    const total = split.totals.cash.total_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: total }));
    return ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref, split_no, expected_total_minor: total })).result!['invoice_id'] as string;
  }
  async function giveMoneyBack(invoice_id: string, lines: unknown): Promise<Reply> {
    const asked = ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines, reason_code: 'cold' }));
    return ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
  }
  const billed = (order_id: string) => k.one('SELECT billed_at FROM orders WHERE order_id = ?', order_id)!['billed_at'];
  const isOut = (id: string) => [k.engine().lines[id]!.stage, k.line(id)['served_at'] === null, k.one('SELECT 1 AS n FROM handover_lines WHERE order_item_id = ? AND settled_at IS NULL', id) ?? null];

  /** paid, cooked, handed over and served; taken back with nothing else moved */
  async function moved(order_id: string, ids: string[]): Promise<void> {
    const was = state(k);
    const r = ok(await takeBack(hub, pass, order_id, ids));
    expect(typesOf(r).filter((t) => t !== 'AlertClosed'), 'and the card "Served?" where it was open').toEqual(['ItemsTakenBack']);
    expect(state(k)).toEqual(was);
    for (const id of ids) expect(isOut(id)).toEqual(['done', true, null]);
  }
  const cookAndServe = async (order_id: string, ids: string[]) => {
    k.start(...ids);
    k.done(...ids);
    ok(await handOver(hub, pass, order_id, ids, waiter));
    ok(await serve(hub, waiter, order_id, ids));
  };
  const takeaway = (order_id = 'O1') => appendOrder(hub, { order_id, order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'A', item_id: FX.naan, quantity: 2 }, { order_item_id: 'B', item_id: FX.piece }] });

  it('(1) a takeaway paid first: taken back, nothing but the food moves; handed over and served again', async () => {
    takeaway();
    await pay({ order_id: 'O1' });
    expect(billed('O1')).not.toBeNull();
    await cookAndServe('O1', ['A', 'B']);
    await moved('O1', ['A', 'B']);
    const was = state(k);
    ok(await handOver(hub, pass, 'O1', ['A', 'B'], waiter));
    ok(await serve(hub, waiter, 'O1', ['A', 'B']));
    expect([...state(k).rest].filter(([t, text]) => was.rest.get(t) !== text).map(([t]) => t)).toEqual([]);
    expect({ ...state(k), rest: 0 }).toEqual({ ...was, rest: 0 });
    expect(k.rows(`SELECT order_item_id FROM order_lines WHERE served_at IS NULL`)).toEqual([]);
  });

  it('(1, second run) its money is given back without ever being served again: one credit note, its OK, the row gone and not to be taken back', async () => {
    takeaway();
    const invoice = await pay({ order_id: 'O1' });
    await cookAndServe('O1', ['A', 'B']);
    await moved('O1', ['A', 'B']);
    const back = await giveMoneyBack(invoice, 'all');
    expect(back.events.filter((e) => e.event_type === 'InvoiceCredited')).toHaveLength(1);
    for (const id of ['A', 'B']) {
      expect(k.engine().lines[id]!.stage).toBe('served');
      expect(k.line(id)['served_refunded']).toBe(1);
      const r = await takeBack(hub, pass, 'O1', [id]);
      expect([r.status, r.error!.code, (r.error!.details as { stage: string }).stage]).toEqual([409, 'ITEM_WRONG_STAGE', 'refunded']);
    }
  });

  it('[T-7] eaten and then refunded whole: not taken back; refunded in part: the row may', async () => {
    takeaway();
    const invoice = await pay({ order_id: 'O1' });
    await cookAndServe('O1', ['A', 'B']);
    await giveMoneyBack(invoice, [{ order_item_id: 'A', units: 1 }, { order_item_id: 'B', units: 1 }]);
    expect((await takeBack(hub, pass, 'O1', ['B'])).error!.details).toMatchObject({ stage: 'refunded' });
    expect(ok(await takeBack(hub, pass, 'O1', ['A'])).result, 'one of its two pieces was refunded').toMatchObject({ taken_back: ['A'], skipped: [] });
  });

  it('(3) a split bill with one part paid: a row of the paid and one of the unpaid part', async () => {
    openSeating(hub, { table_id: VX.tables.T7, seating_id: 'SE' });
    appendOrder(hub, { order_id: 'O1', order_type: 'dine_in', seating_id: 'SE', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.piece }] });
    const bill_ref = { seating_id: 'SE' };
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: 'A', units: 1 }] }, { split_no: 2, lines: [{ order_item_id: 'B', units: 1 }] }] }));
    const invoice = await pay(bill_ref, 1);
    await cookAndServe('O1', ['A', 'B']);
    await moved('O1', ['A']);
    await moved('O1', ['B']);
    ok(await handOver(hub, pass, 'O1', ['B'], waiter));
    ok(await serve(hub, waiter, 'O1', ['B']));
    await pay(bill_ref, 2); // the other part is paid as if nothing had been
    expect(billed('O1')).not.toBeNull();
    // the first one is never served again: its money goes back by the normal return
    const back = await giveMoneyBack(invoice, 'all');
    expect(back.events.filter((e) => e.event_type === 'InvoiceCredited')).toHaveLength(1);
    expect([k.engine().lines['A']!.stage, k.line('A')['served_refunded']]).toEqual(['served', 1]);
  });

  it('(5) switched off for paid bills: a paid takeaway is refused with its reason; before it is paid it goes back', async () => {
    setTakeBack(hub, { back_paid: 'no' });
    takeaway();
    await cookAndServe('O1', ['A', 'B']);
    ok(await takeBack(hub, pass, 'O1', ['A']));
    await pay({ order_id: 'O1' });
    const was = state(k);
    const r = await takeBack(hub, pass, 'O1', ['B']);
    expect([r.status, r.error!.code]).toEqual([409, 'ORDER_BILLED']);
    expect(state(k)).toEqual(was);
  });

  it('(5) a split bill with one part paid is still open: rows of both parts go back; refused once its last part is paid', async () => {
    setTakeBack(hub, { back_paid: 'no' });
    openSeating(hub, { table_id: VX.tables.T7, seating_id: 'SE' });
    appendOrder(hub, { order_id: 'O1', order_type: 'dine_in', seating_id: 'SE', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.piece }] });
    const bill_ref = { seating_id: 'SE' };
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: 'A', units: 1 }] }, { split_no: 2, lines: [{ order_item_id: 'B', units: 1 }] }] }));
    await pay(bill_ref, 1);
    await cookAndServe('O1', ['A', 'B']);
    await moved('O1', ['A']);
    await moved('O1', ['B']);
    ok(await handOver(hub, pass, 'O1', ['A', 'B'], waiter));
    ok(await serve(hub, waiter, 'O1', ['A', 'B']));
    await pay(bill_ref, 2);
    for (const id of ['A', 'B']) expect((await takeBack(hub, pass, 'O1', [id])).error!.code).toBe('ORDER_BILLED');
  });

  it('(4) after the day close: refused, "The day is closed."', async () => {
    takeaway();
    await pay({ order_id: 'O1' });
    await cookAndServe('O1', ['A', 'B']);
    const shift = k.one('SELECT shift_id FROM shifts')!['shift_id'] as string;
    ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: shift, counted_minor: k.one('SELECT SUM(CASE direction WHEN \'in\' THEN amount_minor ELSE -amount_minor END) + 1000000 AS n FROM bill_payments')!['n'] }));
    hub.clock.advance(6 * 60 * 60_000); // a day opened just now does not close
    expect(typesOf(ok(await post(hub, manager, 'close-business-day', 'CloseBusinessDay', {})))).toContain('BusinessDayClosed');
    const was = state(k);
    const r = await takeBack(hub, pass, 'O1', ['A']);
    expect([r.status, r.error!.code]).toEqual([409, 'BUSINESS_DAY_NOT_OPEN']);
    expect(state(k)).toEqual(was);
  });
});

describe('[24 T-1a, T-7] (2) a prepaid delivery', () => {
  let d: DoorHub;
  afterEach(async () => {
    await d.stop();
  });

  it('before the rider leaves: taken back and packed again; out with the rider, delivered: "It has left with the rider."; back at the counter: not waiting, refused', async () => {
    d = await startDoor({ float_minor: 1_000_000, more_grants: ['mark-served'] });
    await d.shift();
    const k = kitchen(d.h.hub);
    const { order_id, line } = await d.placed({ pay_plan: 'prepaid', quantity: 2 });
    const due = d.dues(order_id).cash_due_minor;
    const desk = d.counter();
    ok(await d.h.call(desk, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due }));
    ok(await d.h.call(desk, 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due }));
    k.fire(line);
    k.start(line);
    k.done(line);
    const give = () => d.h.call(desk, 'MarkServed', { lines: [{ order_id, order_item_ids: [line] }] });
    const back = () => d.h.call(desk, 'TakeBack', { order_id, order_item_ids: [line] });
    ok(await give());
    const was = state(k);
    expect(ok(await back()).result).toMatchObject({ taken_back: [line] });
    expect(state(k)).toEqual(was);
    expect(k.engine().lines[line]!.stage).toBe('done');
    d.ready(order_id);
    const trip_id = await d.go([order_id]);
    const refused = async () => expect((await back()).error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { stage: 'on_trip' } });
    await refused();
    ok(await d.done({ order_id, trip_id }));
    await refused();
  });

  it('(5) switched off for paid bills: refused before the rider leaves, too', async () => {
    d = await startDoor({ float_minor: 1_000_000, more_grants: ['mark-served'] });
    await d.shift();
    const k = kitchen(d.h.hub);
    const { order_id, line } = await d.placed({ pay_plan: 'prepaid', quantity: 2 });
    const due = d.dues(order_id).cash_due_minor;
    const desk = d.counter();
    ok(await d.h.call(desk, 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due }));
    ok(await d.h.call(desk, 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due }));
    k.fire(line);
    k.start(line);
    k.done(line);
    ok(await d.h.call(desk, 'MarkServed', { lines: [{ order_id, order_item_ids: [line] }] }));
    setTakeBack(d.h.hub, { back_paid: 'no' });
    const was = state(k);
    expect((await d.h.call(desk, 'TakeBack', { order_id, order_item_ids: [line] })).error).toMatchObject({ code: 'ORDER_BILLED' });
    expect(state(k)).toEqual(was);
  });
});
