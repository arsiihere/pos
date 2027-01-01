// ⚠️ 05 v1.0.102 DZ-1 – DZ-6 (12 v1.6 §3.9, §4.3 BL-4; task 10): the day report's RIDERS and DELIVERY OPEN, the X
// day-close warnings (`delivery_open`), the shift paper's rider rows. Tests 25 (paper / X part), 33, 45, 18b (Z row / warning).
// Setup copied from settle.int.test.ts (the same hub, roles and helpers).
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { PIN } from '../helpers/fixtures';
import { shiftCashLines, type ReportDocInput, type ReportDeliveryOpen } from '@pos/domain';
import { deliveryReport } from '../../src/billing/queries/delivery-report';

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
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('deliver-orders'), grant('void-item'), grant('apply-discount'), grant('apply-comp'), grant('remove-comp'), grant('close-without-buyer-id'), grant('settle-rider-cash')]),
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




// ⚠️ 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 `SettleRider` (05 v1.0.100 BL-4; §11 task 10): tests 25 (exact), 26 – 28 (short →
// a manager; approved as a loss / as owed), 29 (extra), 30 (a paid key and a fully comped key), 31 (refusals), 41 (a
// blocker), 46 (#8 part: own request).
const shift = async () => ok(await h.call(dispatcher(), 'OpenShift', { float_minor: 0, as_drawer: true }));
const bag = async (o: { pay_plan?: 'cod' | 'prepaid' } = {}) => {
  const d = await placed(o);
  ready(d.order_id);
  return d;
};
const due = (order_id: string) => keyCashDue(db(), [`delivery:${order_id}`]).get(`delivery:${order_id}`)!.cash_due_minor;
const settle = (p: Record<string, unknown>, who: Who = dispatcher()) =>
  h.call(who, 'SettleRider', { settlement_id: ulid(), attempt_id: ulid(), rider_staff_id: 'S_D_RIDER', trip_ids: [], mode_id: 'cash', ...p });

type XView = { report: ReportDocInput; delivery_open?: ReportDeliveryOpen };
const x = async (): Promise<XView> => {
  const r = await h.query(h.who('S_MGR'), 'x-report', {});
  expect(r.status).toBe(200);
  return r.body.data as XView;
};
const today = () => h.hub.deps.state.get().business_day!;
const shiftId = () => db().prepare("SELECT shift_id FROM shifts WHERE staff_id = 'S_D_DISP' AND state = 'open'").pluck().get() as string;

describe('[12 tests 25 (X part), 45] [05 v1.0.102 DZ-1, DZ-2] RIDERS on the X: floats, settle, trips; an open float under DELIVERY OPEN', () => {
  it('two keys settled exact on one trip with a Rs 500 float, a second trip with a Rs 200 float still out', async () => {
    await shift();
    const a = await bag();
    const b = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id, b.order_id], { trip_id: t1, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: b.order_id, trip_id: t1 }));
    const cod = due(a.order_id) + due(b.order_id);
    ok(await settle({ order_ids: [a.order_id, b.order_id], trip_ids: [t1], given_minor: cod + 50_000 }));
    const c = await bag();
    ok(await dispatch([c.order_id], { trip_id: ulid(), float_minor: 20_000 }));
    const v = await x();
    expect(v.report.delivery?.riders).toEqual([
      {
        rider_staff_id: 'S_D_RIDER',
        floats_out_minor: 70_000,
        floats_returned_minor: 50_000,
        cod_collected_minor: cod,
        short_loss_minor: 0,
        short_owed_minor: 0,
        owed_repaid_minor: 0,
        owed_written_off_minor: 0,
        extra_minor: 0,
        trips: 2,
        delivered: 2,
        came_back: 0,
        avg_delivered_minutes: expect.any(Number),
      },
    ]);
    expect(v.report.delivery?.open.floats).toEqual([{ rider_staff_id: 'S_D_RIDER', amount_minor: 20_000, age_minutes: expect.any(Number) }]);
    // [33] the X day-close warnings are the same open object
    expect(v.delivery_open).toEqual(v.report.delivery?.open);
  });

  it('[DZ-1] a branch with delivery but nothing today: no delivery part, no warnings', async () => {
    const v = await x();
    expect(v.report.delivery).toBeUndefined();
    expect(v.delivery_open).toBeUndefined();
  });
});

describe('[12 test 25 paper part] [05 v1.0.102 DZ-5] the shift paper adds up with the rider rows', () => {
  it('after the count the shift view carries the rider money; Opening + net cash − floats out + rider cash back = expected, advances 0', async () => {
    await shift();
    const a = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id], { trip_id: t1, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    const cod = due(a.order_id);
    ok(await settle({ order_ids: [a.order_id], trip_ids: [t1], given_minor: cod + 50_000 }));
    const sid = shiftId();
    const expected = db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(sid) as number;
    ok(await h.call(dispatcher(), 'CountShift', { shift_id: sid, counted_minor: expected }));
    const r = await h.query(dispatcher(), 'shift', { shift_id: sid });
    const view = r.body.data as { rider?: { floats_out_minor: number; cash_back_minor: number; short_repaid_minor: number }; takings: Parameters<typeof shiftCashLines>[0]['takings']; float_minor: number; expected_minor: number | null };
    // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): + the gross fields (handed in = the COD for bills + the change money back)
    expect(view.rider).toEqual({ floats_out_minor: 50_000, cash_back_minor: 50_000, short_repaid_minor: 0, handed_in_minor: cod + 50_000, floats_back_minor: 50_000, short_minor: 0, extra_minor: 0, written_off_minor: 0 });
    const lines = shiftCashLines({ takings: view.takings, float_minor: view.float_minor, petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: view.expected_minor, rider: view.rider });
    expect(lines.advances_returned_minor).toBe(0);
  });
});

describe('[05 v1.0.103 DZ-8; owner D-13; QA R3-19 (1)(2)] the shift view carries the riders\' money gross', () => {
  it('handed in / change money back / short / extra / written off of the settles into this shift; handed in − for bills = cash back', async () => {
    await shift();
    const a = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id], { trip_id: t1, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    const cod = due(a.order_id);
    ok(await settle({ order_ids: [a.order_id], trip_ids: [t1], given_minor: cod + 50_000 }));
    const sid = shiftId();
    const day = today();
    // a short approved as a loss (ST_LOSS) and one booked as owed, then partly written off (ST_OWED) — both settled into
    // this shift; a write-off of another shift's receivable (ST_ELSE) is not this shift's
    db().prepare("INSERT INTO rider_settlements (settlement_id, rider_staff_id, shift_id, at, business_date, should_minor, given_minor, float_minor, drawer_delta_minor, short_minor, extra_minor, short_reason_code, approval_alert_id, booked_as_owed) VALUES ('ST_LOSS', 'S_D_RIDER2', ?, ?, ?, 100000, 88000, 20000, 8000, 12000, 0, 'lost', 'AL_L', 0), ('ST_OWED', 'S_D_RIDER2', ?, ?, ?, 50000, 45000, 0, -5000, 5000, 0, 'lost', 'AL_O', 1), ('ST_ELSE', 'S_D_RIDER2', 'SH_OTHER', ?, ?, 10000, 9000, 0, -1000, 1000, 0, 'lost', 'AL_E', 1)").run(sid, day.opened_at, day.business_date, sid, day.opened_at, day.business_date, day.opened_at, day.business_date);
    db().prepare("INSERT INTO rider_receivables (receivable_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, written_off_minor, business_date, kind) VALUES ('RC_O', 'S_D_RIDER2', 'ST_OWED', 5000, 0, 2000, ?, 'short'), ('RC_E', 'S_D_RIDER2', 'ST_ELSE', 1000, 0, 1000, ?, 'short')").run(day.business_date, day.business_date);
    db().prepare("INSERT INTO rider_receivable_moves (move_id, receivable_id, kind, amount_minor, mode_id, shift_id, business_date) VALUES ('MV_O', 'RC_O', 'written_off', 2000, NULL, NULL, ?), ('MV_E', 'RC_E', 'written_off', 1000, NULL, NULL, ?)").run(day.business_date, day.business_date);
    const expected = db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(sid) as number;
    ok(await h.call(dispatcher(), 'CountShift', { shift_id: sid, counted_minor: expected }));
    const r = await h.query(dispatcher(), 'shift', { shift_id: sid });
    const rider = (r.body.data as { rider?: Record<string, number> }).rider!;
    expect(rider).toEqual({
      floats_out_minor: 50_000,
      cash_back_minor: 50_000 + 8_000 - 5_000,
      short_repaid_minor: 0,
      handed_in_minor: cod + 50_000 + 88_000 + 45_000,
      floats_back_minor: 70_000,
      short_minor: 17_000,
      extra_minor: 0,
      written_off_minor: 12_000 + 2_000,
    });
    // for bills (already in Cash taken) = handed in − cash back = Σ (should − float)
    expect(rider.handed_in_minor! - rider.cash_back_minor!).toBe(cod + 80_000 + 50_000);
    expect(rider.handed_in_minor).toBe(rider.handed_in_minor! - rider.cash_back_minor! + rider.floats_back_minor! - rider.short_minor! + rider.extra_minor!);
  });
});

describe('[12 tests 45, 18b, 33] [05 v1.0.102 DZ-1] the read: short as loss / owed, owed repaid and written off, refunds owed, money held, paid on the road', () => {
  it('reads every part in 4 statements; no delivery block in the snapshot → 0 statements and no part', async () => {
    await shift();
    const day = today();
    // a short booked as owed today, half repaid, the rest still owed; an older receivable from 2025-10-18 written off in part
    db().prepare("INSERT INTO rider_settlements (settlement_id, rider_staff_id, shift_id, at, business_date, should_minor, given_minor, float_minor, drawer_delta_minor, short_minor, extra_minor, short_reason_code, approval_alert_id, booked_as_owed) VALUES ('ST1', 'S_D_RIDER', ?, ?, ?, 300000, 290000, 50000, 40000, 10000, 0, 'lost', 'AL1', 1), ('ST2', 'S_D_RIDER2', ?, ?, ?, 100000, 99000, 0, -1000, 1000, 0, 'counted_wrong', 'AL2', 0)").run(shiftId(), day.opened_at, day.business_date, shiftId(), day.opened_at, day.business_date);
    db().prepare("INSERT INTO rider_receivables (receivable_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, written_off_minor, business_date, kind) VALUES ('RC1', 'S_D_RIDER', 'ST1', 10000, 5000, 0, ?, 'short'), ('RC0', 'S_D_RIDER', 'ST0', 8000, 0, 3000, '2025-10-18', 'short')").run(day.business_date);
    db().prepare("INSERT INTO rider_receivable_moves (move_id, receivable_id, kind, amount_minor, mode_id, shift_id, business_date) VALUES ('MV1', 'RC1', 'repaid', 5000, 'cash', ?, ?), ('MV0', 'RC0', 'written_off', 3000, NULL, NULL, ?)").run(shiftId(), day.business_date, day.business_date);
    const meter = { n: 0 };
    const counting = new Proxy(db(), { get: (t, k) => (k === 'prepare' ? (sql: string) => ((meter.n += 1), t.prepare(sql)) : Reflect.get(t, k)) });
    const got = deliveryReport(counting as never, { delivery: DELIVERY } as BranchConfig, { business_date: day.business_date, opened_at: day.opened_at, issued_at: h.hub.clock.branchNow() });
    expect(meter.n).toBe(4);
    const r1 = got.delivery!.riders.find((r) => r.rider_staff_id === 'S_D_RIDER')!;
    expect(r1).toMatchObject({ floats_returned_minor: 50_000, cod_collected_minor: 250_000, short_owed_minor: 10_000, short_loss_minor: 0, owed_repaid_minor: 5_000, owed_written_off_minor: 3_000 });
    expect(got.delivery!.riders.find((r) => r.rider_staff_id === 'S_D_RIDER2')).toMatchObject({ short_loss_minor: 1_000, short_owed_minor: 0 });
    expect(got.delivery!.open.receivables).toEqual([
      { rider_staff_id: 'S_D_RIDER', amount_minor: 5_000, from_business_date: '2025-10-18' },
      { rider_staff_id: 'S_D_RIDER', amount_minor: 5_000, from_business_date: day.business_date },
    ]);
    meter.n = 0;
    expect(deliveryReport(counting as never, { ...fixtureMenu() } as BranchConfig, { business_date: day.business_date, opened_at: day.opened_at, issued_at: h.hub.clock.branchNow() })).toEqual({});
    expect(meter.n).toBe(0);
  });

  it('[18b] a cancelled delivery with money held, a refund owed, a paid key on the road → their open lines; cleared once net paid = 0 / refunded', async () => {
    await shift();
    const day = today();
    const paid = await bag({ pay_plan: 'prepaid' });
    const key = `delivery:${paid.order_id}`;
    // a bill of the key with Rs 1,000 in; then OUT; a second key cancelled with Rs 300 still held; a return not refunded
    db().prepare("INSERT INTO delivery_bills (bill_id, bill_key) VALUES ('BL_P', ?), ('BL_C', 'delivery:CANC'), ('BL_R', 'delivery:RET')").run(key);
    db().prepare("INSERT INTO bill_payments (payment_id, bill_id, split_no, mode_id, payment_class, direction, amount_minor, has_reference, taken_by_staff_id, shift_id, added_at) VALUES ('PY1', 'BL_P', 1, 'cash', 'cash', 'in', 100000, 0, 'S_D_DISP', ?, ?), ('PY2', 'BL_C', 1, 'cash', 'cash', 'in', 30000, 0, 'S_D_DISP', ?, ?)").run(shiftId(), day.opened_at, shiftId(), day.opened_at);
    db().prepare("UPDATE delivery_keys SET state = 'out' WHERE bill_key = ?").run(key);
    db().prepare("INSERT INTO delivery_keys (bill_key, root_order_id, customer_id, area_id, area_name, pay_plan, charge_line_id, promised_at, state, business_date) VALUES ('delivery:CANC', 'CANC', 'C1', 'A1', 'Lake City', 'cod', 'L1', 0, 'cancelled', ?)").run(day.business_date);
    db().prepare("INSERT INTO bill_returns (return_id, bill_id, invoice_id, credit_invoice_id, credit_minor, refunds_json, reason_code, requester_staff_id, approver_staff_id, alert_id, returned_at, refunded_at) VALUES ('RT1', 'BL_R', 'INV1', 'CR1', 66000, '[]', 'refused', 'S_D_DISP', 'S_MGR', 'AL9', ?, NULL)").run(day.opened_at);
    const read = () => deliveryReport(db(), { delivery: DELIVERY } as BranchConfig, { business_date: day.business_date, opened_at: day.opened_at, issued_at: h.hub.clock.branchNow() }).delivery!.open;
    expect(read()).toMatchObject({ paid_out: { count: 1, amount_minor: 100_000 }, money_held: { count: 1, amount_minor: 30_000 }, refunds_owed: { count: 1, amount_minor: 66_000 } });
    // net paid = 0 on the cancelled key, the refund recorded → both lines go
    db().prepare("INSERT INTO bill_payments (payment_id, bill_id, split_no, mode_id, payment_class, direction, amount_minor, has_reference, taken_by_staff_id, shift_id, added_at) VALUES ('PY3', 'BL_C', 1, 'cash', 'cash', 'out', 30000, 0, 'S_D_DISP', ?, ?)").run(shiftId(), day.opened_at);
    db().prepare("UPDATE bill_returns SET refunded_at = ? WHERE return_id = 'RT1'").run(day.opened_at + 1);
    expect(read()).toMatchObject({ money_held: { count: 0, amount_minor: 0 }, refunds_owed: { count: 0, amount_minor: 0 } });
    // [33] the X shows the same warnings
    expect((await x()).delivery_open).toMatchObject({ paid_out: { count: 1 } });
  });
});

describe('[12 test 45] [05 v1.0.102 DZ-2] the Z freezes RIDERS and DELIVERY OPEN at the day close', () => {
  it('a settled trip and a short booked as owed today: the stored Z has the rider row; the Z payload parses', async () => {
    await shift();
    const a = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id], { trip_id: t1, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    const should = due(a.order_id) + 50_000;
    const first = ok(await settle({ order_ids: [a.order_id], trip_ids: [t1], given_minor: should - 500, short_reason_code: 'change_given' }));
    const alert_id = (first.result as { pending: { alert_id: string } }).pending.alert_id;
    ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b, decision_values: { book_as_owed: true } }));
    ok(await settle({ order_ids: [a.order_id], trip_ids: [t1], given_minor: should - 500, short_reason_code: 'change_given', short_approval_alert_id: alert_id }));
    const sid = shiftId();
    const expected = db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(sid) as number;
    ok(await h.call(dispatcher(), 'CountShift', { shift_id: sid, counted_minor: expected }));
    h.hub.clock.advance(6 * 3_600_000); // a day just opened refuses the close (opened_recently)
    const manager = signInOn(h.hub, 'S_MGR', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Office', profile: { access: 'everyone', screens: ['cashier', 'manager'] } })) as unknown as Who; // a fresh session after the clock moved
    const closed = ok(await h.call(manager, 'CloseBusinessDay', {}));
    expect(closed.result).toMatchObject({ changed: true });
    const z = JSON.parse(db().prepare('SELECT report_json FROM z_reports ORDER BY z_no DESC LIMIT 1').pluck().get() as string) as ReportDocInput;
    expect(z.delivery?.riders).toEqual([expect.objectContaining({ rider_staff_id: 'S_D_RIDER', floats_out_minor: 50_000, floats_returned_minor: 50_000, short_owed_minor: 500, short_loss_minor: 0, trips: 1, delivered: 1 })]);
    expect(z.delivery?.open.receivables).toEqual([{ rider_staff_id: 'S_D_RIDER', amount_minor: 500, from_business_date: expect.any(String) }]);
  });
});

describe('[12 tests 33, 45, 18b (Z row)] [05 v1.0.102 DZ-1, DZ-2, DZ-6] the Z freezes RIDERS and DELIVERY OPEN at the close', () => {
  it('the day-close appender drafts ZReportIssued with report.delivery (refunds owed, money held, an open receivable); the schema takes it', async () => {
    const { billingDayCloseAppender } = await import('../../src/billing/lanes/day-close');
    const { ZReportIssuedPayload } = await import('@pos/events');
    const day = today();
    db().prepare("INSERT INTO delivery_bills (bill_id, bill_key) VALUES ('BL_C', 'delivery:CANC'), ('BL_R', 'delivery:RET')").run();
    db().prepare("INSERT INTO delivery_keys (bill_key, root_order_id, customer_id, area_id, area_name, pay_plan, charge_line_id, promised_at, state, business_date) VALUES ('delivery:CANC', 'CANC', 'C1', 'A1', 'Lake City', 'cod', 'L1', 0, 'cancelled', ?)").run(day.business_date);
    db().prepare("INSERT INTO bill_payments (payment_id, bill_id, split_no, mode_id, payment_class, direction, amount_minor, has_reference, taken_by_staff_id, shift_id, added_at) VALUES ('PY2', 'BL_C', 1, 'cash', 'cash', 'in', 30000, 0, 'S_D_DISP', 'SH_X', ?)").run(day.opened_at);
    db().prepare("INSERT INTO bill_returns (return_id, bill_id, invoice_id, credit_invoice_id, credit_minor, refunds_json, reason_code, requester_staff_id, approver_staff_id, alert_id, returned_at, refunded_at) VALUES ('RT1', 'BL_R', 'INV1', 'CR1', 66000, '[]', 'refused', 'S_D_DISP', 'S_MGR', 'AL9', ?, NULL)").run(day.opened_at);
    db().prepare("INSERT INTO rider_receivables (receivable_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, written_off_minor, business_date, kind) VALUES ('RC0', 'S_D_RIDER', 'ST0', 8000, 0, 0, '2026-12-18', 'short')").run();
    const drafts = h.hub.deps.writer.run((tx) =>
      billingDayCloseAppender({ tx, state: tx.state, clock: tx.clock, ids: tx.ids, actor: { kind: 'staff', staffId: 'S_MGR', stationId: null, sessionId: null, deviceId: 'D_FIXTURE' }, branch: { tenantId: 'tenant-a', branchId: 'branch-1' } } as never),
    ).result;
    expect(drafts).toHaveLength(1);
    const payload = ZReportIssuedPayload.parse(drafts[0]!.payload);
    expect(payload.report.delivery?.open).toMatchObject({
      money_held: { count: 1, amount_minor: 30_000 },
      refunds_owed: { count: 1, amount_minor: 66_000 },
      receivables: [{ rider_staff_id: 'S_D_RIDER', amount_minor: 8_000, from_business_date: '2026-12-18' }],
    });
  });
});

// ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2; QA R3-13 (4)): delivery charges are their own report line —
// read from the invoices' own lines in statement 1 (+0 statements), out of Gross / Net sales (items); and on the shift
// paper (the SHIFT statement, +0) once the shift is counted.
describe('[12 v1.6 R-2] [05 DZ-7, owner D-4] delivery charges: their own line on the X / Z and the shift', () => {
  it('a settled COD delivery (charge Rs 100): X sales.delivery_charge_minor = 10,000, Gross and Net are the items; the shift view after the count names it', async () => {
    await shift();
    const a = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id], { trip_id: t1 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    ok(await settle({ order_ids: [a.order_id], given_minor: due(a.order_id) }));
    const day = today();
    const subtotal = db().prepare("SELECT COALESCE(SUM(subtotal_minor), 0) FROM invoices WHERE series = 'sale' AND business_date = ?").pluck().get(day.business_date) as number;
    expect(subtotal).toBeGreaterThan(10_000);
    const v = await x();
    expect(v.report.sales.delivery_charge_minor).toBe(10_000);
    expect(v.report.sales.gross_minor).toBe(subtotal - 10_000);
    expect(v.report.sales.net_minor).toBe(v.report.sales.gross_minor - v.report.sales.discounts.value_minor);
    const total = db().prepare("SELECT COALESCE(SUM(total_minor), 0) FROM invoices WHERE series = 'sale' AND business_date = ?").pluck().get(day.business_date) as number;
    expect(v.report.sales.total_minor).toBe(total); // the Total never moves
    // the shift: hidden before the count (B23), then its own field
    const sid = shiftId();
    const before = await h.query(dispatcher(), 'shift', { shift_id: sid });
    expect((before.body.data as { delivery_charge_minor?: number }).delivery_charge_minor).toBeUndefined();
    const expected = db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(sid) as number;
    ok(await h.call(dispatcher(), 'CountShift', { shift_id: sid, counted_minor: expected }));
    const after = await h.query(dispatcher(), 'shift', { shift_id: sid });
    expect((after.body.data as { delivery_charge_minor?: number }).delivery_charge_minor).toBe(10_000);
  });

  it('a branch with delivery but no charge line today: no delivery_charge_minor on the X', async () => {
    const v = await x();
    expect('delivery_charge_minor' in v.report.sales).toBe(false);
  });
});

// ⚠️ 12 v1.6 (QA 2026-12-21, R3-19 (3) reopened): Today so far's Riders card showed raw rider ids and every business
// day of the date (QA's hub: three business days on 2026-12-21, the X summed all seven settles). The X's names cover the
// riders; DZ-1's reads take the day's session (R-85), as the shifts do.
describe('[12 v1.6 R3-19 (3)] RIDERS: the riders named, this business day only', () => {
  it('the X\'s staff_names name the riders of the delivery part (riders, open floats)', async () => {
    await shift();
    const a = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id], { trip_id: t1, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    ok(await settle({ order_ids: [a.order_id], trip_ids: [t1], given_minor: due(a.order_id) + 50_000 }));
    const c = await bag();
    ok(await dispatch([c.order_id], { rider: 'S_D_RIDER2', trip_id: ulid(), float_minor: 20_000 }));
    const r = await h.query(h.who('S_MGR'), 'x-report', {});
    const names = (r.body.data as { staff_names: Record<string, string> }).staff_names;
    expect(names['S_D_RIDER']).toBe('S_D_RIDER'); // the fixture's display name is the id
    expect(names['S_D_RIDER2']).toBe('S_D_RIDER2'); // only an open float
  });

  // ⚠️ owner ruling 2026-12-21 21:20 (QA R3-19): Close the day's "Riders owe: 01MAAP… Rs 410" — the X's delivery_open
  // receivables are named from the same staff_names (the client's riderNames)
  it('[Riders owe] a rider with only an open receivable (an earlier day\'s short) is named on the X', async () => {
    const day = today();
    db().prepare("INSERT INTO rider_receivables (receivable_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, written_off_minor, business_date, kind) VALUES ('RC_OWE', 'S_D_RIDER2', 'ST_OWE', 41000, 0, 0, ?, 'short')").run(day.business_date);
    const r = await h.query(h.who('S_MGR'), 'x-report', {});
    const body = r.body.data as { staff_names: Record<string, string>; delivery_open?: ReportDeliveryOpen };
    expect(body.delivery_open?.receivables).toEqual([{ rider_staff_id: 'S_D_RIDER2', amount_minor: 41_000, from_business_date: day.business_date }]);
    expect(body.staff_names['S_D_RIDER2']).toBe('S_D_RIDER2'); // the fixture's display name is the id
  });

  it('a stored Z\'s names name its riders (the Z list)', async () => {
    await shift();
    const a = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id], { trip_id: t1, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    ok(await settle({ order_ids: [a.order_id], trip_ids: [t1], given_minor: due(a.order_id) + 50_000 }));
    db().prepare("UPDATE staff_names SET display_name = 'Owais' WHERE staff_id = 'S_D_RIDER'").run();
    const sid = shiftId();
    const expected = db().prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(sid) as number;
    ok(await h.call(dispatcher(), 'CountShift', { shift_id: sid, counted_minor: expected }));
    h.hub.clock.advance(6 * 3_600_000); // a day just opened refuses the close (opened_recently)
    const manager = signInOn(h.hub, 'S_MGR', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Office', profile: { access: 'everyone', screens: ['cashier', 'manager'] } })) as unknown as Who;
    ok(await h.call(manager, 'CloseBusinessDay', {}));
    const z = await h.query(manager, 'z-reports', { limit: 1 });
    expect(z.status).toBe(200);
    expect((z.body.data as { reports: Array<{ staff_names: Record<string, string> }> }).reports[0]!.staff_names['S_D_RIDER']).toBe('Owais');
  });

  it('a second business day on the same date: settles, repayments, write-offs and deliveries of the earlier day are not this day\'s', async () => {
    await shift();
    const day = today();
    // the earlier day: a trip delivered and settled; a key dispatched then, delivered only in the second day (QA's D11)
    const a = await bag();
    const b = await bag();
    const t1 = ulid();
    ok(await dispatch([a.order_id, b.order_id], { trip_id: t1, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: t1 }));
    db().prepare("INSERT INTO rider_settlements (settlement_id, rider_staff_id, shift_id, at, business_date, should_minor, given_minor, float_minor, drawer_delta_minor, short_minor, extra_minor, short_reason_code, approval_alert_id, booked_as_owed) VALUES ('ST_OLD', 'S_D_RIDER', ?, ?, ?, 300000, 300000, 50000, 50000, 0, 0, NULL, NULL, 0)").run(shiftId(), day.opened_at, day.business_date);
    db().prepare("INSERT INTO rider_receivables (receivable_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, written_off_minor, business_date, kind) VALUES ('RC_OLD', 'S_D_RIDER2', 'ST_X', 9000, 2000, 0, ?, 'short')").run(day.business_date);
    db().prepare("INSERT INTO rider_receivable_moves (move_id, receivable_id, kind, amount_minor, mode_id, shift_id, business_date) VALUES ('MV_OLD', 'RC_OLD', 'repaid', 2000, 'cash', ?, ?)").run(shiftId(), day.business_date);
    const writeOff = (write_off_id: string, amount_minor: number) =>
      h.hub.deps.writer.run((tx) =>
        tx.append([{ stream_type: 'delivery', stream_id: 'RC_OLD', event_type: 'RiderShortWrittenOff', schema_version: 1, payload: { receivable_id: 'RC_OLD', write_off_id, rider_staff_id: 'S_D_RIDER2', amount_minor, reason_code: 'other', has_note: false, business_date: day.business_date }, occurred_at: h.hub.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D_FIXTURE' }]),
      );
    writeOff('WO_OLD', 3_000);
    // the second business day opens later on the same date
    h.hub.clock.advance(1_800_000);
    const opened_at = h.hub.clock.branchNow();
    h.hub.clock.advance(60_000);
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: b.order_id, trip_id: t1 }));
    db().prepare("INSERT INTO rider_settlements (settlement_id, rider_staff_id, shift_id, at, business_date, should_minor, given_minor, float_minor, drawer_delta_minor, short_minor, extra_minor, short_reason_code, approval_alert_id, booked_as_owed) VALUES ('ST_NEW', 'S_D_RIDER', 'SH_NEW', ?, ?, 120000, 120000, 20000, 20000, 0, 0, NULL, NULL, 0)").run(h.hub.clock.branchNow(), day.business_date);
    writeOff('WO_NEW', 1_000);
    const got = deliveryReport(db(), { delivery: DELIVERY } as BranchConfig, { business_date: day.business_date, opened_at, issued_at: h.hub.clock.branchNow() });
    expect(got.delivery!.riders).toEqual([
      { rider_staff_id: 'S_D_RIDER', floats_out_minor: 0, floats_returned_minor: 20_000, cod_collected_minor: 100_000, short_loss_minor: 0, short_owed_minor: 0, owed_repaid_minor: 0, owed_written_off_minor: 0, extra_minor: 0, trips: 0, delivered: 1, came_back: 0, avg_delivered_minutes: expect.any(Number) },
      { rider_staff_id: 'S_D_RIDER2', floats_out_minor: 0, floats_returned_minor: 0, cod_collected_minor: 0, short_loss_minor: 0, short_owed_minor: 0, owed_repaid_minor: 0, owed_written_off_minor: 1_000, extra_minor: 0, trips: 0, delivered: 0, came_back: 0, avg_delivered_minutes: null },
    ]);
    // the first day's own read is unchanged by the second day's rows only in what it had then (the open items stay all-days)
    expect(got.delivery!.open.receivables).toEqual([{ rider_staff_id: 'S_D_RIDER2', amount_minor: 3_000, from_business_date: day.business_date }]);
  });
});
