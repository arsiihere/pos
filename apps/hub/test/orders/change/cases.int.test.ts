import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bindChangeRules } from '../../../src/orders/change/settings';
import { ulid } from '../../customers/fixtures';
import { ackCheckPrint } from '../../helpers/check-ack';
import { FX } from '../fixtures';
import { put } from './moves';
import { engineOf, finish, fresh, linesOf, ok, row, seating, serve, start, startChange, stopChange, type ChangeHub } from './rig';

// 21 §2 R-9, R-12, R-13, R-16 to R-22, §6: everything that is not "a dish goes", and every reason not to.
let h: ChangeHub;
beforeEach(async () => {
  h = await startChange();
});
afterEach(() => stopChange(h));

const line = <M extends object>(item_id: string, quantity = 1, more: M = {} as M) => ({ order_item_id: ulid(), item_id, quantity, ...more });
const all = (group: object, to: object, more: object = {}) => ({ from: group, lines: 'all', to, ...more });
const some = (group: object, ids: string[], to: object, more: object = {}) => ({ from: group, lines: ids.map((order_item_id) => ({ order_item_id })), to, ...more });
const db = () => h.hub.deps.db;
const desk = (type: string, payload: object) => h.call(h.desk, type, payload as Record<string, unknown>);
const idOf = (r: { result?: Record<string, unknown> }) => r.result!['order_id'] as string;
const moved = (r: { events: Array<{ event_type: string; payload: Record<string, unknown> }> }) => r.events.find((e) => e.event_type === 'OrderLinesMoved')!.payload as Record<string, never>;
const types = (r: { events: Array<{ event_type: string }> }) => r.events.map((e) => e.event_type);
const billOf = async (order_id: string) => ok(await desk('SetSplits', { bill_ref: { order_id }, mode: 'none' })).result!['bill_id'] as string;
const pay = async (order_id: string, amount_minor: number) => {
  const due = h.total(order_id);
  ok(await desk('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor, expected_due_minor: due }));
};
const shift = async () => ok(await desk('OpenShift', { float_minor: 0, as_drawer: true }));
/** both the preview's list and the command's refusal */
async function blocked(body: object, want: object, who = h.desk): Promise<void> {
  const p = await h.preview(body, who);
  expect(p.status, JSON.stringify(p.error)).toBe(200);
  expect(p.data.blockers).toContainEqual(expect.objectContaining(want));
  expect(p.data.target.new_total).toBeNull();
  const count = db().prepare('SELECT COUNT(*) FROM events').pluck().get();
  const r = await h.call(who, 'ChangeOrder', { ...body, seen: p.data.seen });
  expect(r.error).toMatchObject({ code: 'ORDER_CHANGE_BLOCKED', details: p.data.blockers[0] });
  expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(count);
}

describe('[21 R-16] when not', () => {
  /** the same situation on the side the dishes leave and on the side they come to */
  const sides = async (make: (order_id: string) => Promise<void>, want: object, type: 'takeaway' | 'dine_in' = 'dine_in') => {
    const a = await h.order(type, [line(FX.naan)]);
    const b = await h.order('takeaway', [line(FX.naan)]);
    await make(a.order_id);
    await blocked(all(a.group, { takeaway: { order_id: b.order_id } }), { side: 'source', ...want });
    const to = type === 'dine_in' ? { table: { table_id: 'T3', seating_id: a.seating_id } } : { takeaway: { order_id: a.order_id } };
    await blocked(all(b.group, to), { side: 'target', ...want });
  };

  it('money on the bill', async () => {
    await shift();
    await sides((id) => pay(id, 1_000), { blocker: 'money', amount_minor: 1_000 });
  });

  it('paid', async () => {
    await shift();
    await sides(async (id) => {
      const total = h.total(id);
      await pay(id, total);
      ok(await desk('CloseSplit', { bill_ref: { order_id: id }, split_no: 1, expected_total_minor: total }));
    }, { blocker: 'paid' }, 'takeaway');
  });

  it('a part of a split is closed', async () => {
    await shift();
    const o = await h.order('takeaway', [line(FX.naan), line(FX.naan)]);
    ok(await desk('SetSplits', { bill_ref: { order_id: o.order_id }, mode: 'equal', n: 2 }));
    const half = h.total(o.order_id) / 2;
    ok(await desk('AddPayment', { bill_ref: { order_id: o.order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: half, expected_due_minor: half }));
    ok(await desk('CloseSplit', { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: half }));
    await blocked(all(o.group, fresh('dine_in')), { side: 'source', blocker: 'split_closed' });
  });

  it('a discount on the whole bill', async () => {
    await sides(async (id) => {
      const bill_id = await billOf(id);
      put(h.hub, bill_id, 'DiscountApplied', { bill_id, kind: 'percent', value: 1_000, amount_minor: 300, reason_code: 'goodwill', has_note: false, note_id: null, requester_staff_id: 'S_CH_DESK', approver_staff_id: 'S_CH_DESK', alert_id: null, replaces: false }, 'bill');
    }, { blocker: 'discount' });
  });

  it('a request to a manager, on an order or on the bill', async () => {
    const ask = h.who('S_CH_ASK');
    await sides(async (id) => {
      ok(await h.call(ask, 'ApplyDiscount', { bill_ref: { order_id: id }, kind: 'percent', value: 1_000, reason_code: 'complaint' }));
    }, { blocker: 'request', kinds: ['discount'] });
  });

  it('a comp asked for a dish', async () => {
    const ask = h.who('S_CH_ASK');
    const N = line(FX.naan);
    const o = await h.order('takeaway', [N]);
    ok(await h.call(ask, 'CompLine', { order_item_id: N.order_item_id, units: 1, reason_code: 'goodwill' }));
    await blocked(all(o.group, fresh('parking')), { side: 'source', blocker: 'request', kinds: ['comp'] });
  });

  it('the counter takes the payment on another device; the own device goes on', async () => {
    await sides(async (id) => {
      ok(await h.call(h.who('S_CH_DESK'), 'StartPaying', { bill_ref: { order_id: id } }));
    }, { blocker: 'paying', staff_name: 'S_CH_DESK' });
    const own = await h.order('parking', [line(FX.naan)]);
    ok(await desk('StartPaying', { bill_ref: { order_id: own.order_id } }));
    ok(await h.change(all(own.group, fresh('takeaway'))));
  });

  it('the rider is gone; he came back and the bag is not checked', async () => {
    const a = await h.order('delivery', [line(FX.naan)]);
    const t = await h.order('takeaway', [line(FX.naan)]);
    const key = (state: string, bag: string | null) => db().prepare('UPDATE delivery_keys SET state = ?, bag = ? WHERE root_order_id = ?').run(state, bag, a.order_id);
    for (const state of ['out', 'delivered', 'settled']) {
      key(state, null);
      await blocked(all(a.group, fresh('takeaway')), { side: 'source', blocker: 'rider' });
      await blocked(all(t.group, { delivery: { order_id: a.order_id } }), { side: 'target', blocker: 'rider' });
    }
    key('came_back', 'waiting');
    await blocked(all(a.group, fresh('takeaway')), { side: 'source', blocker: 'bag' });
    key('came_back', null); // the customer comes for it
    expect((await h.preview(all(a.group, fresh('takeaway')))).data.blockers).toEqual([]);
    const r = await h.preview(all(t.group, { delivery: { order_id: a.order_id } }));
    expect(r.error).toMatchObject({ code: 'DELIVERY_NOT_EDITABLE' }); // as an addition to it
  });

  it('a bill that is reopened for corrections only', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    const bill_id = await billOf(o.order_id);
    db().prepare("UPDATE bills SET reopen_mode = 'corrections' WHERE bill_id = ?").run(bill_id);
    db().prepare('INSERT INTO bill_orders (bill_id, order_id) VALUES (?, ?)').run(bill_id, o.order_id);
    await blocked(all(o.group, fresh('takeaway')), { side: 'source', blocker: 'corrections' });
  });
});

describe('[21 R-17] a split that is not paid', () => {
  it('by amount it is dropped whole, on both sides; the rows of a plan go with their dishes', async () => {
    const [A, B] = [line(FX.naan), line(FX.piece)];
    const o = await h.order('dine_in', [A, B]);
    const total = h.total(o.order_id);
    ok(await desk('SetSplits', { bill_ref: { order_id: o.order_id }, mode: 'amount', splits: [{ split_no: 1, share_minor: 50_000 }, { split_no: 2, share_minor: total - 50_000 }] }));
    const body = some(o.group, [A.order_item_id], fresh('takeaway'));
    expect((await h.preview(body)).data.drops_split_plan).toBe(true);
    ok(await h.change(body));
    expect(db().prepare('SELECT COUNT(*) FROM bill_splits').pluck().get()).toBe(1);

    const t = await h.order('takeaway', [line(FX.naan)]);
    const c = await h.order('parking', [line(FX.naan), line(FX.naan)]);
    ok(await desk('SetSplits', { bill_ref: { order_id: c.order_id }, mode: 'amount', splits: [{ split_no: 1, share_minor: 1_000 }, { split_no: 2, share_minor: 5_000 }] }));
    ok(await h.change(all(t.group, { parking: { car_number: 'leb-1234', car_type: 'sedan' } })));
    expect(h.total(c.order_id)).toBe(9_000);
    expect(db().prepare("SELECT COUNT(*) FROM bill_splits s JOIN bills b USING (bill_id) WHERE b.scope = 'key'").pluck().get()).toBe(1);

    const [X, Y] = [line(FX.naan), line(FX.piece)];
    const p = await h.order('dine_in', [X, Y], { table_id: 'T5' });
    ok(await desk('SetSplits', { bill_ref: { order_id: p.order_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: X.order_item_id, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: Y.order_item_id, units: 1 }] }] }));
    const r = ok(await h.change(some(p.group, [X.order_item_id], fresh('takeaway'))));
    expect(r.shown.drops_split_plan).toBe(true);
    expect(db().prepare('SELECT order_item_id FROM bill_split_lines').pluck().all()).toEqual([Y.order_item_id]);
  });
});

describe('[21 R-18] rounds on hold', () => {
  const heldTable = async () => {
    const A = line(FX.naan);
    const H = line(FX.piece);
    const o = await h.order('dine_in', [A]);
    const held = ulid();
    ok(await desk('SubmitOrder', { order_id: held, order_type: 'dine_in', table_id: 'T3', seating_id: o.seating_id, lines: [H], hold: true }));
    return { o, A, H, held };
  };

  it('to a table and to a car they stay on hold', async () => {
    const { o, held } = await heldTable();
    const r = ok(await h.change(all(o.group, fresh('parking'))));
    const round = (r.result!['rounds'] as Array<{ from_order_id: string; order_id: string }>).find((x) => x.from_order_id === held)!.order_id;
    expect(row(h, round)).toMatchObject({ held: 1, moved_from_order_id: held });
    expect(engineOf(h).orders[round]).toMatchObject({ held: true });
    expect(types(r)).toContain('OrderHeld');
    expect(h.hub.logs()).not.toContain('engine diagnostic');
  });

  it('to a takeaway the sheet asks: "Send now" cooks them, "Leave out" removes them', async () => {
    const { o, held, H, A } = await heldTable();
    await blocked(all(o.group, fresh('takeaway')), { side: 'source', blocker: 'held', order_item_ids: [H.order_item_id] });
    const dropped = (await h.preview(all(o.group, fresh('takeaway'), { held: 'drop' }))).data;
    expect(dropped).toMatchObject({ target: { new_total: 3_000 }, source: { new_total: 0 }, lines: [{ order_item_id: A.order_item_id }] });
    const sent = ok(await h.change(all(o.group, fresh('takeaway'), { held: 'send' })));
    expect(h.total(idOf(sent))).toBe(123_000);
    expect(engineOf(h).lines[H.order_item_id]!.fire_ms).not.toBeNull();
    expect(h.hub.logs()).not.toContain('engine diagnostic');
    expect(row(h, held)).toMatchObject({ moved_to_order_id: expect.any(String) });
  });

  it('"Leave out" is a removal as today', async () => {
    const { o, held, H } = await heldTable();
    const r = ok(await h.change(all(o.group, fresh('takeaway'), { held: 'drop' })));
    expect(types(r).filter((t) => t === 'ItemRemoved' || t === 'OrderCancelled')).toEqual(['ItemRemoved', 'OrderCancelled']);
    expect(row(h, held)).toMatchObject({ moved_to_order_id: null });
    expect(linesOf(h, held)).toMatchObject([{ order_item_id: H.order_item_id, removed_units: 1 }]);
    expect(seating(h, o.seating_id!)['state']).toBe('SEATED');
  });
});

describe('[21 R-9] the delivery charge', () => {
  it('goes off when the delivery becomes something else; leaves the kitchen nothing to do', async () => {
    const o = await h.order('delivery', [line(FX.naan)]);
    const r = ok(await h.change(all(o.group, fresh('takeaway'))));
    expect(r.shown).toMatchObject({ source: { old_total: 18_300, new_total: 0 }, target: { new_total: 3_000 }, reasons: expect.arrayContaining([{ code: 'delivery_charge', side: 'source', old_minor: 15_000, new_minor: null }]) });
    expect(r.events.find((e) => e.event_type === 'ItemRemoved')!.payload).toMatchObject({ cause: 'order_change' });
    expect(db().prepare('SELECT state FROM delivery_keys').pluck().get()).toBe('cancelled');
  });

  it('comes back when a dish leaves a free delivery; never falls because dishes leave', async () => {
    const dishes = [line(FX.piece), line(FX.piece), line(FX.piece)];
    const o = await h.order('delivery', dishes); // 396,000: free above 300,000
    expect(h.total(o.order_id)).toBe(396_000);
    const r = ok(await h.change(some(o.group, [dishes[0]!.order_item_id], fresh('takeaway'))));
    expect(r.shown).toMatchObject({ source: { new_total: 264_000 + 15_000 }, reasons: expect.arrayContaining([{ code: 'delivery_charge', side: 'source', old_minor: 0, new_minor: 15_000 }]) });
    expect(h.total(o.order_id)).toBe(279_000);
    // a delivery that gets dishes may become free
    ok(await h.change(all({ order_ids: [idOf(r)] }, { delivery: { order_id: o.order_id } })));
    expect(h.total(o.order_id)).toBe(396_000);
  });

  it('a charge a manager typed, or gave free, stays', async () => {
    const o = await h.order('delivery', [line(FX.naan), line(FX.naan)]);
    const charge = db().prepare('SELECT charge_line_id FROM delivery_keys').pluck().get() as string;
    put(h.hub, o.order_id, 'LinePriceSet', { order_item_id: charge, price_minor: 5_000, reason: 'manager', note_id: null });
    const t = await h.order('takeaway', [line(FX.piece), line(FX.piece), line(FX.piece)]);
    ok(await h.change(all(t.group, { delivery: { order_id: o.order_id } })));
    expect(h.total(o.order_id)).toBe(6_600 + 396_000 + 5_000);
  });

  it('the first round of a delivery goes, a later one stays: the delivery and its charge live on', async () => {
    const o = await h.order('delivery', [line(FX.naan)]);
    const more = ulid();
    ok(await desk('SubmitOrder', { order_id: more, order_type: 'delivery', adds_to_order_id: o.order_id, lines: [line(FX.naan)] }));
    const first = linesOf(h, o.order_id)[0]!.order_item_id;
    const r = ok(await h.change(some(o.group, [first], fresh('takeaway'))));
    expect(types(r)).not.toContain('OrderEmptied');
    expect(h.total(more)).toBe(18_300);
    expect(db().prepare('SELECT state FROM delivery_keys').pluck().get()).toBe('waiting');
  });

  it('every check of a new delivery counts, in the preview too', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    expect((await h.preview(all(o.group, fresh('delivery', { area_id: 'A_OFF' })))).error?.code).toBe('DELIVERY_AREA_INVALID');
    expect((await h.preview(all(o.group, fresh('delivery', { pays_with_minor: 100 })))).error).toMatchObject({ details: { issues: [{ message: 'below_due' }] } });
    expect((await h.preview(all(o.group, fresh('delivery', { pays_with_minor: 20_000 })))).status).toBe(200);
  });
});

describe('[21 R-12, R-13] the kitchen', () => {
  const soon = 2 * 3_600_000;

  it('a pickup for later sits down: cooking starts now, and the sheet says it', async () => {
    const K = line(FX.piece);
    const at = h.hub.clock.branchNow() + soon;
    const o = await h.order('takeaway', [K], { more: { pickup_at_ms: at } });
    const planned = engineOf(h).lines[K.order_item_id]!.fire_ms!;
    const r = ok(await h.change(all(o.group, fresh('dine_in'))));
    expect(r.shown.reasons).toContainEqual({ code: 'cooking_now' });
    expect(moved(r)['replan']).toEqual([K.order_item_id]);
    expect(engineOf(h).lines[K.order_item_id]!.fire_ms!).toBeLessThan(planned - 3_600_000);
    expect(engineOf(h).orders[idOf(r)]!.promise_ms!).toBeLessThan(at);
    expect(row(h, idOf(r))['pickup_at_ms']).toBeNull();
  });

  it('a target with its own time: what nobody started waits for it, what cooks goes on', async () => {
    const [K, N] = [line(FX.piece), line(FX.naan)];
    const o = await h.order('dine_in', [K, N]);
    start(h, o.order_id, [K.order_item_id]);
    const before = engineOf(h).lines[K.order_item_id]!;
    const at = h.hub.clock.branchNow() + soon;
    const r = ok(await h.change(all(o.group, fresh('takeaway', { pickup_at_ms: at }))));
    expect(engineOf(h).lines[K.order_item_id]).toMatchObject({ stage: 'cooking', station_id: before.station_id, started_at: before.started_at });
    expect(engineOf(h).lines[N.order_item_id]!.fire_ms!).toBeGreaterThan(at - 3_600_000);
    expect(row(h, idOf(r))['pickup_at_ms']).toBe(at);
    expect(h.hub.logs()).not.toContain('engine diagnostic');
    expect((await h.preview(all({ order_ids: [idOf(r)] }, fresh('takeaway', { pickup_at_ms: 5 })))).error?.code).toBe('PICKUP_TIME_INVALID');
  });

  it('a dish that waited 20 minutes keeps its turn; the waiter who took it stays its waiter', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    const placed = row(h, o.order_id)['placed_at'];
    h.hub.clock.advance(1_200_000);
    const r = ok(await h.change(all(o.group, fresh('takeaway'))));
    expect(row(h, idOf(r))).toMatchObject({ first_placed_at: placed, placed_by: 'S_CH_DESK' });
    expect(row(h, idOf(r))['placed_at']).toBeGreaterThan(placed as number);
    expect(engineOf(h).orders[idOf(r)]!.placed_at).toBe(placed);
  });

  it('PACK comes with a takeaway and goes at a table; not on what the guest already has', async () => {
    const [K, N] = [line(FX.piece), line(FX.naan)];
    const o = await h.order('parking', [K, N]);
    start(h, o.order_id, [N.order_item_id]);
    finish(h, o.order_id, [N.order_item_id]);
    await serve(h, o.order_id, [N.order_item_id]);
    const r = ok(await h.change(all(o.group, fresh('takeaway'))));
    expect(linesOf(h, idOf(r)).map((l) => l['pack'])).toEqual([1, 0]);
    const back = ok(await h.change(all({ order_ids: [idOf(r)] }, fresh('dine_in'))));
    expect(linesOf(h, idOf(back)).map((l) => l['pack'])).toEqual([0, 0]);
  });
});

describe('[21 R-19, R-20, R-22] the target', () => {
  it('an open token: its number, an addition to it; no second customer', async () => {
    const o = await h.order('takeaway', [line(FX.naan)], { more: { takeaway: { customer_name: 'Ali', phone: '03001112223' } } });
    const t = await h.order('dine_in', [line(FX.naan)]);
    const r = ok(await h.change(all(t.group, { takeaway: { order_id: o.order_id } })));
    expect(r.result).toMatchObject({ token: 1, target: { old_total: 3_000, new_total: 6_000 } });
    expect(row(h, idOf(r))).toMatchObject({ token: 1, bill_key: `takeaway:${o.order_id}`, customer_name: null });
  });

  it('a token lives as long as one of its rounds, also when the first has gone: additions and dishes still go there', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    const add = ulid();
    ok(await desk('SubmitOrder', { order_id: add, order_type: 'takeaway', adds_to_order_id: o.order_id, lines: [line(FX.naan)] }));
    ok(await h.change(some(o.group, [linesOf(h, o.order_id)[0]!.order_item_id], fresh('dine_in'))));
    const more = ulid();
    ok(await desk('SubmitOrder', { order_id: more, order_type: 'takeaway', adds_to_order_id: o.order_id, lines: [line(FX.naan)] }));
    expect(row(h, more)).toMatchObject({ token: 1, bill_key: `takeaway:${o.order_id}` });
    const t = await h.order('parking', [line(FX.naan)]);
    ok(await h.change(all(t.group, { takeaway: { order_id: o.order_id } })));
    expect(h.total(add)).toBe(9_000);
  });

  it('a round for a token that is now a table: ORDER_MOVED, and the number is not used again', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    ok(await h.change(all(o.group, fresh('dine_in'))));
    const late = await desk('SubmitOrder', { order_id: ulid(), order_type: 'takeaway', adds_to_order_id: o.order_id, lines: [line(FX.naan)] });
    expect(late.error).toMatchObject({ code: 'ORDER_MOVED', details: { order_type: 'dine_in', label: 'T4' } });
    const next = await h.order('takeaway', [line(FX.naan)]);
    expect(row(h, next.order_id)['token']).toBe(2);
  });

  it('the same car on the same day is the same bill; its own car, token or table is no target', async () => {
    const car = await h.order('parking', [line(FX.naan)], { plate: 'LEB 1234' });
    const t = await h.order('dine_in', [line(FX.naan)]);
    const r = ok(await h.change(all(t.group, { parking: { car_number: 'leb-1234', car_type: 'sedan' } })));
    expect(r.result).toMatchObject({ target: { old_total: 3_000, new_total: 6_000 } });
    for (const to of [{ parking: { car_number: 'LEB1234', car_type: 'sedan' } }]) expect((await h.preview(all(car.group, to))).error?.details['reason']).toBe('same_target');
    const token = await h.order('takeaway', [line(FX.naan)]);
    expect((await h.preview(all(token.group, { takeaway: { order_id: token.order_id } }))).error?.details['reason']).toBe('same_target');
    const table = await h.order('dine_in', [line(FX.naan)], { table_id: 'T5' });
    expect((await h.preview(all(table.group, { table: { table_id: 'T5', seating_id: table.seating_id } }))).error?.details['reason']).toBe('same_target');
  });

  it('a table: occupied, free, not clean, or not the guests the sheet saw', async () => {
    const t = await h.order('takeaway', [line(FX.naan)]);
    const at = await h.order('dine_in', [line(FX.naan)], { table_id: 'T5' });
    expect((await h.preview(all(t.group, { table: { table_id: 'T5', party_size: 2 } }))).error?.code).toBe('TABLE_NOT_FREE');
    expect((await h.preview(all(t.group, { table: { table_id: 'T5', seating_id: 'other' } }))).error?.code).toBe('TABLE_SEATING_CHANGED');
    expect((await h.preview(all(t.group, { table: { table_id: 'T4' } }))).error?.code).toBe('VALIDATION_FAILED');
    const r = ok(await h.change(all(t.group, { table: { table_id: 'T5', seating_id: at.seating_id } })));
    expect(r.result).toMatchObject({ seating_id: at.seating_id, target: { new_total: 6_300 } });
    db().prepare("UPDATE seatings SET state = 'NEEDS_CLEANING' WHERE seating_id = ?").run(at.seating_id);
    const u = await h.order('takeaway', [line(FX.naan)]);
    expect((await h.preview(all(u.group, { table: { table_id: 'T5', seating_id: at.seating_id } }))).error?.code).toBe('TABLE_NEEDS_CLEANING');
  });

  it('the customer goes with the whole order, and stays when a part goes', async () => {
    const [A, B] = [line(FX.naan), line(FX.naan)];
    const o = await h.order('takeaway', [A, B], { more: { takeaway: { customer_name: 'Ali', phone: '03001112223' } } });
    const part = ok(await h.change(some(o.group, [A.order_item_id], fresh('parking'))));
    expect(row(h, idOf(part))).toMatchObject({ customer_name: null, phone: null });
    const r = ok(await h.change(all(o.group, fresh('dine_in'))));
    expect(row(h, idOf(r))).toMatchObject({ customer_name: 'Ali', phone: '03001112223' });
    expect(db().prepare('SELECT COUNT(DISTINCT customer_id) FROM customer_orders').pluck().get()).toBe(1);
  });

  it('two rounds of a table: two rounds of one token, one customer', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    ok(await desk('SubmitOrder', { order_id: ulid(), order_type: 'dine_in', table_id: 'T3', seating_id: o.seating_id, lines: [line(FX.piece)] }));
    const r = ok(await h.change(all(o.group, fresh('takeaway', { customer_name: 'Sana', phone: '03001112223' }))));
    const rounds = r.result!['rounds'] as Array<{ order_id: string }>;
    expect(rounds).toHaveLength(2);
    expect(rounds.map((x) => row(h, x.order_id)['bill_key'])).toEqual([`takeaway:${idOf(r)}`, `takeaway:${idOf(r)}`]);
    expect(rounds.map((x) => row(h, x.order_id)['token'])).toEqual([1, 1]);
    expect(h.total(idOf(r))).toBe(123_000);
    expect(types(r).filter((t) => t === 'CustomerCreated')).toHaveLength(1);
  });
});

describe('[21 R-21] the old table', () => {
  it('nothing was served: free when ticked, else the guests wait there', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    expect((await h.preview(all(o.group, fresh('takeaway')))).data.table).toEqual({ table_id: 'T3', served: false });
    const r = ok(await h.change(all(o.group, fresh('takeaway'), { free_table: true })));
    expect(r.result!['table']).toBe('free');
    expect(seating(h, o.seating_id!)).toMatchObject({ state: 'CLOSED', close_reason: 'left_without_order' });
    expect((await h.preview(some({ order_ids: [idOf(r)] }, [linesOf(h, idOf(r))[0]!.order_item_id], fresh('parking')))).data.table).toBeNull();
  });

  it('something was served there: to clean, with its bill closed empty', async () => {
    bindChangeRules({ served_moves: () => true });
    const N = line(FX.naan);
    const o = await h.order('dine_in', [N]);
    const bill_id = await billOf(o.order_id);
    start(h, o.order_id, [N.order_item_id]);
    finish(h, o.order_id, [N.order_item_id]);
    await serve(h, o.order_id, [N.order_item_id]);
    const r = ok(await h.change(all(o.group, fresh('takeaway'))));
    expect(r.result!['table']).toBe('clean');
    expect(seating(h, o.seating_id!)['state']).toBe('NEEDS_CLEANING');
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
  });

  it('a part goes: the table and its bill stay as they are', async () => {
    const [A, B] = [line(FX.naan), line(FX.naan)];
    const o = await h.order('dine_in', [A, B]);
    const r = ok(await h.change(some(o.group, [A.order_item_id], fresh('takeaway'), { free_table: true })));
    expect(r.result!['table']).toBeNull();
    expect(seating(h, o.seating_id!)['state']).toBe('ORDERED');
    expect(row(h, o.order_id)['cancelled_at']).toBeNull();
  });
});

describe('[21 §6] hard cases', () => {
  it('a printed check bill: the sheet says it is no longer right', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    ackCheckPrint(db(), await billOf(o.order_id), h.hub.clock.branchNow());
    expect((await h.preview(all(o.group, fresh('takeaway')))).data.reasons).toContainEqual({ code: 'check_printed', side: 'source' });
  });

  it('a comped dish goes with its comp and its price; a removed one stays behind', async () => {
    const [A, B, C] = [line(FX.naan), line(FX.naan), line(FX.piece)];
    const o = await h.order('takeaway', [A, B, C]);
    put(h.hub, o.order_id, 'LineComped', { order_item_id: A.order_item_id, units: 1, reason_code: 'goodwill', note: null, alert_id: null, requester_staff_id: 'S_CH_DESK', approver_staff_id: 'S_CH_DESK', value_minor: 3_000 });
    ok(await desk('RemoveItems', { order_id: o.order_id, lines: [{ order_item_id: B.order_item_id }] }));
    const r = ok(await h.change(all(o.group, fresh('delivery'))));
    expect(r.shown.lines.map((l) => l.order_item_id)).toEqual([A.order_item_id, C.order_item_id]);
    expect(linesOf(h, idOf(r)).find((l) => l.order_item_id === A.order_item_id)).toMatchObject({ comped_units: 1, comp_minor: 3_000, price_minor: 3_000 });
    expect(h.total(idOf(r))).toBe(132_000 + 15_000);
    expect(linesOf(h, o.order_id).map((l) => l.order_item_id)).toContain(B.order_item_id);
  });

  it('a weight that is still missing: the new price per kg, entered as always', async () => {
    const F = { order_item_id: ulid(), item_id: FX.gram };
    const o = await h.order('takeaway', [F]);
    const r = ok(await h.change(all(o.group, fresh('delivery'))));
    expect(linesOf(h, idOf(r))[0]).toMatchObject({ price_minor: 440_000, line_total_minor: null });
    ok(await desk('SetLineWeight', { order_item_id: F.order_item_id, quantity: 500 }));
    expect(linesOf(h, idOf(r))[0]).toMatchObject({ line_total_minor: 220_000 });
  });

  it('no open day: refused as everywhere', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    const closed = { ...engineOf(h), business_day: null };
    h.hub.deps.state.swap(closed as never);
    expect((await h.preview(all(o.group, fresh('parking')))).error?.code).toBe('BUSINESS_DAY_NOT_OPEN');
  });
});

describe('[21 task 4] what the fresh review found', () => {
  const payAll = async (order_id: string) => {
    const total = h.total(order_id);
    await pay(order_id, total);
    ok(await desk('CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: total }));
  };
  const again = async (o: { seating_id: string | null }, l: object) => {
    const order_id = ulid();
    ok(await desk('SubmitOrder', { order_id, order_type: 'dine_in', table_id: 'T3', seating_id: o.seating_id, lines: [l] }));
    return { order_id, group: { order_ids: [order_id] } };
  };

  it('a split made while the sheet was open: what it drops was not shown, so the sheet asks again', async () => {
    const [A, B] = [line(FX.naan), line(FX.piece)];
    const o = await h.order('dine_in', [A, B]);
    const body = some(o.group, [A.order_item_id], fresh('takeaway'));
    const { seen } = (await h.preview(body)).data;
    ok(await desk('SetSplits', { bill_ref: { order_id: o.order_id }, mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: A.order_item_id, units: 1 }] }, { split_no: 2, lines: [{ order_item_id: B.order_item_id, units: 1 }] }] }));
    const r = await h.call(h.desk, 'ChangeOrder', { ...body, seen });
    expect(r.error).toMatchObject({ code: 'ORDER_CHANGED', details: { preview: { drops_split_plan: true } } });
  });

  it('a table that paid one round and waits for its food: never free, it goes back to "To clean"', async () => {
    await shift();
    const a = await h.order('dine_in', [line(FX.piece)]);
    await payAll(a.order_id);
    expect(seating(h, a.seating_id!)['state']).toBe('NEEDS_CLEANING');
    for (const free_table of [true, false]) {
      const b = await again(a, line(FX.naan));
      const r = ok(await h.change(all(b.group, fresh('takeaway'), { free_table })));
      expect(r.shown.table).toEqual({ table_id: 'T3', served: true });
      expect(r.result!['table']).toBe('clean');
      expect(seating(h, a.seating_id!)['state']).toBe('NEEDS_CLEANING');
      expect(row(h, a.order_id)['cancelled_at']).toBeNull();
    }
    expect((await desk('CleanTable', { table_id: 'T3', seating_id: a.seating_id })).error?.code).toBe('TABLE_HAS_UNSERVED');
  });

  it('the old bill of a table is open for corrections: the bill of now goes on, with its own dishes and totals only', async () => {
    await shift();
    const a = await h.order('dine_in', [line(FX.piece)]);
    await payAll(a.order_id);
    const b = await again(a, line(FX.naan));
    db().prepare("UPDATE bills SET reopen_mode = 'corrections', state = 'open', closed_at = NULL WHERE bill_id = (SELECT bill_id FROM bill_orders WHERE order_id = ?)").run(a.order_id);
    db().prepare('UPDATE orders SET billed_at = NULL WHERE order_id = ?').run(a.order_id);
    await blocked(all(a.group, fresh('takeaway')), { side: 'source', blocker: 'corrections' });
    const t = await h.order('takeaway', [line(FX.naan)]);
    const into = (await h.preview(all(t.group, { table: { table_id: 'T3', seating_id: a.seating_id } }))).data;
    expect(into).toMatchObject({ blockers: [], target: { old_total: 3_200, new_total: 6_300 } });
    const r = ok(await h.change(all(b.group, fresh('takeaway'))));
    expect(r.shown).toMatchObject({ source: { old_total: 3_200, new_total: 0 }, target: { new_total: 3_000 } });
    expect(row(h, a.order_id)).toMatchObject({ cancelled_at: null, moved_to_order_id: null });
  });

  it('only the extra has another price: it counts while the weight is missing, and for a part of a line', async () => {
    await stopChange(h);
    h = await startChange({
      menu: (m) => ({
        ...m,
        items: m.items.map((i) => (i.item_id === FX.gram ? { ...i, modifier_group_ids: [FX.optionGroup] } : i)),
        modifier_groups: m.modifier_groups.map((g) => ({ ...g, options: g.options.map((x) => ({ ...x, linked_item_id: null })) })),
        type_prices: { delivery: { items: {}, options: { [FX.option]: 11_000 }, deals: {} } },
      }),
    });
    const F = { order_item_id: ulid(), item_id: FX.gram, options: [{ option_id: FX.option, quantity: 1 }] };
    const o = await h.order('takeaway', [F]);
    const r = ok(await h.change(all(o.group, fresh('delivery'))));
    expect(JSON.parse(linesOf(h, idOf(r))[0]!['option_prices_json'] as string)).toMatchObject([{ price_minor: 11_000 }]);
  });

  it('a new table is opened only by who takes orders, in the preview too', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    const pays = h.who('S_CH_PAY');
    expect((await h.preview(all(o.group, fresh('dine_in')), pays)).error?.code).toBe('PERMISSION_DENIED');
    expect((await h.call(pays, 'ChangeOrder', { ...all(o.group, fresh('dine_in')), seen: 'x' })).error?.code).toBe('PERMISSION_DENIED');
    expect((await h.preview(all(o.group, fresh('parking')), pays)).status).toBe(200);
  });

  it('a table that somebody has open takes no dishes, as it takes no round', async () => {
    const at = await h.order('dine_in', [line(FX.naan)], { table_id: 'T5' });
    const t = await h.order('takeaway', [line(FX.naan)]);
    db().prepare('DELETE FROM table_locks').run();
    db().prepare("INSERT INTO table_locks (table_id, seating_id, staff_id, device_id, locked_at, last_activity_at) VALUES ('T5', ?, 'S_CH_WAIT', 'other', 1, 1)").run(at.seating_id);
    expect((await h.preview(all(t.group, { table: { table_id: 'T5', seating_id: at.seating_id } }))).error?.code).toBe('TABLE_ALREADY_LOCKED');
  });

  it('dishes from one delivery to another: the sheet names both charges', async () => {
    const A = line(FX.naan);
    const o = await h.order('delivery', [A, line(FX.naan)]);
    const r = ok(await h.change(all(o.group, fresh('delivery'))));
    expect(r.shown.reasons.filter((x) => x.code === 'delivery_charge')).toEqual([
      { code: 'delivery_charge', side: 'target', old_minor: null, new_minor: 15_000 },
      { code: 'delivery_charge', side: 'source', old_minor: 15_000, new_minor: null },
    ]);
  });

  it('the cash covers the old price only: the old price stays possible', async () => {
    bindChangeRules({ started_price: () => 'staff' });
    const K = line(FX.piece);
    const o = await h.order('takeaway', [K]);
    start(h, o.order_id, [K.order_item_id]);
    const body = all(o.group, fresh('delivery', { pays_with_minor: 140_000 }));
    const p = (await h.preview(body)).data;
    expect(p.price_choice).toMatchObject({ old: { target: { new_total: 135_000 } }, new: null });
    expect((await h.preview({ ...body, started_price: 'new' })).error).toMatchObject({ details: { issues: [{ message: 'below_due' }] } });
    ok(await h.change({ ...body, started_price: 'old' }));
  });

  it('sent back and being made again: the guest has nothing, so it may go; a raita beside a karahi is not asked about', async () => {
    const K = { ...line(FX.piece), options: [{ option_id: FX.option, quantity: 1, order_item_id: ulid() }] };
    const o = await h.order('dine_in', [K]);
    expect((await h.preview(all(o.group, fresh('takeaway')))).data.blockers).toEqual([]);
    const P = line(FX.naan);
    const q = await h.order('dine_in', [P], { table_id: 'T5' });
    start(h, q.order_id, [P.order_item_id]);
    finish(h, q.order_id, [P.order_item_id]);
    await serve(h, q.order_id, [P.order_item_id]);
    expect((await h.preview(all(q.group, fresh('takeaway')))).error?.details['reason']).toBe('served_at_table');
    ok(await desk('ReturnToKitchen', { order_item_id: P.order_item_id, return_order_item_id: ulid(), mode: 'remake' }));
    const r = ok(await h.change(all(q.group, fresh('takeaway'))));
    expect(linesOf(h, idOf(r))).toHaveLength(2);
  });

  it('a dish served at the table went first, the rest later: the table is still to be cleaned', async () => {
    bindChangeRules({ served_moves: () => true });
    const [A, B] = [line(FX.naan), line(FX.naan)];
    const o = await h.order('dine_in', [A, B]);
    start(h, o.order_id, [A.order_item_id]);
    finish(h, o.order_id, [A.order_item_id]);
    await serve(h, o.order_id, [A.order_item_id]);
    ok(await h.change(some(o.group, [A.order_item_id], fresh('takeaway'))));
    const r = ok(await h.change(all(o.group, fresh('parking'))));
    expect(r.shown.table).toEqual({ table_id: 'T3', served: true });
    expect(r.result!['table']).toBe('clean');
  });
});
