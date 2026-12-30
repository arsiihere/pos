// ⚠️ 12 v1.4 §3.6 R-1 – R-5, §6.1 #2 DispatchTrip; §10 tests 8 (single point), 9, 10 (already_out, partly_cancelled,
// cancel_pending), 11, 12 (picker rule), 13 (served at dispatch); §11 task 8a. Real SubmitOrder / DispatchTrip calls;
// a point's Ready is appended as 03b's ReadyToServe (the Pass is not the subject here).
import { rateBpRates, type BranchConfig, type DirectoryInput, type SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { setRiderApp } from '../helpers/rider-device';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { raiseVoid, toStage } from '../voids/fixtures';
import { fireLines } from '../kds/fixtures';
import { renderJob } from '../../src/print/render/jobs';
import type { EngineState } from '@pos/engine';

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
const keyState = (root: string) => db().prepare('SELECT state, trip_id, rider_staff_id FROM delivery_keys WHERE root_order_id = ?').get(root);

describe('[12 #2] DispatchTrip', () => {
  it('[13] a ready COD delivery goes OUT; every live line incl. the charge line is served (tap) at dispatch; the trip folds', async () => {
    const d = await placed();
    ready(d.order_id);
    const trip_id = ulid();
    const r = ok(await dispatch([d.order_id], { trip_id }));
    expect(r.result).toEqual({ trip_id, printed: false }); // no bill printer for the device: no job, never a refusal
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

  it('[12 v1.10 R-2, 12r QA R-52] an addition that was removed before cooking, or voided after it, does not stop the send; the live orders must all be ready; only live dishes are served', async () => {
    setRiderApp(true); // 12r v0.12 SW-5: a changed rule
    const removed = await placed();
    ready(removed.order_id);
    const a1 = await placed({ adds_to: removed.order_id });
    expect((await dispatch([removed.order_id])).error).toMatchObject({ details: { reason: 'not_ready' } });
    ok(await h.call(dispatcher(), 'RemoveItems', { order_id: a1.order_id, lines: [{ order_item_id: a1.line }] }));
    const voided = await placed();
    ready(voided.order_id);
    const a2 = await placed({ adds_to: voided.order_id });
    toStage(h.hub, a2.order_id, [a2.line], 'cooking');
    ok(await h.call(h.who('S_MGR'), 'VoidItems', { order_id: a2.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: a2.line, disposition: 'wastage' }] }));
    expect(db().prepare('SELECT order_id FROM delivery_orders WHERE cancelled = 1 ORDER BY order_id').pluck().all()).toEqual([a1.order_id, a2.order_id].sort());
    const r = ok(await dispatch([removed.order_id, voided.order_id]));
    const served = r.events.filter((e) => e.event_type === 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids);
    expect(served).toEqual(expect.arrayContaining([removed.line, voided.line]));
    expect(served).not.toContain(a1.line);
    expect(served).not.toContain(a2.line);
    // one addition cancelled, another still cooking: not ready
    const c = await placed();
    ready(c.order_id);
    const [gone, live] = [await placed({ adds_to: c.order_id }), await placed({ adds_to: c.order_id })];
    ok(await h.call(dispatcher(), 'RemoveItems', { order_id: gone.order_id, lines: [{ order_item_id: gone.line }] }));
    expect((await dispatch([c.order_id])).error).toMatchObject({ details: { reason: 'not_ready' } });
    ready(live.order_id);
    ok(await dispatch([c.order_id]));
  });

  it('[12 v1.6 D-24; QA R3-26] a delivery the kitchen dropped (03a §3.3 abandon: fired, no tap for order_abandon_ms) is not `not_ready`: it can be dispatched', async () => {
    const d = await placed();
    const state = h.hub.deps.state.get();
    const ids = state.orders[d.order_id]!.line_ids;
    const station = state.lines[ids[0]!]!.station_id;
    h.hub.deps.writer.run((tx) =>
      tx.append([
        {
          stream_type: 'station',
          stream_id: station,
          event_type: 'FireDispatched',
          schema_version: 1,
          payload: { station_id: station, order_item_ids: ids, load_id: null, due_at: h.hub.clock.branchNow(), reason: 'pulled' },
          occurred_at: h.hub.clock.branchNow(),
          actor_id: 'S_D_DISP',
          device_id: 'D_FIXTURE',
        },
      ]),
    );
    await markIn('S_D_RIDER'); // before the clock passes the abandon time (no listed fold after it)
    h.hub.clock.advance(h.hub.deps.state.get().config!.settings.order_abandon_ms + 3_600_000);
    expect(h.hub.deps.state.get().orders[d.order_id]).toBeDefined(); // still in the state: the predicate decides, not the row
    dispatcherWho = null; // the session idled out over the jump: sign in again
    ok(await h.call(dispatcher(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids: [d.order_id] }));
    expect(keyState(d.order_id)).toMatchObject({ state: 'out' });
  });

  it('[10, review F-7] came back, blacklisted since, COD unpaid → cod_blacklisted; an open remove_payment / reopen_bill request on the key’s bill → cancel_pending; an open close_without_buyer_id does not block', async () => {
    // the key's bill and an open request on it, seeded in their projection rows (the subject is R-2's read; the
    // requests' own raise paths are 05's)
    const openOn = (bill_id: string, kind: string) =>
      db()
        .prepare(
          `INSERT INTO alerts (alert_id, kind, family, subject_stream_type, subject_stream_id, dedupe_key, raised_device_id, raised_seq, target_json, values_json, display_json, state, raised_at)
           VALUES (?, ?, 'action', 'bill', ?, ?, 'D_FIXTURE', 0, '{}', '{}', '{}', 'open', 0)`,
        )
        .run(ulid(), kind, bill_id, `${kind}:${bill_id}`);
    for (const kind of ['remove_payment', 'reopen_bill', 'close_without_buyer_id'] as const) {
      const k = await placed();
      ready(k.order_id);
      const bill_key = db().prepare('SELECT bill_key FROM delivery_keys WHERE root_order_id = ?').pluck().get(k.order_id) as string;
      const bill_id = ulid();
      db().prepare('INSERT INTO delivery_bills (bill_id, bill_key) VALUES (?, ?)').run(bill_id, bill_key);
      openOn(bill_id, kind);
      const r = await dispatch([k.order_id]);
      if (kind === 'close_without_buyer_id') expect(r.status).toBe(200);
      else expect(r.error).toMatchObject({ details: { order_id: k.order_id, reason: 'cancel_pending' } });
    }
    // last: the blacklist below makes every later order of this phone prepaid only
    const d = await placed();
    ready(d.order_id);
    const trip_id = ulid();
    ok(await dispatch([d.order_id], { trip_id }));
    ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason: 'refused' }));
    const customer_id = db().prepare('SELECT customer_id FROM delivery_keys WHERE root_order_id = ?').pluck().get(d.order_id) as string;
    ok(await h.call(h.listed('S_C_MGR'), 'BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'refused' }));
    expect((await dispatch([d.order_id])).error).toMatchObject({ code: 'DELIVERY_NOT_DISPATCHABLE', details: { order_id: d.order_id, reason: 'cod_blacklisted' } });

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

describe('[12 R-6, 03c P-1] the rider slip', () => {
  const printer = (scope: 'device' | 'default', ref: string, width: 58 | 80 = 80) => {
    db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', ?, NULL, 0)").run(width);
    db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES (?, ?, 'PR1')").run(scope, ref);
  };
  const slips = () =>
    (db().prepare("SELECT order_id, payload FROM print_jobs WHERE kind = 'document' AND json_extract(payload, '$.kind_label') = 'Rider slip'").all() as Array<{ order_id: string; payload: string }>).map((j) => ({
      order_id: j.order_id,
      text: (JSON.parse(j.payload) as { doc: { blocks: Array<{ text?: string }> } }).doc.blocks.map((b) => b.text ?? '').join('\n'),
    }));

  // ⚠️ Changed by 12 v1.5 DR-9 (owner 12-Q40 (18)): the charge line, the customer's name, by-time and the rider's bag line print now
  it('one slip per key on the device bill printer: D-token, area, name, by-time, address, phone, rider and bag, items with the charge line, COLLECT cash; a paid key PAID', async () => {
    printer('device', dispatcher().deviceId);
    const a = await placed();
    const b = await placed();
    ready(a.order_id);
    ready(b.order_id);
    // b paid at the desk before dispatch (its orders billed): the slip says PAID
    db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${b.order_id}`);
    const r = ok(await dispatch([a.order_id, b.order_id]));
    expect(r.result!['printed']).toBe(true);
    const [sa, sb] = [slips().find((x) => x.order_id === a.order_id)!, slips().find((x) => x.order_id === b.order_id)!];
    expect(sa.text).toMatch(/DELIVERY D\d+/);
    expect(sa.text).toContain('LAKE CITY');
    expect(sa.text).toContain('House 5');
    expect(sa.text).toContain('Phone: 03001234567');
    expect(sa.text).toContain('1 x NAAN');
    expect(sa.text).toContain('1 x DELIVERY CHARGE');
    expect(sa.text).toContain('Ahmed Raza');
    expect(sa.text).toMatch(/by \d{1,2}:\d{2} [AP]M/);
    expect(sa.text).toContain('Rider S_D_RIDER - bag 1 of 2');
    expect(sb.text).toContain('Rider S_D_RIDER - bag 2 of 2');
    expect(sa.text).toContain('COLLECT');
    // naan Rs 30 + the Rs 100 default charge = Rs 130, one price (cash only accepted)
    expect(sa.text).toContain('Rs 130');
    expect(sb.text).toContain('PAID');
    expect(sb.text).not.toContain('COLLECT');
  });

  // ⚠️ 12 v1.7 DB-1 (test 83; owner 2026-12-22): the delivery bill — the COD key's check bill with the delivery block
  it('[12 v1.7 DB-1, test 83] an unpaid key gets a Delivery bill after its rider slip on the same printer; a paid key none; a reprint prints it again', async () => {
    printer('device', dispatcher().deviceId);
    const a = await placed();
    const b = await placed();
    ready(a.order_id);
    ready(b.order_id);
    db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${b.order_id}`);
    ok(await dispatch([a.order_id, b.order_id]));
    const jobs = () =>
      (db().prepare("SELECT order_id, printer_id, json_extract(payload, '$.kind_label') AS label, payload FROM print_jobs WHERE kind = 'document' AND json_extract(payload, '$.kind_label') IN ('Rider slip', 'Delivery bill') ORDER BY created_at, rowid").all() as Array<{ order_id: string | null; printer_id: string; label: string; payload: string }>).map((j) => ({
        order_id: j.order_id,
        printer_id: j.printer_id,
        label: j.label,
        text: (JSON.parse(j.payload) as { doc: { blocks: Array<{ text?: string; qr?: string }> } }).doc.blocks.map((x) => x.text ?? (x.qr === undefined ? '' : `QR ${x.qr}`)).join('\n'),
      }));
    const all = jobs();
    expect(all.map((j) => [j.order_id, j.label])).toEqual([
      [a.order_id, 'Rider slip'],
      [a.order_id, 'Delivery bill'],
      [b.order_id, 'Rider slip'],
    ]);
    const bill = all[1]!;
    expect(bill.printer_id).toBe('PR1');
    expect(bill.text).toContain('DELIVERY BILL - NOT A RECEIPT');
    expect(bill.text).toMatch(/DELIVERY D\d+/);
    expect(bill.text).toContain('Ahmed Raza');
    expect(bill.text).toContain('House 5');
    expect(bill.text).toContain('Phone: 03001234567');
    expect(bill.text).toContain('Rider S_D_RIDER - bag 1 of 2');
    expect(bill.text).toContain('Naan');
    expect(bill.text).toContain('Delivery charge');
    expect(bill.text).toMatch(/^CASH +Rs 130$/m);
    expect(bill.text).not.toMatch(/card/i);
    expect(bill.text).not.toContain('QR ');
    expect(bill.text).toContain('Pay the rider. Receipt is made when you pay.');
    ok(await h.call(dispatcher(), 'ReprintRiderSlip', { order_id: a.order_id, reprint_id: ulid() }));
    const again = jobs().slice(3);
    expect(again.map((j) => j.label)).toEqual(['Rider slip', 'Delivery bill']);
    expect(again[1]!.text).toContain('** REPRINT **');
  });

  // ⚠️ 12r v0.10 DP-1, DP-2 (R9): the branch setting adds the active card modes to the door prices of both papers
  it('[12r R9] card at the door: off or absent → the papers of today, byte for byte; on → the card price on the slip and the bill, in a reprint too', async () => {
    printer('device', dispatcher().deviceId);
    // a taxed naan: 16 % in cash, 5 % by wallet and card, so the door prices differ
    const base = branchConfig()!;
    const cash = base.billing!.payment_modes[0]!;
    const config = {
      ...base,
      tax_enabled: true,
      tax_classes: [...base.tax_classes, { tax_class_id: 'TC_FOOD', name: 'Sales tax', rate_bp: 1600, is_archived: false, fiscal_category: null }],
      items: base.items.map((x) => (x.item_id === FX.naan ? { ...x, price_minor: 100_000, tax_class_id: 'TC_FOOD' } : x)),
      billing: { ...base.billing!, tax_profiles: [...base.billing!.tax_profiles, { tax_class_id: 'TC_NONE', taxes: [] }, { tax_class_id: 'TC_FOOD', taxes: [{ seq: 1, tax_code: 'PST', label: 'Sales tax', compound: false, rates: [...rateBpRates(1600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }] },
    };
    const mode = (mode_id: string, name: string, kind: 'card' | 'static_qr', more: object = {}) => ({ ...cash, mode_id, name, kind, payment_class: 'digital' as const, tax_rate_bp: 500, ...more });
    const set = (door: boolean | undefined, extra: object[] = []) => {
      const billing = { ...config.billing, payment_modes: [{ ...cash, tax_rate_bp: 1600 }, mode('jc', 'JazzCash', 'static_qr'), ...extra] };
      swapBranchConfig({ config: { ...config, billing, delivery: { ...config.delivery!, ...(door === undefined ? {} : { door_card_enabled: door }) } } as unknown as BranchConfig, snapshotHash: 'f'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: h.hub.clock.branchNow() });
    };
    const papers = async () => {
      db().prepare("DELETE FROM print_jobs WHERE kind = 'document'").run();
      ok(await h.call(dispatcher(), 'ReprintRiderSlip', { order_id: a.order_id, reprint_id: ulid() }));
      return (db().prepare("SELECT json_extract(payload, '$.doc') AS doc FROM print_jobs WHERE kind = 'document' ORDER BY created_at, rowid").pluck().all() as string[]).map((doc) => ({ doc, text: (JSON.parse(doc) as { blocks: Array<{ text?: string }> }).blocks.map((x) => x.text ?? '').join('\n') }));
    };
    const card = mode('card', 'Card', 'card');
    set(undefined);
    const a = await placed();
    ready(a.order_id);
    ok(await dispatch([a.order_id]));
    const today = await papers();
    expect(today).toHaveLength(2);
    set(undefined, [card]);
    expect(await papers(), 'absent').toEqual(today);
    set(false, [card]);
    expect(await papers(), 'off').toEqual(today);
    expect(today.map((p) => /card/i.test(p.text))).toEqual([false, false]);

    set(true, [card]);
    const on = await papers();
    expect(on[0]!.text).toMatch(/^Cash Rs [\d.,]+$/m);
    expect(on[0]!.text).toMatch(/^JazzCash \/ Card Rs [\d.,]+$/m);
    expect(on[1]!.text).toMatch(/card/i);
    set(true, [mode('card', 'Card', 'card', { tax_rate_bp: 800 })]);
    expect((await papers())[0]!.text).toMatch(/^Card Rs [\d.,]+$/m); // its own price: its own line
    // the wallets' tests: active, a tax rate set
    for (const refused of [{ is_active: false }, { tax_rate_bp: undefined }]) {
      set(true, [mode('card', 'Card', 'card', refused)]);
      expect((await papers()).map((p) => /card/i.test(p.text)), JSON.stringify(refused)).toEqual([false, false]);
    }
  });

  it('[12 v1.10 R-2, 12r QA R-52] after an addition was removed the slip is the slip of the order without it', async () => {
    setRiderApp(true);
    printer('device', dispatcher().deviceId);
    const [plain, cut] = [await placed(), await placed()];
    const add = await placed({ adds_to: cut.order_id });
    ok(await h.call(dispatcher(), 'RemoveItems', { order_id: add.order_id, lines: [{ order_item_id: add.line }] }));
    ready(plain.order_id);
    ready(cut.order_id);
    ok(await dispatch([plain.order_id]));
    ok(await dispatch([cut.order_id], { rider: 'S_D_RIDER2' }));
    const text = (id: string) => slips().find((x) => x.order_id === id)!.text.replace(/D\d+/g, 'D#').replace(/S_D_RIDER2?/g, 'RIDER');
    expect(text(cut.order_id)).toBe(text(plain.order_id));
  });

  it('an archived printer → no job, printed false', async () => {
    printer('default', '');
    db().prepare("UPDATE printers SET archived_at = 1 WHERE printer_id = 'PR1'").run();
    const a = await placed();
    ready(a.order_id);
    expect(ok(await dispatch([a.order_id])).result!['printed']).toBe(false);
    expect(slips()).toEqual([]);
  });
});

describe('[12 test 48, rows P-1, P-2] the delivery kitchen ticket', () => {
  // ⚠️ Changed by 12 v1.5 DR-8 (owner 12-Q40 (13)): an unpaid COD prints CASH AT DOOR (an unpaid prepaid NOT PAID)
  it('DELIVERY D<n>, the area in the who line, no customer name, CASH AT DOOR (COD); PAID once the key is billed', async () => {
    const d = await placed();
    const station = (h.hub.deps.state.get() as EngineState).lines[d.line]!.station_id!;
    const fire = fireLines(h.hub, station, [d.line]).find((e) => e.event_type === 'FireDispatched')!;
    const ticket_id = `${fire.event_id}:${d.order_id}`;
    const text = () => {
      const doc = renderJob({ db: db(), state: h.hub.deps.state.get() as EngineState, now: h.hub.clock.branchNow(), utc_offset_ms: 0, width_cols: 48 }, { kind: 'kitchen', ticket_id, is_reprint: false })!;
      return doc.blocks.map((b) => ('text' in b ? b.text : '')).join('\n');
    };
    const t = text();
    expect(t).toMatch(/^DELIVERY D\d+$/m);
    expect(t).toContain('Lake City');
    expect(t).toMatch(/^CASH AT DOOR$/m);
    expect(t).not.toMatch(/Rider|Ahmed/);
    db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${d.order_id}`);
    expect(text()).toMatch(/^PAID$/m);
  });
});
