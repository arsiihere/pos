// ⚠️ 12 v1.4 §6.3 Q2 `rider-cash` (H4-m5), §3.8 S-3; §10 test 35; §11 task 10. should-bring = Σ cash due of the
// rider's unpaid OUT / DELIVERED keys + Σ open floats; a 05 close blocker per key; came-back keys listed apart; open
// receivables; today's Σ short; 5 statements; `settle-rider-cash` only; no address or phone.
import type { EngineState } from '@pos/engine';
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alertDirectoryOf } from '../../src/alerts/raise';
import { riderCash } from '../../src/delivery/queries/rider-cash';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { append, fireLines } from '../kds/fixtures';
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
  const person = (staff_id: string, display_name: string, role_id: string) => ({ staff_id, display_name, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment'), grant('settle-rider-cash')]),
      role('R_D_TAKE', [grant('take-order'), grant('dispatch-delivery')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'Dispatcher', 'R_D_DISP'), person('S_D_TAKE', 'Taker', 'R_D_TAKE'), person('S_D_RIDER', 'Bilal', 'R_D_RIDER')],
  } as DirectoryInput;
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
const deskDevice = () => pairDevice(h.hub, { type: 'cashier_kiosk', name: `Counter ${ulid().slice(-4)}`, profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'delivery'] } });
const desk = (): Who => (who ??= signInOn(h.hub, 'S_D_DISP', deskDevice()) as unknown as Who);

async function placed(pay_plan: 'cod' | 'prepaid' = 'cod'): Promise<{ order_id: string; line: string }> {
  const order_id = ulid();
  const line = `RC_${order_id.slice(-8)}`;
  ok(
    await h.call(desk(), 'SubmitOrder', {
      order_id,
      order_type: 'delivery',
      delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan, area_id: 'A1', address_text: 'House 5, Street 9' },
      lines: [{ order_item_id: line, item_id: FX.naan, quantity: 2 }],
    }),
  );
  return { order_id, line };
}
const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
function cookAndReady(order_id: string): void {
  const ids = engine().orders[order_id]!.line_ids;
  fireLines(h.hub, engine().lines[ids[0]!]!.station_id, ids);
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
  const byPoint = new Map<string, string[]>();
  for (const l of Object.values(engine().lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
  append(h.hub, [...byPoint].map(([point_id, ids2]) => ({ ...on(order_id, 'ReadyToServe', { order_id, point_id, order_item_ids: ids2, added_ids: ids2, forced_ids: [], table_id: null, alert_id: null }), schema_version: 2 })));
}
// ⚠️ 12 v1.5 R-1 (owner 12-Q45): the rider is marked in (DR-15 #15) before he is dispatched
const dispatch = async (order_ids: string[], float_minor = 0) => {
  ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true }));
  return h.call(desk(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids, float_minor });
};

function q(rider: string | null = null): { body: ReturnType<typeof riderCash>; statements: number } {
  let directory: ReturnType<typeof alertDirectoryOf> | null = null;
  h.hub.deps.writer.run((tx) => {
    directory = alertDirectoryOf(tx);
  });
  const ctx = { state: engine(), directory: directory!, now: h.hub.clock.branchNow(), device_id: 'D_OTHER' } as never;
  riderCash(db(), ctx, rider); // warm the pricing cache
  h.counter.reset();
  const body = riderCash(db(), ctx, rider);
  return { body, statements: h.counter.count };
}
function appendDelivery(event_type: string, stream_id: string, payload: Record<string, unknown>): void {
  h.hub.clock.advance(1_000);
  const now = h.hub.clock.branchNow();
  h.hub.deps.writer.run((tx) => tx.append([{ stream_type: 'delivery', stream_id, event_type, schema_version: 1, payload, occurred_at: now, actor_id: 'S_D_DISP', device_id: 'D_FIXTURE' }]));
}

describe('[12 v1.4 Q2, S-3; test 35] rider-cash', () => {
  it('should = Σ cash due + Σ float; paid key due 0; came-back apart; door dues; blocker; receivables; short today; 5 statements', async () => {
    ok(await h.call(desk(), 'OpenShift', { float_minor: 0, as_drawer: true }));
    const a = await placed();
    const b = await placed();
    const c = await placed();
    for (const o of [a, b, c]) cookAndReady(o.order_id);
    const trip = ok(await dispatch([a.order_id, b.order_id, c.order_id], 50_000));
    const trip_id = (trip.events[0]!.payload as { trip_id: string }).trip_id;
    ok(await h.call(desk(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id }));
    ok(await h.call(desk(), 'MarkDeliveryCameBack', { order_id: c.order_id, trip_id, came_back_id: ulid(), reason: 'customer_not_found' }));
    raiseVoid(h.hub, { requester: desk() as never, order_id: b.order_id, order_item_id: b.line });
    const date = engine().business_day!.business_date;
    appendDelivery('RiderShortBooked', 'RC1', { receivable_id: 'RC1', settlement_id: 'ST0', rider_staff_id: 'S_D_RIDER', shift_id: 'SH_X', amount_minor: 3_000, alert_id: 'AL0', business_date: date });
    appendDelivery('RiderSettled', 'ST9', {
      settlement_id: 'ST9', rider_staff_id: 'S_D_RIDER', shift_id: 'SH_X', order_ids: [], trip_ids: [], should_minor: 10_000, given_minor: 8_000, float_minor: 0,
      drawer_delta_minor: -2_000, short_minor: 2_000, extra_minor: 0, short_reason_code: 'lost', has_note: false, approval_alert_id: 'AL9', business_date: date,
    });

    const { body, statements } = q();
    expect(statements).toBe(6); // 12r v0.10 §6.7: + 1, the door payments and the free extra
    expect(body.meta.truncated).toBe(false);
    const r = body.data.riders.find((x) => x.staff_id === 'S_D_RIDER')!;
    expect(r.name).toBe('Bilal');
    const da = r.deliveries.find((d) => d.order_id === a.order_id)!;
    const db_ = r.deliveries.find((d) => d.order_id === b.order_id)!;
    expect(da).toMatchObject({ state: 'delivered', paid: false, area_name: 'Lake City' });
    expect(da.cash_due_minor).toBeGreaterThan(0);
    expect(da.door_dues).toEqual([{ mode_ids: expect.arrayContaining(['cash']), due_minor: da.cash_due_minor }]);
    expect(da.blocker).toBeUndefined();
    expect(db_).toMatchObject({ state: 'out', blocker: 'void_pending' });
    expect(r.came_back).toEqual([expect.objectContaining({ order_id: c.order_id, reason: 'customer_not_found', area_name: 'Lake City' })]);
    expect(r.floats).toEqual([expect.objectContaining({ trip_id, float_minor: 50_000 })]);
    expect(r.should_bring_minor).toBe(da.cash_due_minor + db_.cash_due_minor + 50_000);
    expect(r.out_now).toBe(1);
    expect(r.short_today_minor).toBe(2_000);
    expect(r.receivables).toEqual([{ receivable_id: 'RC1', kind: 'short', open_minor: 3_000, business_date: date }]);
    expect(JSON.stringify(body)).not.toMatch(/House 5|0300/);
    expect(q('S_NOBODY').body.data.riders).toEqual([]);
  });

  // ⚠️ 12 v1.6 (owner D-17 → R3-09 (2)): what became of today's short — owed / written_off / loss; absent when the
  // settles differ or the short was fully repaid; no extra statement
  it('[D-17] short_today_outcome: loss, owed (also after a part write-off), written_off; absent when mixed or repaid', async () => {
    const date = engine().business_day!.business_date;
    let n = 0;
    const settle = (rider: string, short_minor: number): string => {
      const settlement_id = `STO${++n}`;
      appendDelivery('RiderSettled', settlement_id, {
        settlement_id, rider_staff_id: rider, shift_id: 'SH_X', order_ids: [], trip_ids: [], should_minor: 20_000, given_minor: 20_000 - short_minor, float_minor: 0,
        drawer_delta_minor: -short_minor, short_minor, extra_minor: 0, short_reason_code: 'lost', has_note: false, approval_alert_id: `ALO${n}`, business_date: date,
      });
      return settlement_id;
    };
    const book = (rider: string, settlement_id: string, amount_minor: number): string => {
      const receivable_id = `RCV_${settlement_id}`;
      appendDelivery('RiderShortBooked', receivable_id, { receivable_id, settlement_id, rider_staff_id: rider, shift_id: 'SH_X', amount_minor, alert_id: `ALB_${settlement_id}`, business_date: date });
      return receivable_id;
    };
    const writeOff = (rider: string, receivable_id: string, amount_minor: number) =>
      appendDelivery('RiderShortWrittenOff', receivable_id, { receivable_id, write_off_id: ulid(), rider_staff_id: rider, amount_minor, reason_code: 'unrecoverable', has_note: false, business_date: date });
    const repay = (rider: string, receivable_id: string, amount_minor: number) =>
      appendDelivery('RiderShortRepaid', receivable_id, { receivable_id, repayment_id: ulid(), rider_staff_id: rider, amount_minor, mode_id: 'cash', shift_id: 'SH_X', business_date: date });

    settle('S_LOSS', 1_000);
    book('S_OWED', settle('S_OWED', 12_000), 12_000);
    writeOff('S_PART', book('S_PART', settle('S_PART', 12_000), 12_000), 5_000);
    writeOff('S_WOFF', book('S_WOFF', settle('S_WOFF', 12_000), 12_000), 12_000);
    repay('S_PAID', book('S_PAID', settle('S_PAID', 12_000), 12_000), 12_000);
    settle('S_MIX', 1_000);
    book('S_MIX', settle('S_MIX', 2_000), 2_000);

    const { body, statements } = q();
    expect(statements).toBe(4); // 12r v0.10 §6.7: + 1, what is owed on door payments // keys, floats, money: no key, so no keyCashDue / closeBlockers; the field adds none
    const of = (id: string) => body.data.riders.find((x) => x.staff_id === id)!;
    expect(of('S_LOSS')).toMatchObject({ short_today_minor: 1_000, short_today_outcome: 'loss' });
    expect(of('S_OWED')).toMatchObject({ short_today_minor: 12_000, short_today_outcome: 'owed' });
    expect(of('S_OWED').receivables).toEqual([{ receivable_id: 'RCV_STO2', kind: 'short', open_minor: 12_000, business_date: date }]);
    expect(of('S_PART')).toMatchObject({ short_today_minor: 12_000, short_today_outcome: 'owed' });
    expect(of('S_WOFF')).toMatchObject({ short_today_minor: 12_000, short_today_outcome: 'written_off' });
    expect(of('S_WOFF').receivables).toEqual([]);
    expect(of('S_PAID').short_today_minor).toBe(12_000);
    expect(of('S_PAID')).not.toHaveProperty('short_today_outcome');
    expect(of('S_MIX').short_today_minor).toBe(3_000);
    expect(of('S_MIX')).not.toHaveProperty('short_today_outcome');
  });

  // ⚠️ 12 v1.6 (owner D-17 → R3-09 (2), pre-pilot item 1): several business days on one date (a close and a new Start
  // day) — "Short today" is this business day's only (settles since the open day's opened_at), like R3-19 (3)
  it('[D-17] a second business day on the same date: the earlier day\'s shorts are not short today; a new short is, with its outcome', async () => {
    const date = engine().business_day!.business_date;
    let n = 0;
    const settle = (short_minor: number): string => {
      const settlement_id = `STD${++n}`;
      appendDelivery('RiderSettled', settlement_id, {
        settlement_id, rider_staff_id: 'S_D_RIDER', shift_id: 'SH_X', order_ids: [], trip_ids: [], should_minor: 90_000, given_minor: 90_000 - short_minor, float_minor: 0,
        drawer_delta_minor: -short_minor, short_minor, extra_minor: 0, short_reason_code: 'lost', has_note: false, approval_alert_id: `ALD${n}`, business_date: date,
      });
      return settlement_id;
    };
    const book = (settlement_id: string, amount_minor: number): string => {
      const receivable_id = `RCV_${settlement_id}`;
      appendDelivery('RiderShortBooked', receivable_id, { receivable_id, settlement_id, rider_staff_id: 'S_D_RIDER', shift_id: 'SH_X', amount_minor, alert_id: `ALB_${settlement_id}`, business_date: date });
      return receivable_id;
    };
    const writeOff = (receivable_id: string, amount_minor: number) =>
      appendDelivery('RiderShortWrittenOff', receivable_id, { receivable_id, write_off_id: ulid(), rider_staff_id: 'S_D_RIDER', amount_minor, reason_code: 'unrecoverable', has_note: false, business_date: date });
    const closeAndStartAgain = () => {
      h.hub.clock.advance(60_000);
      h.hub.deps.writer.run((tx) => tx.append([{ stream_type: 'hub', stream_id: h.hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', schema_version: 1, payload: {}, occurred_at: h.hub.clock.branchNow(), actor_id: 'S_D_DISP', device_id: 'D_FIXTURE' }]));
      h.hub.clock.advance(60_000);
      openDay(h.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
      expect(engine().business_day!.business_date).toBe(date);
    };

    // day 1: a Rs 120 short written off; day 2: a Rs 410 short booked as owed (QA's DR-0002 / DR-0003)
    writeOff(book(settle(12_000), 12_000), 12_000);
    closeAndStartAgain();
    book(settle(41_000), 41_000);
    // day 3 (the open one, same date), nothing counted yet
    closeAndStartAgain();
    const before = q('S_D_RIDER');
    expect(before.statements).toBe(4); // 12r v0.10 §6.7: + 1
    // nothing short this day → short today 0 (the sheet shows no "Short today" line); he is listed by the earlier owed short
    const asad = before.body.data.riders.find((x) => x.staff_id === 'S_D_RIDER')!;
    expect(asad.short_today_minor).toBe(0);
    expect(asad).not.toHaveProperty('short_today_outcome');
    expect(asad.receivables).toEqual([{ receivable_id: 'RCV_STD2', kind: 'short', open_minor: 41_000, business_date: date }]);

    // a short this day is short today, alone, with its own outcome
    settle(6_500);
    const after = q('S_D_RIDER').body.data.riders.find((x) => x.staff_id === 'S_D_RIDER')!;
    expect(after).toMatchObject({ short_today_minor: 6_500, short_today_outcome: 'loss' });
  });

  it('[12 v1.8.1 SD-1; QA P9-57] a delivery carried from an earlier day of the SAME date keeps its date on the rider\'s cash; one of this day has none', async () => {
    const old = await placed();
    cookAndReady(old.order_id);
    const date = engine().business_day!.business_date;
    append(h.hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', payload: {} }]);
    h.hub.clock.advance(60_000);
    openDay(h.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
    expect(engine().business_day!.business_date).toBe(date);
    h.hub.clock.advance(60_000);
    const fresh = await placed();
    cookAndReady(fresh.order_id);
    ok(await dispatch([old.order_id, fresh.order_id]));
    const labels = new Map(q().body.data.riders[0]!.deliveries.map((d) => [d.order_id, d.token_label]));
    expect(labels.get(old.order_id)).toMatch(new RegExp(`^D\\d+ ${date}$`));
    expect(labels.get(fresh.order_id)).toMatch(/^D\d+$/);
  });

  it('settle-rider-cash only: a taker without it → 403; with it → 200', async () => {
    const taker = signInOn(h.hub, 'S_D_TAKE', deskDevice()) as unknown as Who;
    expect((await h.query(taker, 'rider-cash', {})).status).toBe(403);
    expect((await h.query(desk(), 'rider-cash', {})).status).toBe(200);
  });
});
