// ⚠️ 12 v1.4 §3.6 R-1 – R-5, §6.1 #2 DispatchTrip; §10 tests 8 (single point), 9, 10 (already_out, partly_cancelled,
// cancel_pending), 11, 12 (picker rule), 13 (served at dispatch); §11 task 8a. Real SubmitOrder / DispatchTrip calls;
// a point's Ready is appended as 03b's ReadyToServe (the Pass is not the subject here).
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { raiseVoid } from '../voids/fixtures';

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
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1, // a second seed over startCustomers' own
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('deliver-orders'), grant('void-item')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_RIDER', 'R_D_RIDER'), person('S_D_RIDER2', 'R_D_RIDER')],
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
      ? { order_id, order_type: 'delivery', delivery: { phone: '03001234567', pay_plan: o.pay_plan ?? 'cod', area_id: 'A1', address_text: 'House 5' }, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] }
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

const dispatch = (order_ids: string[], o: { rider?: string; float_minor?: number; trip_id?: string } = {}) =>
  h.call(dispatcher(), 'DispatchTrip', { trip_id: o.trip_id ?? ulid(), rider_staff_id: o.rider ?? 'S_D_RIDER', order_ids, ...(o.float_minor === undefined ? {} : { float_minor: o.float_minor }) });
const keyState = (root: string) => db().prepare('SELECT state, trip_id, rider_staff_id FROM delivery_keys WHERE root_order_id = ?').get(root);

describe('[12 #2] DispatchTrip', () => {
  it('[13] a ready COD delivery goes OUT; every live line incl. the charge line is served (tap) at dispatch; the trip folds', async () => {
    const d = await placed();
    ready(d.order_id);
    const trip_id = ulid();
    const r = ok(await dispatch([d.order_id], { trip_id }));
    expect(r.result).toEqual({ trip_id, printed: 0 });
    expect(keyState(d.order_id)).toEqual({ state: 'out', trip_id, rider_staff_id: 'S_D_RIDER' });
    const served = r.events.filter((e) => e.event_type === 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[]; source: string }).order_item_ids);
    const charge = db().prepare("SELECT order_item_id FROM order_lines WHERE order_id = ? AND item_id = 'IT_DELIVERY'").pluck().get(d.order_id);
    expect(served.sort()).toEqual([d.line, charge].sort());
    expect(r.events[0]).toMatchObject({ event_type: 'TripDispatched', payload: { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [d.order_id], float_minor: 0 } });
    // the same trip again: changed false; the id for another subject → TRIP_ALREADY_EXISTS
    expect(ok(await dispatch([d.order_id], { trip_id })).result).toMatchObject({ changed: false });
    const other = await placed();
    ready(other.order_id);
    expect((await dispatch([other.order_id], { trip_id })).error).toMatchObject({ code: 'TRIP_ALREADY_EXISTS', details: { trip_id } });
  });

  it('[8, 10] not Ready → not_ready; already OUT → already_out; a cancelled root with a live addition → partly_cancelled; an open void request → cancel_pending', async () => {
    const d = await placed();
    expect((await dispatch([d.order_id])).error).toMatchObject({ code: 'DELIVERY_NOT_DISPATCHABLE', details: { order_id: d.order_id, reason: 'not_ready' } });
    ready(d.order_id);
    ok(await dispatch([d.order_id]));
    expect((await dispatch([d.order_id])).error).toMatchObject({ details: { reason: 'already_out' } });

    const root = await placed();
    const add = await placed({ adds_to: root.order_id });
    ready(root.order_id);
    ready(add.order_id);
    h.hub.deps.writer.run((tx) =>
      tx.append([{ stream_type: 'order', stream_id: root.order_id, event_type: 'OrderCancelled', schema_version: 1, payload: { order_id: root.order_id }, occurred_at: h.hub.clock.branchNow(), actor_id: 'S_D_DISP', device_id: 'D_FIXTURE' }]),
    );
    expect((await dispatch([root.order_id])).error).toMatchObject({ details: { order_id: root.order_id, reason: 'partly_cancelled' } });

    const v = await placed();
    ready(v.order_id);
    raiseVoid(h.hub, { requester: dispatcher() as never, order_id: v.order_id, order_item_id: v.line });
    expect((await dispatch([v.order_id])).error).toMatchObject({ details: { order_id: v.order_id, reason: 'cancel_pending' } });
  });

  it('[9] prepaid and unpaid → not_paid; an order that is no delivery root → not_delivery', async () => {
    const d = await placed({ pay_plan: 'prepaid' });
    ready(d.order_id);
    expect((await dispatch([d.order_id])).error).toMatchObject({ details: { order_id: d.order_id, reason: 'not_paid' } });
    expect((await dispatch(['NOPE'])).error).toMatchObject({ details: { order_id: 'NOPE', reason: 'not_delivery' } });
  });

  it('[11] a float without the caller’s own drawer shift → FLOAT_NEEDS_DRAWER_SHIFT; with one → shift_id on the event; over the branch max → 400', async () => {
    const d = await placed();
    ready(d.order_id);
    expect((await dispatch([d.order_id], { float_minor: 50_000 })).error).toMatchObject({ code: 'FLOAT_NEEDS_DRAWER_SHIFT' });
    expect((await dispatch([d.order_id], { float_minor: 300_000 })).status).toBe(400);
    const shift = ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    const r = ok(await dispatch([d.order_id], { float_minor: 50_000 }));
    expect(r.events[0]!.payload).toMatchObject({ float_minor: 50_000, shift_id: shift.result!['shift_id'] });
    expect(db().prepare('SELECT float_minor, float_shift_id FROM delivery_trips').get()).toEqual({ float_minor: 50_000, float_shift_id: shift.result!['shift_id'] });
  });

  it('[12] a rider holds deliver-orders and not dispatch-delivery: the dispatcher or a staff without deliver-orders → RIDER_INVALID', async () => {
    const d = await placed();
    ready(d.order_id);
    expect((await dispatch([d.order_id], { rider: 'S_D_DISP' })).error).toMatchObject({ code: 'RIDER_INVALID', details: { rider_staff_id: 'S_D_DISP' } });
    expect((await dispatch([d.order_id], { rider: 'S_C_WAIT' })).error).toMatchObject({ code: 'RIDER_INVALID' });
    ok(await dispatch([d.order_id], { rider: 'S_D_RIDER2' }));
  });

  it('two keys on one trip; a repeated id → 400; the caller needs dispatch-delivery', async () => {
    const a = await placed();
    const b = await placed();
    ready(a.order_id);
    ready(b.order_id);
    expect((await dispatch([a.order_id, a.order_id])).status).toBe(400);
    expect((await h.call(h.who('S_C_WAIT'), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids: [a.order_id] })).status).toBe(403);
    const r = ok(await dispatch([a.order_id, b.order_id]));
    const trip = (r.events[0]!.payload as { trip_id: string }).trip_id;
    expect([keyState(a.order_id), keyState(b.order_id)].map((k) => (k as { trip_id: string }).trip_id)).toEqual([trip, trip]);
  });
});
