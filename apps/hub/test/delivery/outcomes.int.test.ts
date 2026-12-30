// ⚠️ 12 v1.4 §3.7 D-2 – D-4, §6.1 #3 MarkDeliveryDelivered, #4 MarkDeliveryCameBack, #5 SetDeliveryAddress; §10
// tests 14 (D-3), 16 (came-back blacklist), 17 (wrong address → change → re-send); 02b row Q-1 (f) LinePriceSet; §11 8b.
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import type { EngineState } from '@pos/engine';
import { billingDayCloseGuard } from '../../src/billing/lanes/day-close';
import { PIN } from '../helpers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { meterCommand } from '../inventory/fixtures/meters';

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
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('deliver-orders'), grant('void-item'), grant('blacklist-customer')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
      // ⚠️ 12 v1.5 DR-16 (test 80): a dispatcher without blacklist-customer
      role('R_D_DISP_NB', [grant('dispatch-delivery'), grant('take-order'), grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_RIDER', 'R_D_RIDER'), person('S_D_RIDER2', 'R_D_RIDER'), person('S_D_DISP_NB', 'R_D_DISP_NB')],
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


const keyOf = (root: string) => db().prepare('SELECT state, trip_id, came_back_reason, area_id, area_name, promised_at FROM delivery_keys WHERE root_order_id = ?').get(root) as Record<string, unknown>;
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

describe('[12 test 14, D-3] Delivered / Came back outcomes', () => {
  it('Delivered: OUT → DELIVERED (COD unpaid); again → changed false; came back after → STATE_CHANGED; an old trip → STATE_CHANGED', async () => {
    const d = await out();
    const r = ok(await delivered(dispatcher(), d.order_id, d.trip_id));
    expect(r.result).toEqual({ changed: true, state: 'delivered' });
    expect(keyOf(d.order_id)['state']).toBe('delivered');
    expect(ok(await delivered(dispatcher(), d.order_id, d.trip_id)).result).toEqual({ changed: false, state: 'delivered' });
    expect((await cameBack(dispatcher(), d.order_id, d.trip_id)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', details: { state: 'delivered' } });
    expect((await delivered(dispatcher(), d.order_id, ulid())).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED' });
  });

  it('Came back: OUT → CAME_BACK; the same came_back_id again → changed false; Delivered after → STATE_CHANGED; not OUT → NOT_OUT; unknown → ORDER_NOT_DELIVERY', async () => {
    const d = await out();
    const came_back_id = ulid();
    const r = ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id: d.trip_id, came_back_id, reason: 'refused' }));
    expect(r.result).toEqual({ changed: true, state: 'came_back' });
    expect(keyOf(d.order_id)).toMatchObject({ state: 'came_back', came_back_reason: 'refused' });
    expect(ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id: d.trip_id, came_back_id, reason: 'refused' })).result).toMatchObject({ changed: false });
    expect((await delivered(dispatcher(), d.order_id, d.trip_id)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', details: { state: 'came_back' } });
    const w = await placed();
    const trip = (db().prepare('SELECT trip_id FROM delivery_keys WHERE root_order_id = ?').pluck().get(w.order_id) as string | null) ?? 'NONE';
    expect((await delivered(dispatcher(), w.order_id, trip)).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED' });
    expect((await delivered(dispatcher(), 'NOPE', 'T')).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
  });

  it('[37, review F-2] came_back_id reuse: a new id on a key already CAME_BACK on the trip → changed false (D-3); the id of another order → DELIVERY_ID_ALREADY_EXISTS; an id used on an earlier trip of the same order → DELIVERY_ID_ALREADY_EXISTS; no 500, nothing written', async () => {
    const a = await out();
    const id = ulid();
    ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: a.order_id, trip_id: a.trip_id, came_back_id: id, reason: 'other', note: 'Gate locked' }));
    expect(ok(await cameBack(dispatcher(), a.order_id, a.trip_id)).result).toEqual({ changed: false, state: 'came_back' });
    const b = await out();
    const r = await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: b.order_id, trip_id: b.trip_id, came_back_id: id, reason: 'other', note: 'Gate locked' });
    expect(r.error).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', details: { field: 'came_back_id', id } });
    expect(keyOf(b.order_id)['state']).toBe('out');
    // a's id again on its next trip
    const trip2 = ulid();
    ok(await dispatch([a.order_id], { trip_id: trip2 }));
    const again = await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: a.order_id, trip_id: trip2, came_back_id: id, reason: 'other', note: 'Gate locked' });
    expect(again.error).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', details: { field: 'came_back_id', id } });
    expect(keyOf(a.order_id)['state']).toBe('out');
  });

  it('a prepaid paid delivery → SETTLED at Delivered; then Delivered again → changed false', async () => {
    const d = await placed({ pay_plan: 'prepaid' });
    ready(d.order_id);
    db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${d.order_id}`);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    expect(ok(await delivered(dispatcher(), d.order_id, trip_id)).result).toEqual({ changed: true, state: 'settled' });
    expect(keyOf(d.order_id)['state']).toBe('settled');
    expect(ok(await delivered(dispatcher(), d.order_id, trip_id)).result).toMatchObject({ changed: false });
  });

  it('a caller without dispatch-delivery → 403; reason other needs a note → 400', async () => {
    const d = await out();
    expect((await delivered(h.who('S_C_WAIT'), d.order_id, d.trip_id)).status).toBe(403);
    expect((await cameBack(dispatcher(), d.order_id, d.trip_id, { reason: 'other' })).status).toBe(400);
  });
});

describe('[12 test 16, D-4] came-back blacklist', () => {
  it('on an everyone device → 403 (listed-only); on the caller’s listed device → 13 entry, hub-minted entry_id, mapped reason, the note in both text stores', async () => {
    const d = await out();
    expect((await cameBack(dispatcher(), d.order_id, d.trip_id, { blacklist: true })).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'blacklist-customer' } });
    const listed = h.listed('S_D_DISP');
    const came_back_id = ulid();
    const r = ok(await h.call(listed, 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id: d.trip_id, came_back_id, reason: 'customer_cancelled', note: 'Said wrong number', blacklist: true }));
    expect(r.result).toEqual({ changed: true, state: 'came_back', blacklisted: true });
    const entry = r.events.find((e) => e.event_type === 'CustomerBlacklisted')!.payload as { entry_id: string; reason: string; order_id: string; has_note: boolean };
    expect(entry).toMatchObject({ reason: 'refused', order_id: d.order_id, has_note: true });
    expect(entry.entry_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'came_back_note'").pluck().get(came_back_id)).toBe('Said wrong number');
    expect(db().prepare("SELECT text FROM customer_texts WHERE subject_id = ? AND field = 'entry_note'").pluck().get(entry.entry_id)).toBe('Said wrong number');
    // the event and the audit carry no note text
    expect(JSON.stringify(r.events.map((e) => e.payload))).not.toContain('wrong number');
  });
});

describe('[12 v1.5 DR-16, test 80] ask a manager to blacklist from the came-back sheet', () => {
  const asker = (): Who => signInOn(h.hub, 'S_D_DISP_NB', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 2', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'delivery'] } })) as unknown as Who;
  const answer = (alert_id: string, decision: 'approve' | 'reject') => h.call(h.listed('S_C_MGR'), 'AnswerRequest', { alert_id, decision, method: 'pin', pin: PIN.a });
  const cameBackAsk = (who: Who, d: { order_id: string; trip_id: string }, came_back_id = ulid()) =>
    h.call(who, 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id: d.trip_id, came_back_id, reason: 'refused', note: 'Shouted at the rider', ask_blacklist: true });

  it('raises blacklist_request to blacklist-customer holders (mapped reason, masked name, D-label; no note, no phone); approve → CustomerBlacklisted by the approver; never blocks the day close', async () => {
    const who = asker();
    const d = await out();
    const r = ok(await cameBackAsk(who, d));
    const raised = r.events.find((e) => e.event_type === 'AlertRaised')!.payload as { alert_id: string; kind: string; family: string; values: Record<string, unknown>; details: Record<string, unknown>; display: Record<string, unknown> };
    expect(raised).toMatchObject({ kind: 'blacklist_request', family: 'action', values: { order_id: d.order_id, requester_id: 'S_D_DISP_NB', reason: 'refused' }, details: { identifier: 'A•••', reason: 'refused', entries: [] } });
    expect(raised.details.quantity).toBeUndefined(); // none open yet
    expect(raised.display.table_code).toMatch(/^D\d+$/);
    expect(r.result).toMatchObject({ changed: true, state: 'came_back', blacklist_request: { alert_id: raised.alert_id, changed: true } });
    expect(JSON.stringify(r.events.map((e) => e.payload))).not.toMatch(/Shouted|03001234567|Ahmed Raza/);
    expect(r.events.find((e) => e.event_type === 'CustomerBlacklisted')).toBeUndefined();
    // a request kind outside MANAGER_REQUEST_KINDS: the day close is not blocked by it
    const g = billingDayCloseGuard(db(), h.hub.deps.state.get() as EngineState);
    expect(g === null || (g.details as { reason?: string }).reason !== 'requests_open').toBe(true);
    const a = ok(await answer(raised.alert_id, 'approve'));
    const entry = a.events.find((e) => e.event_type === 'CustomerBlacklisted')!;
    expect(entry.payload).toMatchObject({ reason: 'refused', order_id: d.order_id, alert_id: raised.alert_id });
    expect(db().prepare("SELECT by_staff_id FROM customer_blacklist WHERE entry_id = ?").pluck().get((entry.payload as { entry_id: string }).entry_id)).toBe('S_C_MGR');
    // ⚠️ 01d §3.5 read-only apply (12-Q48): the note is not copied to the entry; it stays on the delivery
    expect((entry.payload as { has_note: boolean }).has_note).toBe(false);
    expect(db().prepare("SELECT text FROM delivery_texts WHERE field = 'came_back_note'").pluck().get()).toBe('Shouted at the rider');
  });

  it('[⚠️ 12 v1.5 step-8 review F-1; 13 v1.2 B-1] came-back reason `other` (note on the delivery) → approve applies an `other` entry with has_note false', async () => {
    const who = asker();
    const d = await out();
    const r = ok(await h.call(who, 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id: d.trip_id, came_back_id: ulid(), reason: 'other', note: 'Gate locked, no answer', ask_blacklist: true }));
    const alert_id = (r.result!['blacklist_request'] as { alert_id: string }).alert_id;
    const a = ok(await answer(alert_id, 'approve'));
    expect(a.events.find((e) => e.event_type === 'CustomerBlacklisted')!.payload).toMatchObject({ reason: 'other', has_note: false, order_id: d.order_id, alert_id });
    expect(db().prepare("SELECT text FROM delivery_texts WHERE field = 'came_back_note'").pluck().get()).toBe('Gate locked, no answer');
  });

  it('[⚠️ 12 v1.5 step-8 review F-m5; DR-16] a caller who may blacklist here is told to blacklist, not to ask (400 ask_blacklist)', async () => {
    const holder = h.listed('S_D_DISP'); // dispatch-delivery + blacklist-customer on a listed device
    const d = await out();
    const r = await h.call(holder, 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id: d.trip_id, came_back_id: ulid(), reason: 'refused', ask_blacklist: true });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.error)).toContain('ask_blacklist');
  });

  it('reject → no entry; a second ask on the same order → the open alert, changed false; the requester may withdraw; the ask with blacklist: true → 400', async () => {
    const who = asker();
    const d = await out();
    const first = ok(await cameBackAsk(who, d));
    const alert_id = (first.result!['blacklist_request'] as { alert_id: string }).alert_id;
    // re-dispatch, came back again on a new trip: the open request is found, not a second one
    const trip2 = ulid();
    ok(await dispatch([d.order_id], { trip_id: trip2 }));
    const again = ok(await cameBackAsk(who, { order_id: d.order_id, trip_id: trip2 }));
    expect(again.result!['blacklist_request']).toEqual({ alert_id, changed: false });
    ok(await answer(alert_id, 'reject'));
    expect(db().prepare('SELECT COUNT(*) FROM customer_blacklist').pluck().get()).toBe(0);
    const d2 = await out();
    const second = ok(await cameBackAsk(who, d2));
    const id2 = (second.result!['blacklist_request'] as { alert_id: string }).alert_id;
    ok(await h.call(who, 'WithdrawRequest', { alert_id: id2 }));
    const d3 = await out();
    expect((await h.call(who, 'MarkDeliveryCameBack', { order_id: d3.order_id, trip_id: d3.trip_id, came_back_id: ulid(), reason: 'refused', ask_blacklist: true, blacklist: true })).status).toBe(400);
  });
});

describe('[12 test 17, #5] wrong address → change → re-send', () => {
  it('came back wrong_address → SetDeliveryAddress (new area, typed text, landmark cleared) → texts replaced, promise from now + travel, the charge re-run; re-dispatch OUT again', async () => {
    const d = await out();
    // first stored landmark
    db().prepare("INSERT INTO delivery_texts (subject_id, field, text) VALUES (?, 'landmark', 'Old mosque')").run(d.order_id);
    ok(await cameBack(dispatcher(), d.order_id, d.trip_id, { reason: 'wrong_address' }));
    const before = h.hub.clock.branchNow();
    const r = ok(await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: d.order_id, area_id: 'A2', address_text: 'Flat 9, Tower B', landmark: null }));
    // A2 has its own rule: 250 (A1 used the default 100)
    expect(r.result).toEqual({ changed: true, charge_minor: 25_000 });
    expect(r.events.map((e) => e.event_type)).toEqual(['DeliveryAddressSet', 'LinePriceSet']);
    expect(db().prepare("SELECT field, text FROM delivery_texts WHERE subject_id = ? AND field IN ('address_text','landmark')").all(d.order_id)).toEqual([{ field: 'address_text', text: 'Flat 9, Tower B' }]);
    expect(keyOf(d.order_id)).toMatchObject({ area_id: 'A2', area_name: 'DHA', promised_at: before + 1_800_000 });
    const charge = db().prepare("SELECT line_total_minor, unit_price_minor FROM order_lines WHERE order_id = ? AND item_id = 'IT_DELIVERY'").get(d.order_id);
    expect(charge).toEqual({ line_total_minor: 25_000, unit_price_minor: 25_000 });
    expect(db().prepare("SELECT action FROM audit_entries WHERE action = 'delivery_address_changed'").pluck().all()).toEqual(['delivery_address_changed']);
    ok(await dispatch([d.order_id]));
    expect(keyOf(d.order_id)['state']).toBe('out');
  });

  it('OUT or SETTLED → NOT_EDITABLE; an inactive area → AREA_INVALID; a paid key keeps its charge (no LinePriceSet)', async () => {
    const d = await out();
    expect((await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: d.order_id, area_id: 'A2', address_text: 'x' })).error).toMatchObject({ code: 'DELIVERY_NOT_EDITABLE' });
    const w = await placed();
    expect((await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: w.order_id, area_id: 'A9', address_text: 'x' })).error).toMatchObject({ code: 'DELIVERY_AREA_INVALID' });
    db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${w.order_id}`);
    db().prepare('UPDATE orders SET billed_at = 1 WHERE order_id = ?').run(w.order_id);
    const r = ok(await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: w.order_id, area_id: 'A2', address_text: 'Flat 2' }));
    expect(r.result).toEqual({ changed: true, charge_minor: 10_000 });
    expect(r.events.map((e) => e.event_type)).toEqual(['DeliveryAddressSet']);
  });
});

describe('[⚠️ 12 v1.5 step-8 review F-4; R-8] DispatchTrip reads the blacklist once for every came-back COD key', () => {
  it('re-sending 1 and then 3 came-back COD keys costs the same handler statements (no printer: no slip jobs)', async () => {
    const meter = meterCommand(h.hub, 'dispatch-trip');
    const backAll = async (n: number) => {
      const ds = [];
      for (let i = 0; i < n; i += 1) ds.push(await out());
      for (const d of ds) ok(await cameBack(dispatcher(), d.order_id, d.trip_id));
      return ds.map((d) => d.order_id);
    };
    const one = await backAll(1);
    ok(await dispatch(one));
    const h1 = meter.handler!;
    const three = await backAll(3);
    ok(await dispatch(three));
    expect(meter.handler).toBe(h1);
  });

  it('[12 test 10, R-2 cod_blacklisted] the batch read still refuses a came-back COD key whose customer was blacklisted since', async () => {
    const a = await out();
    ok(await cameBack(dispatcher(), a.order_id, a.trip_id));
    const cust = db().prepare('SELECT customer_id FROM delivery_keys WHERE root_order_id = ?').pluck().get(a.order_id) as string;
    db().prepare("INSERT INTO customer_blacklist (entry_id, customer_id, reason, order_id, at) VALUES (?, ?, 'refused', ?, 1)").run(ulid(), cust, a.order_id);
    expect((await dispatch([a.order_id])).error).toMatchObject({ code: 'DELIVERY_NOT_DISPATCHABLE', details: { order_id: a.order_id, reason: 'cod_blacklisted' } });
  });
});

describe('[⚠️ 12 v1.5 step-8 review F-m15; #5] SetDeliveryAddress writes its texts in ≤ 2 statements', () => {
  it('a came-back delivery, new area, typed address and landmark: texts = 1 delete + 1 insert', async () => {
    const meter = meterCommand(h.hub, 'set-delivery-address');
    const d = await out();
    ok(await cameBack(dispatcher(), d.order_id, d.trip_id, { reason: 'wrong_address' }));
    ok(await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: d.order_id, area_id: 'A2', address_text: 'Flat 9', landmark: 'Blue gate' }));
    const withLandmark = meter.handler!;
    ok(await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: d.order_id, area_id: 'A1', address_text: 'Flat 10', landmark: null })); // another area again: the same one no longer reads the charge (12 v1.11 CH-5, second round)
    expect(meter.handler).toBe(withLandmark); // the landmark adds no statement: one INSERT writes both rows
  });
});
