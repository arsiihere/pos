import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bindChangeRules } from '../../../src/orders/change/settings';
import { ulid } from '../../customers/fixtures';
import { FX, setZoneStock } from '../fixtures';
import { engineOf, finish, fresh, linesOf, ok, serve, start, startChange, stopChange, type ChangeHub } from './rig';

let h: ChangeHub;
beforeEach(async () => {
  h = await startChange();
});
afterEach(() => stopChange(h));

const line = <M extends object>(item_id: string, quantity = 1, more: M = {} as M) => ({ order_item_id: ulid(), item_id, quantity, ...more });
const all = (group: object, to: object, more: object = {}) => ({ from: group, lines: 'all', to, ...more });
const some = (group: object, lines: Array<{ order_item_id: string; units?: number }>, to: object, more: object = {}) => ({ from: group, lines, to, ...more });
const invalidOf = async (body: object) => (await h.preview(body)).error?.details['reason'];
const db = () => h.hub.deps.db;
const eventCount = () => db().prepare('SELECT COUNT(*) FROM events').pluck().get();

describe('[21 §4] the preview', () => {
  it('writes nothing, whatever the target opens, mints or prints', async () => {
    const o = await h.order('dine_in', [line(FX.piece), line(FX.naan, 2)]);
    const before = { events: eventCount(), state: engineOf(h), tables: db().prepare('SELECT COUNT(*) FROM seatings').pluck().get() };
    for (const to of [fresh('dine_in'), fresh('takeaway', { customer_name: 'Ali', phone: '03001112223' }), fresh('parking'), fresh('delivery')]) expect((await h.preview(all(o.group, to))).status).toBe(200);
    expect({ events: eventCount(), state: engineOf(h), tables: db().prepare('SELECT COUNT(*) FROM seatings').pluck().get() }).toEqual(before);
    expect(db().prepare('SELECT COUNT(*) FROM delivery_texts').pluck().get()).toBe(0);
  });

  it('the same body gives the same `seen`; another target another one', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    const a = await h.preview(all(o.group, fresh('takeaway')));
    h.hub.clock.advance(5_000);
    expect((await h.preview(all(o.group, fresh('takeaway')))).data.seen).toBe(a.data.seen);
    expect((await h.preview(all(o.group, fresh('parking')))).data.seen).not.toBe(a.data.seen);
  });

  it('a body the hub does not know is refused without giving back what stood in it', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    const r = await h.preview(all(o.group, { delivery: { phone: '0300-SECRET', pay_plan: 'cod', area_id: 'A1', address_text: 'House 99' } }));
    expect(r.error?.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(r.error)).not.toMatch(/SECRET|House 99/);
    expect((await h.preview(all(o.group, { ...fresh('takeaway'), ...fresh('parking') }))).error?.code).toBe('VALIDATION_FAILED');
  });
});

describe('[21 R-23] who may', () => {
  it('a personal "Never allow" is refused; on another waiter’s table only who may order anywhere', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]); // the desk’s table
    expect((await h.preview(all(o.group, fresh('takeaway')), h.waiter)).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'not_holder' } });
    expect((await h.call(h.waiter, 'ChangeOrder', { ...all(o.group, fresh('takeaway')), seen: 'x' })).error?.code).toBe('PERMISSION_DENIED');
    const never = h.who('S_CH_NEVER');
    expect((await h.preview(all(o.group, fresh('takeaway')), never)).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'change-order' } });
    expect((await h.call(never, 'ChangeOrder', { ...all(o.group, fresh('takeaway')), seen: 'x' })).error?.code).toBe('PERMISSION_DENIED');
  });
});

describe('[21 §4 "Two people at once"]', () => {
  it('the second one of two sees the order where it went', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    const a = all(o.group, fresh('takeaway'));
    const b = all(o.group, fresh('parking'));
    const [pa, pb] = [await h.preview(a), await h.preview(b)];
    const first = ok(await h.call(h.desk, 'ChangeOrder', { ...a, seen: pa.data.seen }));
    const second = await h.call(h.desk, 'ChangeOrder', { ...b, seen: pb.data.seen });
    expect(second.error).toMatchObject({ code: 'ORDER_MOVED', details: { to_order_id: first.result!['order_id'], order_type: 'takeaway', label: '#1' } });
  });

  it('one dish moved by two people: the first wins, the second reads where it is; the chain is followed to its end', async () => {
    const [A, B] = [line(FX.naan), line(FX.piece)];
    const o = await h.order('dine_in', [A, B]);
    const one = some(o.group, [{ order_item_id: A.order_item_id }], fresh('takeaway'));
    const shown = await h.preview(one);
    const r = ok(await h.change(one));
    expect((await h.call(h.desk, 'ChangeOrder', { ...one, seen: shown.data.seen })).error).toMatchObject({ code: 'ORDER_MOVED', details: { label: '#1' } });
    ok(await h.change(all({ order_ids: [r.result!['order_id']] }, fresh('dine_in'))));
    expect((await h.preview(all({ order_ids: [r.result!['order_id']] }, fresh('parking')))).error).toMatchObject({ code: 'ORDER_MOVED', details: { order_type: 'dine_in', label: 'T4' } });
  });

  it('a dish that started, or a round that came, since the sheet was open: ORDER_CHANGED with fresh numbers, nothing written', async () => {
    const N = line(FX.naan);
    const o = await h.order('dine_in', [N]);
    const body = all(o.group, fresh('delivery'));
    const old = await h.preview(body);
    start(h, o.order_id, [N.order_item_id]);
    const count = eventCount();
    const r = await h.call(h.desk, 'ChangeOrder', { ...body, seen: old.data.seen });
    expect(r.error?.code).toBe('ORDER_CHANGED');
    expect(eventCount()).toBe(count);
    const now = r.error!.details['preview'] as { seen: string; lines: unknown };
    expect(now.lines).toEqual([expect.objectContaining({ started: true, new_minor: 3_000 })]);
    ok(await h.call(h.desk, 'ChangeOrder', { ...body, seen: now.seen }));
  });

  it('a retry of the same command is answered once', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    const body = all(o.group, fresh('takeaway'));
    const { seen } = (await h.preview(body)).data;
    const a = ok(await h.call(h.desk, 'ChangeOrder', { ...body, seen }, { commandId: 'same' }));
    const b = ok(await h.call(h.desk, 'ChangeOrder', { ...body, seen }, { commandId: 'same' }));
    expect(b.replay).toBe(true);
    expect(b.result).toEqual(a.result);
  });
});

describe('[21 R-4] food the guest has', () => {
  it('served: to another table yes, apart from the table no, until the owner says so for that dish', async () => {
    const [C, N] = [line(FX.piece), line(FX.naan)];
    const o = await h.order('dine_in', [C, N]);
    start(h, o.order_id, [C.order_item_id]);
    finish(h, o.order_id, [C.order_item_id]);
    await serve(h, o.order_id, [C.order_item_id]);
    expect(await invalidOf(all(o.group, fresh('takeaway')))).toBe('served_at_table');
    expect(await invalidOf(all(o.group, fresh('parking')))).toBe('served_at_table');
    expect((await h.preview(all(o.group, fresh('dine_in')))).status).toBe(200);
    bindChangeRules({ served_moves: (d) => d.item_id === FX.piece });
    expect((await h.preview(all(o.group, fresh('takeaway')))).status).toBe(200);
    expect(await invalidOf(all(o.group, fresh('delivery')))).toBe('served_at_table');
  });

  it('done at the Pass, or from no kitchen: asked once, and the answer stands in the event', async () => {
    const [K, W, N] = [line(FX.piece), line(FX.ready), line(FX.naan)];
    const o = await h.order('dine_in', [K, W, N]);
    start(h, o.order_id, [K.order_item_id]);
    finish(h, o.order_id, [K.order_item_id]);
    const body = all(o.group, fresh('takeaway'));
    const p = await h.preview(body);
    const ask = { side: 'source', blocker: 'guest_has', order_item_ids: [K.order_item_id, W.order_item_id] };
    expect(p.data).toMatchObject({ blockers: [ask], target: { new_total: null } });
    expect((await h.call(h.desk, 'ChangeOrder', { ...body, seen: p.data.seen })).error).toMatchObject({ code: 'ORDER_CHANGE_BLOCKED', details: ask });
    const r = ok(await h.change({ ...body, guest_has_not: ask.order_item_ids }));
    expect(r.events.find((e) => e.event_type === 'OrderLinesMoved')!.payload['guest_has_not']).toEqual(ask.order_item_ids);
    // not asked from table to table, nor for a takeaway
    expect((await h.preview(all({ order_ids: [r.result!['order_id']] }, fresh('parking')))).data.blockers).toEqual([]);
  });

  it('where served food may go, it is asked only when the answer changes a price', async () => {
    const W = line(FX.ready);
    const o = await h.order('dine_in', [W]);
    bindChangeRules({ served_moves: () => true });
    expect((await h.preview(all(o.group, fresh('takeaway')))).data.blockers).toEqual([]); // the same price there
    expect((await h.preview(all(o.group, fresh('delivery')))).data.blockers).toHaveLength(1); // delivery asks always
  });

  it('a token served at a table by mistake goes back to a token: where it was served counts, not where it stands', async () => {
    const N = line(FX.naan);
    const o = await h.order('takeaway', [N]);
    start(h, o.order_id, [N.order_item_id]);
    finish(h, o.order_id, [N.order_item_id]);
    await serve(h, o.order_id, [N.order_item_id]);
    const at = ok(await h.change(all(o.group, fresh('dine_in')))).result!;
    const back = ok(await h.change(all({ order_ids: [at['order_id']] }, fresh('takeaway')))).result!;
    expect(back['target']).toEqual({ old_total: null, new_total: 3_000 }); // without the table's charge
    expect(linesOf(h, back['order_id'] as string)[0]).toMatchObject({ served_as: 'takeaway' });
  });

  it('"one bill": what is left of a half eaten table is packed, never a new bill; another table or an open token may have it', async () => {
    const [N, K] = [line(FX.naan), line(FX.piece)];
    const o = await h.order('dine_in', [N, K]);
    const token = await h.order('takeaway', [line(FX.naan)]);
    start(h, o.order_id, [N.order_item_id]);
    finish(h, o.order_id, [N.order_item_id]);
    await serve(h, o.order_id, [N.order_item_id]);
    const rest = [{ order_item_id: K.order_item_id }];
    expect((await h.preview(some(o.group, rest, fresh('takeaway')))).status).toBe(200);
    bindChangeRules({ rest_packed: () => 'one_bill' });
    expect(await invalidOf(some(o.group, rest, fresh('takeaway')))).toBe('one_bill');
    expect(await invalidOf(some(o.group, rest, fresh('parking')))).toBe('one_bill');
    expect((await h.preview(some(o.group, rest, fresh('dine_in')))).status).toBe(200);
    expect((await h.preview(some(o.group, rest, { takeaway: { order_id: token.order_id } }))).status).toBe(200);
  });
});

describe('[21 R-6, R-7] the price of what has started', () => {
  const cookingToDelivery = async () => {
    const [K, N] = [line(FX.piece), line(FX.naan)];
    const o = await h.order('takeaway', [K, N]);
    start(h, o.order_id, [K.order_item_id]);
    return { o, K, N, body: all(o.group, fresh('delivery')) };
  };

  it('"new": a started dish takes the new price too', async () => {
    bindChangeRules({ started_price: () => 'new' });
    const { body } = await cookingToDelivery();
    expect((await h.preview(body)).data.lines.map((l) => l.new_minor)).toEqual([132_000, 3_300]);
  });

  it('"staff chooses": both with their totals, old first; the command needs the answer, and only there', async () => {
    bindChangeRules({ started_price: () => 'staff' });
    const { body, K } = await cookingToDelivery();
    const p = (await h.preview(body)).data;
    expect(p.price_choice).toMatchObject({ old: { target: { new_total: 120_000 + 3_300 + 15_000 } }, new: { target: { new_total: 132_000 + 3_300 + 15_000 } } });
    expect(p.target).toEqual(p.price_choice!.old!.target);
    expect((await h.call(h.desk, 'ChangeOrder', { ...body, seen: p.seen })).error).toMatchObject({ code: 'ORDER_CHANGE_INVALID', details: { reason: 'price_choice' } });
    // the numbers of the other answer are not what was shown for this one
    expect((await h.call(h.desk, 'ChangeOrder', { ...body, started_price: 'new', seen: p.price_choice!.old!.seen })).error?.code).toBe('ORDER_CHANGED');
    const r = ok(await h.change({ ...body, started_price: 'new' }));
    expect(h.total(r.result!['order_id'] as string)).toBe(150_300);
    expect(linesOf(h, r.result!['order_id'] as string).find((l) => l.order_item_id === K.order_item_id)).toMatchObject({ price_minor: 132_000 });

    const plain = await h.order('takeaway', [line(FX.naan)]);
    const nothing = all(plain.group, fresh('parking'));
    const shown = await h.preview(nothing);
    expect((await h.call(h.desk, 'ChangeOrder', { ...nothing, started_price: 'old', seen: shown.data.seen })).error).toMatchObject({ details: { reason: 'price_choice' } });
  });

  it('the same type: no price changes, not even when the menu changed', async () => {
    const o = await h.order('delivery', [line(FX.naan)]);
    const r = ok(await h.change(all(o.group, fresh('delivery'))));
    expect(r.shown.lines[0]).toMatchObject({ old_minor: 3_300, new_minor: 3_300 });
    expect(r.events.find((e) => e.event_type === 'OrderLinesMoved')!.payload['lines']).toEqual([expect.not.objectContaining({ price: expect.anything() })]);
  });

  it('a dish with its extra, and a deal with its parts, are one thing', async () => {
    const extra = line(FX.piece, 1, { options: [{ option_id: FX.option, quantity: 1, order_item_id: ulid() }] });
    const deal = { order_item_id: ulid(), deal_id: FX.deal, quantity: 1, deal_choices: [{ deal_part_id: 'DP_MAIN', item_id: FX.piece, order_item_id: ulid() }, { deal_part_id: 'DP_BREAD', item_id: FX.naan, order_item_id: ulid() }] };
    const o = await h.order('takeaway', [extra, deal]);
    const p = await h.preview(all(o.group, fresh('delivery')));
    expect(p.data.lines).toEqual([
      expect.objectContaining({ order_item_id: extra.order_item_id, started: false, old_minor: 130_000, new_minor: 143_000 }),
      expect.objectContaining({ order_item_id: deal.order_item_id, started: false, old_minor: 120_000, new_minor: 132_000 }),
    ]);
    const bread = deal.deal_choices[1]!.order_item_id;
    const naan = linesOf(h, o.order_id).filter((l) => l.order_item_id === bread || l['part_of'] === bread)[0]!.order_item_id;
    start(h, o.order_id, [naan, extra.options[0]!.order_item_id]);
    const q = await h.preview(all(o.group, fresh('delivery')));
    expect(q.data.lines.map((l) => [l.started, l.new_minor])).toEqual([[true, 130_000], [true, 120_000]]);
    expect(await invalidOf(some(o.group, [{ order_item_id: bread }], fresh('delivery')))).toBe('not_dividable');
    const r = ok(await h.change(some(o.group, [{ order_item_id: deal.order_item_id }], fresh('delivery'))));
    expect(linesOf(h, r.result!['order_id'] as string).filter((l) => l['line_kind'] !== 'item')).toHaveLength(linesOf(h, r.result!['order_id'] as string).length - 1);
    expect(h.total(o.order_id)).toBe(130_000);
  });
});

describe('[21 §4 "Which pieces go"]', () => {
  it('2 of 5 naan: the least far; the other table keeps the one in the tandoor', async () => {
    const N = line(FX.naan, 5);
    const o = await h.order('dine_in', [N]);
    const pieces = linesOf(h, o.order_id);
    const cooking = pieces[1]!.order_item_id;
    start(h, o.order_id, [cooking]);
    const r = ok(await h.change(some(o.group, [{ order_item_id: N.order_item_id, units: 2 }], fresh('dine_in'))));
    const gone = linesOf(h, r.result!['order_id'] as string).reduce((a, l) => a + (l['units'] as number), 0);
    expect(gone).toBe(2);
    expect(linesOf(h, o.order_id).map((l) => l.order_item_id)).toContain(cooking);
    expect([h.total(o.order_id), h.total(r.result!['order_id'] as string)]).toEqual([9_000 + 500, 6_000 + 300]);
    expect(await invalidOf(some(o.group, [{ order_item_id: N.order_item_id, units: 9 }], fresh('dine_in', { table_id: 'T5' })))).toBe('nothing_left');
  });

  it('a part of one line from the counter of the zone: the count there does not change', async () => {
    setZoneStock(h.hub, FX.zone, FX.zoneItem, 10);
    const C = line(FX.zoneItem, 3, { from_zone: true });
    const o = await h.order('dine_in', [C], { table_id: FX.zoneTable });
    expect(linesOf(h, o.order_id)).toMatchObject([{ units: 3, served_from_zone_id: FX.zone }]);
    const r = ok(await h.change(some(o.group, [{ order_item_id: C.order_item_id, units: 1 }], fresh('dine_in'))));
    expect(linesOf(h, o.order_id)).toMatchObject([{ units: 2, line_total_minor: 30_000 }]);
    expect(linesOf(h, r.result!['order_id'] as string)).toMatchObject([{ units: 1, line_total_minor: 15_000 }]);
    expect(r.shown.lines).toEqual([{ order_item_id: C.order_item_id, units: 1, started: true, old_minor: 15_000, new_minor: 15_000 }]);
    expect(db().prepare('SELECT on_hand FROM zone_stock').pluck().get()).toBe(7);
  });
});
