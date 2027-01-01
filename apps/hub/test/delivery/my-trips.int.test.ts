// 12r v0.9 §6.6 Q3 `my-trips` (§10.1 test R11), and Q2's `rider_said`, `bag` and `trip_id` (§6.7).
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keyCashDue } from '../../src/billing/delivery-reads';
import type { MyTrips } from '../../src/delivery/queries/my-trips';
import type { RiderCashRider } from '../../src/delivery/queries/rider-cash';
import { PhoneTrips } from '../../src/delivery/phone-trips';
import { queryRegistry } from '../../src/queries/registry';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { riderOn } from '../helpers/rider-device';
import { statementCounter } from '../helpers/statement-counter';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { append } from '../kds/fixtures';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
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
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('deliver-orders'), grant('void-item'), grant('settle-rider-cash'), grant('close-shift-for-others')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
      role('R_D_EX', [grant('take-order')]), // a rider whose role lost deliver-orders
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_RIDER', 'R_D_RIDER'), person('S_D_RIDER2', 'R_D_RIDER'), person('S_D_EX', 'R_D_EX')],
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
      ? { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: o.pay_plan ?? 'cod', area_id: 'A1', address_text: 'House 5', landmark: 'Near the mosque', note: 'Call at the gate', pays_with_minor: 500_000 }, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] }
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

async function out(o: { pay_plan?: 'cod' | 'prepaid' } = {}): Promise<{ order_id: string; trip_id: string; line: string }> {
  const d = await placed(o);
  ready(d.order_id);
  const trip_id = ulid();
  ok(await dispatch([d.order_id], { trip_id }));
  return { ...d, trip_id };
}
const delivered = (who: Who, order_id: string, trip_id: string) => h.call(who, 'MarkDeliveryDelivered', { order_id, trip_id });
const cameBack = (who: Who, order_id: string, trip_id: string) =>
  h.call(who, 'MarkDeliveryCameBack', { order_id, trip_id, came_back_id: ulid(), reason: 'customer_not_found' });
const dueOf = (order_id: string) => keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)!.cash_due_minor;
const settle = (order_ids: string[], extra: Record<string, unknown> = {}) =>
  h.call(dispatcher(), 'SettleRider', { settlement_id: ulid(), attempt_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids, trip_ids: [], given_minor: order_ids.reduce((a, id) => a + dueOf(id), 0), mode_id: 'cash', ...extra });

const myTrips = async (who: Who): Promise<MyTrips> => {
  const r = await h.query(who, 'my-trips', {});
  expect(r.status, r.raw).toBe(200);
  return r.body.data as MyTrips;
};
const MIN = 60_000;

/** Statements of the query's own handler (the session check apart). */
function meterQuery(resource: string): () => number {
  const def = queryRegistry(h.hub.app).byResource(resource)!;
  const original = def.handle;
  let last = -1;
  def.handle = (ctx, q) => {
    const counter = statementCounter(ctx.db);
    const body = original.call(def, ctx, q);
    last = counter.count;
    return body;
  };
  return () => last;
}

describe('[12r R11] my-trips', () => {
  it('the exact shape of an OUT stop: contact, items without the charge line, dues and change; no door-payment data yet', async () => {
    const d = await placed();
    ready(d.order_id);
    const trip_id = ulid();
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 500_000, as_drawer: true }));
    ok(await dispatch([d.order_id], { trip_id, float_minor: 100_000 }));
    const due = dueOf(d.order_id);
    const k = db().prepare('SELECT dispatched_at, promised_at FROM delivery_keys WHERE root_order_id = ?').get(d.order_id) as { dispatched_at: number; promised_at: number };
    const body = await myTrips(riderOn(h.hub, 'S_D_RIDER'));
    const [stop] = body.trips[0]!.stops;
    expect(body).toEqual({
      now_ms: h.hub.clock.branchNow(),
      tracking: false,
      trips: [
        {
          trip_id,
          dispatched_at: k.dispatched_at,
          float_minor: 100_000,
          stops: [
            {
              order_id: d.order_id,
              token_label: expect.stringMatching(/^D\d+$/),
              state: 'out',
              customer_name: 'Ahmed Raza',
              phone: '03001234567',
              area_name: 'Lake City',
              address_text: 'House 5',
              landmark: 'Near the mosque',
              note: 'Call at the gate',
              promised_at: k.promised_at,
              items: [{ qty: 1, name: expect.any(String) }],
              paid: false,
              sent_again: false,
              dues: expect.arrayContaining([{ mode_id: 'cash', label: expect.any(String), kind: 'cash', due_minor: due }]),
              pays_with_minor: 500_000,
              change_minor: 500_000 - due,
              door_payment: null,
              rider_said: null,
              bag: null,
            },
          ],
        },
      ],
      returned: [],
    });
    expect(stop!.items![0]!.name).not.toMatch(/delivery/i);
  });

  it('only his own trips; contact details only on OUT stops, in dispatch order; a re-sent order says so and leaves its old trip; a settled trip is gone', async () => {
    const [a, b, c] = [await placed(), await placed(), await placed()];
    for (const o of [a, b, c]) ready(o.order_id);
    const trip_id = ulid();
    ok(await dispatch([c.order_id, a.order_id, b.order_id], { trip_id }));
    const rider = riderOn(h.hub, 'S_D_RIDER');
    const other = riderOn(h.hub, 'S_D_RIDER2');
    expect((await myTrips(other)).trips).toEqual([]);
    ok(await delivered(rider, a.order_id, trip_id));
    ok(await cameBack(rider, b.order_id, trip_id));
    const stops = (await myTrips(rider)).trips[0]!.stops;
    expect(stops.map((s) => [s.order_id, s.state])).toEqual([[c.order_id, 'out'], [a.order_id, 'delivered'], [b.order_id, 'came_back']]);
    for (const s of stops) {
      const personal = ['customer_name', 'phone', 'address_text', 'landmark', 'note', 'items'].filter((f) => f in s);
      expect(personal.length, s.state).toBe(s.state === 'out' ? 6 : 0);
    }
    ok(await dispatch([b.order_id], { rider: 'S_D_RIDER2' }));
    expect((await myTrips(rider)).trips[0]!.stops.map((s) => s.order_id)).toEqual([c.order_id, a.order_id]);
    expect((await myTrips(other)).trips.map((t) => t.stops.map((s) => [s.order_id, s.sent_again]))).toEqual([[[b.order_id, true]]]);
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([c.order_id, a.order_id]));
    expect((await myTrips(rider)).trips).toEqual([]);
  });

  it('[RT-4, R-01, R-05] rider_said and bag: his own taps, the counter\'s Delivered and Came back, and after the counter looked for the bag (#18); a second phone reads the same', async () => {
    const [a, b, c, e, f] = [await placed(), await placed(), await placed(), await placed(), await placed()];
    const all = [a, b, c, e, f];
    for (const o of all) ready(o.order_id);
    const trip_id = ulid();
    ok(await dispatch(all.map((o) => o.order_id), { trip_id }));
    const rider = riderOn(h.hub, 'S_D_RIDER');
    ok(await h.call(rider, 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id, rider_said: 'cash' }));
    ok(await delivered(dispatcher(), b.order_id, trip_id));
    ok(await cameBack(rider, c.order_id, trip_id));
    ok(await cameBack(dispatcher(), e.order_id, trip_id));
    ok(await cameBack(rider, f.order_id, trip_id));
    const read = async (who: Who) => (await myTrips(who)).trips[0]!.stops.map((s) => [s.state, s.rider_said, s.bag]);
    const first = [['delivered', 'cash', null], ['delivered', null, null], ['came_back', null, 'waiting'], ['came_back', null, 'here'], ['came_back', null, 'waiting']];
    expect(await read(rider)).toEqual(first);
    ok(await h.call(dispatcher(), 'ConfirmBag', { order_id: c.order_id, trip_id, here: true }));
    ok(await h.call(dispatcher(), 'ConfirmBag', { order_id: f.order_id, trip_id, here: false, note: 'Lost on the way' }));
    const after = [first[0], first[1], ['came_back', null, 'here'], first[3], ['came_back', null, 'missing']];
    expect(await read(rider)).toEqual(after);
    expect(await read(riderOn(h.hub, 'S_D_RIDER'))).toEqual(after);
  });

  // ⚠️ 12r v0.12 §6.6 (QA R-18): RT-4 names the bag until the counter answers, also when nothing else of the trip is left
  it('[R-18] a trip stays while one of its bags waits: one order alone; after his other orders are settled; #18 answers → it goes', async () => {
    const rider = riderOn(h.hub, 'S_D_RIDER');
    const shown = async () => (await myTrips(rider)).trips.map((t) => t.stops.map((s) => [s.order_id, s.state, s.bag]));
    const a = await out();
    ok(await cameBack(rider, a.order_id, a.trip_id));
    expect(await shown()).toEqual([[[a.order_id, 'came_back', 'waiting']]]);
    ok(await h.call(dispatcher(), 'ConfirmBag', { order_id: a.order_id, trip_id: a.trip_id, here: true }));
    expect(await shown()).toEqual([]);

    const [b, c] = [await placed(), await placed()];
    for (const o of [b, c]) ready(o.order_id);
    const trip_id = ulid();
    ok(await dispatch([b.order_id, c.order_id], { trip_id }));
    ok(await delivered(rider, b.order_id, trip_id));
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await settle([b.order_id]));
    ok(await cameBack(rider, c.order_id, trip_id));
    expect(await shown()).toEqual([[[b.order_id, 'settled', null], [c.order_id, 'came_back', 'waiting']]]);
    ok(await h.call(dispatcher(), 'ConfirmBag', { order_id: c.order_id, trip_id, here: false, note: 'Lost' }));
    expect(await shown()).toEqual([]);
  });

  it("[R-18] the counter's own Came back leaves no bag: the trip goes at once", async () => {
    const a = await out();
    ok(await cameBack(dispatcher(), a.order_id, a.trip_id));
    expect((await myTrips(riderOn(h.hub, 'S_D_RIDER'))).trips).toEqual([]);
  });

  it('at most 10 trips: the ones still OUT are never pushed out by old change money, and the cut is told', async () => {
    const d = await placed();
    ready(d.order_id);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    const later = h.hub.clock.branchNow() + MIN;
    for (let i = 0; i < 11; i += 1) db().prepare("INSERT INTO delivery_trips (trip_id, rider_staff_id, dispatched_at, float_minor) VALUES (?, 'S_D_RIDER', ?, 1000)").run(`OLD${i}`, later + i);
    const r = await h.query(riderOn(h.hub, 'S_D_RIDER'), 'my-trips', {});
    const trips = (r.body.data as MyTrips).trips;
    expect(trips).toHaveLength(10);
    expect(trips[0]!.trip_id).toBe(trip_id); // dispatch order
    expect(r.body.meta).toEqual({ truncated: true });
  });

  it('≤ 6 statements, the same for 1, 10 and 60 stops', async () => {
    const rider = riderOn(h.hub, 'S_D_RIDER');
    const statements = meterQuery('my-trips');
    const seen: Array<[number, number]> = [];
    let sent = 0;
    for (const upTo of [1, 10, 30, 60]) {
      const ids: string[] = [];
      for (; sent < upTo; sent += 1) ids.push((await placed()).order_id);
      for (const id of ids) ready(id);
      ok(await dispatch(ids));
      await myTrips(rider); // the pricing read is cached after the first
      const body = await myTrips(rider);
      seen.push([body.trips.flatMap((t) => t.stops).length, statements()]);
    }
    expect(seen).toEqual([[1, 6], [10, 6], [30, 6], [60, 6]]); // trips, texts, lines, dues, door payments, returns
  }, 120_000);

  it('a rider phone only, with deliver-orders; polling does not keep the session alive', async () => {
    const tablet = signInOn(h.hub, 'S_D_RIDER', pairDevice(h.hub, { type: 'tablet' })) as unknown as Who;
    expect((await h.query(tablet, 'my-trips', {})).body.error).toMatchObject({ code: 'DEVICE_TYPE_NOT_ALLOWED', details: { allowed: ['rider'] } });
    expect((await h.query(riderOn(h.hub, 'S_D_EX'), 'my-trips', {})).body.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'deliver-orders' } });
    const rider = riderOn(h.hub, 'S_D_RIDER'); // 1 h without a tap in this directory
    h.hub.clock.advance(50 * MIN);
    await myTrips(rider);
    h.hub.clock.advance(11 * MIN);
    expect((await h.query(rider, 'my-trips', {})).body.error).toMatchObject({ code: 'SESSION_EXPIRED' });
  });
});

describe('[12r §6.7] rider-cash shows what the rider said and the bag', () => {
  it('rider_said on a delivery, bag on a came-back order, the trip id on both', async () => {
    const [a, b, c] = [await out(), await out(), await out()];
    const rider = riderOn(h.hub, 'S_D_RIDER');
    ok(await h.call(rider, 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: a.trip_id, rider_said: 'cash' }));
    ok(await cameBack(rider, b.order_id, b.trip_id));
    const r = await h.query(dispatcher(), 'rider-cash', {});
    const mine = (r.body.data as { riders: RiderCashRider[] }).riders.find((x) => x.staff_id === 'S_D_RIDER')!;
    expect(mine.deliveries.map((d) => [d.order_id, d.trip_id, d.rider_said])).toEqual([[a.order_id, a.trip_id, 'cash'], [c.order_id, c.trip_id, null]]);
    expect(mine.came_back).toEqual([expect.objectContaining({ order_id: b.order_id, trip_id: b.trip_id, bag: 'waiting' })]);
  });
  it('[12r R2, RC-5] phone_has_trip: once his phone fetched the trip, while an order of it is OUT; after a hub restart, when a rider phone of his was seen since the dispatch', async () => {
    const a = await out();
    const flag = async (id = 'S_D_RIDER') => ((await h.query(dispatcher(), 'rider-cash', {})).body.data as { riders: RiderCashRider[] }).riders.find((x) => x.staff_id === id)?.phone_has_trip;
    expect(await flag()).toBe(false); // the paper slip only
    const rider = riderOn(h.hub, 'S_D_RIDER');
    await myTrips(rider);
    expect(await flag()).toBe(true);
    const b = await out(); // a second trip his phone does not have yet: the first is still on it
    ok(await delivered(dispatcher(), a.order_id, a.trip_id));
    expect(await flag()).toBe(false);
    // the hub restarts: the memory is empty, the trip is older than the hub's start
    const sent = db().prepare('SELECT dispatched_at FROM delivery_trips WHERE trip_id = ?').pluck().get(b.trip_id) as number;
    const restarted = new PhoneTrips(sent + MIN);
    expect(restarted.has('S_D_RIDER', b.trip_id, sent, null)).toBe(false);
    expect(restarted.has('S_D_RIDER', b.trip_id, sent, sent - 1)).toBe(false);
    expect(restarted.has('S_D_RIDER', b.trip_id, sent, sent + 1)).toBe(true);
    // a trip sent after the start is known by its fetch alone: another rider may hold a shared phone
    expect(restarted.has('S_D_RIDER', 'T2', sent + 2 * MIN, sent + 3 * MIN)).toBe(false);
  });

  it("[12 v1.8.1 SD-1; QA P9-57] a delivery carried from an earlier day of the SAME date has its date on the rider's phone too, as at the counter", async () => {
    const old = await placed();
    ready(old.order_id);
    const date = h.hub.deps.state.get().business_day!.business_date;
    append(h.hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', payload: {} }]);
    h.hub.clock.advance(60_000);
    openDay(h.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
    expect(h.hub.deps.state.get().business_day!.business_date).toBe(date);
    h.hub.clock.advance(60_000);
    const fresh = await placed();
    ready(fresh.order_id);
    ok(await dispatch([old.order_id, fresh.order_id]));
    const labels = new Map((await myTrips(riderOn(h.hub, 'S_D_RIDER'))).trips.flatMap((t) => t.stops.map((x) => [x.order_id, x.token_label] as const)));
    expect(labels.get(old.order_id)).toMatch(new RegExp(`^D\\d+ ${date}$`));
    expect(labels.get(fresh.order_id)).toMatch(/^D\d+$/);
    const cash = ((await h.query(dispatcher(), 'rider-cash', {})).body.data as { riders: RiderCashRider[] }).riders[0]!;
    expect(new Map(cash.deliveries.map((d) => [d.order_id, d.token_label]))).toEqual(labels);
  });
});
