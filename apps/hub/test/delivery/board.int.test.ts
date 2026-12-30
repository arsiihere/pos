// ⚠️ 12 v1.4 §6.3 Q1 `delivery-board` (D6-n6), §3.11 (D3-M16); §10 test 34; §11 task 8. 4 statements at 150 open keys;
// `meta.truncated` past 300; no address / phone / float / short; the states (Waiting, Out, Delivered, Came back);
// `late`; readiness per point; the riders out; `take-order` or `dispatch-delivery`; a key change sends
// `delivery_board_changed { bill_keys }` to devices showing the Delivery screen.
import type { EngineState } from '@pos/engine';
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alertDirectoryOf } from '../../src/alerts/raise';
import { boardFrameKeys, boardKeysOf } from '../../src/delivery/board-frames';
import { deliveryBoard, type DeliveryBoard } from '../../src/delivery/queries/board';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { append, fireLines } from '../kds/fixtures';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [{ area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 }],
  charge_rules: [],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

let h: CustomersHub;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, display_name: string, role_id: string) => ({ staff_id, display_name, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment')]),
      role('R_D_ONLY', [grant('dispatch-delivery')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
      role('R_D_COOK', [grant('run-pass')]),
    ],
    staff: [
      ...base.staff,
      person('S_D_DISP', 'Dispatcher', 'R_D_DISP'),
      person('S_D_ONLY', 'Dispatch only', 'R_D_ONLY'),
      person('S_D_RIDER', 'Bilal', 'R_D_RIDER'),
      person('S_D_COOK', 'Cook', 'R_D_COOK'),
    ],
  };
}

beforeEach(async () => {
  who = null;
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
const engine = (): EngineState => h.hub.deps.state.get() as EngineState;
let who: Who | null = null;
const deskDevice = () => pairDevice(h.hub, { type: 'cashier_kiosk', name: `Counter ${ulid().slice(-4)}`, profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'delivery'] } });
const desk = (): Who => (who ??= signInOn(h.hub, 'S_D_DISP', deskDevice()) as unknown as Who);

async function placed(o: { phone?: string } = {}): Promise<{ order_id: string; line: string }> {
  const order_id = ulid();
  const line = `BD_${order_id.slice(-8)}`;
  ok(
    await h.call(desk(), 'SubmitOrder', {
      order_id,
      order_type: 'delivery',
      delivery: { phone: o.phone ?? '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5, Street 9', landmark: 'Near the mosque' },
      lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }],
    }),
  );
  return { order_id, line };
}

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
function cookAndReady(order_id: string): void {
  const ids = engine().orders[order_id]!.line_ids;
  fireLines(h.hub, engine().lines[ids[0]!]!.station_id, ids);
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
  const byPoint = new Map<string, string[]>();
  for (const l of Object.values(engine().lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
  append(h.hub, [...byPoint].map(([point_id, ids2]) => ({ ...on(order_id, 'ReadyToServe', { order_id, point_id, order_item_ids: ids2, added_ids: ids2, forced_ids: [], table_id: null, alert_id: null }), schema_version: 2 })));
}

function board(full = false): { body: ReturnType<typeof deliveryBoard>; statements: number } {
  let directory: ReturnType<typeof alertDirectoryOf> | null = null;
  h.hub.deps.writer.run((tx) => {
    directory = alertDirectoryOf(tx);
  });
  const ctx = { state: engine(), directory: directory!, now: h.hub.clock.branchNow(), branchConfig: branchConfig() } as never;
  deliveryBoard(db(), ctx, full); // warm the pricing cache
  h.counter.reset();
  const body = deliveryBoard(db(), ctx, full);
  return { body, statements: h.counter.count };
}

/** n more open keys, copied from a real one (projection rows only; a read test) */
function clone(from: string, n: number): void {
  const tx = db().transaction(() => {
    for (let i = 0; i < n; i += 1) {
      const id = ulid();
      db().exec('CREATE TEMP TABLE IF NOT EXISTS t_o AS SELECT * FROM orders WHERE 0; CREATE TEMP TABLE IF NOT EXISTS t_k AS SELECT * FROM delivery_keys WHERE 0; CREATE TEMP TABLE IF NOT EXISTS t_d AS SELECT * FROM delivery_orders WHERE 0; DELETE FROM t_o; DELETE FROM t_k; DELETE FROM t_d;');
      db().prepare('INSERT INTO t_o SELECT * FROM orders WHERE order_id = ?').run(from);
      db().prepare('INSERT INTO t_k SELECT * FROM delivery_keys WHERE root_order_id = ?').run(from);
      db().prepare('INSERT INTO t_d SELECT * FROM delivery_orders WHERE order_id = ?').run(from);
      db().prepare("UPDATE t_o SET order_id = @id, table_key = 'delivery:' || @id, bill_key = 'delivery:' || @id, token = 1000 + @i").run({ id, i });
      db().prepare("UPDATE t_k SET root_order_id = @id, bill_key = 'delivery:' || @id, charge_line_id = 'X' || @id").run({ id });
      db().prepare("UPDATE t_d SET order_id = @id, bill_key = 'delivery:' || @id").run({ id });
      db().exec('INSERT INTO orders SELECT * FROM t_o; INSERT INTO delivery_keys SELECT * FROM t_k; INSERT INTO delivery_orders SELECT * FROM t_d;');
    }
  });
  tx();
}

describe('[12 Q1, test 34] delivery-board', () => {
  it('one row per open key: D-token, area, pay plan, paid, cash due, promise, readiness; no address / phone / float / short', async () => {
    const d = await placed();
    const { body } = board();
    expect(body.meta).toEqual({ truncated: false });
    expect(body.data.deliveries).toEqual([
      {
        order_id: d.order_id,
        bill_key: `delivery:${d.order_id}`,
        token_label: 'D1',
        state: 'waiting',
        area_name: 'Lake City',
        pay_plan: 'cod',
        paid: false,
        cash_due_minor: expect.any(Number),
        promised_at: expect.any(Number),
        late: false,
        ready: { points_ready: 0, points: 1 },
      },
    ]);
    expect(body.data.deliveries[0]!.cash_due_minor).toBeGreaterThan(0);
    const text = JSON.stringify(body);
    for (const secret of ['03001234567', 'House 5', 'mosque', 'Ahmed', 'float', 'short']) expect(text).not.toContain(secret);
  });

  it('states move through the board: ready counts, Out with the rider (riders strip), Delivered, Came back with its reason; late after the promise', async () => {
    const a = await placed();
    const b = await placed();
    const c = await placed();
    for (const x of [a, b, c]) cookAndReady(x.order_id);
    expect(board().body.data.deliveries.map((x) => x.ready)).toEqual([{ points_ready: 1, points: 1 }, { points_ready: 1, points: 1 }, { points_ready: 1, points: 1 }]);
    const trip_id = ulid();
    ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true })); // 12 v1.5 R-1 (12-Q45)
    ok(await h.call(desk(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [a.order_id, b.order_id, c.order_id] }));
    ok(await h.call(desk(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id }));
    ok(await h.call(desk(), 'MarkDeliveryCameBack', { order_id: b.order_id, trip_id, came_back_id: ulid(), reason: 'wrong_address' }));
    const rows = new Map(board().body.data.deliveries.map((x) => [x.order_id, x]));
    expect(rows.get(a.order_id)).toMatchObject({ state: 'delivered', rider: { staff_id: 'S_D_RIDER', name: 'Bilal' }, trip_id, late: false });
    expect(rows.get(b.order_id)).toMatchObject({ state: 'came_back', came_back_reason: 'wrong_address' });
    // ⚠️ 12r QA R-14 (RC-2): when he tapped, on a Delivery-screen device only
    expect(rows.get(a.order_id)).not.toHaveProperty('delivered_at');
    expect(board(true).body.data.deliveries.find((x) => x.order_id === a.order_id)).toMatchObject({ delivered_at: db().prepare('SELECT delivered_at FROM delivery_keys WHERE root_order_id = ?').pluck().get(a.order_id) });
    expect(board(true).body.data.deliveries.find((x) => x.order_id === b.order_id)).toMatchObject({ came_back_note: null }); // 12 delivery QA ui (bug 35): no note typed
    expect(rows.get(c.order_id)).toMatchObject({ state: 'out', rider: { staff_id: 'S_D_RIDER', name: 'Bilal' } });
    // ⚠️ Changed by 12 v1.5 DR-2, DR-15 (test 62): every rider of the day — the trip's stops in dispatch order, back-by, to hand in
    const riders = board(true).body.data.riders; // a Delivery-screen device: rider cash (DR-2, F-m1)
    expect(riders).toHaveLength(1);
    const dues = new Map(board().body.data.deliveries.map((x) => [x.order_id, x.cash_due_minor]));
    expect(riders[0]).toMatchObject({
      staff_id: 'S_D_RIDER',
      name: 'Bilal',
      state: 'out',
      in_since: expect.any(Number),
      out_deliveries: 1,
      out_since: expect.any(Number),
      trip: { trip_id, stops: [a.order_id, b.order_id, c.order_id].map((order_id, i) => ({ order_id, state: ['delivered', 'came_back', 'out'][i] })) },
      to_hand_in_minor: dues.get(a.order_id)! + dues.get(c.order_id)!,
    });
    const t = riders[0]!.trip!;
    expect(t.back_by).toBe(t.dispatched_at + 2 * 1_200_000 + 300_000); // 2 × Lake City's travel + 5 min
    h.hub.clock.advance(3 * 3_600_000);
    const late = new Map(board().body.data.deliveries.map((x) => [x.order_id, x.late]));
    expect([late.get(a.order_id), late.get(b.order_id), late.get(c.order_id)]).toEqual([false, false, true]); // only OUT / WAITING are late
  });

  it('[⚠️ 12 v1.5 step-8 review F-m17; DR-2] a rider on two open trips: one `trip` with every open stop in dispatch order, from the first dispatch, back-by the later', async () => {
    const [a, b] = [await placed(), await placed()];
    for (const x of [a, b]) cookAndReady(x.order_id);
    ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true }));
    const t1 = ulid();
    ok(await h.call(desk(), 'DispatchTrip', { trip_id: t1, rider_staff_id: 'S_D_RIDER', order_ids: [a.order_id] }));
    const first = board(true).body.data.riders[0]!.trip!;
    h.hub.clock.advance(60_000);
    ok(await h.call(desk(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids: [b.order_id] }));
    const trip = board(true).body.data.riders[0]!.trip!;
    expect(trip.stops.map((x) => x.order_id)).toEqual([a.order_id, b.order_id]);
    expect(trip.trip_id).toBe(t1);
    expect(trip.dispatched_at).toBe(first.dispatched_at);
    expect(trip.back_by).toBe(first.back_by + 60_000);
  });

  // ⚠️ Changed by 12 v1.5 DR-1, DR-2 (Q1 4 → 6: + roster ∪ pauses, + floats)
  it('6 statements at 150 open keys; `truncated` past 300 (300 rows sent)', async () => {
    const d = await placed();
    clone(d.order_id, 149);
    const at150 = board();
    expect(at150.body.data.deliveries).toHaveLength(150);
    expect(at150.statements).toBe(6);
    expect(board(true).statements).toBe(7); // ⚠️ 12 v1.11 DR-2: + the door payments and extra cash of "to hand in"
    clone(d.order_id, 151);
    const at301 = board();
    expect(at301.body.meta).toEqual({ truncated: true });
    expect(at301.body.data.deliveries).toHaveLength(300);
  });

  it('GET /queries/delivery-board: take-order or dispatch-delivery; a Cook → 403', async () => {
    await placed();
    const dispatchOnly = signInOn(h.hub, 'S_D_ONLY', deskDevice()) as unknown as Who;
    const cook = signInOn(h.hub, 'S_D_COOK', deskDevice()) as unknown as Who;
    const okRes = await h.query(dispatchOnly, 'delivery-board', {});
    expect(okRes.status, okRes.raw).toBe(200);
    expect((okRes.body.data as DeliveryBoard).deliveries).toHaveLength(1);
    expect((await h.query(desk(), 'delivery-board', {})).status).toBe(200);
    const denied = await h.query(cook, 'delivery-board', {});
    expect(denied.status).toBe(403);
    expect(denied.body.error).toMatchObject({ code: 'PERMISSION_DENIED' });
  });

  // ⚠️ 12 v1.5 DR-1, DR-5, DR-15 (tests 61, 62, 65, 79)
  // 12 delivery QA ui (owner QA round 2, bug 35; 12 v1.6 §8 drawer, D-4): the note typed for "Other" is shown with the
  // came-back delivery — on a Delivery-screen device only (DR-1, as the address), in the same KEYS statement
  it('[QA bug 35] a came-back delivery carries its typed note on a delivery-screen device; another device none', async () => {
    const a = await placed();
    cookAndReady(a.order_id);
    const trip_id = ulid();
    ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true }));
    ok(await h.call(desk(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [a.order_id] }));
    ok(await h.call(desk(), 'MarkDeliveryCameBack', { order_id: a.order_id, trip_id, came_back_id: ulid(), reason: 'other', note: 'Gate locked, nobody home' }));
    const full = (await h.query(desk(), 'delivery-board', {})).body.data as DeliveryBoard;
    expect(full.deliveries.find((x) => x.order_id === a.order_id)).toMatchObject({ state: 'came_back', came_back_reason: 'other', came_back_note: 'Gate locked, nobody home' });
    const plain = signInOn(h.hub, 'S_D_ONLY', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Till 8', profile: { access: 'everyone', screens: ['takeaway', 'cashier'] } })) as unknown as Who;
    const masked = (await h.query(plain, 'delivery-board', {})).body.data as DeliveryBoard;
    expect(masked.deliveries.find((x) => x.order_id === a.order_id)).not.toHaveProperty('came_back_note');
  });

  it('[61] a delivery-screen device gets name, phone, address, landmark, items, placer, came-back time, ready estimate, tender change; another device none; paused areas; a rider not in', async () => {
    const r = await h.call(desk(), 'SubmitOrder', {
      order_id: ulid(),
      order_type: 'delivery',
      delivery: { phone: '03001112222', customer_name: 'Sana Iqbal', pay_plan: 'cod', area_id: 'A1', address_text: 'House 7', landmark: 'Blue gate', pays_with_minor: 500_000, note: 'Ring bell twice' },
      lines: [{ order_item_id: ulid(), item_id: FX.naan, quantity: 2 }],
    });
    ok(r);
    const full = (await h.query(desk(), 'delivery-board', {})).body.data as DeliveryBoard;
    expect(full.deliveries[0]).toMatchObject({ customer_name: 'Sana Iqbal', phone: '03001112222', address_text: 'House 7', landmark: 'Blue gate', rider_note: 'Ring bell twice', items_count: 2, placed_by_name: expect.any(String), placed_at: expect.any(Number), came_back_at: null, pays_with_minor: 500_000 });
    expect(full.deliveries[0]!.change_minor).toBe(500_000 - full.deliveries[0]!.cash_due_minor);
    expect(typeof full.deliveries[0]!.ready_eta_ms).toBe('number'); // not cooked yet
    expect(full.riders).toEqual([expect.objectContaining({ staff_id: 'S_D_RIDER', state: 'not_in', out_deliveries: 0, to_hand_in_minor: 0 })]);
    const plain = signInOn(h.hub, 'S_D_ONLY', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Till 9', profile: { access: 'everyone', screens: ['takeaway', 'cashier'] } })) as unknown as Who;
    const masked = (await h.query(plain, 'delivery-board', {})).body.data as DeliveryBoard;
    for (const field of ['customer_name', 'phone', 'address_text', 'landmark', 'rider_note', 'items_count', 'placed_by_name', 'ready_eta_ms', 'pays_with_minor', 'change_minor']) expect(masked.deliveries[0], field).not.toHaveProperty(field);
    // ⚠️ 12 v1.5 DR-2 (step-8 review F-m1): rider cash only on a Delivery-screen device; the riders themselves stay
    expect(masked.riders).toEqual([expect.objectContaining({ staff_id: 'S_D_RIDER', state: 'not_in' })]);
    expect(masked.riders[0]).not.toHaveProperty('to_hand_in_minor');
    expect(db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action = 'contact_viewed'").pluck().get()).toBe(0);
    db().prepare("INSERT INTO delivery_area_pauses (area_id, until_ms, set_by, set_at) VALUES ('A1', ?, 'S_X', 0), ('A9', 1, 'S_X', 0)").run(h.hub.clock.branchNow() + 60_000);
    expect(((await h.query(desk(), 'delivery-board', {})).body.data as DeliveryBoard).paused_areas).toEqual([{ area_id: 'A1', until_ms: h.hub.clock.branchNow() + 60_000 }]);
  });

  it('[D3-M16] the keys a commit touches: delivery-stream events by root, order-stream events of delivery orders; nothing for a takeaway', async () => {
    const d = await placed();
    const add = await placed();
    const take = ulid();
    ok(await h.call(desk(), 'SubmitOrder', { order_id: take, order_type: 'takeaway', lines: [{ order_item_id: `TK_${take.slice(-6)}`, item_id: FX.naan, quantity: 1 }] }));
    const ev = (stream_type: string, stream_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type, stream_id, event_type, payload }) as never;
    expect(boardKeysOf([ev('order', take, 'ItemDone', {})], engine())).toEqual([]);
    expect(boardKeysOf([ev('order', d.order_id, 'ItemDone', {}), ev('delivery', 'TRIP', 'TripDispatched', { order_ids: [add.order_id] })], engine())).toEqual(
      [`delivery:${d.order_id}`, `delivery:${add.order_id}`].sort(),
    );
    expect(boardKeysOf([ev('order', 'NEW', 'OrderPlaced', { table_key: 'delivery:NEW' })], engine())).toEqual(['delivery:NEW']);
  });

  it('[12r QA R-07] an order that came back and has left the kitchen, then is cancelled: the frame still goes; one statement, only for such an order', async () => {
    const d = await placed();
    cookAndReady(d.order_id);
    ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true }));
    const trip_id = ulid();
    ok(await h.call(desk(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [d.order_id] }));
    ok(await h.call(desk(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason: 'refused' }));
    h.hub.clock.advance(31 * 60_000);
    const other = await placed(); // the next order takes the old one out of the engine
    expect(engine().orders[d.order_id]).toBeUndefined();
    expect(board().body.data.deliveries.map((x) => x.order_id)).toContain(d.order_id);

    const frames: Array<[string[] | null, number]> = [];
    h.hub.deps.writer.addAfterCommit((appended) => {
      h.counter.reset();
      const keys = boardFrameKeys(appended, engine(), db());
      frames.push([keys, h.counter.count]);
    });
    const lines = db().prepare('SELECT order_item_id FROM order_lines WHERE order_id = ?').all(d.order_id) as Array<{ order_item_id: string }>;
    ok(await h.call(h.who('S_MGR'), 'VoidItems', { order_id: d.order_id, reason_code: 'customer_changed_mind', lines: lines.map((l) => ({ ...l, disposition: l.order_item_id === d.line ? 'wastage' : 'none' })) }));
    expect(board().body.data.deliveries.map((x) => x.order_id)).toEqual([other.order_id]);
    expect(frames.filter((f) => f[0] !== null || f[1] > 0)).toEqual([[[`delivery:${d.order_id}`], 1]]);
    append(h.hub, [on(other.order_id, 'ItemStarted', { order_item_id: other.line, started_at: h.hub.clock.branchNow(), source: 'tap' })]);
    expect(frames.at(-1)).toEqual([[`delivery:${other.order_id}`], 0]);
  });

  // ⚠️ 12 v1.6 (QA 2026-12-21, R3-12 (1)): an area paused or opened again touches no key, yet the board and the order
  // screen's area picker read Q1 `paused_areas` — the frame goes (no keys) so they refetch at once
  it('[R3-12 (1)] a pause / Open again sends the frame with no keys; a takeaway-only commit sends none', () => {
    const ev = (stream_type: string, stream_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type, stream_id, event_type, payload }) as never;
    expect(boardFrameKeys([ev('delivery', 'area:A1', 'DeliveryAreaPauseSet', { area_id: 'A1', until_ms: null })], engine())).toEqual([]);
    expect(boardFrameKeys([ev('delivery', 'area:A1', 'DeliveryAreaPauseSet', { area_id: 'A1', until_ms: 1 })], engine())).toEqual([]);
    expect(boardFrameKeys([ev('order', 'TK', 'ItemDone', {})], engine())).toBeNull();
    expect(boardFrameKeys([ev('order', 'NEW', 'OrderPlaced', { table_key: 'delivery:NEW' })], engine())).toEqual(['delivery:NEW']);
  });

  it('[12 v1.6 (QA) R3-15; 02b QR2-3] a key carried from an earlier session of the SAME date keeps its date label ("D3 2026-…"), today\'s does not', async () => {
    const d = await placed();
    const label = () => (board().body.data.deliveries.find((x) => x.order_id === d.order_id) ?? { token_label: '?' }).token_label;
    expect(label()).toMatch(/^D\d+$/);
    const day = engine().business_day!;
    const reopened = { ...day, opened_at: h.hub.clock.branchNow() + 60_000 }; // the day reopened after this order (Start day again)
    let directory: ReturnType<typeof alertDirectoryOf> | null = null;
    h.hub.deps.writer.run((tx) => {
      directory = alertDirectoryOf(tx);
    });
    const ctx = { state: { ...engine(), business_day: reopened }, directory: directory!, now: h.hub.clock.branchNow(), branchConfig: branchConfig() } as never;
    const row = deliveryBoard(db(), ctx).data.deliveries.find((x) => x.order_id === d.order_id)!;
    expect(row.token_label).toBe(`${label()} ${day.business_date}`);
  });

  it('[12 v1.6 (QA) R3-05] a blacklist set or lifted (customer stream) touches every open delivery key: the board greys a came-back COD bag at once', async () => {
    const d = await placed();
    const e = await placed();
    const ev = (stream_type: string, stream_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type, stream_id, event_type, payload }) as never;
    const all = [`delivery:${d.order_id}`, `delivery:${e.order_id}`].sort();
    expect(boardKeysOf([ev('customer', 'C1', 'CustomerBlacklisted', { customer_id: 'C1' })], engine())).toEqual(all);
    expect(boardKeysOf([ev('customer', 'C1', 'CustomerBlacklistLifted', { customer_id: 'C1' })], engine())).toEqual(all);
    expect(boardKeysOf([ev('customer', 'C1', 'CustomerAddressSaved', { customer_id: 'C1' })], engine())).toEqual([]);
  });

  // ⚠️ 12 v1.6 (QA, owner 2026-12-21 21:15, D-24 → R3-26): 03a §3.3's abandon exit (no tap for order_abandon_ms)
  // flags the WAITING key `kitchen_dropped { no_tap_ms }` by the engine predicate; +0 statements (the 150-key pin above)
  describe('[12 v1.6 D-24; QA R3-26] a delivery dropped by the kitchen', () => {
    const fireAll = (order_id: string) => {
      const ids = engine().orders[order_id]!.line_ids;
      fireLines(h.hub, engine().lines[ids[0]!]!.station_id, ids);
      return ids;
    };
    const rowOf = (order_id: string) => board().body.data.deliveries.find((x) => x.order_id === order_id)!;
    const ABANDON_MS = () => engine().config!.settings.order_abandon_ms;

    it('fired, never tapped: no flag before order_abandon_ms; kitchen_dropped { no_tap_ms } after it (order still in the state: the predicate, not the row)', async () => {
      const d = await placed();
      fireAll(d.order_id);
      h.hub.clock.advance(ABANDON_MS() - 60_000);
      expect(rowOf(d.order_id).kitchen_dropped).toBeUndefined();
      h.hub.clock.advance(5 * 3_600_000);
      expect(engine().orders[d.order_id]).toBeDefined(); // not removed yet: no listed fold since
      expect(rowOf(d.order_id)).toMatchObject({ state: 'waiting', kitchen_dropped: { no_tap_ms: ABANDON_MS() } });
      expect(board(true).body.data.deliveries[0]!.kitchen_dropped).toEqual({ no_tap_ms: ABANDON_MS() });
    });

    it('a tap before the deadline keeps it in the kitchen (the tap refreshes the clock); a held pay-first delivery is never flagged', async () => {
      const held = ulid();
      ok(
        await h.call(desk(), 'SubmitOrder', {
          order_id: held,
          order_type: 'delivery',
          hold: true,
          delivery: { phone: '03001112223', customer_name: 'Sara', pay_plan: 'prepaid', area_id: 'A1', address_text: 'House 7' },
          lines: [{ order_item_id: `BH_${held.slice(-8)}`, item_id: FX.naan, quantity: 1 }],
        }),
      );
      const d = await placed();
      const ids = fireAll(d.order_id);
      h.hub.clock.advance(ABANDON_MS() - 60_000);
      append(h.hub, ids.map((order_item_id) => on(d.order_id, 'ItemStarted', { order_item_id, started_at: h.hub.clock.branchNow(), source: 'tap' })));
      h.hub.clock.advance(2 * 60_000); // past fire + order_abandon_ms, but 2 min after the tap
      expect(rowOf(d.order_id).kitchen_dropped).toBeUndefined();
      h.hub.clock.advance(ABANDON_MS() + 3_600_000);
      expect(rowOf(held)).toMatchObject({ held: true });
      expect(rowOf(held).kitchen_dropped).toBeUndefined();
    });

    it('an order with no food line is never flagged; once dispatched the key is no longer WAITING (no flag)', async () => {
      const water = ulid();
      ok(
        await h.call(desk(), 'SubmitOrder', {
          order_id: water,
          order_type: 'delivery',
          delivery: { phone: '03004445556', customer_name: 'Omar', pay_plan: 'cod', area_id: 'A1', address_text: 'House 8' },
          lines: [{ order_item_id: `BW_${water.slice(-8)}`, item_id: FX.ready, quantity: 1 }],
        }),
      );
      const d = await placed();
      fireAll(d.order_id);
      ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true }));
      h.hub.clock.advance(ABANDON_MS() + 3_600_000);
      expect(rowOf(water).kitchen_dropped).toBeUndefined();
      expect(rowOf(d.order_id).kitchen_dropped).toBeDefined();
      who = null; // the desk's session idled out over the jump: sign in again
      ok(await h.call(desk(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids: [d.order_id] }));
      expect(rowOf(d.order_id)).toMatchObject({ state: 'out' });
      expect(rowOf(d.order_id).kitchen_dropped).toBeUndefined();
    });
  });

  it('[46] ORDER_NOT_DELIVERY on Delivered / Came back / address for a takeaway; DispatchTrip over 30 orders → 400', async () => {
    const take = ulid();
    ok(await h.call(desk(), 'SubmitOrder', { order_id: take, order_type: 'takeaway', lines: [{ order_item_id: `TK_${take.slice(-6)}`, item_id: FX.naan, quantity: 1 }] }));
    const trip_id = ulid();
    expect((await h.call(desk(), 'MarkDeliveryDelivered', { order_id: take, trip_id })).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY', details: { order_id: take } });
    expect((await h.call(desk(), 'MarkDeliveryCameBack', { order_id: take, trip_id, came_back_id: ulid(), reason: 'refused' })).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
    expect((await h.call(desk(), 'SetDeliveryAddress', { order_id: take, area_id: 'A1', address_text: 'House 9' })).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
    const many = Array.from({ length: 31 }, () => ulid());
    expect((await h.call(desk(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids: many })).error).toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});
