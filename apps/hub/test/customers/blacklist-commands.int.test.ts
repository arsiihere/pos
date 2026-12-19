// ⚠️ 13 v1.1 §6.1 #9 – #10, §3.6 (B-1 – B-4); §10 tests 9, 10, 12 (part); §11 task 7.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blacklistCommands } from '../../src/customers/commands/blacklist-commands';
import { openSession, pairDevice } from '../helpers/test-hub';
import { countHandlers, ok, startCustomers, ulid, type CustomersHub } from './fixtures';

let h: CustomersHub;
let statements: () => number;
beforeEach(async () => {
  h = await startCustomers();
  statements = countHandlers(h, blacklistCommands);
});
afterEach(async () => {
  await h.hub.close();
});

const db = () => h.hub.deps.db;
const mgr = () => h.listed('S_C_MGR');

async function customer(phone = '03001234567') {
  const customer_id = ulid();
  ok(await h.call(mgr(), 'CreateCustomer', { customer_id, phone }));
  return customer_id;
}
/** The order link arrives with SubmitOrder (task 9); here the projection row stands in for `OrderCustomerLinked`. */
const link = (customer_id: string, order_id: string) => db().prepare('INSERT INTO customer_orders (order_id, customer_id, linked_at) VALUES (?, ?, 0)').run(order_id, customer_id);
const open = (id: string) => db().prepare('SELECT blacklist_open FROM customers WHERE customer_id = ?').pluck().get(id);
const text = (subject: string, field: string) => db().prepare('SELECT text FROM customer_texts WHERE subject_id = ? AND field = ?').pluck().get(subject, field);
const audit = (action: string) =>
  (db().prepare('SELECT detail_json AS detail, reason, order_id FROM audit_entries WHERE action = ? ORDER BY seq').all(action) as Array<{ detail: string; reason: string | null; order_id: string | null }>).map((r) => ({
    ...r,
    detail: JSON.parse(r.detail) as Record<string, unknown>,
  }));

describe('[13 #9] BlacklistCustomer', () => {
  it('other without a note → 400 at note; unlinked order → 422; happy → blacklist_open 1, has_note, text only in customer_texts, audited; same entry → changed false; same order → changed false; the entry on another customer → 409', async () => {
    const id = await customer();
    const order = 'order-1';
    const noNote = await h.call(mgr(), 'BlacklistCustomer', { customer_id: id, entry_id: ulid(), reason: 'other' });
    expect(noNote.status).toBe(400);
    expect(JSON.stringify(noNote.error)).toContain('note');
    const mismatch = await h.call(mgr(), 'BlacklistCustomer', { customer_id: id, entry_id: ulid(), reason: 'refused', order_id: order });
    expect(mismatch.status).toBe(422);
    expect(mismatch.error?.code).toBe('CUSTOMER_ORDER_MISMATCH');
    link(id, order);
    const entry_id = ulid();
    const r = ok(await h.call(mgr(), 'TestBlacklistCustomer', { customer_id: id, entry_id, reason: 'fake_order', note: 'called twice, never there', order_id: order }));
    expect(statements()).toBe(4); // 3 reads + 1 text
    expect(r.result).toEqual({ changed: true, open_entries: 1 });
    expect(r.events.map((e) => e.payload)).toEqual([{ customer_id: id, entry_id, reason: 'fake_order', has_note: true, order_id: order }]);
    expect(JSON.stringify(r.events)).not.toContain('never there');
    expect(text(entry_id, 'entry_note')).toBe('called twice, never there');
    expect(open(id)).toBe(1);
    expect(audit('customer_blacklisted')).toEqual([{ detail: { entry_id, order_id: order, envelope_actor_id: 'S_C_MGR' }, reason: 'fake_order', order_id: order }]);
    expect(ok(await h.call(mgr(), 'BlacklistCustomer', { customer_id: id, entry_id, reason: 'fake_order', order_id: order })).result).toEqual({ changed: false, open_entries: 1 });
    const sameOrder = ok(await h.call(mgr(), 'BlacklistCustomer', { customer_id: id, entry_id: ulid(), reason: 'refused', order_id: order }));
    expect(sameOrder.result).toEqual({ changed: false, open_entries: 1 });
    expect(sameOrder.events).toEqual([]);
    const other = await customer('03211234567');
    const exists = await h.call(mgr(), 'BlacklistCustomer', { customer_id: other, entry_id, reason: 'refused' });
    expect(exists.status).toBe(409);
    expect(exists.error?.code).toBe('CUSTOMER_BLACKLIST_ENTRY_EXISTS');
  });
});

describe('[13 #10] LiftCustomerBlacklist', () => {
  it('lifts every open entry in one event with lift_id; the note only in customer_texts; audited; again or the same lift_id → changed false', async () => {
    const id = await customer();
    const entries = [ulid(), ulid()];
    for (const entry_id of entries) ok(await h.call(mgr(), 'BlacklistCustomer', { customer_id: id, entry_id, reason: 'refused' }));
    expect(open(id)).toBe(2);
    const lift_id = ulid();
    const r = ok(await h.call(mgr(), 'TestLiftCustomerBlacklist', { customer_id: id, lift_id, note: 'paid and apologised' }));
    expect(statements()).toBe(2); // 1 read + 1 text
    expect(r.result).toEqual({ changed: true, lifted: 2 });
    expect(r.events.map((e) => e.payload)).toEqual([{ customer_id: id, lift_id, entry_ids: entries, has_note: true }]);
    expect(open(id)).toBe(0);
    expect(text(lift_id, 'lift_note')).toBe('paid and apologised');
    expect(audit('customer_blacklist_lifted').map((a) => a.detail)).toEqual([{ entry_ids: entries, envelope_actor_id: 'S_C_MGR' }]);
    expect(ok(await h.call(mgr(), 'LiftCustomerBlacklist', { customer_id: id, lift_id, note: 'again' })).result).toEqual({ changed: false, lifted: 0 });
    expect(ok(await h.call(mgr(), 'LiftCustomerBlacklist', { customer_id: id, lift_id: ulid(), note: 'again' })).result).toEqual({ changed: false, lifted: 0 });
    expect(text(lift_id, 'lift_note')).toBe('paid and apologised');
    expect((await h.call(mgr(), 'LiftCustomerBlacklist', { customer_id: ulid(), lift_id: ulid(), note: 'x' })).status).toBe(404);
  });
});

describe('[13 #12] blacklist-customer is listed-only', () => {
  it('a manager on an `everyone` device → 403, nothing appended; a cashier (no blacklist-customer) → 403', async () => {
    const id = await customer();
    const kiosk = pairDevice(h.hub, { type: 'cashier_kiosk', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } });
    const session = openSession(h.hub, { kind: 'staff', staffId: 'S_C_MGR', deviceId: kiosk.deviceId });
    const everyone = { staffId: 'S_C_MGR', deviceId: kiosk.deviceId, token: kiosk.token, sessionToken: session.token };
    const cashier = h.listed('S_C_CASH');
    const before = db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const refused = await h.call(everyone, 'BlacklistCustomer', { customer_id: id, entry_id: ulid(), reason: 'refused' });
    expect(refused.status).toBe(403);
    expect(refused.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'listed_device_only' } });
    expect((await h.call(cashier, 'BlacklistCustomer', { customer_id: id, entry_id: ulid(), reason: 'refused' })).status).toBe(403);
    expect((await h.call(everyone, 'LiftCustomerBlacklist', { customer_id: id, lift_id: ulid(), note: 'x' })).status).toBe(403);
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before);
  });
});
