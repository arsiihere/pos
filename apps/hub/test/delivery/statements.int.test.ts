// ⚠️ 12 v1.5 §6.1 (statements of every 12 command), R-8 / test 32 (#2 = 10 + 2n budget), DoD "handler counts pinned"
// (step-8 review F-3). Each command's own handler statements are metered with 08c's `meterCommand` (the append and its
// folds apart), on the path the spec counts. A pin is the measured count; where it is under the spec's budget the spec
// carries the measured number (developer note in 12 v1.5 §6.1).
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { meterCommand } from '../inventory/fixtures/meters';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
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
      role('R_D_DISP', [
        grant('dispatch-delivery'),
        grant('take-order'),
        grant('deliver-orders'),
        grant('remove-service-charge'),
        grant('pause-delivery-area'),
        grant('settle-rider-cash'),
        grant('close-shift-for-others'),
        grant('manage-own-shift'),
        grant('take-payment'),
      ]),
      role('R_D_RIDER', [grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), ...['S_D_RIDER', 'S_D_RIDER2', 'S_D_RIDER3', 'S_D_RIDER4'].map((s) => person(s, 'R_D_RIDER'))],
  } as DirectoryInput;
}

beforeEach(async () => {
  disp = null;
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
let disp: Who | null = null;
const dispatcher = (): Who =>
  (disp ??= signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } })) as unknown as Who);

async function placed(o: { area_id?: string; pay_plan?: 'cod' | 'prepaid'; phone?: string } = {}): Promise<string> {
  const order_id = ulid();
  ok(
    await h.call(dispatcher(), 'SubmitOrder', {
      order_id,
      order_type: 'delivery',
      delivery: { phone: o.phone ?? '03001234567', customer_name: 'Ahmed Raza', pay_plan: o.pay_plan ?? 'cod', area_id: o.area_id ?? 'A1', address_text: 'House 5' },
      lines: [{ order_item_id: ulid(), item_id: FX.naan, quantity: 1 }],
    }),
  );
  return order_id;
}

const customerOf = (order_id: string) => db().prepare('SELECT customer_id FROM delivery_keys WHERE root_order_id = ?').pluck().get(order_id) as string;

/** A short a manager booked as owed (S-8), appended as its event (SettleRider #8 is not built). */
function booked(amount_minor: number): string {
  const receivable_id = ulid();
  h.hub.clock.advance(1_000);
  const business_date = h.hub.deps.state.get().business_day!.business_date;
  h.hub.deps.writer.run((tx) =>
    tx.append([
      {
        stream_type: 'delivery',
        stream_id: receivable_id,
        event_type: 'RiderShortBooked',
        schema_version: 1,
        payload: { receivable_id, settlement_id: ulid(), rider_staff_id: 'S_D_RIDER', shift_id: 'SH_X', amount_minor, alert_id: ulid(), business_date },
        occurred_at: h.hub.clock.branchNow(),
        actor_id: 'S_D_DISP',
        device_id: 'D_FIXTURE',
      },
    ]),
  );
  return receivable_id;
}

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

function printer(): void {
  db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', 80, NULL, 0)").run();
  db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(dispatcher().deviceId);
}

const markIn = async (rider: string) => ok(await h.call(dispatcher(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: rider, present: true }));

async function readyKeys(n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) ids.push(await placed());
  for (const id of ids) ready(id);
  return ids;
}

async function outKey(): Promise<{ order_id: string; trip_id: string }> {
  const [order_id] = await readyKeys(1);
  await markIn('S_D_RIDER');
  const trip_id = ulid();
  ok(await h.call(dispatcher(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [order_id] }));
  return { order_id: order_id!, trip_id };
}

describe('[12 v1.5 §6.1, R-8, test 32] handler statements of every 12 command (review F-3)', () => {
  // ⚠️ Changed by 12 v1.7 DB-1: + 6 per unpaid key for its delivery bill (bill head 1, check-bill reads 3, job 2)
  it('#2 = 9 + 8n at n = 1 / 3 / 10 (no came-back COD key; printer paired; 2n slips + 6n delivery bills); #3 1; #4 2 with a note; #5 5 (typed address + landmark); #6 3; #7 8 (3 + the 01d raise); #9 2; #10 2 with a note; #12 1; #13 15 (an unsent unpaid key, printer paired: 9 + its delivery bill 6); #14 3 (no permit); #15 in 1, out 2', async () => {
    printer();
    const out: Record<string, number | undefined> = {};
    // the meters wrap each handler; a fresh hub per test drops them
    const m2 = meterCommand(h.hub, 'dispatch-trip');
    for (const [n, rider] of [[1, 'S_D_RIDER'], [3, 'S_D_RIDER2'], [10, 'S_D_RIDER3']] as const) {
      const ids = await readyKeys(n);
      await markIn(rider);
      ok(await h.call(dispatcher(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: rider, order_ids: ids }));
      out[`#2 n=${n}`] = m2.handler;
    }
    const m3 = meterCommand(h.hub, 'mark-delivery-delivered');
    const a = await outKey();
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: a.trip_id }));
    out['#3'] = m3.handler;
    const m4 = meterCommand(h.hub, 'mark-delivery-came-back');
    const b = await outKey();
    ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: b.order_id, trip_id: b.trip_id, came_back_id: ulid(), reason: 'other', note: 'Gate locked' }));
    out['#4 note'] = m4.handler;
    const m5 = meterCommand(h.hub, 'set-delivery-address');
    ok(await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: b.order_id, area_id: 'A2', address_text: 'House 9', landmark: 'Near the mosque' }));
    out['#5 typed+landmark'] = m5.handler;
    const m6 = meterCommand(h.hub, 'set-delivery-charge');
    const c = await placed();
    ok(await h.call(dispatcher(), 'SetDeliveryCharge', { order_id: c, note_id: ulid(), amount_minor: 5_000, reason: 'Regular' }));
    out['#6'] = m6.handler;
    const m12 = meterCommand(h.hub, 'set-delivery-area-pause');
    ok(await h.call(dispatcher(), 'SetDeliveryAreaPause', { area_id: 'A2', until_ms: h.hub.clock.branchNow() + 3_600_000 }));
    out['#12'] = m12.handler;
    const m13 = meterCommand(h.hub, 'reprint-rider-slip');
    ok(await h.call(dispatcher(), 'ReprintRiderSlip', { order_id: c, reprint_id: ulid() }));
    out['#13'] = m13.handler;
    const m15 = meterCommand(h.hub, 'set-rider-attendance');
    ok(await h.call(dispatcher(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER4', present: true }));
    out['#15 in'] = m15.handler;
    ok(await h.call(dispatcher(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER4', present: false }));
    out['#15 out'] = m15.handler;
    const m7 = meterCommand(h.hub, 'request-blacklisted-cod');
    const bl = await placed({ phone: '03215555555', pay_plan: 'prepaid' });
    ok(await h.call(h.listed('S_C_MGR'), 'BlacklistCustomer', { customer_id: customerOf(bl), entry_id: ulid(), reason: 'refused' }));
    ok(await h.call(dispatcher(), 'RequestBlacklistedCod', { customer_id: customerOf(bl) }));
    out['#7'] = m7.handler;
    const m14 = meterCommand(h.hub, 'set-delivery-pay-plan');
    const pp = await placed({ pay_plan: 'prepaid' });
    ok(await h.call(dispatcher(), 'SetDeliveryPayPlan', { order_id: pp, pay_plan: 'cod' }));
    out['#14'] = m14.handler;
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    const m9 = meterCommand(h.hub, 'repay-rider-short');
    const rc = booked(6_000);
    ok(await h.call(dispatcher(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id: rc, amount_minor: 1_000, mode_id: 'cash' }));
    out['#9'] = m9.handler;
    const m10 = meterCommand(h.hub, 'write-off-rider-short');
    ok(await h.call(dispatcher(), 'WriteOffRiderShort', { write_off_id: ulid(), receivable_id: rc, amount_minor: 1_000, reason_code: 'other', note: 'Gone' }));
    out['#10 note'] = m10.handler;
    // ⚠️ 12 v1.5 §6.1 "Statements" (review F-3, developer 2026-12-20): the measured handler statements, pinned
    expect(out).toEqual({
      '#2 n=1': 17,
      '#2 n=3': 33,
      '#2 n=10': 89,
      '#3': 1,
      '#4 note': 2,
      '#5 typed+landmark': 5, // ⚠️ step-8 F-m15 (fixa a9e162b8): texts in 2 statements
      '#6': 3,
      '#7': 8,
      '#9': 2,
      '#10 note': 2,
      '#12': 1,
      '#13': 15,
      '#14': 3,
      '#15 in': 1,
      '#15 out': 2,
    });
  });
});

// ⚠️ 12 v1.5 §6.1 common, F §6.3 rule 4, D32, test 40 (step-8 review F-7): a retransmit (the same command_id) answers
// exactly as the first time, also when its free text differs; nothing is written twice. #8 SettleRider is not built
// (blocked on 05 CloseSplit, BL-4); #11 is the rider app (L).
describe('[12 v1.5 test 40] retransmit #1 – #7, #9, #10 with different free text', () => {
  async function twice(type: string, first: Record<string, unknown>, second: Record<string, unknown>) {
    const commandId = `rt-${ulid()}`;
    const a = await h.call(dispatcher(), type, first, { commandId });
    const eventsBefore = db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const b = await h.call(dispatcher(), type, second, { commandId });
    expect(b.status).toBe(a.status);
    expect(b.replay).toBe(true);
    expect(b.result).toEqual(a.result);
    expect(b.error).toEqual(a.error);
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(eventsBefore);
    return a;
  }

  it('#1 (note, landmark, address text), #2, #3, #4 (note), #5 (address text, landmark), #6 (reason): the second answer is the first', async () => {
    const order_id = ulid();
    const lines = [{ order_item_id: ulid(), item_id: FX.naan, quantity: 1 }];
    const base = { order_id, order_type: 'delivery', lines };
    const a = await twice(
      'SubmitOrder',
      { ...base, delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5', landmark: 'Mosque', note: 'Ring twice' } },
      { ...base, delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 6', landmark: 'Park', note: 'Call first' } },
    );
    expect(a.status).toBe(200);
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'address_text'").pluck().get(order_id)).toBe('House 5');
    ready(order_id);
    await markIn('S_D_RIDER');
    const trip_id = ulid();
    expect((await twice('DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [order_id] }, { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [order_id] })).status).toBe(200);
    const came_back_id = ulid();
    await twice('MarkDeliveryCameBack', { order_id, trip_id, came_back_id, reason: 'other', note: 'Gate locked' }, { order_id, trip_id, came_back_id, reason: 'other', note: 'Nobody home' });
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'came_back_note'").pluck().get(came_back_id)).toBe('Gate locked');
    await twice('SetDeliveryAddress', { order_id, area_id: 'A2', address_text: 'House 9', landmark: 'Bank' }, { order_id, area_id: 'A2', address_text: 'House 10', landmark: 'School' });
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'address_text'").pluck().get(order_id)).toBe('House 9');
    const note_id = ulid();
    await twice('SetDeliveryCharge', { order_id, note_id, amount_minor: 5_000, reason: 'Regular' }, { order_id, note_id, amount_minor: 5_000, reason: 'Friend of the owner' });
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'charge_reason'").pluck().get(note_id)).toBe('Regular');
    // #3 on a second trip
    ready(order_id);
    const trip2 = ulid();
    ok(await h.call(dispatcher(), 'DispatchTrip', { trip_id: trip2, rider_staff_id: 'S_D_RIDER', order_ids: [order_id] }));
    expect((await twice('MarkDeliveryDelivered', { order_id, trip_id: trip2 }, { order_id, trip_id: trip2 })).status).toBe(200);
  });

  it('#7, #9, #10 (note): the second answer is the first', async () => {
    const bl = await placed({ phone: '03215555555', pay_plan: 'prepaid' });
    ok(await h.call(h.listed('S_C_MGR'), 'BlacklistCustomer', { customer_id: customerOf(bl), entry_id: ulid(), reason: 'refused' }));
    expect((await twice('RequestBlacklistedCod', { customer_id: customerOf(bl) }, { customer_id: customerOf(bl) })).status).toBe(200);
    ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    const rc = booked(6_000);
    const repayment_id = ulid();
    expect((await twice('RepayRiderShort', { repayment_id, receivable_id: rc, amount_minor: 1_000, mode_id: 'cash' }, { repayment_id, receivable_id: rc, amount_minor: 1_000, mode_id: 'cash' })).status).toBe(200);
    const write_off_id = ulid();
    await twice('WriteOffRiderShort', { write_off_id, receivable_id: rc, amount_minor: 1_000, reason_code: 'other', note: 'Gone' }, { write_off_id, receivable_id: rc, amount_minor: 1_000, reason_code: 'other', note: 'Left for Karachi' });
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'write_off_note'").pluck().get(write_off_id)).toBe('Gone');
    expect(db().prepare('SELECT amount_minor - repaid_minor - written_off_minor FROM rider_receivables WHERE receivable_id = ?').pluck().get(rc)).toBe(4_000);
  });
});
