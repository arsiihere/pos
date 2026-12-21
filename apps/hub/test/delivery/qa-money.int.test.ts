// ⚠️ 12 v1.6 (QA 2026-12-20) bugs 12, 13 (12 CH-2, CH-4, D-5; orders/charge-line.ts, voids/delivery.ts
// `chargeLineAfter`): the delivery charge line leaves an order only with its food.
// - bug 12: a cashier's Cancel removed the manager-only charge line alone (RemoveItems 200, no reason, no approval) →
//   now 409 DELIVERY_CHARGE_LOCKED { order_id } (RemoveItems and VoidItems); the charge changes through #6 only.
// - bug 13: removing every food line left an open delivery with 0 items collecting the charge (RemoveItems), also on
//   the approved VoidItems path (F10) → the last food takes the charge line along (removed / voided `none`), the order
//   is cancelled and the key CANCELLED.
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { PIN } from '../helpers/fixtures';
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
  const role = (role_id: string, permissions: Array<Record<string, unknown>>) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  const ask = (permission: string) => ({ permission, grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: 'branch' as const });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_Q_CASH', [grant('take-order'), grant('take-payment'), grant('void-item')]),
      role('R_Q_ASK', [grant('take-order'), grant('take-payment'), ask('void-item')]),
    ],
    staff: [...base.staff, person('S_Q_CASH', 'R_Q_CASH'), person('S_Q_ASK', 'R_Q_ASK')],
  } as DirectoryInput;
}

beforeEach(async () => {
  whos.clear();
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
const whos = new Map<string, Who>();
// listed: the money permission is not downgraded (05a §3.3a)
const as = (staff: string): Who => {
  let w = whos.get(staff);
  if (w === undefined) {
    w = signInOn(h.hub, staff, pairDevice(h.hub, { type: 'cashier_kiosk', name: `Counter ${staff}`, profile: { access: 'listed', staff_ids: [staff], screens: ['takeaway', 'cashier'] } })) as unknown as Who;
    whos.set(staff, w);
  }
  return w;
};
const cashier = () => as('S_Q_CASH');

async function placed(food = 1): Promise<{ order_id: string; lines: string[]; charge: string }> {
  const order_id = ulid();
  const lines = Array.from({ length: food }, (_, i) => `QM${i}_${order_id.slice(-6)}`);
  ok(
    await h.call(cashier(), 'SubmitOrder', {
      order_id,
      order_type: 'delivery',
      delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5' },
      lines: lines.map((order_item_id) => ({ order_item_id, item_id: FX.naan, quantity: 1 })),
    }),
  );
  const charge = db().prepare("SELECT order_item_id FROM order_lines WHERE order_id = ? AND item_id = 'IT_DELIVERY'").pluck().get(order_id) as string;
  return { order_id, lines, charge };
}

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
function cook(order_id: string): void {
  const ids = engine().orders[order_id]!.line_ids;
  fireLines(h.hub, engine().lines[ids[0]!]!.station_id, ids);
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
}

const keyState = (root: string) => db().prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').pluck().get(root);
const live = (id: string) => db().prepare('SELECT units - removed_units - voided_units FROM order_lines WHERE order_item_id = ?').pluck().get(id) as number;
const remove = (order_id: string, ids: string[]) => h.call(cashier(), 'RemoveItems', { order_id, reason: { reason_code: 'customer_changed_mind' }, lines: ids.map((order_item_id) => ({ order_item_id })) });
const voidAs = (staff: string, order_id: string, lines: Array<{ order_item_id: string; disposition: string }>) => h.call(as(staff), 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines });

describe('[12 v1.6 (QA) bug 12, CH-2] the charge line never leaves alone', () => {
  it('RemoveItems of the charge line alone (food live) → 409 DELIVERY_CHARGE_LOCKED { order_id }; the charge stays', async () => {
    const d = await placed();
    expect((await remove(d.order_id, [d.charge])).error).toMatchObject({ code: 'DELIVERY_CHARGE_LOCKED', details: { order_id: d.order_id } });
    expect(live(d.charge)).toBe(1);
    expect(keyState(d.order_id)).toBe('waiting');
  });

  it('VoidItems of the charge line alone (food cooked, live) → 409 DELIVERY_CHARGE_LOCKED', async () => {
    const d = await placed();
    cook(d.order_id);
    expect((await voidAs('S_Q_CASH', d.order_id, [{ order_item_id: d.charge, disposition: 'none' }])).error).toMatchObject({ code: 'DELIVERY_CHARGE_LOCKED', details: { order_id: d.order_id } });
    expect(live(d.charge)).toBe(1);
  });

  it('one food line of two removed: the charge stays (the order is still a delivery with food)', async () => {
    const d = await placed(2);
    ok(await remove(d.order_id, [d.lines[0]!]));
    expect(live(d.charge)).toBe(1);
    expect(keyState(d.order_id)).toBe('waiting');
  });
});

describe('[12 v1.6 (QA) bug 13, D-5] the last food takes the charge line along', () => {
  it('RemoveItems of every food line → the charge line removed too, OrderCancelled, CANCELLED', async () => {
    const d = await placed();
    const r = ok(await remove(d.order_id, [d.lines[0]!]));
    const removed = r.events.filter((e) => e.event_type === 'ItemRemoved').map((e) => (e.payload as { order_item_id: string }).order_item_id);
    expect(removed.sort()).toEqual([d.lines[0]!, d.charge].sort());
    expect(r.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(live(d.charge)).toBe(0);
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  it('direct VoidItems of every cooked food line → the charge voided too, OrderCancelled, CANCELLED', async () => {
    const d = await placed();
    cook(d.order_id);
    const r = ok(await voidAs('S_Q_CASH', d.order_id, [{ order_item_id: d.lines[0]!, disposition: 'wastage' }]));
    const voided = r.events.filter((e) => e.event_type === 'ItemVoided').map((e) => (e.payload as { order_item_id: string }).order_item_id);
    expect(voided.sort()).toEqual([d.lines[0]!, d.charge].sort());
    expect(r.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  it('[F10] approved void of the last cooked food → the apply voids the charge `none` too, CANCELLED (not 0 items back in the kitchen)', async () => {
    const d = await placed();
    cook(d.order_id);
    const raised = ok(await voidAs('S_Q_ASK', d.order_id, [{ order_item_id: d.lines[0]!, disposition: 'wastage' }]));
    const alert_id = (raised.result as { pending: Array<{ alert_id: string }> }).pending[0]!.alert_id;
    expect(live(d.charge)).toBe(1);
    ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b }));
    expect(live(d.lines[0]!)).toBe(0);
    expect(live(d.charge)).toBe(0);
    expect(keyState(d.order_id)).toBe('cancelled');
  });

  it('D-5 cooked cancel as requests (food + charge, one tap): approving the charge request first is allowed (its food is leaving)', async () => {
    const d = await placed();
    cook(d.order_id);
    const raised = ok(await voidAs('S_Q_ASK', d.order_id, [{ order_item_id: d.lines[0]!, disposition: 'wastage' }, { order_item_id: d.charge, disposition: 'none' }]));
    const pending = (raised.result as { pending: Array<{ order_item_id: string; alert_id: string }> }).pending;
    const chargeReq = pending.find((p) => p.order_item_id === d.charge)!.alert_id;
    const foodReq = pending.find((p) => p.order_item_id === d.lines[0])!.alert_id;
    ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id: chargeReq, decision: 'approve', method: 'pin', pin: PIN.b }));
    expect(live(d.charge)).toBe(0);
    ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id: foodReq, decision: 'approve', method: 'pin', pin: PIN.b }));
    expect(keyState(d.order_id)).toBe('cancelled');
  });
});
