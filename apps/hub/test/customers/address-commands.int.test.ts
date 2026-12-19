// ⚠️ 13 v1.1 §6.1 #6 – #8, §3.5 (A-1 – A-6), §5 `customer_texts`; §10 tests 7, 8, 12 (part); §11 task 6.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addressCommands } from '../../src/customers/commands/address-commands';
import { countHandlers, ok, startCustomers, ulid, type CustomersHub } from './fixtures';

let h: CustomersHub;
let statements: () => number;
beforeEach(async () => {
  h = await startCustomers();
  statements = countHandlers(h, addressCommands);
});
afterEach(async () => {
  await h.hub.close();
});

const db = () => h.hub.deps.db;
const mgr = () => h.who('S_C_MGR');
const cash = () => h.who('S_C_CASH');
const wait = () => h.who('S_C_WAIT');

async function customer(phone = '03001234567') {
  const customer_id = ulid();
  ok(await h.call(mgr(), 'CreateCustomer', { customer_id, phone }));
  return customer_id;
}
const addresses = (id: string) => db().prepare('SELECT address_id FROM customer_addresses WHERE customer_id = ? ORDER BY last_used_at, address_id').pluck().all(id);
const texts = (subject: string) => db().prepare('SELECT field, text FROM customer_texts WHERE subject_id = ? ORDER BY field').all(subject);
// the audit projection adds `envelope_actor_id` to every detail (04); 13's own detail is `{ address_id }` only
const audit = (action: string) =>
  (db().prepare('SELECT detail_json AS detail, reason FROM audit_entries WHERE action = ?').all(action) as Array<{ detail: string; reason: string | null }>).map((r) => ({
    detail: JSON.parse(r.detail) as Record<string, unknown>,
    reason: r.reason,
  }));
const detail = (address_id: string | undefined) => ({ address_id, envelope_actor_id: 'S_C_MGR' });

describe('[13 #7] AddCustomerAddress', () => {
  it('under take-order: the text only in customer_texts, the event has has_landmark and mode add, no audit row; a double tap → changed false; on another customer → 409', async () => {
    const id = await customer();
    const address_id = ulid();
    const r = ok(await h.call(wait(), 'TestAddCustomerAddress', { customer_id: id, address_id, address_text: 'House 12, Street 4', landmark: 'near the mosque', area_id: 'area-1', area_name: 'Lake City' }));
    expect(statements()).toBe(5); // 3 reads + 2 text writes
    expect(r.result).toEqual({ address_id, changed: true, evicted_address_id: null });
    expect(r.events.map((e) => e.payload)).toEqual([{ customer_id: id, address_id, label: 'home', area_id: 'area-1', area_name: 'Lake City', has_landmark: true, mode: 'add' }]);
    expect(JSON.stringify(r.events)).not.toContain('Street 4');
    expect(texts(address_id)).toEqual([{ field: 'address_text', text: 'House 12, Street 4' }, { field: 'landmark', text: 'near the mosque' }]);
    expect(audit('customer_address_changed')).toEqual([]);
    expect(audit('customer_address_removed')).toEqual([]);
    const again = ok(await h.call(wait(), 'AddCustomerAddress', { customer_id: id, address_id, address_text: 'Other text' }));
    expect(again.result).toEqual({ address_id, changed: false, evicted_address_id: null });
    expect(texts(address_id)).toHaveLength(2);
    const other = await customer('03211234567');
    const exists = await h.call(wait(), 'AddCustomerAddress', { customer_id: other, address_id, address_text: 'x' });
    expect(exists.status).toBe(409);
    expect(exists.error?.code).toBe('CUSTOMER_ADDRESS_EXISTS');
  });

  it('A-3: the 6th by a contact-visible caller evicts the least recently used (audited, texts deleted); by a masked caller → 409 CUSTOMER_ADDRESS_LIMIT, nothing removed', async () => {
    const id = await customer();
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const address_id = ulid();
      ids.push(address_id);
      ok(await h.call(wait(), 'AddCustomerAddress', { customer_id: id, address_id, address_text: `House ${i}` }));
      h.hub.clock.advance(1000);
    }
    const masked = await h.call(wait(), 'AddCustomerAddress', { customer_id: id, address_id: ulid(), address_text: 'House 6' });
    expect(masked.status).toBe(409);
    expect(masked.error).toMatchObject({ code: 'CUSTOMER_ADDRESS_LIMIT', details: { limit: 5 } });
    const cashier = await h.call(cash(), 'AddCustomerAddress', { customer_id: id, address_id: ulid(), address_text: 'House 6' }); // own_tables: masked
    expect(cashier.status).toBe(409);
    expect(addresses(id)).toEqual(ids);
    const sixth = ulid();
    const r = ok(await h.call(mgr(), 'AddCustomerAddress', { customer_id: id, address_id: sixth, address_text: 'House 6' }));
    expect(r.result).toEqual({ address_id: sixth, changed: true, evicted_address_id: ids[0] });
    expect(r.events.map((e) => [e.event_type, e.payload.reason ?? null])).toEqual([
      ['CustomerAddressSaved', null],
      ['CustomerAddressRemoved', 'evicted'],
    ]);
    expect(addresses(id)).toEqual([...ids.slice(1), sixth]);
    expect(texts(ids[0]!)).toEqual([]);
    expect(audit('customer_address_removed')).toEqual([{ detail: detail(ids[0]), reason: 'evicted' }]);
  });
});

describe('[13 #8] SaveCustomerAddress / RemoveCustomerAddress', () => {
  it('masked → 403 contact_masked; another customer address → 404; replace audited (address_id only), overwrites the texts; identical → changed false; remove audited, deletes the texts', async () => {
    const id = await customer();
    const address_id = ulid();
    ok(await h.call(wait(), 'AddCustomerAddress', { customer_id: id, address_id, address_text: 'House 12', landmark: 'near the mosque' }));
    for (const [type, payload] of [
      ['SaveCustomerAddress', { customer_id: id, address_id, address_text: 'House 13' }],
      ['RemoveCustomerAddress', { customer_id: id, address_id }],
    ] as const) {
      const r = await h.call(cash(), type, payload);
      expect(r.status, type).toBe(403);
      expect(r.error, type).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'contact_masked' } });
    }
    const other = await customer('03211234567');
    const notHis = await h.call(mgr(), 'SaveCustomerAddress', { customer_id: other, address_id, address_text: 'House 13' });
    expect(notHis.status).toBe(404);
    expect(notHis.error?.code).toBe('CUSTOMER_ADDRESS_NOT_FOUND');
    const same = ok(await h.call(mgr(), 'TestSaveCustomerAddress', { customer_id: id, address_id, address_text: 'House 12', landmark: 'near the mosque' }));
    expect(statements()).toBe(2);
    expect(same.result).toEqual({ changed: false });
    const replaced = ok(await h.call(mgr(), 'TestSaveCustomerAddress', { customer_id: id, address_id, label: 'office', address_text: 'Office 3' }));
    expect(statements()).toBe(4); // 2 reads + text write + landmark delete
    expect(replaced.events.map((e) => e.payload.mode)).toEqual(['replace']);
    expect(texts(address_id)).toEqual([{ field: 'address_text', text: 'Office 3' }]);
    expect(audit('customer_address_changed')).toEqual([{ detail: detail(address_id), reason: null }]);
    const removed = ok(await h.call(mgr(), 'TestRemoveCustomerAddress', { customer_id: id, address_id }));
    expect(statements()).toBe(3);
    expect(removed.result).toEqual({ changed: true });
    expect(addresses(id)).toEqual([]);
    expect(texts(address_id)).toEqual([]);
    expect(audit('customer_address_removed')).toEqual([{ detail: detail(address_id), reason: 'removed' }]);
    expect((await h.call(mgr(), 'RemoveCustomerAddress', { customer_id: id, address_id })).status).toBe(404);
  });

  it('[13 #12] without the command permission → 403, nothing appended (#6 needs take-order, #7 / #8 edit-customer)', async () => {
    const id = await customer();
    const waiter = wait();
    const before = db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    expect((await h.call(waiter, 'RemoveCustomerAddress', { customer_id: id, address_id: ulid() })).status).toBe(403);
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before);
  });
});
