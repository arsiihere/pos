// ⚠️ 12 v1.5 §11 task 11a (design round): tests 63 (DR-3 tender), 65 (DR-5 area pause), 70 (DR-10 printable texts),
// 79 / 79b / 79c (DR-15 rider attendance; owner 12-Q45: marked in to be dispatched, no mark-out on an open trip).
// Real SubmitOrder / SetDeliveryAddress / DispatchTrip / SetDeliveryAreaPause / SetRiderAttendance calls.
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { builtInBillingDefaults, hubBilling, MIN_EFFECTIVE_FROM } from '../../src/billing/defaults';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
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
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment')]),
      role('R_D_BOSS', [grant('dispatch-delivery'), grant('take-order'), grant('pause-delivery-area')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_BOSS', 'R_D_BOSS'), person('S_D_RIDER', 'R_D_RIDER')],
  };
}

beforeEach(async () => {
  who.clear();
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
const who = new Map<string, Who>();
const on = (staff: string): Who =>
  who.get(staff) ??
  who.set(staff, signInOn(h.hub, staff, pairDevice(h.hub, { type: 'cashier_kiosk', name: `Counter ${staff}`, profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } })) as unknown as Who).get(staff)!;
const desk = () => on('S_D_DISP');
const boss = () => on('S_D_BOSS');

const submit = (delivery: Record<string, unknown>, by: Who = desk()) =>
  h.call(by, 'SubmitOrder', {
    order_id: ulid(),
    order_type: 'delivery',
    delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5', ...delivery },
    lines: [{ order_item_id: ulid(), item_id: FX.naan, quantity: 1 }],
  });
const attendance = (present: boolean, rider = 'S_D_RIDER', by: Who = desk()) => h.call(by, 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: rider, present });
const pause = (area_id: string, until_ms: number | null, by: Who = boss()) => h.call(by, 'SetDeliveryAreaPause', { area_id, until_ms });

describe('[12 v1.5 test 63, DR-3] tender at intake', () => {
  it('COD pays_with ≥ due is stored on the key; below due → 400 below_due; on prepaid → 400 cod_only', async () => {
    const r = ok(await submit({ pays_with_minor: 500_000 }));
    const order_id = (r.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
    expect(db().prepare('SELECT pays_with_minor FROM delivery_keys WHERE root_order_id = ?').pluck().get(order_id)).toBe(500_000);
    const low = await submit({ pays_with_minor: 1 });
    expect(low.status).toBe(400);
    expect(low.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'delivery.pays_with_minor', message: 'below_due' }] } });
    const pre = await submit({ pays_with_minor: 500_000, pay_plan: 'prepaid' });
    expect(pre.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'delivery.pays_with_minor', message: 'cod_only' }] } });
  });
});

// ⚠️ 02q QA P1-18 (money): the hub took a tender of the untaxed sum: "exact" at the door was short of the bill by the tax
describe('[12 DR-3] the tender covers the cash due with tax', () => {
  it.each([false, true])('prices include tax: %s — one rupee under the bill is below_due, the bill itself passes', async (included) => {
    const menu = { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig;
    const taxed = 'TC_16';
    const billing = builtInBillingDefaults({ currency_code: 'PKR', currency_exponent: 2 });
    const rows = (['cash', 'digital'] as const).flatMap((payment_class) => ['integrated', 'not_integrated'].map((integration_status) => ({ payment_class, integration_status, effective_from: MIN_EFFECTIVE_FROM, rate_bp: 1_600, ref: null })));
    const rules = hubBilling({ currency_code: 'PKR', tax_classes: [] } as unknown as BranchConfig).jurisdiction.rules.map((r) => ({ ...r, prices_include_tax: included }));
    const config = {
      ...menu,
      currency_code: 'PKR',
      tax_enabled: true,
      tax_classes: [{ tax_class_id: taxed, name: 'GST', rate_bp: 1_600 }],
      items: menu.items.map((i) => ({ ...i, tax_class_id: taxed })),
      delivery: { ...DELIVERY, charge_item: { ...DELIVERY.charge_item!, tax_class_id: taxed } },
      billing: {
        ...billing,
        payment_modes: billing.payment_modes.map((m) => ({ ...m, tax_rate_bp: 1_600 })),
        jurisdiction: { ...billing.jurisdiction, rules },
        tax_profiles: [{ tax_class_id: taxed, taxes: [{ seq: 1, tax_code: 'GST', label: 'GST', compound: false, rates: rows }] }],
      },
    } as unknown as BranchConfig;
    swapBranchConfig({ config, snapshotHash: 'e'.repeat(64), configVersion: menu.config_version, snapshotSchemaVersion: 4, appliedAt: h.hub.clock.branchNow() });
    const key = (r: Awaited<ReturnType<typeof submit>>) => `delivery:${(ok(r).events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id}`;
    const first = key(await submit({}));
    const due = keyCashDue(db(), [first]).get(first)!.cash_due_minor;
    const items = db().prepare("SELECT SUM(line_total_minor) FROM order_lines WHERE order_id = ? AND line_kind != 'deal_part'").pluck().get(first.slice('delivery:'.length)) as number;
    expect(due > items).toBe(!included);
    expect((await submit({ pays_with_minor: due - 100 })).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ message: 'below_due' }] } });
    expect((await submit({ pays_with_minor: due })).status).toBe(200);
  });
});

describe('[12 v1.5 test 65, DR-5] area pause', () => {
  it('pause → #1 and #5 refuse DELIVERY_AREA_PAUSED; after until_ms they pass with no event; lift passes; same value → changed false; 403 without the permission; audit rows', async () => {
    const now = h.hub.clock.branchNow();
    const until = now + 3_600_000;
    expect(ok(await pause('A1', until)).result).toEqual({ changed: true });
    expect(ok(await pause('A1', until)).result).toEqual({ changed: false });
    expect((await submit({})).error).toMatchObject({ code: 'DELIVERY_AREA_PAUSED', details: { area_id: 'A1', until_ms: until } });
    const other = ok(await submit({ area_id: 'A2' }));
    const root = (other.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
    expect((await h.call(desk(), 'SetDeliveryAddress', { order_id: root, area_id: 'A1', address_text: 'House 9' })).error).toMatchObject({ code: 'DELIVERY_AREA_PAUSED' });
    h.hub.clock.advance(3_600_001); // the pause ends by time, no event
    who.clear(); // the hour outlives the sessions: sign in again
    ok(await submit({}));
    ok(await pause('A1', h.hub.clock.branchNow() + 60_000));
    expect(ok(await pause('A1', null)).result).toEqual({ changed: true });
    ok(await submit({}));
    expect((await pause('A2', h.hub.clock.branchNow() + 60_000, desk())).status).toBe(403);
    expect((await pause('A1', h.hub.clock.branchNow() - 1)).error).toMatchObject({ code: 'PICKUP_TIME_INVALID', details: { reason: 'too_early' } });
    expect((await pause('NOPE', h.hub.clock.branchNow() + 60_000)).error).toMatchObject({ code: 'DELIVERY_AREA_INVALID' });
    expect(db().prepare("SELECT action FROM audit_entries WHERE action LIKE 'delivery_area_%' ORDER BY seq").pluck().all()).toEqual(['delivery_area_paused', 'delivery_area_paused', 'delivery_area_resumed']);
  });
});

describe('[12 v1.5 test 70, DR-10] printable texts', () => {
  it('Urdu address, landmark or new customer name on #1 → 400 not_printable at its path; on #5 the same', async () => {
    const at = async (delivery: Record<string, unknown>, path: string) =>
      expect((await submit(delivery)).error, path).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [expect.objectContaining({ path, message: 'not_printable' })] } });
    await at({ address_text: 'گلبرگ 3' }, 'delivery.address_text');
    await at({ landmark: 'مسجد کے پاس' }, 'delivery.landmark');
    await at({ customer_name: 'احمد' }, 'delivery.customer_name');
    const r = ok(await submit({}));
    const root = (r.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
    expect((await h.call(desk(), 'SetDeliveryAddress', { order_id: root, area_id: 'A2', address_text: 'گلبرگ' })).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [expect.objectContaining({ path: 'address_text', message: 'not_printable' })] } });
  });
});

describe('[⚠️ 12 v1.5 step-8 review F-m7; DR-10, DR-9] the order note and a known customer\'s typed name print too', () => {
  it('Urdu delivery note → not_printable; a known customer with an Urdu typed name → not_printable', async () => {
    const at = async (delivery: Record<string, unknown>, path: string) =>
      expect((await submit(delivery)).error, path).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [expect.objectContaining({ path, message: 'not_printable' })] } });
    await at({ note: 'گھنٹی مت بجائیں' }, 'delivery.note');
    ok(await submit({})); // the phone is now a known customer
    await at({ customer_name: 'احمد' }, 'delivery.customer_name');
  });

  it('QA 2026-12-20 bug 5: a refused Send logs its code and field path, never the typed text', async () => {
    await submit({ note: 'گھنٹی مت بجائیں' });
    const line = h.hub
      .logs()
      .split('\n')
      .filter((l) => l.includes('"msg":"request refused"'))
      .map((l) => JSON.parse(l) as { code?: string; paths?: string[]; issues?: unknown; request_id?: string; level?: number })
      .at(-1);
    expect(line).toMatchObject({ code: 'VALIDATION_FAILED', paths: ['delivery.note:not_printable'], level: 30 });
    expect(typeof line?.request_id).toBe('string');
    expect(h.hub.logs()).not.toContain('گھنٹی');
  });
});

describe('[12 v1.5 tests 79, 79b, 79c, DR-15, 12-Q45] rider attendance', () => {
  it('[79] in → row with in_since; in again → changed false; out → out_at; in after out → new in_since; non-rider → RIDER_INVALID; 403 without dispatch-delivery; audit rows', async () => {
    const t0 = h.hub.clock.branchNow();
    expect(ok(await attendance(true)).result).toEqual({ changed: true });
    expect(ok(await attendance(true)).result).toEqual({ changed: false });
    expect(db().prepare('SELECT in_since, out_at FROM rider_attendance').get()).toEqual({ in_since: t0, out_at: null });
    h.hub.clock.advance(60_000);
    ok(await attendance(false));
    expect(db().prepare('SELECT out_at FROM rider_attendance').pluck().get()).toBe(t0 + 60_000);
    expect(ok(await attendance(false)).result).toEqual({ changed: false });
    h.hub.clock.advance(60_000);
    ok(await attendance(true));
    expect(db().prepare('SELECT in_since, out_at FROM rider_attendance').get()).toEqual({ in_since: t0 + 120_000, out_at: null });
    expect((await attendance(true, 'S_D_DISP')).error).toMatchObject({ code: 'RIDER_INVALID' });
    expect((await attendance(true, 'S_D_RIDER', h.who('S_C_WAIT'))).status).toBe(403);
    expect(db().prepare("SELECT action FROM audit_entries WHERE action LIKE 'rider_marked_%' ORDER BY seq").pluck().all()).toEqual(['rider_marked_in', 'rider_marked_out', 'rider_marked_in']);
  });

  it('[79b] DispatchTrip of a rider not marked in → RIDER_NOT_IN; marked in → passes; marked out → RIDER_NOT_IN; a non-rider → RIDER_INVALID first', async () => {
    const send = async (rider = 'S_D_RIDER') => {
      const r = ok(await submit({}));
      const root = (r.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
      ready(root);
      return h.call(desk(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: rider, order_ids: [root] });
    };
    expect((await send()).error).toMatchObject({ code: 'RIDER_NOT_IN', details: { rider_staff_id: 'S_D_RIDER' } });
    expect((await send('S_D_DISP')).error).toMatchObject({ code: 'RIDER_INVALID' });
    ok(await attendance(true));
    ok(await send());
    expect(db().prepare("SELECT COUNT(*) FROM delivery_keys WHERE state = 'out'").pluck().get()).toBe(1);
  });

  it('[79c] mark out with an OUT key → RIDER_ON_TRIP with the open keys; after Came back → passes', async () => {
    ok(await attendance(true));
    const r = ok(await submit({}));
    const root = (r.events.find((e) => e.event_type === 'OrderPlaced')!.payload as { order_id: string }).order_id;
    ready(root);
    const trip_id = ulid();
    ok(await h.call(desk(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids: [root] }));
    expect((await attendance(false)).error).toMatchObject({ code: 'RIDER_ON_TRIP', details: { rider_staff_id: 'S_D_RIDER', open_keys: [root] } });
    ok(await h.call(desk(), 'MarkDeliveryCameBack', { order_id: root, trip_id, came_back_id: ulid(), reason: 'refused' }));
    expect(ok(await attendance(false)).result).toEqual({ changed: true });
  });

  it('[79] no open business day → BUSINESS_DAY_NOT_OPEN', async () => {
    await h.hub.close();
    who.clear();
    h = await startCustomers(); // a hub with no day opened
    await seedDirectory(h.hub, await directory());
    expect((await attendance(true)).error).toMatchObject({ code: 'BUSINESS_DAY_NOT_OPEN' });
  });
});

/** 03b's Ready at every point holding a live line of the order (as dispatch.int.test.ts). */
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
