// ⚠️ 12 v1.4 §3.4 CH-3, CH-5 (05 v1.0.99 rows BL-1 (a), (b), BL-6; 02b v1.0.69 Q-1 (n)); §10 tests 21 (discount part),
// 43 (discount, comp, payment removal, desk payment, SetSplits; WaiveBuyerId never frozen; after CAME_BACK allowed),
// 53 (a COD key is one split), 58 (CompLine on an OUT key); §11 task 9. The CloseSplit / ReopenBill / return freezes
// wait for the lane-10 merge (05 v1.0.99 "Not yet built").
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { riderOn } from '../helpers/rider-device';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { PIN } from '../helpers/fixtures';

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
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('deliver-orders'), grant('void-item'), grant('apply-discount'), grant('apply-comp'), grant('remove-comp'), grant('remove-service-charge'), grant('close-without-buyer-id')]),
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



const out = async (o: { pay_plan?: 'cod' | 'prepaid' } = {}) => {
  const d = await placed(o);
  ready(d.order_id);
  const trip_id = ulid();
  ok(await dispatch([d.order_id], { trip_id }));
  return { ...d, trip_id };
};
const frozen = (order_id: string, state: string) => ({ code: 'DELIVERY_BILL_FROZEN', details: { order_id, state } });
const discount = (order_id: string) => h.call(dispatcher(), 'ApplyDiscount', { bill_ref: { order_id }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' });
const pay = (order_id: string, amount_minor: number) =>
  h.call(dispatcher(), 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor, expected_due_minor: keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)?.cash_due_minor ?? 0 });
const splits = (order_id: string) => h.call(dispatcher(), 'SetSplits', { bill_ref: { order_id }, mode: 'equal', n: 2 });
const comp = (order_item_id: string) => h.call(dispatcher(), 'CompLine', { order_item_id, units: 1, reason_code: 'quality' });
const shift = async () => ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
const lineTotal = (id: string) => db().prepare('SELECT line_total_minor FROM order_lines WHERE order_item_id = ?').pluck().get(id) as number;

describe('[12 v1.6 (QA, owner D-9 2026-12-21; ruling R-4) R3-12] open-bills says where a delivery\'s money is taken now', () => {
  const rowOf = async (order_id: string) => {
    const w = dispatcher();
    const res = await h.hub.app.inject({ method: 'GET', url: '/queries/open-bills', headers: { authorization: `Bearer ${w.token}`, 'x-session-token': w.sessionToken } });
    return ((res.json() as { data: { bills: Array<{ order_id: string | null; delivery_pay?: string }> } }).data.bills).find((b) => b.order_id === order_id);
  };
  it('cash at the door: "door" with the kitchen and the rider, "desk" once delivered; pay first: "desk"', async () => {
    const cod = await placed();
    expect((await rowOf(cod.order_id))?.delivery_pay).toBe('door');
    ready(cod.order_id);
    const trip_id = ulid();
    ok(await dispatch([cod.order_id], { trip_id }));
    expect((await rowOf(cod.order_id))?.delivery_pay).toBe('door');
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: cod.order_id, trip_id }));
    expect((await rowOf(cod.order_id))?.delivery_pay).toBe('desk');
    const first = await placed({ pay_plan: 'prepaid' });
    expect((await rowOf(first.order_id))?.delivery_pay).toBe('desk');
  });
});

describe('[12 test 21] [05 v1.0.99 BL-1 (a)] a discount leaves the delivery charge undiscounted', () => {
  it('10 % on a WAITING delivery: the request asks 10 % of the food only; the card names DELIVERY D<n> (BL-6)', async () => {
    const d = await placed();
    const r = ok(await discount(d.order_id));
    const details = r.events.find((e) => e.event_type === 'AlertRaised')!.payload['details'] as { amount: number; total: number; identifier: string };
    expect(lineTotal(d.line)).toBeGreaterThan(0);
    expect(details.amount).toBe(Math.floor(lineTotal(d.line) / 10)); // the charge line (10 000) takes no share
    expect(details.total).toBe(lineTotal(d.line) + 10_000);
    expect(details.identifier).toMatch(/^DELIVERY D[0-9]+$/);
  });

  it('[43] a discount approved while the key went OUT is refused at apply; the request stays open', async () => {
    const d = await placed();
    const r = ok(await discount(d.order_id));
    const alert_id = r.events.find((e) => e.event_type === 'AlertRaised')!.payload['alert_id'] as string;
    // R-2 refuses a dispatch with the request open (cancel_pending), so the key is put OUT in its projection row here:
    // the apply-time refusal is the subject
    expect((await dispatch([d.order_id])).error).toMatchObject({ code: 'DELIVERY_NOT_DISPATCHABLE', details: { reason: 'cancel_pending' } });
    db().prepare("UPDATE delivery_keys SET state = 'out' WHERE root_order_id = ?").run(d.order_id);
    const answer = await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b });
    expect(answer.error).toMatchObject(frozen(d.order_id, 'out'));
    expect(db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(alert_id)).toBe('open');
  });
});

describe('[12 test 43] [05 v1.0.99 BL-1 (b)] the freeze on an OUT / DELIVERED key', () => {
  it('OUT: discount, comp, desk payment, SetSplits → DELIVERY_BILL_FROZEN; WaiveBuyerId is never frozen', async () => {
    await shift();
    const d = await out();
    expect((await discount(d.order_id)).error).toMatchObject(frozen(d.order_id, 'out'));
    expect((await comp(d.line)).error).toMatchObject(frozen(d.order_id, 'out')); // [12 test 58] OUT refusal
    expect((await pay(d.order_id, 1_000)).error).toMatchObject(frozen(d.order_id, 'out'));
    expect((await splits(d.order_id)).error).toMatchObject(frozen(d.order_id, 'out'));
    expect((await h.call(dispatcher(), 'WaiveBuyerId', { order_id: d.order_id })).error?.code).not.toBe('DELIVERY_BILL_FROZEN');
  });

  it('[⚠️ 12 v1.6 CH-5, BL-1] [05 BL-4] a desk CloseSplit on an OUT or DELIVERED key → DELIVERY_BILL_FROZEN, nothing written', async () => {
    await shift();
    const d = await out();
    const close = () => h.call(dispatcher(), 'CloseSplit', { bill_ref: { order_id: d.order_id }, split_no: 1, expected_total_minor: 0 });
    const invoices = () => db().prepare('SELECT COUNT(*) FROM invoices').pluck().get();
    expect((await close()).error).toMatchObject(frozen(d.order_id, 'out'));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: d.order_id, trip_id: d.trip_id }));
    expect((await close()).error).toMatchObject(frozen(d.order_id, 'delivered'));
    expect(invoices()).toBe(0);
  });

  it('a part payment taken before dispatch cannot be removed while OUT; after CAME_BACK the desk works again', async () => {
    await shift();
    const d = await placed();
    const paid = ok(await pay(d.order_id, 1_000));
    const payment_id = paid.events.find((e) => e.event_type === 'PaymentAdded')!.payload['payment_id'] as string;
    ready(d.order_id);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    expect((await h.call(dispatcher(), 'RemovePayment', { payment_id })).error).toMatchObject(frozen(d.order_id, 'out'));
    ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason: 'refused' }));
    ok(await h.call(dispatcher(), 'RemovePayment', { payment_id }));
    ok(await pay(d.order_id, 1_000));
  });

  it('DELIVERED: desk payment and discount frozen; the refused-item CompLine goes on (12-Q34)', async () => {
    await shift();
    const d = await out();
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: d.order_id, trip_id: d.trip_id }));
    expect((await pay(d.order_id, 1_000)).error).toMatchObject(frozen(d.order_id, 'delivered'));
    expect((await discount(d.order_id)).error).toMatchObject(frozen(d.order_id, 'delivered'));
    ok(await comp(d.line)); // [12 test 58] the grant decides as everywhere
  });
});

describe('[⚠️ 12 v1.5 step-8 review F-5] [12 V-1, CH-5, test 43] RemoveComp is frozen while OUT or DELIVERED', () => {
  const removeComp = (order_item_id: string) => h.call(dispatcher(), 'RemoveComp', { order_item_id, reason_code: 'comped_by_mistake' });
  // the comp asks a manager (05 limits); S_MGR approves it (as test 43's discount above)
  const compApproved = async (order_item_id: string) => {
    const r = ok(await comp(order_item_id));
    const alert_id = r.result!['alert_id'] as string | undefined;
    if (alert_id !== undefined) ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b }));
  };
  const compedOut = async () => {
    const d = await placed();
    await compApproved(d.line);
    ready(d.order_id);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    return { ...d, trip_id };
  };
  it('a comp approved while WAITING: RemoveComp OUT → frozen, DELIVERED → frozen; after CAME_BACK it goes', async () => {
    const d = await compedOut();
    expect((await removeComp(d.line)).error).toMatchObject(frozen(d.order_id, 'out'));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: d.order_id, trip_id: d.trip_id }));
    expect((await removeComp(d.line)).error).toMatchObject(frozen(d.order_id, 'delivered'));
    const d2 = await compedOut();
    ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: d2.order_id, trip_id: d2.trip_id, came_back_id: ulid(), reason: 'refused' }));
    expect((await removeComp(d2.line)).error?.code).not.toBe('DELIVERY_BILL_FROZEN');
  });
});

describe("[12 CH-5, 12r RC-8, QA R-55] a rider's Came back whose bag nobody answered: no way changes what the order costs", () => {
  const charge = (order_id: string, amount_minor: number) => h.call(dispatcher(), 'SetDeliveryCharge', { order_id, note_id: ulid(), amount_minor, reason: 'Late' });
  const address = (order_id: string, area_id: string) => h.call(dispatcher(), 'SetDeliveryAddress', { order_id, area_id, address_text: 'House 9' });
  const due = (order_id: string) => keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)!.cash_due_minor;
  const riderBack = async () => {
    const d = await out();
    ok(await h.call(riderOn(h.hub, 'S_D_RIDER'), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id: d.trip_id, came_back_id: ulid(), reason: 'refused' }));
    return d;
  };
  const here = async (d: { order_id: string; trip_id: string }) => ok(await h.call(dispatcher(), 'ConfirmBag', { order_id: d.order_id, trip_id: d.trip_id, here: true }));

  it('comp, delivery charge, an address with another charge → refused, the price stays; the same charge at another house goes; once answered all go', async () => {
    const d = await riderBack();
    const before = due(d.order_id);
    expect((await comp(d.line)).error).toMatchObject(frozen(d.order_id, 'came_back'));
    expect((await charge(d.order_id, 0)).error).toMatchObject(frozen(d.order_id, 'came_back'));
    expect((await address(d.order_id, 'A2')).error).toMatchObject(frozen(d.order_id, 'came_back'));
    expect(ok(await address(d.order_id, 'A1')).result).toMatchObject({ charge_minor: 10_000 });
    expect(due(d.order_id)).toBe(before);
    await here(d);
    expect(ok(await address(d.order_id, 'A2')).result).toMatchObject({ charge_minor: 25_000 });
    expect(ok(await charge(d.order_id, 0)).result).toEqual({ changed: true });
    ok(await comp(d.line));
  });

  it('a comp asked before he left: the approval while the bag waits is refused, the request stays; once answered it goes', async () => {
    const d = await placed();
    const alert_id = ok(await comp(d.line)).result!['alert_id'] as string;
    expect(alert_id).toEqual(expect.any(String));
    ready(d.order_id);
    const trip_id = ulid();
    db().prepare("UPDATE delivery_keys SET state = 'came_back', bag = 'waiting', trip_id = ? WHERE root_order_id = ?").run(trip_id, d.order_id); // a dispatch is refused while it waits (R-2)
    const answer = () => h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b });
    expect((await answer()).error).toMatchObject(frozen(d.order_id, 'came_back'));
    db().prepare("UPDATE delivery_keys SET bag = 'here' WHERE root_order_id = ?").run(d.order_id);
    ok(await answer());
  });
});

describe('[12 test 53] [05 v1.0.99 BL-1 (b)] a COD key is one split until SETTLED', () => {
  it('COD WAITING → DELIVERY_BILL_FROZEN; a prepaid key splits before dispatch', async () => {
    const cod = await placed();
    expect((await splits(cod.order_id)).error).toMatchObject(frozen(cod.order_id, 'waiting'));
    const pre = await placed({ pay_plan: 'prepaid' });
    ok(await splits(pre.order_id));
  });
});
