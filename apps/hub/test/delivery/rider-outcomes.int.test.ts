// 12r v0.9 §3.6 RC-1 – RC-9, §6.1: Delivered and Came back marked on a rider's phone, the desk's correction of a wrong Came
// back, and the bag check. §10.1 tests R1 – R4 and R8d (door payments come with phase 3).
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { riderPhone, riderOn, sendQueued, setRiderApp } from '../helpers/rider-device';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { meterCommand } from '../inventory/fixtures/meters';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { raiseVoid } from '../voids/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  rider_app_enabled: true, // 12r v0.12 SW-1
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
  charge_rules: [{ rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: null, charge_minor: 25_000 }],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

let h: CustomersHub;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1, // a second seed over startCustomers' own
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('deliver-orders'), grant('void-item'), grant('settle-rider-cash')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
      role('R_D_MGR', [grant('close-shift-for-others'), grant('view-audit-log'), grant('manage-devices')]),
      role('R_D_EX', [grant('take-order')]), // a rider whose role lost deliver-orders
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_RIDER', 'R_D_RIDER'), person('S_D_RIDER2', 'R_D_RIDER'), person('S_D_MGR', 'R_D_MGR'), person('S_D_EX', 'R_D_EX')],
  };
}

beforeEach(async () => {
  dispatcherWho = null;
  h = await startCustomers();
  await seedDirectory(h.hub, await directory());
  h.hub.deps.deliveryBillingReady = () => true;
  openDay(h.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
});
afterEach(async () => {
  swapBranchConfig(null);
  await h.hub.close();
});

const db = () => h.hub.deps.db;
let dispatcherWho: Who | null = null;
// a drawer counter open to everyone (a cashier kiosk pairs `listed` by default, 05a R-1)
const dispatcher = (): Who =>
  (dispatcherWho ??= signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } })) as unknown as Who);
let seq = 0;

async function placed(o: { pay_plan?: 'cod' | 'prepaid'; adds_to?: string } = {}): Promise<{ order_id: string; line: string }> {
  seq += 1;
  const order_id = ulid();
  const line = `DSP${seq}`;
  const payload =
    o.adds_to === undefined
      ? { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: o.pay_plan ?? 'cod', area_id: 'A1', address_text: 'House 5' }, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] }
      : { order_id, order_type: 'delivery', adds_to_order_id: o.adds_to, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] };
  ok(await h.call(dispatcher(), 'SubmitOrder', payload));
  return { order_id, line };
}

/** 03b's Ready at every point holding a live line of the order (the fold writes pass_orders.ready_at). */
function ready(order_id: string): void {
  const state = h.hub.deps.state.get();
  const byPoint = new Map<string, string[]>();
  for (const l of Object.values(state.lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
  h.hub.clock.advance(1_000);
  const now = h.hub.clock.branchNow();
  h.hub.deps.writer.run((tx) =>
    tx.append(
      [...byPoint].map(([point_id, ids]) => ({
        stream_type: 'order',
        stream_id: order_id,
        event_type: 'ReadyToServe',
        schema_version: 2,
        payload: { order_id, point_id, order_item_ids: ids, added_ids: ids, forced_ids: [], table_id: null, alert_id: null },
        occurred_at: now,
        actor_id: 'S_D_DISP',
        device_id: 'D_FIXTURE',
      })),
    ),
  );
}

// ⚠️ 12 v1.5 R-1 (owner 12-Q45): a rider is marked in (DR-15 #15) before he is dispatched
const RIDERS = ['S_D_RIDER', 'S_D_RIDER2'];
const markIn = async (rider: string) => {
  if (RIDERS.includes(rider)) ok(await h.call(dispatcher(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: rider, present: true }));
};
const dispatch = async (order_ids: string[], o: { rider?: string; float_minor?: number; trip_id?: string } = {}) => {
  await markIn(o.rider ?? 'S_D_RIDER');
  return h.call(dispatcher(), 'DispatchTrip', { trip_id: o.trip_id ?? ulid(), rider_staff_id: o.rider ?? 'S_D_RIDER', order_ids, ...(o.float_minor === undefined ? {} : { float_minor: o.float_minor }) });
};

const keyOf = (root: string) => db().prepare('SELECT state, settled_via, trip_id, delivered_at, came_back_at, came_back_reason, rider_said, bag FROM delivery_keys WHERE root_order_id = ?').get(root) as Record<string, unknown>;
async function out(o: { pay_plan?: 'cod' | 'prepaid' } = {}): Promise<{ order_id: string; trip_id: string; line: string }> {
  const d = await placed(o);
  ready(d.order_id);
  const trip_id = ulid();
  ok(await dispatch([d.order_id], { trip_id }));
  return { ...d, trip_id };
}
const delivered = (who: Who, order_id: string, trip_id: string) => h.call(who, 'MarkDeliveryDelivered', { order_id, trip_id });
const cameBack = (who: Who, order_id: string, trip_id: string, extra: Record<string, unknown> = {}) =>
  h.call(who, 'MarkDeliveryCameBack', { order_id, trip_id, came_back_id: ulid(), reason: 'customer_not_found', ...extra });
const dueOf = (order_id: string) => keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)!.cash_due_minor;
const settle = (order_ids: string[], extra: Record<string, unknown> = {}) =>
  h.call(dispatcher(), 'SettleRider', { settlement_id: ulid(), attempt_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids, trip_ids: [], given_minor: order_ids.reduce((a, id) => a + dueOf(id), 0), mode_id: 'cash', ...extra });
const audits = (order_id: string) => db().prepare("SELECT action FROM audit_entries WHERE order_id = ? AND action LIKE 'delivery_%' ORDER BY seq").pluck().all(order_id);
const DELIVERED = 'MarkDeliveryDelivered';
const CAME_BACK = 'MarkDeliveryCameBack';
const MIN = 60_000;

describe('[12r R1] the time of a queued tap (RC-2, H-1)', () => {
  it('kept, also when his session started after the tap; before the dispatch → raised to it; in the future → now', async () => {
    const [a, b, c, d] = [await out(), await out(), await out(), await out()];
    const phone = riderPhone(h.hub, ['S_D_RIDER']);
    const sentOut = (id: string) => db().prepare('SELECT dispatched_at FROM delivery_keys WHERE root_order_id = ?').pluck().get(id) as number;
    h.hub.clock.advance(10 * MIN);
    const tap = h.hub.clock.branchNow();
    h.hub.clock.advance(20 * MIN);
    const rider = riderOn(h.hub, 'S_D_RIDER', phone); // PIN again at the restaurant, 20 min after the tap
    expect((await sendQueued(h.hub, rider, 'mark-delivery-delivered', DELIVERED, { order_id: a.order_id, trip_id: a.trip_id }, tap)).status).toBe(200);
    expect(keyOf(a.order_id)).toMatchObject({ state: 'delivered', delivered_at: tap });
    const back = (o: { order_id: string; trip_id: string }, at: number) =>
      sendQueued(h.hub, rider, 'mark-delivery-came-back', CAME_BACK, { order_id: o.order_id, trip_id: o.trip_id, came_back_id: ulid(), reason: 'refused' }, at);
    expect((await back(b, tap)).status).toBe(200);
    expect(keyOf(b.order_id)).toMatchObject({ state: 'came_back', came_back_at: tap });
    expect((await back(c, sentOut(c.order_id) - 5 * MIN)).status).toBe(200);
    expect(keyOf(c.order_id)['came_back_at']).toBe(sentOut(c.order_id));
    expect((await back(d, h.hub.clock.branchNow() + 60 * MIN)).status).toBe(200);
    expect(keyOf(d.order_id)['came_back_at']).toBe(h.hub.clock.branchNow());
  });

  it('the desk marks with hub time, as before: a queued time in its header changes nothing', async () => {
    const d = await out();
    h.hub.clock.advance(10 * MIN);
    expect((await sendQueued(h.hub, dispatcher(), 'mark-delivery-delivered', DELIVERED, { order_id: d.order_id, trip_id: d.trip_id }, h.hub.clock.branchNow() - 5 * MIN)).status).toBe(200);
    expect(keyOf(d.order_id)['delivered_at']).toBe(h.hub.clock.branchNow());
  });

  it('the answer was lost: the same command_id again → the stored answer, one event', async () => {
    const d = await out();
    const rider = riderOn(h.hub, 'S_D_RIDER');
    const send = () => sendQueued(h.hub, rider, 'mark-delivery-delivered', DELIVERED, { order_id: d.order_id, trip_id: d.trip_id, rider_said: 'cash' }, h.hub.clock.branchNow(), 'tap-lost');
    expect(await send()).toMatchObject({ status: 200, replay: false, result: { changed: true, state: 'delivered' } });
    expect(await send()).toMatchObject({ status: 200, replay: true, result: { changed: true, state: 'delivered' } });
    expect(db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'DeliveryDelivered'").pluck().get()).toBe(1);
  });
});

describe('[12r R2] who may mark (RC-1), and the audit (RC-6)', () => {
  it("the trip's rider on a rider phone passes, with what he said and `by: rider`, and writes no desk row; 1 statement", async () => {
    const [a, b] = [await out(), await out()];
    const rider = riderOn(h.hub, 'S_D_RIDER');
    const m = meterCommand(h.hub, 'mark-delivery-delivered');
    const r = ok(await h.call(rider, DELIVERED, { order_id: a.order_id, trip_id: a.trip_id, rider_said: 'already_paid' }));
    expect(m.handler).toBe(1);
    expect(r.events.map((e) => [e.event_type, e.payload['by'], e.payload['rider_said']])).toEqual([['DeliveryDelivered', 'rider', 'already_paid']]);
    expect(keyOf(a.order_id)).toMatchObject({ state: 'delivered', rider_said: 'already_paid' });
    expect(audits(a.order_id)).toEqual([]);
    const c = ok(await cameBack(rider, b.order_id, b.trip_id, { reason: 'other', note: 'Gate shut' }));
    expect(c.events[0]!.payload).toMatchObject({ by: 'rider', has_note: true });
    expect(keyOf(b.order_id)).toMatchObject({ state: 'came_back', bag: 'waiting' });
    expect(audits(b.order_id)).toEqual(['delivery_came_back']);
  });

  it('another rider, the same rider on a tablet without the grant, a rider phone without deliver-orders → 403; nothing written', async () => {
    const d = await out();
    const tablet = signInOn(h.hub, 'S_D_RIDER', pairDevice(h.hub, { type: 'tablet' })) as unknown as Who;
    for (const who of [riderOn(h.hub, 'S_D_RIDER2'), tablet, riderOn(h.hub, 'S_D_EX')]) {
      expect((await delivered(who, d.order_id, d.trip_id)).error, who.staffId).toMatchObject({ code: 'PERMISSION_DENIED' });
      expect((await cameBack(who, d.order_id, d.trip_id)).error, who.staffId).toMatchObject({ code: 'PERMISSION_DENIED' });
    }
    expect(keyOf(d.order_id)['state']).toBe('out');
  });

  it('the dispatcher passes: `by: desk`; Delivered → delivery_marked_by_desk, Came back → delivery_came_back with `by`, its bag already checked; SettleRider writes neither', async () => {
    const [a, b, c] = [await out(), await out(), await out()];
    expect(ok(await delivered(dispatcher(), a.order_id, a.trip_id)).events[0]!.payload).toMatchObject({ by: 'desk' });
    expect(audits(a.order_id)).toEqual(['delivery_marked_by_desk']);
    ok(await cameBack(dispatcher(), b.order_id, b.trip_id));
    expect(keyOf(b.order_id)['bag']).toBe('here');
    expect(audits(b.order_id)).toEqual(['delivery_came_back']);
    expect(JSON.parse(db().prepare("SELECT detail_json FROM audit_entries WHERE action = 'delivery_came_back'").pluck().get() as string)).toMatchObject({ by: 'desk' });
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([c.order_id]));
    expect(keyOf(c.order_id)).toMatchObject({ state: 'settled' });
    expect(audits(c.order_id)).toEqual([]);
  });

  it('one who holds dispatch-delivery on a rider phone: his own trip counts as the rider (the bag is checked), another trip as the desk', async () => {
    const [a, b] = [await out(), await out()];
    db().prepare("UPDATE delivery_keys SET rider_staff_id = 'S_D_DISP' WHERE root_order_id = ?").run(a.order_id); // he was given the grant while out
    const who = riderOn(h.hub, 'S_D_DISP');
    ok(await cameBack(who, a.order_id, a.trip_id));
    expect(keyOf(a.order_id)['bag']).toBe('waiting');
    ok(await delivered(who, b.order_id, b.trip_id));
    expect(audits(b.order_id)).toEqual(['delivery_marked_by_desk']);
  });

  it('rider_said from the desk → 400; after_came_back from a rider phone → 400', async () => {
    const d = await out();
    expect((await h.call(dispatcher(), DELIVERED, { order_id: d.order_id, trip_id: d.trip_id, rider_said: 'cash' })).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'rider_said' }] } });
    const rider = riderOn(h.hub, 'S_D_RIDER');
    ok(await cameBack(rider, d.order_id, d.trip_id));
    expect((await h.call(rider, DELIVERED, { order_id: d.order_id, trip_id: d.trip_id, after_came_back: true })).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'after_came_back' }] } });
    expect(keyOf(d.order_id)['state']).toBe('came_back');
  });
});

describe('[12r R3] the desk was first (D-3, RC-3)', () => {
  it('the same → changed false; the other → 409; an old trip → 409, not 403; after the settle: the same → false, the other → 409', async () => {
    const [a, b] = [await out(), await out()];
    const rider = riderOn(h.hub, 'S_D_RIDER');
    ok(await delivered(dispatcher(), a.order_id, a.trip_id));
    expect(ok(await delivered(rider, a.order_id, a.trip_id)).result).toEqual({ changed: false, state: 'delivered' });
    expect((await cameBack(rider, a.order_id, a.trip_id)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', details: { state: 'delivered' } });
    ok(await cameBack(dispatcher(), b.order_id, b.trip_id));
    expect((await delivered(rider, b.order_id, b.trip_id)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', details: { state: 'came_back' } });
    ok(await dispatch([b.order_id], { rider: 'S_D_RIDER2' })); // re-sent with another rider
    expect((await delivered(rider, b.order_id, b.trip_id)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', details: { state: 'out' } });
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([a.order_id]));
    expect(ok(await delivered(rider, a.order_id, a.trip_id)).result).toEqual({ changed: false, state: 'settled' });
    expect((await cameBack(rider, a.order_id, a.trip_id)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', details: { state: 'settled' } });
  });
});

describe('[12r R4] RC-4', () => {
  it('blacklist and ask_blacklist from a rider phone → 400, nothing written', async () => {
    const d = await out();
    const rider = riderOn(h.hub, 'S_D_RIDER');
    for (const flag of ['blacklist', 'ask_blacklist']) {
      expect((await cameBack(rider, d.order_id, d.trip_id, { [flag]: true })).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: flag }] } });
    }
    expect(keyOf(d.order_id)['state']).toBe('out');
  });
});

describe('[12r R8d] a wrong Came back corrected on the same trip (RC-9)', () => {
  const correct = (o: { order_id: string; trip_id: string }, who: Who = dispatcher()) => h.call(who, DELIVERED, { ...o, after_came_back: true });
  const wrong = async () => {
    const { order_id, trip_id, line } = await out();
    h.hub.clock.advance(5 * MIN);
    ok(await cameBack(riderOn(h.hub, 'S_D_RIDER'), order_id, trip_id));
    const came_back_at = keyOf(order_id)['came_back_at'];
    h.hub.clock.advance(5 * MIN);
    return { key: { order_id, trip_id }, line, came_back_at };
  };

  it('CAME_BACK → DELIVERED with the came-back time, the bag answered, audited; no slip, bill or notification; a second time → changed false; 2 statements', async () => {
    db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', 80, NULL, 0)").run();
    db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(dispatcher().deviceId);
    const w = await wrong();
    const counts = () => ['print_jobs', 'alerts', 'bills', 'delivery_trips'].map((t) => db().prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get());
    const before = counts();
    const m = meterCommand(h.hub, 'mark-delivery-delivered');
    const r = ok(await correct(w.key));
    expect(m.handler).toBe(2);
    expect(r.result).toEqual({ changed: true, state: 'delivered' });
    expect(r.events.map((e) => e.event_type)).toEqual(['DeliveryDelivered']);
    expect(counts()).toEqual(before);
    expect(keyOf(w.key.order_id)).toMatchObject({ state: 'delivered', trip_id: w.key.trip_id, delivered_at: w.came_back_at, came_back_at: null, came_back_reason: null, bag: null });
    expect(audits(w.key.order_id)).toEqual(['delivery_came_back', 'delivery_came_back_corrected']);
    expect(ok(await correct(w.key)).result).toEqual({ changed: false, state: 'delivered' });
  });

  it('[12r SW-2, SW-4] the rider app off: the counter\'s own Came back is not corrected and its events are 12 v1.7\'s; a bag a rider left waiting still is; his late tap is still taken', async () => {
    const waits = await wrong();
    const his = await out();
    const phone = riderOn(h.hub, 'S_D_RIDER');
    const desk = await out();
    setRiderApp(false);
    const back = ok(await cameBack(dispatcher(), desk.order_id, desk.trip_id));
    expect(back.events.map((e) => 'by' in (e.payload as object))).toEqual([false]);
    const no = await correct({ order_id: desk.order_id, trip_id: desk.trip_id });
    expect([no.status, no.error]).toMatchObject([409, { code: 'RIDER_APP_OFF' }]);
    expect(keyOf(desk.order_id)).toMatchObject({ state: 'came_back', bag: 'here' });
    expect(ok(await correct(waits.key)).result).toEqual({ changed: true, state: 'delivered' });
    const tap = ok(await h.call(phone, DELIVERED, { order_id: his.order_id, trip_id: his.trip_id, rider_said: 'cash' }));
    expect(tap.events[0]!.payload).toMatchObject({ by: 'rider', rider_said: 'cash' });
  });

  it('a paid order → SETTLED', async () => {
    const d = await placed({ pay_plan: 'prepaid' });
    ready(d.order_id);
    db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${d.order_id}`);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    ok(await cameBack(riderOn(h.hub, 'S_D_RIDER'), d.order_id, trip_id));
    expect(ok(await correct({ order_id: d.order_id, trip_id })).result).toEqual({ changed: true, state: 'settled' });
    expect(keyOf(d.order_id)).toMatchObject({ state: 'settled', settled_via: 'prepaid' });
  });

  it('[12r v0.12 RC-9, QA R-52] an addition cancelled after the bag came back does not stop the correction; it then settles', async () => {
    const d = await placed();
    ready(d.order_id);
    const add = ulid();
    ok(await h.call(dispatcher(), 'SubmitOrder', { order_id: add, order_type: 'delivery', adds_to_order_id: d.order_id, lines: [{ order_item_id: `ADD${add}`, item_id: FX.naan, quantity: 1 }] }));
    ready(add);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    ok(await cameBack(dispatcher(), d.order_id, trip_id));
    const both = dueOf(d.order_id);
    ok(await h.call(h.who('S_MGR'), 'VoidItems', { order_id: add, reason_code: 'customer_changed_mind', lines: [{ order_item_id: `ADD${add}`, disposition: 'wastage' }] }));
    expect(db().prepare('SELECT cancelled FROM delivery_orders WHERE order_id = ?').pluck().get(add)).toBe(1);
    expect(dueOf(d.order_id)).toBeLessThan(both);
    expect(ok(await correct({ order_id: d.order_id, trip_id })).result).toEqual({ changed: true, state: 'delivered' });
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([d.order_id]));
    expect(keyOf(d.order_id)['state']).toBe('settled');
  });

  it('refused 409: after a new dispatch, an order of the key cancelled, an open request on the key, a key still OUT; without dispatch-delivery → 403', async () => {
    const changed = { code: 'DELIVERY_STATE_CHANGED' };
    const a = await wrong();
    ok(await dispatch([a.key.order_id]));
    expect((await correct(a.key)).error).toMatchObject(changed);
    const b = await wrong();
    db().prepare('UPDATE delivery_orders SET cancelled = 1 WHERE order_id = ?').run(b.key.order_id);
    expect((await correct(b.key)).error).toMatchObject(changed);
    const c = await wrong();
    raiseVoid(h.hub, { requester: dispatcher() as never, order_id: c.key.order_id, order_item_id: c.line });
    expect((await correct(c.key)).error).toMatchObject({ ...changed, details: { state: 'came_back', reason: 'request_open' } }); // QA R-53: the screen can say why
    expect((await correct(b.key)).error?.details).toEqual({ state: 'came_back' });
    expect(keyOf(c.key.order_id)['state']).toBe('came_back');
    const d = await out();
    expect((await correct({ order_id: d.order_id, trip_id: d.trip_id })).error).toMatchObject({ ...changed, details: { state: 'out' } });
    expect(keyOf(d.order_id)['state']).toBe('out');
    expect((await correct(c.key, h.who('S_C_WAIT'))).status).toBe(403);
  });
});

describe('[12r R8d] the bag is checked (RC-8)', () => {
  const confirm = (who: Who, o: { order_id: string; trip_id: string }, here: boolean, note?: string) =>
    h.call(who, 'ConfirmBag', { order_id: o.order_id, trip_id: o.trip_id, here, ...(note === undefined ? {} : { note }) });
  const riderBack = async () => {
    const d = await out();
    ok(await cameBack(riderOn(h.hub, 'S_D_RIDER'), d.order_id, d.trip_id));
    return d;
  };
  const chargeOf = (order_id: string) => db().prepare("SELECT order_item_id FROM order_lines WHERE order_id = ? AND item_id = 'IT_DELIVERY'").pluck().get(order_id) as string;
  const frozen = (order_id: string) => ({ code: 'DELIVERY_BILL_FROZEN', details: { order_id, state: 'came_back' } });
  const voidAll = (who: Who, d: { order_id: string; line: string }) =>
    h.call(who, 'VoidItems', { order_id: d.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: d.line, disposition: 'wastage' }, { order_item_id: chargeOf(d.order_id), disposition: 'none' }] });

  it("a rider's Came back: his settle is refused `bag_not_checked` with nothing written, another rider's is not; Here → it goes; audited; 1 statement", async () => {
    const back = await riderBack();
    const mine = await out();
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    const refused = await settle([mine.order_id]);
    expect(refused.error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { order_id: back.order_id, state: 'came_back', blocker: 'bag_not_checked' } });
    expect(keyOf(mine.order_id)['state']).toBe('out');
    const other = await placed();
    ready(other.order_id);
    ok(await dispatch([other.order_id], { rider: 'S_D_RIDER2' }));
    ok(await settle([other.order_id], { rider_staff_id: 'S_D_RIDER2' }));
    const m = meterCommand(h.hub, 'confirm-bag');
    const r = ok(await confirm(dispatcher(), back, true));
    expect(m.handler).toBe(1);
    expect(r.result).toEqual({ changed: true });
    expect(r.events).toEqual([expect.objectContaining({ event_type: 'DeliveryBagChecked', stream_type: 'delivery', stream_id: back.order_id, payload: { order_id: back.order_id, trip_id: back.trip_id, here: true, has_note: false } })]);
    expect(keyOf(back.order_id)).toMatchObject({ state: 'came_back', bag: 'here' });
    expect(db().prepare("SELECT action, outcome FROM audit_entries WHERE action = 'delivery_bag_checked'").all()).toEqual([{ action: 'delivery_bag_checked', outcome: 'here' }]);
    expect(ok(await confirm(dispatcher(), back, true)).result).toEqual({ changed: false });
    ok(await settle([mine.order_id]));
  });

  it('Not here: a note is needed (400), dispatch-delivery alone → 403, close-shift-for-others passes and the note is only in delivery_texts; missing → here later, here → never missing; the settle goes', async () => {
    const back = await riderBack();
    expect((await confirm(h.listed('S_D_MGR'), back, false)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'note' }] } });
    expect((await confirm(dispatcher(), back, false, 'He lost it')).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'close-shift-for-others' } });
    expect((await confirm(h.listed('S_D_MGR'), back, true)).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'dispatch-delivery' } });
    expect((await confirm(riderOn(h.hub, 'S_D_RIDER'), back, true)).error).toMatchObject({ code: 'DEVICE_TYPE_NOT_ALLOWED' }); // RP-4: a rider phone is refused before the handler
    expect(keyOf(back.order_id)['bag']).toBe('waiting');
    const m = meterCommand(h.hub, 'confirm-bag');
    const r = ok(await confirm(h.listed('S_D_MGR'), back, false, 'He lost it'));
    expect(m.handler).toBe(2);
    expect(JSON.stringify(r.events)).not.toContain('lost');
    expect(r.events[0]!.payload).toMatchObject({ here: false, has_note: true });
    expect(keyOf(back.order_id)['bag']).toBe('missing');
    const onBoard = async () => ((await h.query(h.listed('S_D_DISP'), 'delivery-board', {})).body.data as { deliveries: Array<{ order_id: string; bag_lost?: true }> }).deliveries.find((x) => x.order_id === back.order_id)!;
    expect((await onBoard()).bag_lost).toBe(true); // QA R-47
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'bag_note'").pluck().get(back.order_id)).toBe('He lost it');
    ok(await confirm(dispatcher(), back, true));
    expect(keyOf(back.order_id)['bag']).toBe('here');
    expect(await onBoard()).not.toHaveProperty('bag_lost');
    expect((await confirm(h.listed('S_D_MGR'), back, false, 'Again')).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED' });
  });

  it('while it waits the order cannot be cancelled: void, removing uncooked lines, desk payment → DELIVERY_BILL_FROZEN; once answered the cancel goes', async () => {
    const back = await riderBack();
    const desk = h.listed('S_D_DISP');
    expect((await voidAll(desk, back)).error).toMatchObject(frozen(back.order_id));
    expect((await h.call(desk, 'RemoveItems', { order_id: back.order_id, lines: [{ order_item_id: back.line }] })).error).toMatchObject(frozen(back.order_id));
    const due = dueOf(back.order_id);
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    expect((await h.call(dispatcher(), 'AddPayment', { bill_ref: { order_id: back.order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due })).error).toMatchObject(frozen(back.order_id));
    ok(await confirm(dispatcher(), back, true));
    ok(await voidAll(desk, back));
    expect(keyOf(back.order_id)['state']).toBe('cancelled');
  });

  it('a re-send answers it by itself, and so does the correction (RC-9); then #18 → 409; an unknown order → ORDER_NOT_DELIVERY', async () => {
    const [a, b] = [await riderBack(), await riderBack()];
    ok(await dispatch([a.order_id], { rider: 'S_D_RIDER2' }));
    ok(await h.call(dispatcher(), DELIVERED, { order_id: b.order_id, trip_id: b.trip_id, after_came_back: true }));
    for (const o of [a, b]) {
      expect(keyOf(o.order_id)['bag']).toBeNull();
      expect((await confirm(dispatcher(), o, true)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED' });
    }
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([b.order_id]));
    expect((await confirm(dispatcher(), { order_id: 'NOPE', trip_id: 'T' }, true)).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
  });
});

// ⚠️ 12r QA R-11 (04 v1.0.18 row U-2, §6.5): the activity log says which order and which rider
describe('[12r R-11] the activity log names the order and the rider', () => {
  type Row = { action: string; bill_identifier: string | null; advance_staff_name: string | null };
  const log = async (): Promise<Row[]> => {
    // the log opens only on a device of named people (05a)
    const manager = signInOn(h.hub, 'S_D_MGR', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Office', profile: { access: 'listed', staff_ids: ['S_D_MGR'], screens: ['manager'] } })) as unknown as Who;
    const r = await h.query(manager, 'audit-log', { from: h.hub.clock.branchNow() - 86_400_000, to: h.hub.clock.branchNow() + 1 });
    expect(r.status, r.raw).toBe(200);
    return (r.body.data as { entries: Row[] }).entries;
  };
  const token = (order_id: string) => `DELIVERY D${db().prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(order_id) as number}`;

  it("played: marked in, marked Delivered and Came back by the desk, settled; no address, number or note in the rows' names", async () => {
    const a = await out();
    const b = await out();
    ok(await delivered(dispatcher(), a.order_id, a.trip_id));
    ok(await cameBack(dispatcher(), b.order_id, b.trip_id));
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([a.order_id]));
    const rows = await log();
    const of = (action: string) => rows.find((r) => r.action === action);
    expect(of('delivery_marked_by_desk')).toMatchObject({ bill_identifier: token(a.order_id), advance_staff_name: null });
    expect(of('delivery_came_back')).toMatchObject({ bill_identifier: token(b.order_id), advance_staff_name: null });
    expect(of('rider_settled')).toMatchObject({ bill_identifier: null, advance_staff_name: 'S_D_RIDER' });
    expect(of('rider_marked_in')).toMatchObject({ bill_identifier: null, advance_staff_name: 'S_D_RIDER' });
    for (const r of rows) expect(`${r.bill_identifier} ${r.advance_staff_name}`).not.toMatch(/House 5|0300|Ahmed/);
  });

  it('[12r v0.12 SW-3] with the rider app off the older rows are main\'s (no order, no rider); a settle still names its rider', async () => {
    const [a, b] = [await out(), await out()];
    ok(await cameBack(dispatcher(), b.order_id, b.trip_id));
    ok(await delivered(dispatcher(), a.order_id, a.trip_id));
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([a.order_id]));
    setRiderApp(false);
    const rows = await log();
    const of = (action: string) => rows.find((r) => r.action === action);
    expect(of('delivery_came_back')).toMatchObject({ bill_identifier: null, advance_staff_name: null });
    expect(of('rider_marked_in')).toMatchObject({ bill_identifier: null, advance_staff_name: null });
    expect(of('rider_settled')).toMatchObject({ advance_staff_name: 'S_D_RIDER' });
  });

  // ⚠️ 12r QA R-14 (04 v1.0.19 row U-3): the time in the event's payload, beside the arrival
  it('[R-14] Came back, marked Delivered and corrected carry the time of the event as happened_at', async () => {
    const [a, b] = [await out(), await out()];
    ok(await delivered(dispatcher(), a.order_id, a.trip_id));
    ok(await cameBack(dispatcher(), b.order_id, b.trip_id));
    const rows = db().prepare(`SELECT a.action, json_extract(a.detail_json, '$.happened_at') AS at, COALESCE(json_extract(e.payload, '$.delivered_at'), json_extract(e.payload, '$.came_back_at')) AS want
      FROM audit_entries a JOIN events e ON e.seq = a.seq WHERE a.action IN ('delivery_came_back', 'delivery_marked_by_desk') AND a.order_id IN (?, ?) ORDER BY a.seq`).all(a.order_id, b.order_id) as Array<{ action: string; at: number; want: number }>;
    expect(rows.map((r) => r.action)).toEqual(['delivery_marked_by_desk', 'delivery_came_back']);
    for (const r of rows) expect(r.at).toBe(r.want);
  });

  // 04 v1.0.19 U-3, corrected (QA R-14): its delivered_at is the time of the OLD Came back (RC-9), nobody tapped then
  it('[R-14] a corrected Came back carries no happened_at', async () => {
    const k = await out();
    ok(await cameBack(dispatcher(), k.order_id, k.trip_id));
    ok(await h.call(dispatcher(), DELIVERED, { order_id: k.order_id, trip_id: k.trip_id, after_came_back: true }));
    expect(db().prepare("SELECT json_type(detail_json, '$.happened_at') FROM audit_entries WHERE action = 'delivery_came_back_corrected' AND order_id = ?").pluck().all(k.order_id)).toEqual([null]);
  });

  it('every row of the list, also one written before 12r', async () => {
    const o = await out();
    await placed();
    await placed();
    const orders = ['delivery_marked_by_desk', 'delivery_came_back', 'delivery_came_back_corrected', 'delivery_bag_checked', 'delivery_address_changed', 'delivery_charge_set', 'delivery_pay_plan_changed', 'rider_slip_reprinted', 'door_payment_recorded', 'door_payment_returned', 'door_payment_resolved', 'door_payment_charged_to_rider', 'door_payment_charge_lifted'];
    const riders = { rider_settled: 'staff', rider_marked_in: 'staff', rider_marked_out: 'staff', rider_short_repaid: 'rider_receivable', rider_short_written_off: 'rider_receivable' };
    const seqs = (db().prepare("SELECT seq FROM events WHERE seq NOT IN (SELECT seq FROM audit_entries) ORDER BY seq LIMIT 18").pluck().all() as number[]);
    expect(seqs).toHaveLength(18);
    const put = db().prepare(
      `INSERT INTO audit_entries (seq, event_id, recorded_at, action, actor_staff_id, device_id, subject_type, subject_id, order_id, detail_json)
       SELECT e.seq, e.event_id, @at, @action, 'S_D_DISP', 'D', @type, @id, @order_id, @detail FROM events e WHERE e.seq = @seq`,
    );
    const at = h.hub.clock.branchNow() - 10;
    for (const action of orders) put.run({ seq: seqs.shift(), at, action, type: 'order', id: o.order_id, order_id: o.order_id, detail: '{}' });
    for (const [action, type] of Object.entries(riders)) put.run({ seq: seqs.shift(), at, action, type, id: type === 'staff' ? 'S_D_RIDER2' : 'RCV1', order_id: null, detail: type === 'staff' ? '{}' : '{"rider_staff_id":"S_D_RIDER2"}' });
    const rows = await log();
    for (const action of orders) expect([action, rows.find((r) => r.action === action)?.bill_identifier]).toEqual([action, token(o.order_id)]);
    for (const action of Object.keys(riders)) expect([action, rows.some((r) => r.action === action && r.advance_staff_name === 'S_D_RIDER2')]).toEqual([action, true]);
  });
});

// ⚠️ 12r QA R-15 (12r §3.9 "Revoked phone on the road"): the list of screens says what is out with the people of a rider phone
describe('[12r R-15] a rider phone names the orders on the road', () => {
  it('the OUT orders of everybody on its list, by rider; none when they are back; another device and another rider never', async () => {
    const manager = signInOn(h.hub, 'S_D_MGR', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Office', profile: { access: 'listed', staff_ids: ['S_D_MGR'], screens: ['manager'] } })) as unknown as Who;
    const shared = pairDevice(h.hub, { type: 'rider', name: 'Shared', profile: { access: 'listed', staff_ids: ['S_D_RIDER', 'S_D_EX'], screens: [] } } as never);
    const other = pairDevice(h.hub, { type: 'rider', name: 'Other', profile: { access: 'listed', staff_ids: ['S_D_RIDER2'], screens: [] } } as never);
    const read = async () => {
      const r = await h.query(manager, 'devices', {});
      expect(r.status, r.raw).toBe(200);
      const all = (r.body.data as { devices: Array<{ device_id: string; device_type: string; out?: unknown }> }).devices;
      expect(all.filter((d) => d.device_type !== 'rider' && d.out !== undefined)).toEqual([]);
      const of = (id: string) => all.find((d) => d.device_id === id)!.out;
      return [of(shared.deviceId), of(other.deviceId)];
    };
    expect(await read()).toEqual([[], []]);
    const a = await out();
    const b = await out();
    const labels = [a, b].map((o) => `D${db().prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(o.order_id) as number}`);
    expect(await read()).toEqual([[{ name: 'S_D_RIDER', orders: labels }], []]);
    ok(await delivered(dispatcher(), a.order_id, a.trip_id));
    ok(await cameBack(dispatcher(), b.order_id, b.trip_id));
    expect(await read()).toEqual([[], []]);
  });
});
