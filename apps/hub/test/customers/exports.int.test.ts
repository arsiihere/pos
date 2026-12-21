// ⚠️ 13 v1.1 §3.3 exports, §3.4 find-or-create; §10 test 21; §11 task 8. Each export runs inside a test-only command
// (its real transaction and ctx); the statements are counted around the export only.
import type { EventDraft } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import * as x from '../../src/customers/exports';
import { ok, startCustomers, ulid, type CustomersHub } from './fixtures';

let h: CustomersHub;
type Probe = (ctx: CommandCtx) => { events?: EventDraft[]; value: unknown };
let probe: Probe = () => ({ value: null });
let reads = -1;

beforeEach(async () => {
  h = await startCustomers();
  commandRegistry(h.hub.app).register(
    defineCommand({
      commandType: 'TestCustomerExport',
      payloadSchema: z.object({}).strict(),
      sessionKind: 'device',
      permission: 'take-order',
      handle(ctx) {
        h.counter.reset();
        const r = probe(ctx);
        reads = h.counter.count;
        return { events: r.events ?? [], result: { value: r.value as never } };
      },
    }),
  );
});
afterEach(async () => {
  await h.hub.close();
});

const mgr = () => h.listed('S_C_MGR');
const db = () => h.hub.deps.db;
async function run(who: ReturnType<CustomersHub['who']>, p: Probe) {
  probe = p;
  return ok(await h.call(who, 'TestCustomerExport', {}));
}
async function customer(phone = '03001234567', name?: string) {
  const customer_id = ulid();
  ok(await h.call(mgr(), 'CreateCustomer', { customer_id, phone, ...(name === undefined ? {} : { name }) }));
  return customer_id;
}

describe('[13 #21] exports', () => {
  it('customerOfPhone → { customer_id, name } in 1 read, null when none', async () => {
    const id = await customer('03001234567', 'Rashid');
    expect((await run(mgr(), (ctx) => ({ value: x.customerOfPhone(ctx, '+92 300 1234567') }))).result).toEqual({ value: { customer_id: id, name: 'Rashid' } });
    expect(reads).toBe(1);
    expect((await run(mgr(), (ctx) => ({ value: x.customerOfPhone(ctx, '03991234567') }))).result).toEqual({ value: null });
  });

  it('linkCustomerAtSubmit: new → CustomerCreated (order) + OrderCustomerLinked, returns the new id; known null → 0 reads; found + null name + typed → CustomerNameSet, 0 reads with known; stored name never overwritten; known absent → 1 read', async () => {
    const created = await run(mgr(), (ctx) => {
      const r = x.linkCustomerAtSubmit(ctx, { order_id: 'order-1', phone: '03001234567', customer_name: 'Rashid' });
      return { events: r.drafts, value: r.customer_id };
    });
    expect(reads).toBe(1);
    const id = created.result!.value as string;
    expect(created.events.map((e) => [e.event_type, e.payload])).toEqual([
      ['CustomerCreated', { customer_id: id, name: 'Rashid', phone: '03001234567', source: 'order', order_id: 'order-1' }],
      ['OrderCustomerLinked', { customer_id: id, order_id: 'order-1' }],
    ]);
    expect(db().prepare('SELECT customer_id FROM customer_orders WHERE order_id = ?').pluck().get('order-1')).toBe(id);

    await run(mgr(), (ctx) => ({ events: x.linkCustomerAtSubmit(ctx, { order_id: 'order-2', phone: '03211234567', customer_name: null, known: null }).drafts, value: null }));
    expect(reads).toBe(0);

    const noName = await customer('03331234567');
    const filled = await run(mgr(), (ctx) => ({ events: x.linkCustomerAtSubmit(ctx, { order_id: 'order-3', phone: '03331234567', customer_name: 'Sana', known: { customer_id: noName, name: null } }).drafts, value: null }));
    expect(reads).toBe(0);
    expect(filled.events.map((e) => [e.event_type, e.payload.name ?? null])).toEqual([
      ['CustomerNameSet', 'Sana'],
      ['OrderCustomerLinked', null],
    ]);
    const kept = await run(mgr(), (ctx) => ({ events: x.linkCustomerAtSubmit(ctx, { order_id: 'order-4', phone: '0300 1234567', customer_name: 'bhai' }).drafts, value: null }));
    expect(reads).toBe(1);
    expect(kept.events.map((e) => e.event_type)).toEqual(['OrderCustomerLinked']);
    expect(db().prepare('SELECT name FROM customers WHERE customer_id = ?').pluck().get(id)).toBe('Rashid');
  });

  it('addressDrafts evicts as A-3 for a visible caller; a masked caller at 5 → skipped limit, no drafts, no throw; addressUsedDrafts moves the address to the top; savedAddress carries the text', async () => {
    const id = await customer();
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const address_id = ulid();
      ids.push(address_id);
      ok(await h.call(mgr(), 'AddCustomerAddress', { customer_id: id, address_id, address_text: `House ${i}`, ...(i === 0 ? { landmark: 'near the mosque' } : {}) }));
      h.hub.clock.advance(1000);
    }
    const input = (address_id: string): x.AddressInput => ({ customer_id: id, address_id, label: 'home', area_id: null, area_name: null, address_text: 'House 6', landmark: null });
    const masked = await run(h.who('S_C_WAIT'), (ctx) => ({ value: x.addressDrafts(ctx, input(ulid())) }));
    expect(reads).toBe(2);
    expect(masked.result!.value).toEqual({ drafts: [], texts: [], evicted_address_id: null, skipped: 'limit', changed: false });

    const used = await run(mgr(), (ctx) => ({ events: x.addressUsedDrafts(ctx, id, ids[0]!, 'order-9'), value: null }));
    expect(reads).toBe(0);
    expect(used.events.map((e) => e.payload)).toEqual([{ customer_id: id, address_id: ids[0], order_id: 'order-9' }]);

    const sixth = ulid();
    const evict = await run(mgr(), (ctx) => {
      const r = x.addressDrafts(ctx, input(sixth));
      x.writeCustomerTexts(ctx, r.texts);
      return { events: r.drafts, value: r.evicted_address_id };
    });
    expect(evict.result!.value).toBe(ids[1]); // ids[0] was used last, so ids[1] is now the least recently used

    expect((await run(mgr(), (ctx) => ({ value: x.savedAddress(ctx, id, ids[0]!) }))).result!.value).toMatchObject({ address_id: ids[0], address_text: 'House 0', landmark: 'near the mosque' });
    expect(reads).toBe(1);
    expect((await run(mgr(), (ctx) => ({ value: x.savedAddress(ctx, ulid(), ids[0]!) }))).result!.value).toBeNull();
  });

  it('blacklistDrafts refuses other without a note and is idempotent per order; blacklistState → newest 5 open entries in 1 read; contactVisible follows V-1 branch', async () => {
    const id = await customer();
    db().prepare('INSERT INTO customer_orders (order_id, customer_id, linked_at) VALUES (?, ?, 0)').run('order-1', id); // the link arrives with task 9
    probe = (ctx) => ({ value: x.blacklistDrafts(ctx, { customer_id: id, entry_id: ulid(), reason: 'other', note: null, order_id: null }) });
    expect((await h.call(mgr(), 'TestCustomerExport', {})).status).toBe(400);
    const first = await run(mgr(), (ctx) => {
      const r = x.blacklistDrafts(ctx, { customer_id: id, entry_id: ulid(), reason: 'refused', note: null, order_id: 'order-1' });
      return { events: r.drafts, value: r.changed };
    });
    expect(first.result!.value).toBe(true);
    const again = await run(mgr(), (ctx) => ({ value: x.blacklistDrafts(ctx, { customer_id: id, entry_id: ulid(), reason: 'refused', note: null, order_id: 'order-1' }).changed }));
    expect(again.result!.value).toBe(false);
    for (let i = 0; i < 5; i += 1) {
      h.hub.clock.advance(1000);
      ok(await h.call(mgr(), 'BlacklistCustomer', { customer_id: id, entry_id: ulid(), reason: i === 4 ? 'not_found' : 'wrong_address' }));
    }
    const state = (await run(mgr(), (ctx) => ({ value: x.blacklistState(ctx, id) }))).result!.value as x.CustomerCard['blacklist'];
    expect(reads).toBe(1);
    expect(state.blacklisted).toBe(true);
    expect(state.open_entries).toBe(6);
    expect(state.entries).toHaveLength(5);
    expect(state.entries[0]!.reason).toBe('not_found');
    expect(state.last_at).toBe(state.entries[0]!.at);
    expect((await run(mgr(), (ctx) => ({ value: x.contactVisible(ctx) }))).result!.value).toBe(true);
    expect(reads).toBe(0);
    expect((await run(h.who('S_C_CASH'), (ctx) => ({ value: x.contactVisible(ctx) }))).result!.value).toBe(false);
  });
});
