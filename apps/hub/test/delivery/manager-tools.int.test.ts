// The cooked half of D-5 (tests 18, 18b: 04 VoidItems of every line, charge line disposition `none`) waits for 04 row V-1.
// ⚠️ 12 v1.4 §3.3 Additions, §3.4 CR-4 / CH-2, §3.7 D-4, §6.1 #6 SetDeliveryCharge, #7 RequestBlacklistedCod, §6.2
// permits; §10 tests 3, 24, 59, 60 and the CH-2 lock order; §11 task 8c. Real commands over HTTP; a point's Ready is
// appended as 03b's ReadyToServe; "paid" = an order of the key billed (orders.billed_at, BL-0 (c)).
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { PIN } from '../helpers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { append } from '../kds/fixtures';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
  // A2: 250 under Rs 50 of root lines, else free (CR-3: the root's lines only)
  charge_rules: [
    { rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: 5_000, charge_minor: 25_000 },
    { rule_id: 'R2', area_id: 'A2', min_amount_minor: 5_000, max_amount_minor: null, charge_minor: 0 },
  ],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

let h: CustomersHub;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: Array<ReturnType<typeof grant> | Record<string, unknown>>) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  const ask = (permission: string) => ({ permission, grant_type: 'requires_approval' as const, approver_role_id: 'R_D_DISP', approver_role_ids: ['R_D_DISP'], scope: 'branch' as const });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('deliver-orders'), grant('blacklist-customer'), grant('remove-service-charge')]),
      role('R_D_CASH', [grant('take-order'), ask('remove-service-charge')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
      role('R_D_DISPONLY', [grant('dispatch-delivery')]), // ⚠️ 12-Q49 test 66b: the Delivery screen by dispatch-delivery alone
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_CASH', 'R_D_CASH'), person('S_D_CASH2', 'R_D_CASH'), person('S_D_RIDER', 'R_D_RIDER'), person('S_D_DISPONLY', 'R_D_DISPONLY')],
  } as DirectoryInput;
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
const dispatcher = (): Who =>
  (dispatcherWho ??= signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } })) as unknown as Who);
let seq = 0;

async function placed(o: { pay_plan?: 'cod' | 'prepaid'; adds_to?: string; area_id?: string; phone?: string; by?: Who; override?: string } = {}) {
  seq += 1;
  const order_id = ulid();
  const line = `MT${seq}`;
  const delivery = { phone: o.phone ?? '03001234567', customer_name: 'Ahmed Raza', pay_plan: o.pay_plan ?? 'cod', area_id: o.area_id ?? 'A1', address_text: 'House 5', ...(o.override === undefined ? {} : { cod_override_alert_id: o.override }) };
  const payload =
    o.adds_to === undefined
      ? { order_id, order_type: 'delivery', delivery, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] }
      : { order_id, order_type: 'delivery', adds_to_order_id: o.adds_to, lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }] };
  return { order_id, line, reply: await h.call(o.by ?? dispatcher(), 'SubmitOrder', payload) };
}
async function root(o: Parameters<typeof placed>[0] = {}) {
  const d = await placed(o);
  ok(d.reply);
  return d;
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
// ⚠️ 12 v1.5 R-1 (owner 12-Q45): a rider is marked in (DR-15 #15) before he is dispatched
const dispatch = async (order_ids: string[], trip_id = ulid()) => {
  ok(await h.call(dispatcher(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true }));
  return h.call(dispatcher(), 'DispatchTrip', { trip_id, rider_staff_id: 'S_D_RIDER', order_ids });
};
const billed = (order_id: string) => {
  db().prepare('UPDATE orders SET billed_at = 1 WHERE order_id = ?').run(order_id);
  db().prepare('UPDATE delivery_orders SET billed = 1 WHERE order_id = ?').run(order_id);
};
const chargeLine = (order_id: string) => db().prepare("SELECT order_item_id, line_total_minor, unit_price_minor FROM order_lines WHERE order_id = ? AND item_id = 'IT_DELIVERY'").get(order_id) as { order_item_id: string; line_total_minor: number; unit_price_minor: number } | undefined;
const setCharge = (who: Who, order_id: string, amount_minor: number, reason = 'Regular customer') => h.call(who, 'SetDeliveryCharge', { order_id, note_id: ulid(), amount_minor, reason });

describe('[12 #6, CH-2] SetDeliveryCharge', () => {
  it('a manager sets the charge: LinePriceSet manager with the note id, the reason in delivery_texts only, the line re-priced, audited; the same amount → changed false', async () => {
    const d = await root();
    const note_id = ulid();
    const r = ok(await h.call(dispatcher(), 'SetDeliveryCharge', { order_id: d.order_id, note_id, amount_minor: 5_000, reason: 'Regular customer' }));
    expect(r.result).toEqual({ changed: true });
    const line = chargeLine(d.order_id)!;
    expect(r.events).toMatchObject([{ event_type: 'LinePriceSet', stream_id: d.order_id, payload: { order_item_id: line.order_item_id, price_minor: 5_000, reason: 'manager', note_id } }]);
    expect(line).toMatchObject({ line_total_minor: 5_000, unit_price_minor: 5_000 });
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'charge_reason'").pluck().get(note_id)).toBe('Regular customer');
    expect(JSON.stringify(r.events)).not.toContain('Regular customer');
    expect(db().prepare("SELECT action, amount_minor, order_id FROM audit_entries WHERE action = 'delivery_charge_set'").all()).toEqual([{ action: 'delivery_charge_set', amount_minor: 5_000, order_id: d.order_id }]);
    expect(ok(await setCharge(dispatcher(), d.order_id, 5_000)).result).toEqual({ changed: false });
  });

  it('lock order: OUT → BILL_FROZEN; billed → CHARGE_LOCKED; comped charge → CHARGE_LOCKED; not a delivery → ORDER_NOT_DELIVERY; reason over 100 → 400', async () => {
    const o = await root();
    ready(o.order_id);
    ok(await dispatch([o.order_id]));
    expect((await setCharge(dispatcher(), o.order_id, 0)).error).toMatchObject({ code: 'DELIVERY_BILL_FROZEN', details: { state: 'out' } });
    const p = await root();
    billed(p.order_id);
    expect((await setCharge(dispatcher(), p.order_id, 0)).error).toMatchObject({ code: 'DELIVERY_CHARGE_LOCKED' });
    expect((await setCharge(dispatcher(), p.order_id, 0)).error!.details).toEqual({ order_id: p.order_id }); // §9: `{ order_id }` (review F-m4)
    const c = await root();
    db().prepare('UPDATE order_lines SET comped_units = 1 WHERE order_item_id = ?').run(chargeLine(c.order_id)!.order_item_id);
    expect((await setCharge(dispatcher(), c.order_id, 0)).error).toMatchObject({ code: 'DELIVERY_CHARGE_LOCKED' });
    expect((await setCharge(dispatcher(), c.order_id, 0)).error!.details).toEqual({ order_id: c.order_id }); // §9: `{ order_id }` (review F-m4)
    expect((await setCharge(dispatcher(), 'NOPE', 0)).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
    expect((await setCharge(dispatcher(), c.order_id, 0, 'x'.repeat(101))).status).toBe(400);
  });

  it('[12 v1.4 #6, 12-Q39 owner 2026-12-20] CANCELLED → CHARGE_LOCKED; SETTLED → CHARGE_LOCKED; no event, no audit', async () => {
    const c = await root();
    ok(await h.call(dispatcher(), 'RemoveItems', { order_id: c.order_id, lines: [{ order_item_id: c.line }, { order_item_id: chargeLine(c.order_id)!.order_item_id }] }));
    expect((await setCharge(dispatcher(), c.order_id, 0)).error).toMatchObject({ code: 'DELIVERY_CHARGE_LOCKED' });
    expect((await setCharge(dispatcher(), c.order_id, 0)).error!.details).toEqual({ order_id: c.order_id }); // §9: `{ order_id }` (review F-m4)
    // SETTLED is reached by SettleRider (#8, task 10); the key's state is set directly until then.
    const s = await root();
    db().prepare("UPDATE delivery_keys SET state = 'settled' WHERE root_order_id = ?").run(s.order_id);
    expect((await setCharge(dispatcher(), s.order_id, 0)).error).toMatchObject({ code: 'DELIVERY_CHARGE_LOCKED' });
    expect((await setCharge(dispatcher(), s.order_id, 0)).error!.details).toEqual({ order_id: s.order_id }); // §9: `{ order_id }` (review F-m4)
    expect(db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action = 'delivery_charge_set'").pluck().get()).toBe(0);
  });

  it('[37, review F-2] note_id reused under a new command_id: same order → changed false, nothing written; another order → DELIVERY_ID_ALREADY_EXISTS; no 500', async () => {
    const a = await root();
    const b = await root();
    const note_id = ulid();
    ok(await h.call(dispatcher(), 'SetDeliveryCharge', { order_id: a.order_id, note_id, amount_minor: 5_000, reason: 'Regular customer' }));
    const same = ok(await h.call(dispatcher(), 'SetDeliveryCharge', { order_id: a.order_id, note_id, amount_minor: 4_000, reason: 'Other words' }));
    expect(same.result).toEqual({ changed: false });
    expect(same.events).toEqual([]);
    expect(chargeLine(a.order_id)).toMatchObject({ line_total_minor: 5_000 });
    const r = await h.call(dispatcher(), 'SetDeliveryCharge', { order_id: b.order_id, note_id, amount_minor: 4_000, reason: 'Regular customer' });
    expect(r.error).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', details: { field: 'note_id', id: note_id } });
    expect(chargeLine(b.order_id)!.line_total_minor).not.toBe(4_000);
    expect(db().prepare("SELECT text FROM delivery_texts WHERE subject_id = ? AND field = 'charge_reason'").pluck().get(note_id)).toBe('Regular customer');
  });

  it('a requires_approval grant of remove-service-charge → 403 (allowed only); without the permission → 403', async () => {
    const d = await root();
    expect((await setCharge(h.who('S_D_CASH'), d.order_id, 0)).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { grant: 'requires_approval' } });
    expect((await setCharge(h.who('S_C_WAIT'), d.order_id, 0)).status).toBe(403);
  });
});

describe('[12 test 3, 59, §3.3 Additions] additions to a delivery', () => {
  it('[3] WAITING unpaid: same key and token, no charge line; dispatch needs its Ready and serves it; COLLECT includes it; a CR-4 re-run counts the root only', async () => {
    const d = await root({ area_id: 'A2' }); // naan Rs 30 < Rs 50 → 250
    const add = ok((await placed({ adds_to: d.order_id })).reply);
    const addId = add.events.find((e) => e.event_type === 'OrderPlaced')!.stream_id;
    const rows = db().prepare('SELECT order_id, table_key, token FROM orders WHERE order_id IN (?, ?) ORDER BY order_id = ? DESC').all(d.order_id, addId, d.order_id) as Array<{ table_key: string; token: number }>;
    expect(rows[1]).toMatchObject({ table_key: rows[0]!.table_key, token: rows[0]!.token });
    expect(chargeLine(addId)).toBeUndefined();
    // the address change re-runs the charge over the root's lines only: still 250 (root Rs 30; with the addition it would be 60 → free)
    expect(ok(await h.call(dispatcher(), 'SetDeliveryAddress', { order_id: d.order_id, area_id: 'A2', address_text: 'House 6' })).result).toEqual({ changed: true, charge_minor: 25_000 });
    ready(d.order_id);
    expect((await dispatch([d.order_id])).error).toMatchObject({ details: { reason: 'not_ready' } });
    ready(addId);
    db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', 80, NULL, 0)").run();
    db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(dispatcher().deviceId);
    const r = ok(await dispatch([d.order_id]));
    const served = r.events.filter((e) => e.event_type === 'ItemServed').map((e) => e.stream_id);
    expect(new Set(served)).toEqual(new Set([d.order_id, addId]));
    const slip = db().prepare("SELECT payload FROM print_jobs WHERE kind = 'document' AND json_extract(payload, '$.kind_label') = 'Rider slip'").pluck().get() as string;
    const text = (JSON.parse(slip) as { doc: { blocks: Array<{ text?: string }> } }).doc.blocks.map((b) => b.text ?? '').join('\n');
    // naan 30 + naan 30 + charge 250 = Rs 310
    expect(text).toContain('Rs 310');
  });

  it('[3] an addition when OUT, DELIVERED or CAME_BACK → NOT_EDITABLE', async () => {
    for (const end of ['out', 'delivered', 'came_back'] as const) {
      const d = await root();
      ready(d.order_id);
      const trip_id = ulid();
      ok(await dispatch([d.order_id], trip_id));
      if (end === 'delivered') ok(await h.call(dispatcher(), 'MarkDeliveryDelivered', { order_id: d.order_id, trip_id }));
      if (end === 'came_back') ok(await h.call(dispatcher(), 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason: 'refused' }));
      expect((await placed({ adds_to: d.order_id })).reply.error, end).toMatchObject({ code: 'DELIVERY_NOT_EDITABLE', details: { state: end } });
    }
  });

  it('[59] an addition to a paid WAITING key → NOT_EDITABLE; a new delivery for the same phone is accepted and shares the trip', async () => {
    const d = await root();
    billed(d.order_id);
    expect((await placed({ adds_to: d.order_id })).reply.error).toMatchObject({ code: 'DELIVERY_NOT_EDITABLE', details: { state: 'paid' } });
    const again = await root({ phone: '03001234567' });
    ready(again.order_id);
    // the paid COD key travels too (R-2: paid is fine for COD)
    ready(d.order_id);
    const trip_id = ulid();
    ok(await dispatch([d.order_id, again.order_id], trip_id));
    expect(db().prepare('SELECT DISTINCT trip_id FROM delivery_keys WHERE root_order_id IN (?, ?)').pluck().all(d.order_id, again.order_id)).toEqual([trip_id]);
  });
});

describe('[12 test 24, #7, §6.2] the blacklisted COD permit', () => {
  const answer = (alert_id: string, decision: 'approve' | 'reject') => h.call(h.listed('S_D_DISP'), 'AnswerRequest', { alert_id, decision, method: 'pin', pin: PIN.a });
  async function blacklisted(phone = '03215555555'): Promise<string> {
    const first = ok((await placed({ phone, pay_plan: 'prepaid' })).reply);
    const customer_id = (first.events.find((e) => e.event_type === 'OrderCustomerLinked')!.payload as { customer_id: string }).customer_id;
    ok(await h.call(h.listed('S_C_MGR'), 'BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'refused' }));
    return customer_id;
  }

  it('not blacklisted → needed false; blacklisted → the request to blacklist-customer holders, masked name, no phone; again → PERMIT_PENDING; approve → COD placed once with BlacklistedCodUsed, then used', async () => {
    const cash = h.who('S_D_CASH');
    const plain = ok((await placed({ phone: '03007777777' })).reply);
    const plain_id = (plain.events.find((e) => e.event_type === 'OrderCustomerLinked')!.payload as { customer_id: string }).customer_id;
    expect(ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id: plain_id })).result).toEqual({ needed: false });
    expect((await h.call(cash, 'RequestBlacklistedCod', { customer_id: 'NOPE' })).error).toMatchObject({ code: 'CUSTOMER_NOT_FOUND' });

    const customer_id = await blacklisted();
    const r = ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id }));
    const pending = r.result!['pending'] as { alert_id: string; sent_to: string[] };
    expect(pending.sent_to).toContain('S_D_DISP');
    const raised = r.events.find((e) => e.event_type === 'AlertRaised')!.payload as { kind: string; values: unknown; details: Record<string, unknown> };
    expect(raised).toMatchObject({ kind: 'blacklisted_cod', values: { customer_id, requester_id: 'S_D_CASH' }, details: { identifier: 'A•••', quantity: 1, reason: 'refused' } });
    expect(JSON.stringify(r.events)).not.toContain('03215555555');
    expect(JSON.stringify(r.events)).not.toContain('Ahmed Raza');
    expect((await h.call(cash, 'RequestBlacklistedCod', { customer_id })).error).toMatchObject({ code: 'DELIVERY_PERMIT_PENDING', details: { alert_id: pending.alert_id } });

    // not yet answered → not_approved
    expect((await placed({ phone: '03215555555', by: cash, override: pending.alert_id })).reply.error).toMatchObject({ code: 'DELIVERY_PERMIT_INVALID', details: { alert_id: pending.alert_id, reason: 'not_approved' } });
    ok(await answer(pending.alert_id, 'approve'));
    // another requester's permit
    expect((await placed({ phone: '03215555555', by: h.who('S_D_CASH2'), override: pending.alert_id })).reply.error).toMatchObject({ details: { reason: 'other_requester' } });
    const used = ok((await placed({ phone: '03215555555', by: cash, override: pending.alert_id })).reply);
    const order_id = used.events.find((e) => e.event_type === 'OrderPlaced')!.stream_id;
    expect(used.events.find((e) => e.event_type === 'BlacklistedCodUsed')!.payload).toEqual({ alert_id: pending.alert_id, order_id });
    expect((await placed({ phone: '03215555555', by: cash, override: pending.alert_id })).reply.error).toMatchObject({ details: { reason: 'used' } });
  });

  it('[12 v1.5 DR-13, test 73] the card carries the newest 2 open entries { reason, at }, newest first; AlertRaised v11', async () => {
    const cash = h.who('S_D_CASH');
    const customer_id = await blacklisted();
    const first = h.hub.clock.branchNow();
    h.hub.clock.advance(60_000);
    ok(await h.call(h.listed('S_C_MGR'), 'BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'not_found' }));
    const second = h.hub.clock.branchNow();
    h.hub.clock.advance(60_000);
    ok(await h.call(h.listed('S_C_MGR'), 'BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'fake_order' }));
    const third = h.hub.clock.branchNow();
    const r = ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id }));
    const raised = r.events.find((e) => e.event_type === 'AlertRaised')!;
    expect((raised.payload as { details: unknown }).details).toEqual({
      identifier: 'A•••',
      quantity: 3,
      reason: 'fake_order',
      entries: [{ reason: 'fake_order', at: third }, { reason: 'not_found', at: second }],
    });
    expect(first).toBeLessThan(second);
    const version = h.hub.deps.db.prepare("SELECT schema_version FROM events WHERE event_type = 'AlertRaised' ORDER BY seq DESC LIMIT 1").pluck().get();
    expect(version).toBe(13); // ⚠️ 05 v1.0.103 FB-13: v12 (raised at the latest); ⚠️ 03b v1.0.55 KR4-5: v13
  });

  it('[12 v1.6 #7 test 24b, owner 12-Q51] the card shows the amount: the counter\'s cart total before the order; with order_id the D-number and the hub\'s own cash due', async () => {
    const cash = h.who('S_D_CASH');
    const customer_id = await blacklisted();
    const withAmount = ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id, amount: 97_000 }));
    const d1 = (withAmount.events.find((e) => e.event_type === 'AlertRaised')!.payload as { details: Record<string, unknown> }).details;
    expect(d1).toMatchObject({ identifier: 'A•••', amount: 97_000 });
    ok(await h.call(cash, 'WithdrawRequest', { alert_id: (withAmount.result!['pending'] as { alert_id: string }).alert_id }));
    // an existing delivery of the customer: identifier "D<token> · masked", amount = keyCashDue (payload amount ignored)
    const order = (h.hub.deps.db.prepare("SELECT o.order_id, o.token, k.bill_key FROM orders o JOIN delivery_keys k ON k.root_order_id = o.order_id JOIN customer_orders c ON c.order_id = o.order_id WHERE c.customer_id = ? ORDER BY o.token LIMIT 1").get(customer_id)) as { order_id: string; token: number; bill_key: string };
    const due = keyCashDue(h.hub.deps.db, [order.bill_key]).get(order.bill_key)!.cash_due_minor;
    expect(due).toBeGreaterThan(0);
    const onOrder = ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id, order_id: order.order_id, amount: 1 }));
    const d2 = (onOrder.events.find((e) => e.event_type === 'AlertRaised')!.payload as { details: Record<string, unknown> }).details;
    expect(d2).toMatchObject({ identifier: `D${order.token} · A•••`, amount: due });
    ok(await h.call(cash, 'WithdrawRequest', { alert_id: (onOrder.result!['pending'] as { alert_id: string }).alert_id }));
    expect((await h.call(cash, 'RequestBlacklistedCod', { customer_id, order_id: 'NOPE' })).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
  });

  it('a rejected request → not_approved; a permit of another business day → expired; another customer’s permit → not_approved', async () => {
    const cash = h.who('S_D_CASH');
    const customer_id = await blacklisted();
    const a = (ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id })).result!['pending'] as { alert_id: string }).alert_id;
    ok(await answer(a, 'reject'));
    expect((await placed({ phone: '03215555555', by: cash, override: a })).reply.error).toMatchObject({ details: { reason: 'not_approved' } });
    const b = (ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id })).result!['pending'] as { alert_id: string }).alert_id;
    ok(await answer(b, 'approve'));
    const other = await blacklisted('03216666666');
    expect((await placed({ phone: '03216666666', by: cash, override: b })).reply.error).toMatchObject({ details: { reason: 'not_approved' } });
    expect(other).not.toBe(customer_id);
    db().prepare("UPDATE delivery_permits SET business_date = '2000-01-01' WHERE alert_id = ?").run(b);
    expect((await placed({ phone: '03215555555', by: cash, override: b })).reply.error).toMatchObject({ details: { reason: 'expired' } });
  });
});

describe('[12 test 60, D-4] came-back blacklist reason mapping (13-Q11)', () => {
  it('each 12 reason maps to its 13 reason; customer_cancelled without a note is accepted', async () => {
    const listed = h.listed('S_D_DISP');
    const cases: Array<[string, string, string | undefined]> = [
      ['customer_not_found', 'not_found', undefined],
      ['refused', 'refused', undefined],
      ['wrong_address', 'wrong_address', undefined],
      ['customer_cancelled', 'refused', undefined],
      ['other', 'other', 'Abusive on the phone'],
    ];
    for (const [i, [reason, mapped, note]] of cases.entries()) {
      const d = await root({ phone: `0300111110${i}` });
      ready(d.order_id);
      const trip_id = ulid();
      ok(await dispatch([d.order_id], trip_id));
      const r = ok(await h.call(listed, 'MarkDeliveryCameBack', { order_id: d.order_id, trip_id, came_back_id: ulid(), reason, blacklist: true, ...(note === undefined ? {} : { note }) }));
      expect(r.events.find((e) => e.event_type === 'CustomerBlacklisted')!.payload, reason).toMatchObject({ reason: mapped, order_id: d.order_id });
    }
  });
});

describe('[12 test 38 (nothing cooked), D-5] unpaid cancel', () => {
  it('[38] WAITING, nothing cooked: stage-1 remove of every line incl. the charge → OrderCancelled, CANCELLED', async () => {
    const d = await root();
    const charge = chargeLine(d.order_id)!.order_item_id;
    const r = ok(await h.call(dispatcher(), 'RemoveItems', { order_id: d.order_id, lines: [{ order_item_id: d.line }, { order_item_id: charge }] }));
    expect(r.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(db().prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').pluck().get(d.order_id)).toBe('cancelled');
  });

  it('[38] with an addition: each order removed in turn; the key CANCELLED only when both are', async () => {
    const d = await root();
    const add = ok((await placed({ adds_to: d.order_id })).reply);
    const addId = add.events.find((e) => e.event_type === 'OrderPlaced')!.stream_id;
    const addLine = (add.events.find((e) => e.event_type === 'ItemAdded')!.payload as { order_item_id: string }).order_item_id;
    ok(await h.call(dispatcher(), 'RemoveItems', { order_id: addId, lines: [{ order_item_id: addLine }] }));
    expect(db().prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').pluck().get(d.order_id)).toBe('waiting');
    ok(await h.call(dispatcher(), 'RemoveItems', { order_id: d.order_id, lines: [{ order_item_id: d.line }, { order_item_id: chargeLine(d.order_id)!.order_item_id }] }));
    expect(db().prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').pluck().get(d.order_id)).toBe('cancelled');
  });
});

// ⚠️ 12 v1.5 §11 task 11a: #13 ReprintRiderSlip (DR-6, test 66) and #14 SetDeliveryPayPlan (DR-7, test 67)
describe('[12 v1.5 test 66, DR-6] rider slip reprint', () => {
  const printer = () => {
    db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', 80, NULL, 0)").run();
    db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(dispatcher().deviceId);
  };
  const slips = () =>
    (db().prepare("SELECT payload FROM print_jobs WHERE kind = 'document' AND json_extract(payload, '$.kind_label') = 'Rider slip' ORDER BY created_at, rowid").all() as Array<{ payload: string }>).map((j) =>
      (JSON.parse(j.payload) as { doc: { blocks: Array<{ text?: string }> } }).doc.blocks.map((b) => b.text ?? '').join('\n'),
    );
  const reprint = (order_id: string, reprint_id = ulid()) => h.call(dispatcher(), 'ReprintRiderSlip', { order_id, reprint_id });

  it('[12 v1.6 #13 test 66b, owner 12-Q49 2026-12-20; 00 v1.25 H-B2] only whoever has the Delivery screen may reprint: take-order or dispatch-delivery', async () => {
    printer();
    const d = await root();
    const kioskFor = (name: string) => {
      const k = pairDevice(h.hub, { type: 'cashier_kiosk', name, profile: { access: 'everyone', screens: ['takeaway', 'delivery'] } });
      db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(k.deviceId);
      return k;
    };
    const kiosk = kioskFor('Counter 2');
    // a rider holding only deliver-orders has no Delivery screen → 403, nothing written
    const rider = signInOn(h.hub, 'S_D_RIDER', kiosk) as unknown as Who;
    const before = db().prepare('SELECT COUNT(*) FROM events').pluck().get() as number; // after the sign-in's own event
    const refused = await h.call(rider, 'ReprintRiderSlip', { order_id: d.order_id, reprint_id: ulid() });
    expect(refused.status).toBe(403);
    expect(refused.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'dispatch-delivery' } });
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before);
    // take-order alone (a cashier) and dispatch-delivery alone both hold the screen
    const cashier = signInOn(h.hub, 'S_D_CASH', kioskFor('Counter 3')) as unknown as Who;
    expect(ok(await h.call(cashier, 'ReprintRiderSlip', { order_id: d.order_id, reprint_id: ulid() })).result).toEqual({ changed: true, printed: true });
    const disp = signInOn(h.hub, 'S_D_DISPONLY', kioskFor('Counter 4')) as unknown as Who;
    expect(ok(await h.call(disp, 'ReprintRiderSlip', { order_id: d.order_id, reprint_id: ulid() })).result).toEqual({ changed: true, printed: true });
  });

  it('[12 v1.8.1 SD-1; QA P9-57] the slip of a delivery carried from an earlier day of the SAME date names the date, reprinted and at the dispatch; one of this day has none', async () => {
    printer();
    const old = await root();
    const date = h.hub.deps.state.get().business_day!.business_date;
    append(h.hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', payload: {} }]);
    h.hub.clock.advance(60_000);
    openDay(h.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
    expect(h.hub.deps.state.get().business_day!.business_date).toBe(date);
    h.hub.clock.advance(60_000);
    const fresh = await root();
    ok(await reprint(old.order_id));
    ok(await reprint(fresh.order_id));
    ready(old.order_id);
    ready(fresh.order_id);
    ok(await dispatch([old.order_id, fresh.order_id]));
    const D = /\bD\d+(?: \d{4}-\d\d-\d\d)?/;
    expect(slips().map((x) => D.exec(x)![0].replace(/^D\d+/, 'D'))).toEqual([`D ${date}`, 'D', `D ${date}`, 'D']);
  });

  it('before dispatch: REPRINT, NOT SENT YET, no rider; after: the rider and bag; retransmit → one job; CANCELLED → NOT_EDITABLE; audit row', async () => {
    printer();
    const d = await root();
    const id = ulid();
    expect(ok(await reprint(d.order_id, id)).result).toEqual({ changed: true, printed: true });
    expect(ok(await reprint(d.order_id, id)).result).toEqual({ changed: false, printed: false });
    expect(slips()).toHaveLength(1);
    expect(slips()[0]).toContain('** REPRINT **');
    expect(slips()[0]).toContain('NOT SENT YET');
    expect(slips()[0]).not.toMatch(/Rider /);
    ready(d.order_id);
    ok(await dispatch([d.order_id]));
    ok(await reprint(d.order_id));
    const last = slips().at(-1)!;
    expect(last).toContain('** REPRINT **');
    expect(last).not.toContain('NOT SENT YET');
    expect(last).toContain('Rider S_D_RIDER - bag 1 of 1');
    const c = await root();
    ok(await h.call(dispatcher(), 'RemoveItems', { order_id: c.order_id, lines: [{ order_item_id: c.line }, { order_item_id: chargeLine(c.order_id)!.order_item_id }] }));
    expect((await reprint(c.order_id)).error).toMatchObject({ code: 'DELIVERY_NOT_EDITABLE' });
    expect((await reprint('NOPE')).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
    expect(db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action = 'rider_slip_reprinted'").pluck().get()).toBe(2);
  });
});

describe('[12 v1.5 test 67, DR-7] prepaid → COD', () => {
  const answer = (alert_id: string) => h.call(h.listed('S_D_DISP'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.a });
  const toCod = (order_id: string, extra: Record<string, unknown> = {}, by: Who = dispatcher()) => h.call(by, 'SetDeliveryPayPlan', { order_id, pay_plan: 'cod', ...extra });

  it('WAITING unpaid prepaid → COD (stored, audit, kitchen CASH AT DOOR seam); already COD → not_prepaid; paid → paid; OUT → state; tender below due → below_due', async () => {
    const d = await root({ pay_plan: 'prepaid' });
    expect((await toCod(d.order_id, { pays_with_minor: 1 })).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'pays_with_minor', message: 'below_due' }] } });
    expect(ok(await toCod(d.order_id, { pays_with_minor: 500_000 })).result).toEqual({ changed: true });
    expect(db().prepare('SELECT pay_plan, pays_with_minor FROM delivery_keys WHERE root_order_id = ?').get(d.order_id)).toEqual({ pay_plan: 'cod', pays_with_minor: 500_000 });
    expect((await toCod(d.order_id)).error).toMatchObject({ code: 'DELIVERY_PAY_PLAN_INVALID', details: { reason: 'not_prepaid' } });
    expect(db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action = 'delivery_pay_plan_changed'").pluck().get()).toBe(1);
    const p = await root({ pay_plan: 'prepaid' });
    db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${p.order_id}`);
    db().prepare('UPDATE orders SET billed_at = 1 WHERE order_id = ?').run(p.order_id);
    expect((await toCod(p.order_id)).error).toMatchObject({ code: 'DELIVERY_PAY_PLAN_INVALID', details: { reason: 'paid' } });
    const o = await root();
    ready(o.order_id);
    ok(await dispatch([o.order_id]));
    db().prepare("UPDATE delivery_keys SET pay_plan = 'prepaid' WHERE root_order_id = ?").run(o.order_id); // an OUT prepaid key (only a prepaid paid one can leave)
    expect((await toCod(o.order_id)).error).toMatchObject({ code: 'DELIVERY_PAY_PLAN_INVALID', details: { reason: 'state' } });
  });

  it('a blacklisted customer: no permit → PREPAID_ONLY; a wrong permit → PERMIT_INVALID; the approved permit → COD with BlacklistedCodUsed', async () => {
    const cash = h.who('S_D_CASH');
    const first = ok((await placed({ phone: '03216666666', pay_plan: 'prepaid' })).reply);
    const customer_id = (first.events.find((e) => e.event_type === 'OrderCustomerLinked')!.payload as { customer_id: string }).customer_id;
    ok(await h.call(h.listed('S_C_MGR'), 'BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'refused' }));
    const d = await root({ phone: '03216666666', pay_plan: 'prepaid', by: cash });
    expect((await toCod(d.order_id, {}, cash)).error).toMatchObject({ code: 'DELIVERY_PREPAID_ONLY' });
    expect((await toCod(d.order_id, { permit_alert_id: 'NOPE' }, cash)).error).toMatchObject({ code: 'DELIVERY_PERMIT_INVALID', details: { reason: 'not_approved' } });
    const pending = ok(await h.call(cash, 'RequestBlacklistedCod', { customer_id })).result!['pending'] as { alert_id: string };
    ok(await answer(pending.alert_id));
    const r = ok(await toCod(d.order_id, { permit_alert_id: pending.alert_id }, cash));
    expect(r.events.find((e) => e.event_type === 'BlacklistedCodUsed')!.payload).toEqual({ alert_id: pending.alert_id, order_id: d.order_id });
  });
});

describe('[12 v1.5 test 71, DR-11] the customer card: orders count and open deliveries', () => {
  it('customer-by-phone: orders_count, open_deliveries (≤ 3) with the rider and dispatch time when OUT; customer-search items carry orders_count', async () => {
    const a = await root({ phone: '03217777777' });
    const b = await root({ phone: '03217777777' });
    ready(b.order_id);
    ok(await dispatch([b.order_id]));
    const r = await h.query(h.listed('S_C_MGR'), 'customer-by-phone', { phone: '03217777777' });
    expect(r.status, r.raw).toBe(200);
    const c = (r.body.data as { customer: { orders_count: number; open_deliveries: Array<Record<string, unknown>> } }).customer;
    expect(c.orders_count).toBe(2);
    const byId = new Map(c.open_deliveries.map((d) => [d['order_id'], d]));
    expect(byId.get(a.order_id)).toMatchObject({ state: 'waiting', token_label: expect.stringMatching(/^D\d+$/) });
    expect(byId.get(a.order_id)).not.toHaveProperty('rider_name');
    expect(byId.get(b.order_id)).toMatchObject({ state: 'out', rider_name: expect.any(String), dispatched_at: expect.any(Number) });
    const s = await h.query(h.listed('S_C_MGR'), 'customer-search', { q: '03217777777' });
    expect((s.body.data as { items: Array<{ orders_count: number }> }).items[0]!.orders_count).toBe(2);
  });
});
