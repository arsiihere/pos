// ⚠️ 13 v1.1 §6.2 Q1 – Q3, §3.7 (V-1 – V-3); §10 tests 16 – 20, 24, 30, 32, 34; §11 task 10.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { activity } from '../../src/auth/session-store';
import { statementCounter } from '../helpers/statement-counter';
import { FX, openDay } from '../orders/fixtures';
import { ok, startCustomers, ulid, type CustomersHub, type Who } from './fixtures';

let h: CustomersHub;
beforeEach(async () => {
  h = await startCustomers();
  openDay(h.hub);
});
afterEach(async () => {
  await h.hub.close();
});

const mgr = () => h.listed('S_C_MGR');
const cash = () => h.who('S_C_CASH');
const wait = () => h.who('S_C_WAIT');
const db = () => h.hub.deps.db;
const reads = () => statementCounter(h.hub.deps.readDb);

async function customer(phone: string, name?: string) {
  const customer_id = ulid();
  ok(await h.call(mgr(), 'CreateCustomer', { customer_id, phone, ...(name === undefined ? {} : { name }) }));
  return customer_id;
}
let orderSeq = 0;
/** A real takeaway SubmitOrder with a phone: links the customer (02b row Q-2). */
async function takeawayBy(who: Who, phone: string) {
  orderSeq += 1;
  const order_id = `T${orderSeq}`;
  ok(await h.call(who, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { phone }, lines: [{ order_item_id: `L${orderSeq}`, item_id: FX.naan, quantity: 1 }] }));
  h.hub.clock.advance(1000);
  return order_id;
}
type Card = { contact_visible: boolean; name: string | null; phones: Array<{ phone: string; is_primary: boolean; typed_by_you: boolean }>; addresses: Array<{ address_text: string; landmark: string | null; area_name: string | null }>; blacklist: unknown };
const card = async (who: Who, phone: string) => {
  const r = await h.query(who, 'customer-by-phone', { phone });
  expect(r.status, r.raw).toBe(200);
  return (r.body.data as { customer: Card | null }).customer;
};

async function richCustomer() {
  const id = await customer('03001234567', 'Rashid');
  ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id: id, phone: '03211234588' }));
  ok(await h.call(mgr(), 'AddCustomerAddress', { customer_id: id, address_id: ulid(), address_text: 'House 12, Street 4', landmark: 'near the mosque', area_id: 'z1', area_name: 'Lake City M-1' }));
  for (const reason of ['refused', 'not_found']) {
    ok(await h.call(mgr(), 'BlacklistCustomer', { customer_id: id, entry_id: ulid(), reason, ...(reason === 'refused' ? { note: 'shouted at the rider' } : {}) }));
    h.hub.clock.advance(1000);
  }
  return id;
}

describe('[13 #16, #18, #19, #24, #32] customer-by-phone', () => {
  // ⚠️ Changed by 12 v1.5 DR-11 (13 v1.2): + 1 read, the open deliveries (test 71)
  it('[13 #16] [13 #19] branch → full card in 4 reads; none → masked, blacklist block identical', async () => {
    await richCustomer();
    const counter = reads();
    const full = (await card(mgr(), '+92 300 1234567'))!;
    expect(counter.count).toBe(4);
    expect(full).toMatchObject({ contact_visible: true, name: 'Rashid' });
    expect(full.phones.map((p) => [p.phone, p.is_primary])).toEqual([
      ['03001234567', true],
      ['03211234588', false],
    ]);
    expect(full.addresses).toMatchObject([{ address_text: 'House 12, Street 4', landmark: 'near the mosque', area_name: 'Lake City M-1' }]);
    const masked = (await card(wait(), '03001234567'))!;
    expect(masked).toMatchObject({ contact_visible: false, name: 'R•••' });
    expect(masked.phones.map((p) => p.phone)).toEqual(['0300•••••67', '0321•••••88']);
    expect(masked.addresses).toMatchObject([{ address_text: '•••', landmark: null, area_name: 'Lake City M-1' }]);
    expect(masked.blacklist).toEqual(full.blacklist);
    expect(full.blacklist).toMatchObject({ blacklisted: true, open_entries: 2, entries: [{ reason: 'not_found' }, { reason: 'refused' }] });
  });

  it('[13 #24] the masked body holds no stored digit beyond the first 4 / last 2, no name, no address text or note', async () => {
    await richCustomer();
    const r = await h.query(wait(), 'customer-by-phone', { phone: '03001234567' });
    for (const secret of ['1234567', '12345', '1234588', 'Rashid', 'Street', 'mosque', 'shouted']) expect(r.raw).not.toContain(secret);
    expect(r.raw.match(/•{5}/g)).toHaveLength(2);
  });

  it('[13 #18] [13 #19] none of the three permissions → 403; unknown → { customer: null } in 1 read; a bad phone → 400, not echoed', async () => {
    const none = h.who('S_C_NONE');
    expect((await h.query(none, 'customer-by-phone', { phone: '03001234567' })).status).toBe(403);
    const counter = reads();
    expect(await card(wait(), '03991234567')).toBeNull();
    expect(counter.count).toBe(1);
    const bad = await h.query(wait(), 'customer-by-phone', { phone: '12x4' });
    expect(bad.status).toBe(400);
    expect(bad.raw).not.toContain('12x4');
  });

  it('[13 #32] counts as activity (the session idle clock resets)', async () => {
    await richCustomer();
    const w = wait();
    activity.drain();
    h.hub.clock.advance(60_000);
    const r = await h.query(w, 'customer-by-phone', { phone: '03001234567' });
    expect(r.status).toBe(200);
    expect(activity.get(w.sessionId)).toBe(h.hub.clock.branchNow());
  });
});

describe('[13 #17] the typed-phone rule below branch', () => {
  it('an own_tables holder: a customer linked to their order → name + the phone they typed in full, others masked; not linked to their orders → fully masked', async () => {
    const id = await richCustomer();
    expect((await card(cash(), '03001234567'))!).toMatchObject({ contact_visible: false, name: 'R•••' });
    await takeawayBy(cash(), '0321 1234588'); // the cashier types the second phone
    const typed = (await card(cash(), '03001234567'))!;
    expect(typed.contact_visible).toBe(false);
    expect(typed.name).toBe('Rashid');
    expect(typed.phones.map((p) => [p.phone, p.typed_by_you])).toEqual([
      ['0300•••••67', false],
      ['03211234588', true],
    ]);
    expect(typed.addresses[0]!.address_text).toBe('•••');
    expect(db().prepare('SELECT customer_id FROM customer_orders').pluck().all()).toEqual([id]);
    await customer('03451234567', 'Other');
    expect((await card(cash(), '03451234567'))!.name).toBe('O•••');
  });
});

describe('[13 #30] customer-view', () => {
  it('full vs masked (entry notes •••), the typed rule, 404, last orders by placed_at, totals; 5 reads', async () => {
    const id = await richCustomer();
    const first = await takeawayBy(mgr(), '03001234567');
    const second = await takeawayBy(mgr(), '03001234567');
    const counter = reads();
    const full = await h.query(mgr(), 'customer-view', { customer_id: id });
    expect(counter.count).toBe(5);
    expect(full.status, full.raw).toBe(200);
    const d = full.body.data as {
      card: Card;
      blacklist_history: { entries: Array<{ reason: string; note: string | null }>; total: number };
      last_orders: Array<{ order_id: string }>;
      totals: { orders_count: number; last_order_at: number; spent_minor: null };
    };
    expect(d.card.contact_visible).toBe(true);
    expect(d.blacklist_history.total).toBe(2);
    expect(d.blacklist_history.entries.map((e) => [e.reason, e.note])).toEqual([
      ['not_found', null],
      ['refused', 'shouted at the rider'],
    ]);
    expect(d.last_orders.map((o) => o.order_id)).toEqual([second, first]);
    expect(d.totals).toMatchObject({ orders_count: 2, spent_minor: null });
    const masked = await h.query(cash(), 'customer-view', { customer_id: id }); // edit-customer, contact below branch
    expect(masked.status).toBe(200);
    const m = masked.body.data as typeof d;
    expect(m.card.name).toBe('R•••');
    expect(m.blacklist_history.entries.map((e) => e.note)).toEqual([null, '•••']);
    expect(masked.raw).not.toContain('shouted');
    expect((await h.query(mgr(), 'customer-view', { customer_id: ulid() })).body.error?.code).toBe('CUSTOMER_NOT_FOUND');
    expect((await h.query(wait(), 'customer-view', { customer_id: id })).status).toBe(403);
  });
});

describe('[13 #20, #34] customer-search', () => {
  it('[13 #20] digits ≥ 4 → each customer once even with two matching phones; < 4 → 400; letters → name prefix, case-insensitive, name order, keyset stable across an insert; 2 reads', async () => {
    const a = await customer('03001234567', 'sana');
    ok(await h.call(mgr(), 'AddCustomerPhone', { customer_id: a, phone: '03001234999' }));
    const b = await customer('03009999999', 'Saad');
    await customer('03451111111', 'Rashid');
    const counter = reads();
    const digits = await h.query(mgr(), 'customer-search', { q: '0300' });
    expect(counter.count).toBe(2);
    expect((digits.body.data as { items: Array<{ customer_id: string }> }).items.map((i) => i.customer_id)).toEqual([a, b]);
    const plain = await h.query(mgr(), 'customer-search', { q: '300 123' });
    expect((plain.body.data as { items: unknown[] }).items).toHaveLength(1);
    expect((await h.query(mgr(), 'customer-search', { q: '030' })).status).toBe(400);
    const p1 = await h.query(mgr(), 'customer-search', { q: 'SA', limit: 1 });
    const items1 = (p1.body.data as { items: Array<{ name: string; primary_phone: string; blacklisted: boolean }> }).items;
    expect(items1.map((i) => i.name)).toEqual(['Saad']);
    expect(items1[0]).toMatchObject({ primary_phone: '03009999999', blacklisted: false });
    await customer('03461111111', 'Saba'); // inserted between pages, sorts before `sana`
    const p2 = await h.query(mgr(), 'customer-search', { q: 'sa', limit: 1, cursor: p1.body.meta!.next_cursor! });
    expect((p2.body.data as { items: Array<{ name: string }> }).items.map((i) => i.name)).toEqual(['Saba']);
    const p3 = await h.query(mgr(), 'customer-search', { q: 'sa', limit: 1, cursor: p2.body.meta!.next_cursor! });
    expect((p3.body.data as { items: Array<{ name: string }> }).items.map((i) => i.name)).toEqual(['sana']);
    expect(p3.body.meta!.next_cursor).toBeNull();
  });

  it('[13 #34] without a listed blacklist-customer device → 403; limit 51 → 400', async () => {
    expect((await h.query(h.everyone('S_C_MGR'), 'customer-search', { q: 'sa' })).status).toBe(403);
    expect((await h.query(cash(), 'customer-search', { q: 'sa' })).status).toBe(403);
    expect((await h.query(mgr(), 'customer-search', { q: 'sa', limit: 51 })).status).toBe(400);
  });
});
