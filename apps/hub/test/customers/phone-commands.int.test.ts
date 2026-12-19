// ⚠️ 13 v1.1 §6.1 #1 – #5, §3.2 (C-2, C-3), §3.7 (V-1, V-4), §10 tests 1 – 6, 12 (part), 25 (part), 27 (part), 28,
// 29, 31 (#2); §11 task 5. Handler statements are counted around the handler only (§6.1 convention).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { customerCommands } from '../../src/customers/commands/phone-commands';
import { ok, startCustomers, ulid, type CustomersHub } from './fixtures';

let h: CustomersHub;
let lastStatements = -1;

beforeEach(async () => {
  h = await startCustomers();
  // the real handlers under test-only names, so their own statements are counted (the SG-3 pattern)
  const registry = commandRegistry(h.hub.app);
  for (const def of customerCommands) {
    registry.register(
      defineCommand({
        ...def,
        commandType: `Test${def.commandType}`,
        handle(ctx, payload, cmd) {
          h.counter.reset();
          try {
            return def.handle(ctx, payload, cmd);
          } finally {
            lastStatements = h.counter.count;
          }
        },
      }),
    );
  }
});
afterEach(async () => {
  await h.hub.close();
});

const db = () => h.hub.deps.db;
const mgr = () => h.who('S_C_MGR');
const cash = () => h.who('S_C_CASH');
const wait = () => h.who('S_C_WAIT');

async function create(phone = '03001234567', name?: string, customer_id = ulid()) {
  const r = ok(await h.call(mgr(), 'CreateCustomer', { customer_id, phone, ...(name === undefined ? {} : { name }) }));
  return { customer_id, r };
}
const phones = (id: string) => db().prepare('SELECT phone_key FROM customer_phones WHERE customer_id = ? ORDER BY added_at, phone_key').pluck().all(id);
const primary = (id: string) => db().prepare('SELECT primary_phone_key FROM customers WHERE customer_id = ?').pluck().get(id);

describe('[13 #1, #2, #3] CreateCustomer', () => {
  it('[13 #1] creates the customer: CustomerCreated (manual, no order), rows in customers + customer_phones; the result has no contact; a retransmit with a different name is an Idempotent-Replay', async () => {
    const id = ulid();
    const r = ok(await h.call(mgr(), 'TestCreateCustomer', { customer_id: id, phone: '0300 1234567', name: 'Rashid' }, { commandId: 'c-create' }));
    expect(lastStatements).toBe(2);
    expect(r.result).toEqual({ customer_id: id, changed: true });
    expect(r.events.map((e) => [e.event_type, e.stream_type, e.stream_id])).toEqual([['CustomerCreated', 'customer', id]]);
    expect(r.events[0]!.payload).toEqual({ customer_id: id, name: 'Rashid', phone: '03001234567', source: 'manual', order_id: null });
    expect(phones(id)).toEqual(['923001234567']);
    expect(primary(id)).toBe('923001234567');
    const replay = await h.call(mgr(), 'TestCreateCustomer', { customer_id: id, phone: '0300 1234567', name: 'Someone else' }, { commandId: 'c-create' });
    expect(replay.status).toBe(200);
    expect(replay.replay).toBe(true);
    expect(replay.result).toEqual(r.result);
  });

  it('[13 #2] a key on another customer → 409 CUSTOMER_PHONE_TAKEN with the other id; same id + same key → changed false; a used id without the key → 409 CUSTOMER_ALREADY_EXISTS; a bad phone → 400 at path phone, never echoed', async () => {
    const { customer_id: other } = await create('+92 300 1234567');
    const taken = await h.call(mgr(), 'CreateCustomer', { customer_id: ulid(), phone: '0300 1234567' });
    expect(taken.status).toBe(409);
    expect(taken.error).toMatchObject({ code: 'CUSTOMER_PHONE_TAKEN', details: { customer_id: other } });
    const again = ok(await h.call(mgr(), 'CreateCustomer', { customer_id: other, phone: '03001234567' }));
    expect(again.result).toEqual({ customer_id: other, changed: false });
    expect(again.events).toEqual([]);
    const exists = await h.call(mgr(), 'CreateCustomer', { customer_id: other, phone: '03331234567' });
    expect(exists.status).toBe(409);
    expect(exists.error?.code).toBe('CUSTOMER_ALREADY_EXISTS');
    const bad = await h.call(mgr(), 'CreateCustomer', { customer_id: ulid(), phone: '0300-12x4567' });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.error)).toContain('phone');
    expect(JSON.stringify(bad.error)).not.toContain('12x4567');
  });

  it('[13 #3] two CreateCustomer for one phone from two devices: one succeeds, the other 409 (C-3)', async () => {
    const [a, b] = await Promise.all([
      h.call(mgr(), 'CreateCustomer', { customer_id: ulid(), phone: '03001234567' }),
      h.call(cash(), 'CreateCustomer', { customer_id: ulid(), phone: '+923001234567' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(db().prepare('SELECT COUNT(*) FROM customers').pluck().get()).toBe(1);
  });
});

describe('[13 #4] SetCustomerName', () => {
  it('same name → changed false, 0 events; contact masked → 403 contact_masked; a change → CustomerNameSet manual', async () => {
    const { customer_id } = await create('03001234567', 'Rashid');
    const same = ok(await h.call(mgr(), 'TestSetCustomerName', { customer_id, name: 'Rashid' }));
    expect(lastStatements).toBe(1); // the customer row only (§6.1's 2 is an upper bound)
    expect(same.result).toEqual({ changed: false });
    expect(same.events).toEqual([]);
    const masked = await h.call(cash(), 'SetCustomerName', { customer_id, name: 'R' });
    expect(masked.status).toBe(403);
    expect(masked.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'contact_masked' } });
    const changed = ok(await h.call(mgr(), 'SetCustomerName', { customer_id, name: 'Rashid Ali' }));
    expect(changed.result).toEqual({ changed: true });
    expect(changed.events.map((e) => e.payload)).toEqual([{ customer_id, name: 'Rashid Ali', source: 'manual' }]);
  });

  it('[13 #31 (#2)] a retransmit with the same command_id and a different name is an Idempotent-Replay', async () => {
    const { customer_id } = await create();
    const first = ok(await h.call(mgr(), 'SetCustomerName', { customer_id, name: 'Sana' }, { commandId: 'c-name' }));
    const replay = await h.call(mgr(), 'SetCustomerName', { customer_id, name: 'Other' }, { commandId: 'c-name' });
    expect(replay.replay).toBe(true);
    expect(replay.result).toEqual(first.result);
  });
});

describe('[13 #5] AddCustomerPhone', () => {
  it('6th → 409 CUSTOMER_PHONE_LIMIT; own key → changed false; own key + make_primary when not primary → primary set; another customer key → 409', async () => {
    const { customer_id } = await create('03001234567');
    const added = ok(await h.call(mgr(), 'TestAddCustomerPhone', { customer_id, phone: '03211234567' }));
    expect(lastStatements).toBe(2);
    expect(added.events.map((e) => e.event_type)).toEqual(['CustomerPhoneAdded']);
    const own = ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '0321 1234567' }));
    expect(own.result).toEqual({ changed: false });
    const promote = ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '03211234567', make_primary: true }));
    expect(promote.result).toEqual({ changed: true });
    expect(promote.events.map((e) => e.event_type)).toEqual(['CustomerPrimaryPhoneSet']);
    expect(primary(customer_id)).toBe('923211234567');
    const withPrimary = ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '03331234567', make_primary: true }));
    expect(withPrimary.events.map((e) => e.event_type)).toEqual(['CustomerPhoneAdded', 'CustomerPrimaryPhoneSet']);
    for (const p of ['03441234567', '03451234567']) ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: p }));
    expect(phones(customer_id)).toHaveLength(5);
    const sixth = await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '03461234567' });
    expect(sixth.status).toBe(409);
    expect(sixth.error).toMatchObject({ code: 'CUSTOMER_PHONE_LIMIT', details: { limit: 5 } });
    const { customer_id: other } = await create('03111234567');
    const taken = await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '03111234567' });
    expect(taken.error).toMatchObject({ code: 'CUSTOMER_PHONE_TAKEN', details: { customer_id: other } });
  });
});

describe('[13 #6, #29] RemoveCustomerPhone', () => {
  it('only phone → 409 CUSTOMER_LAST_PHONE; the primary of two → the oldest other becomes primary; the key is free again; masked → 403; another customer phone → 404', async () => {
    const { customer_id } = await create('03001234567');
    const last = await h.call(mgr(), 'RemoveCustomerPhone', { customer_id, phone: '03001234567' });
    expect(last.error?.code).toBe('CUSTOMER_LAST_PHONE');
    ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '03211234567' }));
    h.hub.clock.advance(1000);
    ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '03331234567' }));
    const masked = await h.call(cash(), 'RemoveCustomerPhone', { customer_id, phone: '03001234567' });
    expect(masked.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'contact_masked' } });
    const removed = ok(await h.call(mgr(), 'TestRemoveCustomerPhone', { customer_id, phone: '03001234567' }));
    expect(lastStatements).toBe(2);
    expect(removed.result).toEqual({ changed: true });
    expect(removed.events.map((e) => [e.event_type, e.payload.phone])).toEqual([
      ['CustomerPhoneRemoved', '03001234567'],
      ['CustomerPrimaryPhoneSet', '03211234567'],
    ]);
    expect(primary(customer_id)).toBe('923211234567');
    ok(await h.call(mgr(), 'CreateCustomer', { customer_id: ulid(), phone: '03001234567' })); // the key is free
    const { customer_id: other } = await create('03451234567');
    const notHis = await h.call(mgr(), 'RemoveCustomerPhone', { customer_id, phone: '03451234567' });
    expect(notHis.status).toBe(404);
    expect(notHis.error?.code).toBe('CUSTOMER_PHONE_NOT_FOUND');
    expect(phones(other)).toEqual(['923451234567']);
  });
});

describe('[13 #28] SetPrimaryCustomerPhone', () => {
  it('happy → primary moved; not on this customer → 404; already primary → changed false; masked → 403', async () => {
    const { customer_id } = await create('03001234567');
    ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id, phone: '03211234567' }));
    const moved = ok(await h.call(mgr(), 'TestSetPrimaryCustomerPhone', { customer_id, phone: '03211234567' }));
    expect(lastStatements).toBe(2);
    expect(moved.result).toEqual({ changed: true });
    expect(primary(customer_id)).toBe('923211234567');
    expect(ok(await h.call(mgr(), 'SetPrimaryCustomerPhone', { customer_id, phone: '03211234567' })).result).toEqual({ changed: false });
    expect((await h.call(mgr(), 'SetPrimaryCustomerPhone', { customer_id, phone: '03991234567' })).error?.code).toBe('CUSTOMER_PHONE_NOT_FOUND');
    expect((await h.call(cash(), 'SetPrimaryCustomerPhone', { customer_id, phone: '03001234567' })).status).toBe(403);
  });
});

describe('[13 #12, #27] permission and unknown customer', () => {
  it('without edit-customer → 403, nothing appended; an unknown customer → 404 CUSTOMER_NOT_FOUND on #2 – #5', async () => {
    const waiter = wait(); // pairs + opens the session first
    const before = db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const denied = await h.call(waiter, 'CreateCustomer', { customer_id: ulid(), phone: '03001234567' });
    expect(denied.status).toBe(403);
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before);
    const ghost = ulid();
    for (const [type, payload] of [
      ['SetCustomerName', { customer_id: ghost, name: 'X' }],
      ['AddCustomerPhone', { customer_id: ghost, phone: '03001234567' }],
      ['RemoveCustomerPhone', { customer_id: ghost, phone: '03001234567' }],
      ['SetPrimaryCustomerPhone', { customer_id: ghost, phone: '03001234567' }],
    ] as const) {
      const r = await h.call(mgr(), type, payload);
      expect(r.status, type).toBe(404);
      expect(r.error, type).toMatchObject({ code: 'CUSTOMER_NOT_FOUND', details: { customer_id: ghost } });
    }
  });
});
