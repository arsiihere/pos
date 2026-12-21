// ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21 20:03, part A): a must-pay-first delivery is sent HELD — SubmitOrder
// `hold: true` on a NEW prepaid delivery root — so nothing reaches the kitchen (no engine plan, no KDS card, not on the
// Pass, Q1 `held`) until its bill is paid; the payment that leaves the balance at 0 releases it (HeldOrderSent, the
// engine plans it then). Closing the pay panel cancels it: RemoveItems of every line (nothing cooked), no money.
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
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
let deskWho: Who | null = null;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [...base.roles, { role_id: 'R_D_DESK', name: 'R_D_DESK', session_idle_ttl_ms: 3_600_000, permissions: [grant('take-order'), grant('take-payment'), grant('manage-own-shift'), grant('dispatch-delivery')] }],
    staff: [...base.staff, { staff_id: 'S_D_DESK', display_name: 'S_D_DESK', pin_hash: pin, role_ids: ['R_D_DESK'], denied_permissions: [], lead_staff_id: null, floor_ids: [] }],
  };
}

beforeEach(async () => {
  deskWho = null;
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
const desk = (): Who =>
  (deskWho ??= signInOn(h.hub, 'S_D_DESK', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } })) as unknown as Who);

const submit = (o: { order_id: string; pay_plan?: 'cod' | 'prepaid'; hold?: boolean; adds_to?: string; line?: string }) =>
  h.call(
    desk(),
    'SubmitOrder',
    o.adds_to === undefined
      ? {
          order_id: o.order_id,
          order_type: 'delivery',
          delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: o.pay_plan ?? 'prepaid', area_id: 'A1', address_text: 'House 5' },
          ...(o.hold === false ? {} : { hold: true }),
          lines: [{ order_item_id: o.line ?? `L${o.order_id}`, item_id: FX.naan, quantity: 1 }],
        }
      : { order_id: o.order_id, order_type: 'delivery', adds_to_order_id: o.adds_to, hold: true, lines: [{ order_item_id: o.line ?? `L${o.order_id}`, item_id: FX.naan, quantity: 1 }] },
  );
const heldCol = (order_id: string) => db().prepare('SELECT held FROM orders WHERE order_id = ?').pluck().get(order_id) as number;
const events = (order_id: string) => db().prepare("SELECT event_type FROM events WHERE stream_type = 'order' AND stream_id = ? ORDER BY seq").pluck().all(order_id) as string[];
const engineLines = (order_id: string) => Object.values(h.hub.deps.state.get().lines).filter((l) => l.order_id === order_id);
const boardRow = async (order_id: string) => {
  const r = await h.query(desk(), 'delivery-board', {});
  expect(r.status).toBe(200);
  return (r.body.data as { deliveries: Array<{ order_id: string; held?: true }> }).deliveries.find((d) => d.order_id === order_id);
};
const payAll = async (order_id: string) => {
  ok(await h.call(desk(), 'OpenShift', { float_minor: 0, as_drawer: true }));
  const due = keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)?.cash_due_minor ?? 0;
  expect(due).toBeGreaterThan(0);
  return h.call(desk(), 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due });
};

describe('[12 v1.6 R3-07, owner D-23 (A)] a pay-first delivery sent held: the kitchen only after payment', () => {
  it('SubmitOrder hold on a NEW prepaid delivery root: placed with its D-number, held, never planned (no fire), Q1 held', async () => {
    const order_id = ulid();
    const r = ok(await submit({ order_id }));
    expect((r.result as { delivery?: { token_label: string } }).delivery?.token_label).toMatch(/^D\d+$/);
    expect(heldCol(order_id)).toBe(1);
    expect(events(order_id).indexOf('OrderHeld')).toBeLessThan(events(order_id).indexOf('ItemAdded'));
    expect(h.hub.deps.state.get().orders[order_id]?.held).toBe(true);
    const lines = engineLines(order_id);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l.fired_at, 'not sent to a station').toBeNull();
      expect(l.stage).toBe('added');
      expect(l.fire_ms, 'not planned').toBeNull();
    }
    expect((await boardRow(order_id))?.held).toBe(true);
  });

  it('hold is refused on a COD delivery root and on a delivery addition (400 path hold)', async () => {
    const cod = await submit({ order_id: ulid(), pay_plan: 'cod' });
    expect(cod.status).toBe(400);
    expect(cod.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'hold' }] } });
    const root = ulid();
    ok(await submit({ order_id: root, hold: false }));
    const add = await submit({ order_id: ulid(), adds_to: root });
    expect(add.status).toBe(400);
    expect(add.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'hold' }] } });
  });

  it('the payment that leaves the balance at 0 releases it: HeldOrderSent, held cleared, the engine plans it; Q1 no longer held', async () => {
    const order_id = ulid();
    ok(await submit({ order_id }));
    ok(await payAll(order_id));
    expect(events(order_id)).toContain('HeldOrderSent');
    expect(heldCol(order_id)).toBe(0);
    expect(h.hub.deps.state.get().orders[order_id]?.held ?? false).toBe(false);
    expect(engineLines(order_id).some((l) => l.fire_ms !== null || l.fired_at !== null), 'planned once paid').toBe(true);
    expect((await boardRow(order_id))?.held).toBeUndefined();
  });

  it('a not-paid prepaid delivery sent without hold is unchanged (planned at submit, no HeldOrderSent)', async () => {
    const order_id = ulid();
    ok(await submit({ order_id, hold: false }));
    expect(heldCol(order_id)).toBe(0);
    expect(events(order_id)).not.toContain('OrderHeld');
    expect(engineLines(order_id).some((l) => l.fire_ms !== null || l.fired_at !== null), 'planned at submit').toBe(true);
    expect((await boardRow(order_id))?.held).toBeUndefined();
  });

  it('closing the pay panel: RemoveItems of every line cancels the held order (nothing cooked), no money; the key is CANCELLED', async () => {
    const order_id = ulid();
    const line = `LX${order_id}`;
    ok(await submit({ order_id, line }));
    ok(await h.call(desk(), 'RemoveItems', { order_id, lines: [{ order_item_id: line }], reason: { reason_code: 'other', note: 'Not paid (pay first)' } }));
    expect(events(order_id)).toContain('OrderCancelled');
    expect(db().prepare("SELECT state FROM delivery_keys WHERE bill_key = ?").pluck().get(`delivery:${order_id}`)).toBe('cancelled');
    expect(db().prepare("SELECT COUNT(*) FROM bill_payments p JOIN bills b ON b.bill_id = p.bill_id WHERE b.table_key = ?").pluck().get(`delivery:${order_id}`)).toBe(0);
    expect(await boardRow(order_id)).toBeUndefined();
  });
});
