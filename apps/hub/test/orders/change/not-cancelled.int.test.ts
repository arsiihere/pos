import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from '@pos/domain';
import { bindChangeRules } from '../../../src/orders/change/settings';
import { signInOn } from '../../billing/fixtures';
import { ulid } from '../../customers/fixtures';
import { pairDevice } from '../../helpers/test-hub';
import { roundsOf } from '../../../src/guest/rounds';
import { branchConfig } from '../../../src/sync/branch-config-holder';
import { FX } from '../fixtures';
import { fresh, linesOf, ok, row, start, startChange, stopChange, type ChangeHub } from './rig';

// 21 §4, 04 v1.0.20 CO-2, CO-3: an order whose dishes went elsewhere is not a cancelled order, wherever one is shown or refused.
let h: ChangeHub;
beforeEach(async () => {
  h = await startChange();
});
afterEach(() => stopChange(h));

const line = (item_id: string, quantity = 1) => ({ order_item_id: ulid(), item_id, quantity });
const all = (group: object, to: object, more: object = {}) => ({ from: group, lines: 'all', to, ...more });
const some = (group: object, ids: string[], to: object) => ({ from: group, lines: ids.map((order_item_id) => ({ order_item_id })), to });
const db = () => h.hub.deps.db;
const desk = (type: string, payload: object) => h.call(h.desk, type, payload as Record<string, unknown>);
const idOf = (r: { result?: Record<string, unknown> }) => r.result!['order_id'] as string;
const get = async (url: string, who = h.desk) => {
  const r = await h.hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  return r.json() as { data: Record<string, never>; error?: { code: string } };
};
const entries = () => db().prepare('SELECT action, order_id, table_id, detail_json FROM audit_entries ORDER BY seq').all() as Array<{ action: string; order_id: string; table_id: string | null; detail_json: string }>;

describe('[21 §4] refused as moved, not as cancelled', () => {
  it('bill, slip and rider slip say where the dishes are now', async () => {
    const t = await h.order('takeaway', [line(FX.naan)]);
    const d = await h.order('delivery', [line(FX.naan)]);
    ok(await h.change(all(t.group, fresh('dine_in'))));
    ok(await h.change(all(d.group, fresh('parking'))));
    const table = { code: 'ORDER_MOVED', details: { order_type: 'dine_in', label: 'T4' } };
    expect((await desk('SetSplits', { bill_ref: { order_id: t.order_id }, mode: 'none' })).error).toMatchObject(table);
    expect((await desk('PrintTakeawaySlip', { order_id: t.order_id, reason: 'reprint' })).error).toMatchObject(table);
    expect((await desk('ReprintRiderSlip', { order_id: d.order_id, reprint_id: '01J0000000000000000000RE01' })).error).toMatchObject({ code: 'ORDER_MOVED', details: { order_type: 'parking', label: 'ABC 999' } });
    // a cancelled one still says so
    const c = await h.order('takeaway', [line(FX.naan)]);
    ok(await desk('RemoveItems', { order_id: c.order_id, lines: [{ order_item_id: linesOf(h, c.order_id)[0]!.order_item_id }] }));
    expect((await desk('PrintTakeawaySlip', { order_id: c.order_id, reason: 'reprint' })).error).toMatchObject({ code: 'TAKEAWAY_SLIP_NOT_ALLOWED', details: { reason: 'cancelled' } });
    expect((await desk('SetSplits', { bill_ref: { order_id: c.order_id }, mode: 'none' })).error).toMatchObject({ code: 'BILL_NOT_OPEN', details: { state: 'cancelled' } });
  });

  it('dispatch: no delivery any more, and a delivery with one round gone rides as if the round had never been', async () => {
    ok(await desk('SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_CH_RIDE', present: true }));
    const ride = (order_id: string) => desk('DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_CH_RIDE', order_ids: [order_id] });
    const gone = await h.order('delivery', [line(FX.naan)]);
    ok(await h.change(all(gone.group, fresh('takeaway'))));
    expect((await ride(gone.order_id)).error).toMatchObject({ code: 'ORDER_MOVED', details: { order_type: 'takeaway' } });
    const d = await h.order('delivery', [line(FX.naan)]);
    const K = line(FX.naan);
    const second = ulid();
    ok(await desk('SubmitOrder', { order_id: second, order_type: 'delivery', adds_to_order_id: d.order_id, lines: [K] }));
    ok(await h.change(some(d.group, [K.order_item_id], fresh('dine_in'))));
    // the round that stayed is not cooked yet: that, and nothing about a cancelled part, is what holds it
    expect((await ride(d.order_id)).error).toMatchObject({ code: 'DELIVERY_NOT_DISPATCHABLE', details: { reason: 'not_ready' } });
  });

  it('carry over to the next day', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    ok(await h.change(all(o.group, fresh('dine_in'))));
    expect((await desk('CarryOverOrders', { order_ids: [o.order_id], reason_code: 'customer_will_pay_later' })).error).toMatchObject({ code: 'ORDER_MOVED', details: { label: 'T4' } });
  });

  it('a token whose first round went, and that has another: its slip prints', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    ok(await desk('SubmitOrder', { order_id: ulid(), order_type: 'takeaway', adds_to_order_id: o.order_id, lines: [line(FX.naan)] }));
    ok(await h.change(some(o.group, [linesOf(h, o.order_id)[0]!.order_item_id], fresh('dine_in'))));
    expect((await desk('PrintTakeawaySlip', { order_id: o.order_id, reason: 'reprint' })).error).toBeUndefined();
  });
});

describe('[21 §4] shown where it is, not where it was', () => {
  it('the rounds of the table do not have it; the order view says where it is', async () => {
    const o = await h.order('dine_in', [line(FX.naan)]);
    const more = ulid();
    ok(await desk('SubmitOrder', { order_id: more, order_type: 'dine_in', table_id: 'T3', seating_id: o.seating_id, lines: [line(FX.piece)] }));
    const r = ok(await h.change(some(o.group, [linesOf(h, o.order_id)[0]!.order_item_id], fresh('takeaway'))));
    const rounds = (await get(`/queries/seating-orders?seating_id=${o.seating_id}`)).data as unknown as { orders: Array<{ order_id: string }> };
    expect(rounds.orders.map((x) => x.order_id)).toEqual([more]);
    const guest = roundsOf({ db: db(), config: branchConfig()!, state: h.hub.deps.state.get() as never, now: h.hub.clock.branchNow() }, { seating_id: o.seating_id, party_no: 1 });
    expect(guest.map((x) => x.order_id)).toEqual([more]); // a cancelled round shows on the phone, a moved one is not theirs
    const view = (await get(`/queries/order-view?order_id=${o.order_id}`)).data;
    expect(view).toMatchObject({ cancelled: true, moved_to: { to_order_id: idOf(r), order_type: 'takeaway', label: '#1' } });
    expect((await get(`/queries/order-view?order_id=${more}`)).data).not.toHaveProperty('moved_to');
  });
});

describe('[21 R-24, 04 CO-2, CO-3] the log', () => {
  it('one line: where from, where to, every dish, the totals, the settings; no removal and no cancellation', async () => {
    bindChangeRules({ started_price: () => 'new' });
    const K = line(FX.piece);
    const o = await h.order('delivery', [K]);
    ok(await desk('SubmitOrder', { order_id: ulid(), order_type: 'delivery', adds_to_order_id: o.order_id, lines: [line(FX.naan)] }));
    start(h, o.order_id, [K.order_item_id]);
    const before = entries().length;
    const r = ok(await h.change(all(o.group, fresh('dine_in'))));
    const added = entries().slice(before);
    expect(added.map((e) => e.action).filter((a) => ['order_changed', 'item_removed', 'order_cancelled', 'delivery_charge_set'].includes(a))).toEqual(['order_changed']);
    expect(db().prepare("SELECT COUNT(*) FROM print_jobs WHERE kind = 'cancel'").pluck().get()).toBe(0); // the kitchen is told of no cancelled dish
    const log = added.find((e) => e.action === 'order_changed')!;
    expect(log).toMatchObject({ order_id: idOf(r), table_id: 'T4' });
    expect(JSON.parse(log.detail_json)).toMatchObject({
      from: { order_type: 'delivery', label: 'D1', old_minor: r.shown.source.old_total, new_minor: 0 },
      to: { order_type: 'dine_in', label: 'T4', old_minor: null, new_minor: r.shown.target.new_total },
      lines: [{ order_item_id: K.order_item_id, units: 1 }, { units: 1 }],
      settings: ['started_new'],
      from_order_id: o.order_id,
      first_placed_by: 'S_CH_DESK',
    });
    expect(AUDIT_ACTIONS).toContain('order_changed');

    const now = h.hub.clock.branchNow();
    const manager = signInOn(h.hub, 'S_CH_LOG', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Office', profile: { access: 'listed', staff_ids: ['S_CH_LOG'], screens: ['manager'] } })) as unknown as typeof h.desk;
    const page = (await get(`/queries/audit-log?from=${now - 3_600_000}&to=${now + 3_600_000}&action=order_changed`, manager)) as unknown as { data: { entries: Array<Record<string, unknown>> } };
    expect(page).not.toHaveProperty('error');
    expect(page.data.entries).toHaveLength(1);
    expect(page.data.entries[0]).toMatchObject({ first_taken_by: 'S_CH_DESK', changed_items: [{ name: expect.any(String), units: 1 }, { units: 1 }] });
  });

  it('the log is the same when it is built again from the events', async () => {
    const o = await h.order('takeaway', [line(FX.naan)]);
    ok(await h.change(all(o.group, fresh('dine_in'))));
    const was = [entries(), db().prepare('SELECT * FROM audit_orders ORDER BY order_id').all()];
    db().prepare("DELETE FROM projection_checkpoints WHERE projection = 'audit'").run();
    h.hub.deps.projections.catchUp(db(), 'branch-1');
    expect([entries(), db().prepare('SELECT * FROM audit_orders ORDER BY order_id').all()]).toEqual(was);
    expect(row(h, o.order_id)['cancelled_at']).not.toBeNull();
  });
});
