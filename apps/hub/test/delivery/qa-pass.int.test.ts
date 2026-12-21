import type { BranchConfig, DirectoryInput, SnapshotDelivery, WsPointLines } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { openSession, pairDevice, seedDirectory } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';
import { pairPassTablet } from '../kds/fixtures';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

// ⚠️ 12 v1.6 (QA round 2, bug 40; DR-8, 03b v1.0.50): an open Pass learns a delivery's COD plan live — a prepaid
// delivery switched to cash at the door (SetDeliveryPayPlan, DR-12) reaches the Pass as `point_lines.orders[].cod`
// without a reconnect, so the bag reads CASH AT DOOR, not NOT PAID.

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [{ area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 }],
  charge_rules: [],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

let h: CustomersHub;
const sockets: WsClient[] = [];

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [...base.roles, { role_id: 'R_D_DISP', name: 'R_D_DISP', session_idle_ttl_ms: 3_600_000, permissions: [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('run-pass')] }],
    staff: [...base.staff, { staff_id: 'S_D_DISP', display_name: 'S_D_DISP', pin_hash: pin, role_ids: ['R_D_DISP'], denied_permissions: [], lead_staff_id: null, floor_ids: [] }],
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
  for (const ws of sockets.splice(0)) ws.close();
  swapBranchConfig(null);
  await h.hub.close();
});

let dispatcherWho: Who | null = null;
const dispatcher = (): Who =>
  (dispatcherWho ??= signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager', 'delivery'] } })) as unknown as Who);
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));
const pointLines = (ws: WsClient): WsPointLines[] => ws.messages.filter((m) => (m as { type?: string }).type === 'point_lines') as WsPointLines[];

async function passSocket(point_id: string): Promise<WsClient> {
  const device = pairPassTablet(h.hub, { pointId: point_id });
  const session = openSession(h.hub, { kind: 'staff', staffId: 'S_D_DISP', deviceId: device.deviceId });
  const ws = await connectWs(h.hub.app);
  sockets.push(ws);
  ws.send({ type: 'auth', device_token: device.token, session_token: session.token });
  await ws.untilCount(1);
  return ws;
}

describe('[12 v1.6 QA bug 40 · DR-8] the Pass CASH AT DOOR mark follows SetDeliveryPayPlan live', () => {
  it('prepaid → COD: the open Pass gets point_lines.orders[] { order_id, cod: true } for the delivery', async () => {
    const order_id = ulid();
    ok(await h.call(dispatcher(), 'SubmitOrder', { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'prepaid', area_id: 'A1', address_text: 'House 5' }, lines: [{ order_item_id: 'QP1', item_id: FX.naan, quantity: 1 }] }));
    const point_id = h.hub.deps.state.get().lines['QP1']!.point_id!;
    const ws = await passSocket(point_id);
    ok(await h.call(dispatcher(), 'SetDeliveryPayPlan', { order_id, pay_plan: 'cod' }));
    await settle();
    const metas = pointLines(ws).flatMap((f) => f.orders ?? []).filter((m) => m.order_id === order_id);
    expect(metas.at(-1)?.cod).toBe(true);
  });
});

// ⚠️ 12 v1.6 (QA round 2, bug 33; R-2 `cod_blacklisted`, 13 blacklist): the board row of a came-back unpaid COD key whose
// customer is blacklisted says so (`cod_blacklisted: true`), so the bag is marked and cannot be picked — DispatchTrip's
// refusal stays the guard. Inside the keys read: 0 extra statements. A flag only, no customer detail (§3.11).
describe('[12 v1.6 QA bug 33 · R-2] the board marks a came-back COD bag of a blacklisted customer', () => {
  it('came back + COD + unpaid + blacklisted → cod_blacklisted: true; not blacklisted, or paid → absent', async () => {
    const mk = async () => {
      const order_id = ulid();
      ok(await h.call(dispatcher(), 'SubmitOrder', { order_id, order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5' }, lines: [{ order_item_id: `L${order_id}`, item_id: FX.naan, quantity: 1 }] }));
      return order_id;
    };
    const a = await mk();
    const b = await mk();
    const db = h.hub.deps.db;
    db.prepare("UPDATE delivery_keys SET state = 'came_back', came_back_reason = 'refused', came_back_at = 1 WHERE root_order_id IN (?, ?)").run(a, b);
    const rows = async () => (((await h.query(dispatcher(), 'delivery-board', {})).body.data as { deliveries: Array<{ order_id: string; cod_blacklisted?: boolean }> }).deliveries);
    expect((await rows()).find((x) => x.order_id === a)?.cod_blacklisted).toBeUndefined();
    const customer = db.prepare('SELECT customer_id FROM delivery_keys WHERE root_order_id = ?').pluck().get(a) as string;
    db.prepare("INSERT INTO customer_blacklist (entry_id, customer_id, reason, at) VALUES ('BL1', ?, 'refused', 1)").run(customer);
    expect((await rows()).find((x) => x.order_id === a)?.cod_blacklisted).toBe(true);
    db.prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${b}`);
    expect((await rows()).find((x) => x.order_id === b)?.cod_blacklisted).toBeUndefined();
  });
});
