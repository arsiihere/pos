// 12 v1.6 #8 SettleRider tests.
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { PIN } from '../helpers/fixtures';
import { meterCommand } from '../inventory/fixtures/meters';
import type { SnapshotBilling } from '@pos/events';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry } from '../../src/sync/branch-config-holder';
import { withModeTaxRates } from '../orders/fixtures';
import { fakeAdapter } from '../billing/fiscal/fake-adapter';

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
const keyRow = (order_id: string) => db().prepare('SELECT state, settled_via, settlement_id FROM delivery_keys WHERE root_order_id = ?').get(order_id) as { state: string; settled_via: string | null; settlement_id: string | null };
const count = (sql: string) => db().prepare(sql).pluck().get() as number;

describe('[12 test 25] [S-1 – S-4] SettleRider, exact: every unpaid key paid in cash and closed, one RiderSettled', () => {
  it('two COD keys out on one trip with a float: given = should → SETTLED via rider, invoices with no receipt, drawer delta = the float', async () => {
    await shift();
    const a = await bag();
    const b = await bag();
    const trip_id = ulid();
    ok(await dispatch([a.order_id, b.order_id], { trip_id, float_minor: 50_000 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id }));
    const should = due(a.order_id) + due(b.order_id) + 50_000;
    const jobs = count('SELECT COUNT(*) FROM bill_print_jobs');
    const r = ok(await settle({ order_ids: [a.order_id, b.order_id], trip_ids: [trip_id], given_minor: should }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    const types = r.events.map((e) => e.event_type);
    expect(types.filter((t) => t === 'DeliveryDelivered')).toHaveLength(1); // b was OUT
    expect(types.filter((t) => t === 'InvoiceIssued')).toHaveLength(2);
    expect(types.at(-1)).toBe('RiderSettled');
    const settled = r.events.at(-1)!.payload as Record<string, unknown>;
    expect(settled).toMatchObject({ rider_staff_id: 'S_D_RIDER', should_minor: should, given_minor: should, float_minor: 50_000, drawer_delta_minor: 50_000, short_minor: 0, extra_minor: 0, approval_alert_id: null });
    for (const k of [a, b]) expect(keyRow(k.order_id)).toMatchObject({ state: 'settled', settled_via: 'rider' });
    expect(count('SELECT COUNT(*) FROM bill_print_jobs')).toBe(jobs); // print_receipt: false
    const paid = r.events.filter((e) => e.event_type === 'PaymentAdded').map((e) => e.payload as Record<string, unknown>);
    expect(paid.every((p) => p['collected_by_staff_id'] === 'S_D_RIDER' && p['mode_id'] === 'cash')).toBe(true);
    expect(db().prepare('SELECT float_settlement_id FROM delivery_trips WHERE trip_id = ?').pluck().get(trip_id)).toBe(settled['settlement_id']);
  });
});

describe('[12 test 25] [S-4, 03c P-1] the settlement slip', () => {
  it('one settlement slip on the counter\'s bill printer — no receipt per delivery; rows, change money, should, gave, outcome, counted by', async () => {
    await shift();
    db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', 80, NULL, 0)").run();
    db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(dispatcher().deviceId);
    const a = await bag();
    const trip_id = ulid();
    ok(await dispatch([a.order_id], { trip_id, float_minor: 50_000 }));
    const jobs = () => db().prepare("SELECT json_extract(payload, '$.kind_label') AS kind, payload FROM print_jobs WHERE kind = 'document'").all() as Array<{ kind: string; payload: string }>;
    const before = jobs().length; // the rider slip of the dispatch
    const should = due(a.order_id) + 50_000;
    ok(await settle({ order_ids: [a.order_id], trip_ids: [trip_id], given_minor: should + 1_000 }));
    const after = jobs().slice(before);
    expect(after.map((j) => j.kind)).toEqual(['Settlement slip']);
    expect(db().prepare('SELECT COUNT(*) FROM bill_print_jobs').pluck().get()).toBe(0);
    const text = (JSON.parse(after[0]!.payload) as { doc: { blocks: Array<{ text?: string }> } }).doc.blocks.map((b) => b.text ?? '').join('\n');
    expect(text).toContain('RIDER CASH');
    expect(text).toMatch(/S_D_RIDER/);
    expect(text).toMatch(/Change money +Rs 500/);
    expect(text).toMatch(/EXTRA - IN THE DRAWER +Rs 10/);
    expect(text).toContain('Counted by S_D_DISP, Counter 1');
  });
});

describe('[12 tests 26 – 28] [S-6, S-7, S-8] a short asks a manager; approved as a loss or as owed', () => {
  it('short → { pending }, a rider_short request, nothing settled; the same rider again → DELIVERY_SETTLE_PENDING', async () => {
    await shift();
    const a = await bag();
    const trip_id = ulid();
    ok(await dispatch([a.order_id], { trip_id }));
    const should = due(a.order_id);
    const r = ok(await settle({ order_ids: [a.order_id], given_minor: should - 500, short_reason_code: 'lost', short_reason_note: 'dropped a note' }));
    const pending = (r.result as { pending: { alert_id: string } }).pending;
    expect(pending.alert_id).toBeTruthy();
    expect(r.events.map((e) => e.event_type)).not.toContain('InvoiceIssued');
    expect(keyRow(a.order_id).state).toBe('out');
    expect((await settle({ order_ids: [a.order_id], given_minor: should - 500, short_reason_code: 'lost' })).error).toMatchObject({ code: 'DELIVERY_SETTLE_PENDING', details: { alert_id: pending.alert_id } });
    // [test 29] [D-1 (a)] note_now: the reason note to the approver only, from delivery_texts, never stored on the alert
    type Row = { alert_id: string; can_answer: boolean; note_now?: string };
    const rows = async (who: Who) => ((await h.query(who, 'requests-to-answer', {})).body.data as { requests: Row[] }).requests.filter((x) => x.alert_id === pending.alert_id);
    expect(await rows(h.who('S_MGR'))).toEqual([expect.objectContaining({ can_answer: true, note_now: 'dropped a note' })]);
    for (const x of await rows(dispatcher())) expect(x).not.toHaveProperty('note_now'); // the requester
    expect(count(`SELECT COUNT(*) FROM alerts WHERE alert_id = '${pending.alert_id}' AND (details_json LIKE '%dropped a note%' OR values_json LIKE '%dropped a note%')`)).toBe(0);
  });

  it('a short without a reason code → VALIDATION_FAILED', async () => {
    await shift();
    const a = await bag();
    ok(await dispatch([a.order_id]));
    expect((await settle({ order_ids: [a.order_id], given_minor: 0 })).error?.code).toBe('VALIDATION_FAILED');
  });

  for (const owed of [false, true]) {
    it(`approved ${owed ? 'as owed → RiderShortBooked' : 'as a loss'}: the re-send with the approval settles; drawer delta = − short`, async () => {
      await shift();
      const a = await bag();
      ok(await dispatch([a.order_id]));
      const should = due(a.order_id);
      const given = should - 500;
      const first = ok(await settle({ order_ids: [a.order_id], given_minor: given, short_reason_code: 'change_given' }));
      const alert_id = (first.result as { pending: { alert_id: string } }).pending.alert_id;
      ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b, decision_values: { book_as_owed: owed } }));
      const r = ok(await settle({ order_ids: [a.order_id], given_minor: given, short_reason_code: 'change_given', short_approval_alert_id: alert_id }));
      expect(r.result).toMatchObject({ short_minor: 500, extra_minor: 0 });
      expect(r.events.find((e) => e.event_type === 'RiderSettled')!.payload).toMatchObject({ short_minor: 500, drawer_delta_minor: -500, approval_alert_id: alert_id });
      expect(r.events.some((e) => e.event_type === 'RiderShortBooked')).toBe(owed);
      if (owed) expect((r.result as { receivable_id?: string }).receivable_id).toBeTruthy();
      expect(keyRow(a.order_id)).toMatchObject({ state: 'settled', settled_via: 'rider' });
      // the approval is used once
      expect((await settle({ order_ids: [], given_minor: 0, short_approval_alert_id: alert_id })).error?.code).toBe('DELIVERY_PERMIT_INVALID');
    });
  }

  it('S-7: the approval with another given → DELIVERY_PERMIT_INVALID; after a refused-item comp changed the due → RIDER_SHORT_APPROVAL_STALE', async () => {
    await shift();
    const a = await bag();
    const trip_id = ulid();
    ok(await dispatch([a.order_id], { trip_id }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id }));
    const should = due(a.order_id);
    const first = ok(await settle({ order_ids: [a.order_id], given_minor: should - 500, short_reason_code: 'lost' }));
    const alert_id = (first.result as { pending: { alert_id: string } }).pending.alert_id;
    ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b, decision_values: { book_as_owed: false } }));
    expect((await settle({ order_ids: [a.order_id], given_minor: should - 400, short_reason_code: 'lost', short_approval_alert_id: alert_id })).error).toMatchObject({ code: 'DELIVERY_PERMIT_INVALID', details: { reason: 'changed' } });
    // the customer refused the naan (12-Q34); while the comp waits for a manager the key is not settleable (S-5)
    const comp = ok(await h.call(dispatcher(), 'CompLine', { order_item_id: a.line, units: 1, reason_code: 'quality' }));
    const comp_alert = comp.result!['alert_id'] as string | undefined;
    if (comp_alert !== undefined) {
      expect((await settle({ order_ids: [a.order_id], given_minor: should - 500, short_reason_code: 'lost', short_approval_alert_id: alert_id })).error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { blocker: 'comp_pending' } });
      ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id: comp_alert, decision: 'approve', method: 'pin', pin: PIN.b }));
    }
    const stale = await settle({ order_ids: [a.order_id], given_minor: should - 500, short_reason_code: 'lost', short_approval_alert_id: alert_id });
    expect(stale.error?.code, JSON.stringify(stale.error)).toBe('RIDER_SHORT_APPROVAL_STALE');
  });
});

describe('[12 test 58] [12-Q34] refused item: a manager-approved comp on a DELIVERED key lowers what the rider brings', () => {
  it('DELIVERED key, CompLine of one line approved → cash due lower, settle with no short; while the comp waits → comp_pending; the same comp on an OUT key → BILL_FROZEN', async () => {
    await shift();
    const a = await placed();
    const extra = await placed({ adds_to: a.order_id }); // a second line on the key, so the comp leaves something to pay
    ready(a.order_id);
    ready(extra.order_id);
    const trip_id = ulid();
    ok(await dispatch([a.order_id], { trip_id }));
    // OUT: the comp is refused (12-Q34, CH-5)
    expect((await h.call(dispatcher(), 'CompLine', { order_item_id: extra.line, units: 1, reason_code: 'quality' })).error).toMatchObject({ code: 'DELIVERY_BILL_FROZEN' });
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id }));
    const before = due(a.order_id);
    const comp = ok(await h.call(dispatcher(), 'CompLine', { order_item_id: extra.line, units: 1, reason_code: 'quality' }));
    const comp_alert = comp.result!['alert_id'] as string | undefined;
    if (comp_alert !== undefined) {
      expect((await settle({ order_ids: [a.order_id], given_minor: before })).error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { blocker: 'comp_pending' } });
      ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id: comp_alert, decision: 'approve', method: 'pin', pin: PIN.b }));
    }
    const after = due(a.order_id);
    expect(after).toBeLessThan(before);
    const r = ok(await settle({ order_ids: [a.order_id], given_minor: after }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect(keyRow(a.order_id).state).toBe('settled');
  });
});

describe('[12 tests 29, 30] [S-2, S-9] extra; a paid key and a fully comped key', () => {
  it('extra → recorded, in the drawer: drawer delta = + extra', async () => {
    await shift();
    const a = await bag();
    ok(await dispatch([a.order_id]));
    const should = due(a.order_id);
    const r = ok(await settle({ order_ids: [a.order_id], given_minor: should + 2_000 }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 2_000 });
    expect(r.events.at(-1)!.payload).toMatchObject({ drawer_delta_minor: 2_000, extra_minor: 2_000 });
  });

  it('a prepaid key paid before dispatch: due 0, marked Delivered, no payment and no invoice of its own', async () => {
    await shift();
    const a = await bag({ pay_plan: 'prepaid' });
    const m = keyCashDue(db(), [`delivery:${a.order_id}`]).get(`delivery:${a.order_id}`)!.dues_by_mode[0]!; // the key paid before dispatch
    ok(await h.call(dispatcher(), 'AddPayment', { bill_ref: { order_id: a.order_id }, split_no: 1, mode_id: m.mode_id, direction: 'in', amount_minor: m.due_minor, expected_due_minor: m.due_minor }));
    const b = keyCashDue(db(), [`delivery:${a.order_id}`]).get(`delivery:${a.order_id}`)!;
    ok(await h.call(dispatcher(), 'CloseSplit', { bill_ref: { order_id: a.order_id }, split_no: 1, expected_total_minor: b.total_minor }));
    ok(await dispatch([a.order_id]));
    const r = ok(await settle({ order_ids: [a.order_id], given_minor: 0 }));
    expect(r.events.map((e) => e.event_type)).toEqual(['DeliveryDelivered', 'RiderSettled']);
    expect(keyRow(a.order_id).state).toBe('settled');
  });
});

describe('[12 tests 31, 41, 46] [S-1, S-2, S-5] refusals; nothing written', () => {
  it('the rider settling himself → 403 own_request; a came-back key / another rider’s key → DELIVERY_NOT_SETTLEABLE; an id twice → SETTLEMENT_ALREADY_EXISTS', async () => {
    await shift();
    const a = await bag();
    const trip_id = ulid();
    ok(await dispatch([a.order_id], { trip_id }));
    const before = count('SELECT COUNT(*) FROM events');
    expect((await settle({ order_ids: [a.order_id], given_minor: 0, rider_staff_id: 'S_D_DISP' })).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'own_request' } });
    expect((await settle({ order_ids: [a.order_id], given_minor: due(a.order_id), rider_staff_id: 'S_D_RIDER2' })).error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { order_id: a.order_id, state: 'out' } });
    expect(count('SELECT COUNT(*) FROM events')).toBe(before);
    const settlement_id = ulid();
    ok(await settle({ settlement_id, order_ids: [a.order_id], given_minor: due(a.order_id) }));
    expect((await settle({ settlement_id, order_ids: [], given_minor: 0 })).error).toMatchObject({ code: 'SETTLEMENT_ALREADY_EXISTS', details: { settlement_id } });
    const c = await bag();
    const t2 = ulid();
    ok(await dispatch([c.order_id], { trip_id: t2 }));
    ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: c.order_id, trip_id: t2, came_back_id: ulid(), reason: 'refused' }));
    expect((await settle({ order_ids: [c.order_id], given_minor: 0 })).error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { order_id: c.order_id, state: 'came_back' } });
  });

  it('[41] a key with an open discount request → DELIVERY_NOT_SETTLEABLE { blocker: DISCOUNT_PENDING }', async () => {
    await shift();
    const a = await bag();
    ok(await h.call(dispatcher(), 'ApplyDiscount', { bill_ref: { order_id: a.order_id }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' }));
    db().prepare("UPDATE delivery_keys SET state = 'delivered', rider_staff_id = 'S_D_RIDER', trip_id = 'T_FIX' WHERE root_order_id = ?").run(a.order_id);
    expect((await settle({ order_ids: [a.order_id], given_minor: due(a.order_id) })).error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { order_id: a.order_id, blocker: 'DISCOUNT_PENDING' } });
  });

  // ⚠️ 05 v1.0.114 BD-5 (08e QA P9-75): what a rider's settle does with deliveries above the buyer details' amount
  it('[05 BD-5] above the amount: one Skip counts for its own delivery only, the other refuses the whole settle and nothing is written; the details go with their own bill; sent again → nothing twice', async () => {
    const entry = currentConfigEntry()!;
    const billing = (entry.config.billing ?? hubBilling(entry.config)) as SnapshotBilling;
    const rules = billing.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { threshold_minor: 100, accepted_types: [{ type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' }] } }));
    swapBranchConfig({ ...entry, config: { ...entry.config, billing: { ...billing, jurisdiction: { ...billing.jurisdiction, rules } } } });
    await shift();
    const a = await bag();
    const b = await bag();
    const trip_id = ulid();
    ok(await dispatch([a.order_id, b.order_id], { trip_id }));
    ok(await h.call(dispatcher(), 'WaiveBuyerId', { order_id: a.order_id }));
    const body = { settlement_id: ulid(), attempt_id: ulid(), order_ids: [a.order_id, b.order_id], given_minor: due(a.order_id) + due(b.order_id) };
    const before = count('SELECT COUNT(*) FROM events');
    expect((await settle(body)).error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { order_id: b.order_id, blocker: 'BUYER_ID_REQUIRED' } });
    expect(count('SELECT COUNT(*) FROM events')).toBe(before);
    for (const k of [a, b]) expect(keyRow(k.order_id).state).toBe('out');
    const buyers = [{ order_id: b.order_id, name: 'Test Buyer', tax_id: { type: 'NTN', value: '1234567' } }];
    const done = ok(await settle({ ...body, buyers }));
    expect(done.events.filter((e) => e.event_type === 'PaymentAdded')).toHaveLength(2);
    const invoiceOf = db().prepare('SELECT i.invoice_id FROM invoices i JOIN bills b ON b.bill_id = i.bill_id WHERE b.table_key = ?').pluck().get(`delivery:${b.order_id}`);
    expect(db().prepare('SELECT invoice_id, buyer_name FROM invoice_buyers').all()).toEqual([{ invoice_id: invoiceOf, buyer_name: 'Test Buyer' }]);
    const after = count('SELECT COUNT(*) FROM events');
    expect((await settle({ ...body, buyers })).error).toMatchObject({ code: 'SETTLEMENT_ALREADY_EXISTS' });
    expect(count('SELECT COUNT(*) FROM events')).toBe(after);
    expect(count('SELECT COUNT(*) FROM invoice_buyers')).toBe(1);
  });

  it('without an open drawer shift → SHIFT_NOT_OPEN', async () => {
    const a = await bag();
    db().prepare("UPDATE delivery_keys SET state = 'delivered', rider_staff_id = 'S_D_RIDER', trip_id = 'T_FIX' WHERE root_order_id = ?").run(a.order_id);
    expect((await settle({ order_ids: [a.order_id], given_minor: due(a.order_id) })).error?.code).toBe('SHIFT_NOT_OPEN');
  });
});

// ⚠️ lead condition 2026-12-20 (05 v1.0.97 B-1): every close path of 12 takes its number from `nextInvoiceNumber`, so
// a settle close and a zero-due settle close are never numbered below a restored floor.
function floorSale(sale: number): void {
  h.hub.clock.advance(1_000);
  const now = h.hub.clock.branchNow();
  h.hub.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'hub', stream_id: tx.branchId, event_type: 'AdvanceInvoiceNumbers', schema_version: 1, payload: { reason: 'restore', floors: { sale, credit: 0 } }, occurred_at: now, actor_id: 'S_ADMIN', device_id: 'hub' }]),
  );
}
const numbersOf = (r: { events: Array<{ event_type: string; payload: unknown }> }) => r.events.filter((e) => e.event_type === 'InvoiceIssued').map((e) => (e.payload as { number: number }).number);

describe('[05 B-1] [12 S-4, test 50] SettleRider invoice numbers stay above the floor', () => {
  it('a settle close of two keys after a restore floor of 5 000 → 5 001, 5 002', async () => {
    await shift();
    floorSale(5_000);
    const a = await bag();
    const b = await bag();
    ok(await dispatch([a.order_id, b.order_id]));
    const r = ok(await settle({ order_ids: [a.order_id, b.order_id], given_minor: due(a.order_id) + due(b.order_id) }));
    expect(numbersOf(r)).toEqual([5_001, 5_002]);
  });

  it('a zero-due (fully comped) key settled with no payment line → numbered above the floor', async () => {
    await shift();
    const a = await bag();
    const trip_id = ulid();
    ok(await dispatch([a.order_id], { trip_id }));
    ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id }));
    const comp = ok(await h.call(dispatcher(), 'CompLine', { order_item_id: a.line, units: 1, reason_code: 'quality' }));
    const comp_alert = comp.result!['alert_id'] as string | undefined;
    if (comp_alert !== undefined) ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id: comp_alert, decision: 'approve', method: 'pin', pin: PIN.b }));
    const d = keyCashDue(db(), [`delivery:${a.order_id}`]).get(`delivery:${a.order_id}`)!;
    floorSale(7_000);
    const r = ok(await settle({ order_ids: [a.order_id], given_minor: d.cash_due_minor }));
    expect(r.events.some((e) => e.event_type === 'PaymentAdded')).toBe(d.cash_due_minor > 0);
    expect(numbersOf(r)).toEqual([7_001]);
    expect(keyRow(a.order_id)).toMatchObject({ state: 'settled', settled_via: 'rider' });
  });
});

describe('[12 test 32] [S-11] SettleRider handler statements (no printer; exact; the append and its folds apart)', () => {
  it('n = 1 and n = 3 COD keys within ≤ 13 + 25n, pinned', async () => {
    await shift();
    const m = meterCommand(h.hub, 'settle-rider');
    const out: Record<string, number | undefined> = {};
    for (const [n, rider] of [[1, 'S_D_RIDER'], [3, 'S_D_RIDER2']] as const) {
      const ids: string[] = [];
      for (let i = 0; i < n; i += 1) ids.push((await bag()).order_id);
      ok(await dispatch(ids, { rider }));
      const should = ids.reduce((a, id) => a + due(id), 0);
      ok(await settle({ order_ids: ids, given_minor: should, rider_staff_id: rider }));
      out[`n=${n}`] = m.handler;
    }
    expect(out['n=1']!).toBeLessThanOrEqual(13 + 25);
    expect(out['n=3']!).toBeLessThanOrEqual(13 + 75);
    expect(out).toEqual({ 'n=1': 26, 'n=3': 56 }); // 11 + 15n (12r v0.10 DP-11: + 1, the open door payments; v0.9 RC-8: + 1, his came-back bags and free extra) measured (05 v1.0.97 B-1: + the floor read per close)
  });
});

// ⚠️ 12 v1.6 FB-D1 (05 v1.0.101 FB-1, owner 2026-12-20), test 41b: `SettleRider { fiscalize }` — one choice per settle,
// passed to every key's inner close; `false` over a Final-with-PRA default needs close-bill-system-only (else 403,
// nothing written); `true` where not available → 422 FISCAL_NOT_AVAILABLE; numbers stay above the floor.
const FAKE = fakeAdapter({ key: 'FAKE', ordering: 'strict_per_pos_id', credentialNames: ['token'] });
/** The applied config on the fake adapter: switched in 2000, delivery fiscalized (Final with PRA by default). */
function fiscalBranch(): void {
  registerFiscalAdapter(noneAdapter);
  registerFiscalAdapter(FAKE);
  const cur = currentConfigEntry()!;
  const hb = hubBilling(cur.config);
  const billing = {
    ...hb.settings,
    jurisdiction_id: 'TEST-J',
    payment_modes: hb.settings.payment_modes.map((m) => ({ ...m, authority_codes: [{ adapter_key: 'FAKE', code: '1' }] })),
    receipt: { ...hb.settings.receipt, tax_registrations: [{ code: 'NTN', number: '1234567' }] },
    fiscal: {
      ...hb.settings.fiscal,
      pos_ids: [{ pos_id: 'POS-1', label: 'Counter' }],
      default_pos_id: 'POS-1',
      switched_at: '2000-01-01T00:00:00.000Z',
      fiscalize_by_order_type: { ...hb.settings.fiscal.fiscalize_by_order_type, delivery: true },
    },
    jurisdiction: {
      ...hb.jurisdiction,
      jurisdiction_id: 'TEST-J',
      adapter_key: 'FAKE',
      rules: hb.jurisdiction.rules.map((r) => ({ ...r, receipt: { fiscal_number_label: 'TEST fiscal no.', tax_reg_labels: [{ code: 'NTN', label: 'NTN' }], show_qr: false, qr_url_template: null, buyer_id_on_receipt: false } })),
    },
    tax_profiles: hb.tax_profiles.map((p) => ({ tax_class_id: p.tax_profile_id, taxes: p.taxes.map((x) => ({ ...x, rates: [...x.rates] })) })),
  } as SnapshotBilling;
  swapBranchConfig({ ...cur, config: withModeTaxRates({ ...cur.config, billing }) });
}
/** close-bill-system-only added to the dispatcher's role (a third directory seed). */
async function grantSystemOnly(): Promise<void> {
  const d = await directory();
  await seedDirectory(h.hub, { ...d, directory_version: d.directory_version + 1, roles: d.roles.map((r) => (r.role_id === 'R_D_DISP' ? { ...r, permissions: [...r.permissions, grant('close-bill-system-only')] } : r)) });
}
/** ⚠️ 05 v1.0.103 FB-13: the dispatcher asks a manager (requires_approval); S_MGR's roles hold the key allowed. */
async function askSystemOnly(): Promise<void> {
  const d = await directory();
  const mgr = d.staff.find((x) => x.staff_id === 'S_MGR')!.role_ids;
  const ask = { permission: 'close-bill-system-only', grant_type: 'requires_approval' as const, approver_role_id: mgr[0] ?? null, approver_role_ids: mgr, scope: 'branch' as const };
  await seedDirectory(h.hub, {
    ...d,
    directory_version: d.directory_version + 1,
    roles: d.roles.map((r) =>
      r.role_id === 'R_D_DISP' ? { ...r, permissions: [...r.permissions, ask] } : mgr.includes(r.role_id) ? { ...r, permissions: [...r.permissions, grant('close-bill-system-only')] } : r,
    ),
  } as DirectoryInput);
}
const fiscalOf = (r: { events: Array<{ event_type: string; payload: unknown }> }) =>
  r.events.filter((e) => e.event_type === 'InvoiceIssued').map((e) => (e.payload as { fiscal: { required: boolean; choice?: string; override?: true } }).fiscal);

describe('[12 test 41b] [FB-D1, 05 FB-1] SettleRider { fiscalize }', () => {
  afterEach(() => resetFiscalAdapters());

  it('absent → each key Final with PRA by its default; fiscalize: false without the permission → 403, nothing written', async () => {
    fiscalBranch();
    await shift();
    const a = await bag();
    ok(await dispatch([a.order_id]));
    const invoices = count('SELECT COUNT(*) FROM invoices');
    const no = await settle({ order_ids: [a.order_id], given_minor: due(a.order_id), fiscalize: false });
    expect(no.status).toBe(403);
    expect(no.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'close-bill-system-only' } });
    expect(count('SELECT COUNT(*) FROM invoices')).toBe(invoices);
    expect(keyRow(a.order_id).state).not.toBe('settled');
    const r = ok(await settle({ order_ids: [a.order_id], given_minor: due(a.order_id) }));
    expect(fiscalOf(r)).toEqual([expect.objectContaining({ required: true, choice: 'authority' })]);
  });

  it('fiscalize: false with the permission → every key System only, override; numbered above the floor', async () => {
    fiscalBranch();
    await grantSystemOnly();
    await shift();
    floorSale(7_000);
    const a = await bag();
    const b = await bag();
    ok(await dispatch([a.order_id, b.order_id]));
    const r = ok(await settle({ order_ids: [a.order_id, b.order_id], given_minor: due(a.order_id) + due(b.order_id), fiscalize: false }));
    expect(fiscalOf(r)).toEqual([expect.objectContaining({ required: false, choice: 'system_only', override: true }), expect.objectContaining({ required: false, choice: 'system_only', override: true })]);
    expect(numbersOf(r)).toEqual([7_001, 7_002]);
  });

  it('fiscalize: true at a branch with no authority → 422 FISCAL_NOT_AVAILABLE, nothing written', async () => {
    await shift();
    const a = await bag();
    ok(await dispatch([a.order_id]));
    const invoices = count('SELECT COUNT(*) FROM invoices');
    const r = await settle({ order_ids: [a.order_id], given_minor: due(a.order_id), fiscalize: true });
    expect(r.status).toBe(422);
    expect(r.error).toMatchObject({ code: 'FISCAL_NOT_AVAILABLE' });
    expect(count('SELECT COUNT(*) FROM invoices')).toBe(invoices);
  });
});

describe('[05 v1.0.103 FB-t11] [FB-13 (1)] SettleRider { fiscalize: false } asks a manager once per settle', () => {
  afterEach(() => resetFiscalAdapters());

  it('ask → pending, nothing settled; approve → the settle with the permit, every key System only; used once', async () => {
    fiscalBranch();
    await askSystemOnly();
    await shift();
    const a = await bag();
    const b = await bag();
    ok(await dispatch([a.order_id, b.order_id]));
    const settlement_id = ulid();
    const given = due(a.order_id) + due(b.order_id);
    const invoices = count('SELECT COUNT(*) FROM invoices');
    const first = ok(await settle({ settlement_id, order_ids: [a.order_id, b.order_id], given_minor: given, fiscalize: false }));
    const alert_id = (first.result as { pending: { alert_id: string } }).pending.alert_id;
    expect(count('SELECT COUNT(*) FROM invoices')).toBe(invoices);
    expect(keyRow(a.order_id).state).toBe('out');
    const req = db().prepare('SELECT kind, values_json, dedupe_key FROM alerts WHERE alert_id = ?').get(alert_id) as { kind: string; values_json: string; dedupe_key: string };
    expect(req).toMatchObject({ kind: 'close_system_only', dedupe_key: `close_system_only:settle:${settlement_id}` });
    expect(JSON.parse(req.values_json)).toEqual({ settlement_id, rider_staff_id: 'S_D_RIDER', order_ids: [a.order_id, b.order_id] });
    // not answered yet → 403
    expect((await settle({ settlement_id, order_ids: [a.order_id, b.order_id], given_minor: given, fiscalize: false, approval_alert_id: alert_id })).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'close-bill-system-only', grant: 'requires_approval' } });
    ok(await h.call(h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b }));
    const r = ok(await settle({ settlement_id, order_ids: [a.order_id, b.order_id], given_minor: given, fiscalize: false, approval_alert_id: alert_id }));
    expect(fiscalOf(r)).toEqual([expect.objectContaining({ required: false, choice: 'system_only', override: true }), expect.objectContaining({ required: false, choice: 'system_only', override: true })]);
    expect(keyRow(a.order_id).state).toBe('settled');
    // a second settle with the same permit (another settlement) → 403
    const c = await bag();
    ok(await dispatch([c.order_id]));
    expect((await settle({ order_ids: [c.order_id], given_minor: due(c.order_id), fiscalize: false, approval_alert_id: alert_id })).error).toMatchObject({ code: 'PERMISSION_DENIED' });
  });
});

