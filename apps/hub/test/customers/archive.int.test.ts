// 13 v1.3 L-5, L4 (12r v0.10 §6.8; 12r §10.1 test R14): ArchiveCustomer: what is erased, what stays, when it is refused,
// and nothing that comes in late brings any of it back.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JC, ok, startDoor, ulid, type Bag, type DoorHub } from '../delivery/door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
});
afterEach(() => d.stop());

const db = () => d.db();
const mgr = () => d.h.listed('S_C_MGR');
const call = (type: string, payload: Record<string, unknown>) => d.h.call(mgr(), type, payload);
const omar = () => db().prepare("SELECT customer_id FROM customer_phones WHERE phone_key = '923001234567'").pluck().get() as string;
const archive = (customer_id: string, reason = 'privacy_request') => call('ArchiveCustomer', { customer_id, reason });
const photos = () => join(d.h.hub.deps.config.data_dir, 'door-photos');
const send = (id: string) => {
  const w = d.phone();
  return d.h.hub.app.inject({ method: 'POST', url: `/delivery/door-payments/${id}/photo`, headers: { authorization: `Bearer ${w.token}`, 'x-session-token': w.sessionToken, 'content-type': 'image/jpeg' }, payload: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]) });
};
const proof = (id: string) => db().prepare('SELECT reference, reference_key, photo_at FROM door_payment_proofs WHERE door_payment_id = ?').get(id);
const texts = () => db().prepare('SELECT field, text FROM delivery_texts UNION ALL SELECT field, text FROM customer_texts ORDER BY 1, 2').all() as Array<{ field: string; text: string }>;
const count = (table: string) => db().prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
const refusal = async (customer_id: string) => {
  mgr(); // signed in before the count
  const before = count('events');
  const r = await archive(customer_id);
  expect(count('events')).toBe(before);
  expect(db().prepare('SELECT archived_at FROM customers WHERE customer_id = ?').pluck().get(customer_id)).toBeNull();
  return [r.status, r.error?.code, r.error?.details];
};
const settleTicked = async (b: Bag, id: string) =>
  ok(await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: 'TX-OMAR-1', door_payment_id: id }], door_payments_seen: [id] }));

/** Omar's whole history: a trip that came back with a note, the bag with a note, sent again, paid by JazzCash, settled */
async function history(): Promise<{ id: string; bag: Bag }> {
  await d.shift();
  const first = await d.out();
  ok(await d.h.call(d.phone(), 'MarkDeliveryCameBack', { order_id: first.order_id, trip_id: first.trip_id, came_back_id: ulid(), reason: 'refused', note: 'Omar shouted at the gate' }));
  ok(await d.h.call(d.counter(), 'ConfirmBag', { order_id: first.order_id, trip_id: first.trip_id, here: true, note: 'bag torn, Omar said keep' }));
  const bag = { ...first, trip_id: await d.go([first.order_id]) }; // the key forgets the came_back_id here
  expect(d.key(bag.order_id)['came_back_id']).toBeNull();
  const id = ulid();
  ok(await d.tap(bag, { id, reference: 'TX-OMAR-1' }));
  ok(await d.done(bag, d.phone()));
  expect((await send(id)).statusCode).toBe(200);
  await settleTicked(bag, id);
  const customer_id = omar();
  ok(await call('AddCustomerAddress', { customer_id, address_id: ulid(), label: 'home', address_text: 'Flat 504, Omar Heights', landmark: 'behind Omar Mart' }));
  ok(await call('BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'other', note: 'Omar never opens' }));
  ok(await call('LiftCustomerBlacklist', { customer_id, lift_id: ulid(), note: 'Omar said sorry' }));
  return { id, bag };
}

describe('[12r R14] ArchiveCustomer erases', () => {
  it('name, phones, addresses, every text (a came-back note of an order sent again too), numbers and pictures; the id, entries, orders and money stay; audited', async () => {
    const { id, bag } = await history();
    const customer_id = omar();
    db().prepare("INSERT INTO door_return_requests (alert_id, door_payment_id, order_id, mode_id, reference, reference_key, asked_at) VALUES ('A-OLD', ?, ?, ?, 'TX-R', 'TXR', 1), ('A-OTHER', NULL, 'O-OTHER', ?, 'TX-S', 'TXS', 1)").run(id, bag.order_id, JC, JC);
    db().prepare("INSERT INTO delivery_texts (subject_id, field, text) VALUES ('O-OTHER', 'address_text', 'someone else')").run();
    expect(texts().map((x) => x.field)).toEqual(['address_text', 'address_text', 'address_text', 'bag_note', 'came_back_note', 'entry_note', 'landmark', 'lift_note']);
    const door = d.door(id);
    const r = ok(await archive(customer_id));
    expect(r.result).toEqual({ changed: true });
    expect(r.events).toEqual([expect.objectContaining({ event_type: 'CustomerArchived', stream_type: 'customer', stream_id: customer_id, payload: { customer_id, reason: 'privacy_request' } })]);
    expect(db().prepare('SELECT name, primary_phone_key, archived_at, blacklist_open FROM customers WHERE customer_id = ?').get(customer_id)).toEqual({ name: null, primary_phone_key: null, archived_at: d.h.hub.clock.branchNow(), blacklist_open: 0 });
    expect([count('customer_phones'), count('customer_addresses'), count('customer_texts'), count('customer_blacklist')]).toEqual([0, 0, 0, 1]);
    expect(texts()).toEqual([{ field: 'address_text', text: 'someone else' }]);
    expect(proof(id)).toEqual({ reference: null, reference_key: null, photo_at: null });
    expect(readdirSync(photos())).toEqual([]);
    expect(db().prepare('SELECT alert_id, reference, reference_key FROM door_return_requests ORDER BY 1').all()).toEqual([{ alert_id: 'A-OLD', reference: null, reference_key: null }, { alert_id: 'A-OTHER', reference: 'TX-S', reference_key: 'TXS' }]);
    expect(d.door(id)).toEqual(door);
    expect(db().prepare('SELECT COUNT(*) FROM customer_orders WHERE customer_id = ?').pluck().get(customer_id)).toBe(1);
    expect(db().prepare("SELECT actor_staff_id, subject_id, reason FROM audit_entries WHERE action = 'customer_archived'").all()).toEqual([{ actor_staff_id: 'S_C_MGR', subject_id: customer_id, reason: 'privacy_request' }]);

    expect(ok(await archive(customer_id)).result).toEqual({ changed: false }); // twice
    expect((await call('SetCustomerName', { customer_id, name: 'Omar' })).error).toMatchObject({ code: 'CUSTOMER_ARCHIVED' }); // L2
    const view = await d.h.query(mgr(), 'customer-view', { customer_id });
    expect(view.body.data).toMatchObject({ card: { name: null, phones: [], addresses: [], archived: true } });
    expect(view.raw).not.toContain('Omar');
  });

  it('the fold alone gives the same rows from the events, before and after', async () => {
    await history();
    const rows = () => ['customers', 'customer_phones', 'customer_addresses', 'customer_blacklist', 'customer_orders'].map((t) => db().prepare(`SELECT * FROM ${t} ORDER BY 1`).all());
    ok(await archive(omar()));
    const live = rows();
    db().prepare("DELETE FROM projection_checkpoints WHERE projection = 'customers'").run();
    d.h.hub.deps.projections.catchUp(db(), 'branch-1');
    expect(rows()).toEqual(live);
  });
});

describe('[12r R14] refused, nothing written', () => {
  it('unknown → 404; without blacklist-customer or on a shared device → 403', async () => {
    await d.out();
    const customer_id = omar();
    expect((await archive(ulid())).error).toMatchObject({ code: 'CUSTOMER_NOT_FOUND' });
    expect((await d.h.call(d.counter(), 'ArchiveCustomer', { customer_id, reason: 'other' })).error).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect((await d.h.call(d.h.everyone('S_C_MGR'), 'ArchiveCustomer', { customer_id, reason: 'other' })).error).toMatchObject({ code: 'PERMISSION_DENIED' });
  });

  it('an open blacklist entry; a delivery not over; an order paid at the door and not checked yet (Check later)', async () => {
    const bag = await d.out();
    const customer_id = omar();
    const open = [409, 'CUSTOMER_HAS_OPEN_DELIVERY', { order_id: bag.order_id, reason: 'open' }];
    expect(await refusal(customer_id)).toEqual(open);
    ok(await d.tap(bag));
    expect(await refusal(customer_id)).toEqual(open); // still on the road
    ok(await d.done(bag));
    expect(await refusal(customer_id)).toEqual([409, 'CUSTOMER_HAS_OPEN_DELIVERY', { order_id: bag.order_id, reason: 'door_payment' }]);
    ok(await call('BlacklistCustomer', { customer_id, entry_id: ulid(), reason: 'fake_order' }));
    expect(await refusal(customer_id)).toEqual([409, 'CUSTOMER_BLACKLISTED', { open_entries: 1 }]); // 12-Q57
  });

  it('a payment nobody looked at, money owed to him, a return being asked: each until it is finished', async () => {
    await d.shift();
    const bag = await d.out();
    ok(await d.done(bag));
    await d.settleShort([bag.order_id], d.price(bag.order_id, 'cash') - 1_000, false);
    const customer_id = omar();
    const id = ulid();
    expect(ok(await d.tap(bag, { id, shown_minor: 167_500, reference: 'TX-OMAR-9' })).result).toMatchObject({ state: 'unmatched' }); // the late tap: he paid by JazzCash
    const door = [409, 'CUSTOMER_HAS_OPEN_DELIVERY', { order_id: bag.order_id, reason: 'door_payment' }];
    expect(await refusal(customer_id)).toEqual(door);
    const set = (state: string, owed: number) => db().prepare('UPDATE delivery_door_payments SET state = ?, owed_minor = ? WHERE door_payment_id = ?').run(state, owed, id);
    set('settled', 20_000); // too much, not given back yet
    expect(await refusal(customer_id)).toEqual(door);
    // QA R-42: not found at the settle, the rider paid it in cash: its number and picture are his only proof
    set('not_counted', 0);
    expect(await refusal(customer_id)).toEqual(door);
    const recorded = (days: number) => db().prepare('UPDATE delivery_door_payments SET recorded_at = ? WHERE door_payment_id = ?').run(d.h.hub.clock.branchNow() - days * 86_400_000 + (days === 30 ? 60_000 : -60_000), id);
    recorded(30); // a minute short of 30 days
    expect(await refusal(customer_id)).toEqual(door);
    set('closed', 0);
    const alert_id = db().prepare("SELECT alert_id FROM alerts WHERE kind = 'rider_short'").pluck().get() as string;
    const asked = (open: boolean) => db().prepare('UPDATE alerts SET state = ?, close_reason = ? WHERE alert_id = ?').run(open ? 'open' : 'closed', open ? null : 'done', alert_id);
    db().prepare('INSERT INTO door_return_requests (alert_id, door_payment_id, asked_at) VALUES (?, ?, 1)').run(alert_id, id);
    asked(true);
    expect(await refusal(customer_id)).toEqual(door);
    asked(false);
    set('not_counted', 0);
    recorded(31);
    ok(await archive(customer_id)); // older than 30 days: erased as ever
    expect(proof(id)).toMatchObject({ reference: null, photo_at: null });
  });
});

describe('[12r R14] what comes in after the archive brings nothing back', () => {
  it('a late tap is recorded without its number, the same tap again too; a late picture is refused for good', async () => {
    await d.shift();
    const bag = await d.out();
    ok(await d.done(bag));
    ok(await d.settle([bag.order_id], d.price(bag.order_id, 'cash')));
    ok(await archive(omar()));
    const id = ulid();
    const r = ok(await d.tap(bag, { id, reference: 'TX-LATE', shown_minor: 167_500 }));
    expect(r.result).toMatchObject({ changed: true, door_payment_id: id, state: 'unmatched' }); // the money is on the books (DP-7)
    expect(r.events[0]!.payload).toMatchObject({ has_reference: false });
    ok(await d.tap(bag, { id, reference: 'TX-LATE', shown_minor: 167_500 }));
    expect(proof(id)).toBeUndefined();
    const res = await send(id);
    expect([res.statusCode, res.json().error.code]).toEqual([404, 'DOOR_PAYMENT_NOT_FOUND']);
    expect([proof(id), existsSync(photos())]).toEqual([undefined, false]);
  });

  it('a new order from his number is a new customer; the archived one stays empty', async () => {
    const { bag } = await history();
    const old = omar();
    ok(await archive(old));
    await d.placed();
    expect(omar()).not.toBe(old);
    expect(db().prepare('SELECT name, primary_phone_key FROM customers WHERE customer_id = ?').get(old)).toEqual({ name: null, primary_phone_key: null });
    expect(db().prepare('SELECT COUNT(*) FROM delivery_texts WHERE subject_id = ?').pluck().get(bag.order_id)).toBe(0);
  });
});
