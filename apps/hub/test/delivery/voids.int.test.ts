// ⚠️ 12 v1.4 §10 test 38, rows V-1 (04 v1.0.12), CH-4, CH-5, D-5; §11 task 8. A WAITING unpaid cancel: nothing cooked →
// 02b stage-1 remove of every line incl. the charge; cooked → 04 VoidItems of every live line, the charge line with
// disposition `none` (only it may take `none`, and it takes nothing else). While the key is OUT, VoidItems (direct and
// at raise) is refused `409 DELIVERY_BILL_FROZEN`, and an approved request is refused at apply; CAME_BACK lifts it.
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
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
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('void-item')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_RIDER', 'R_D_RIDER')],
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
const desk = (): Who =>
  // listed: VoidItems runs direct (a money permission is downgraded on an `everyone` device, 05a §3.3a)
  (who ??= signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'listed', staff_ids: ['S_D_DISP'], screens: ['takeaway', 'cashier'] } })) as unknown as Who);

async function placed(): Promise<{ order_id: string; line: string; charge: string }> {
  const order_id = ulid();
  const line = `VD_${order_id.slice(-6)}`;
  ok(
    await h.call(desk(), 'SubmitOrder', {
      order_id,
      order_type: 'delivery',
      delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5' },
      lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }],
    }),
  );
  const charge = db().prepare("SELECT order_item_id FROM order_lines WHERE order_id = ? AND item_id = 'IT_DELIVERY'").pluck().get(order_id) as string;
  return { order_id, line, charge };
}

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
function cook(order_id: string): void {
  const ids = engine().orders[order_id]!.line_ids;
  fireLines(h.hub, engine().lines[ids[0]!]!.station_id, ids);
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
}
function readyAll(order_id: string): void {
  const byPoint = new Map<string, string[]>();
  for (const l of Object.values(engine().lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
  append(h.hub, [...byPoint].map(([point_id, ids]) => ({ ...on(order_id, 'ReadyToServe', { order_id, point_id, order_item_ids: ids, added_ids: ids, forced_ids: [], table_id: null, alert_id: null }), schema_version: 2 })));
}

const keyState = (root: string) => db().prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').pluck().get(root);
const voidItems = (order_id: string, lines: Array<{ order_item_id: string; disposition: string }>) =>
  h.call(desk(), 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines });

describe('[12 test 38, V-1] delivery cancel by removes and voids', () => {
  it('WAITING, nothing cooked → stage-1 remove of every line incl. the charge → OrderCancelled, CANCELLED', async () => {
    const d = await placed();
    const r = ok(await h.call(desk(), 'RemoveItems', { order_id: d.order_id, reason: { reason_code: 'customer_changed_mind' }, lines: [{ order_item_id: d.line }, { order_item_id: d.charge }] }));
    expect(r.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  it('WAITING, cooked → VoidItems of every live line, the charge line with `none` → OrderCancelled, CANCELLED', async () => {
    const d = await placed();
    cook(d.order_id);
    const r = ok(await voidItems(d.order_id, [{ order_item_id: d.line, disposition: 'wastage' }, { order_item_id: d.charge, disposition: 'none' }]));
    const voided = r.events.filter((e) => e.event_type === 'ItemVoided').map((e) => (e.payload as { order_item_id: string }).order_item_id);
    expect(voided.sort()).toEqual([d.line, d.charge].sort());
    expect(r.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  it('`none` ⇔ the charge line: none on food → 400; the charge line with another disposition → 400', async () => {
    const d = await placed();
    cook(d.order_id);
    expect((await voidItems(d.order_id, [{ order_item_id: d.line, disposition: 'none' }])).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'lines.0.disposition' }] } });
    expect((await voidItems(d.order_id, [{ order_item_id: d.line, disposition: 'wastage' }, { order_item_id: d.charge, disposition: 'wastage' }])).error).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { issues: [{ path: 'lines.1.disposition' }] },
    });
  });

  it('[CH-5] OUT → VoidItems refused DELIVERY_BILL_FROZEN { order_id, state: out }; CAME_BACK lifts it', async () => {
    const d = await placed();
    cook(d.order_id);
    readyAll(d.order_id);
    const trip_id = ulid();
    ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true })); // 12 v1.5 R-1 (12-Q45)
    ok(await h.call(desk(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [d.order_id] }));
    expect((await voidItems(d.order_id, [{ order_item_id: d.line, disposition: 'wastage' }])).error).toMatchObject({ code: 'DELIVERY_BILL_FROZEN', details: { order_id: d.order_id, state: 'out' } });
    ok(await h.call(desk(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason: 'customer_not_found' }));
    expect(keyState(d.order_id)).toBe('came_back');
    const r = ok(await voidItems(d.order_id, [{ order_item_id: d.line, disposition: 'wastage' }, { order_item_id: d.charge, disposition: 'none' }]));
    expect(r.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  // ⚠️ 12r QA R-12 (12 v1.10 D-5): what the drawer's Cancel sends — the dish alone; the charge goes with the last food
  it('[12r R-12] just came back, the dish still served in the engine: its void alone takes the charge too → CANCELLED', async () => {
    const d = await placed();
    cook(d.order_id);
    readyAll(d.order_id);
    const trip_id = ulid();
    ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true }));
    ok(await h.call(desk(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [d.order_id] }));
    ok(await h.call(desk(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason: 'customer_not_found' }));
    const r = ok(await voidItems(d.order_id, [{ order_item_id: d.line, disposition: 'wastage' }]));
    expect(r.events.filter((e) => e.event_type === 'ItemVoided')).toHaveLength(2);
    expect(r.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(keyState(d.order_id)).toBe('cancelled');
  });
});
