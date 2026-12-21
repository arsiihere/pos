// ⚠️ 13 v1.1 §6.1 #11, §6.1a; §10 tests 19 (backfill part), 22; §11 task 11.
import type { EventDraft } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { backfillCustomers } from '../../src/customers/backfill';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { appendOrder, FX, openDay } from '../orders/fixtures';
import { openSession, pairDevice } from '../helpers/test-hub';
import { ok, startCustomers, ulid, type CustomersHub } from './fixtures';

let h: CustomersHub;
let statements = -1;
beforeEach(async () => {
  h = await startCustomers();
  openDay(h.hub);
  commandRegistry(h.hub.app).register(
    defineCommand({
      commandType: 'TestBackfillCustomers',
      payloadSchema: z.object({}).strict(),
      sessionKind: 'admin',
      permission: 'access-hub-admin',
      handle(ctx) {
        h.counter.reset();
        try {
          return backfillCustomers(ctx);
        } finally {
          statements = h.counter.count;
        }
      },
    }),
  );
});
afterEach(async () => {
  await h.hub.close();
});

const db = () => h.hub.deps.db;
let seq = 0;
/** A takeaway placed before 13 (no link): the order batch, then its OrderContactSet. */
function oldOrder(phone: string, customer_name: string | null = null): string {
  seq += 1;
  const { order_id } = appendOrder(h.hub, { order_type: 'takeaway', lines: [{ order_item_id: `BL${seq}`, item_id: FX.naan }] });
  const at = h.hub.clock.branchNow();
  h.hub.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'order', stream_id: order_id, event_type: 'OrderContactSet', schema_version: 1, payload: { order_id, customer_name, phone }, occurred_at: at, actor_id: 'S_WAIT', device_id: 'D_FIXTURE' } as EventDraft]),
  );
  h.hub.clock.advance(10);
  return order_id;
}
function admin() {
  const device = pairDevice(h.hub, { type: 'tablet' });
  const session = openSession(h.hub, { kind: 'admin', staffId: 'S_OWNER', deviceId: device.deviceId });
  return { token: device.token, session: session.token, deviceId: device.deviceId };
}
async function run(a: ReturnType<typeof admin>, type = 'BackfillCustomers') {
  seq += 1;
  const res = await h.hub.app.inject({
    method: 'POST',
    url: `/admin/commands/${type === 'BackfillCustomers' ? 'backfill-customers' : 'test-backfill-customers'}`,
    headers: { authorization: `Bearer ${a.token}`, 'x-admin-session': a.session },
    payload: { command_id: `bf-${seq}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: type, payload: {}, occurred_at: h.hub.clock.branchNow(), actor_id: 'S_OWNER', device_id: a.deviceId },
  });
  expect(res.statusCode, res.body).toBe(200);
  const data = res.json().data as { event_ids: string[]; result: { created: number; linked: number; remaining: number } };
  return { ...data.result, events: data.event_ids.length };
}
const phoneOf = (i: number) => `0300${String(1000000 + i).slice(1)}`;
const links = () => db().prepare('SELECT COUNT(*) FROM customer_orders').pluck().get();

describe('[13 #22] BackfillCustomers', () => {
  it('500 unlinked orders over 150 keys → 200, 200, 100 then 0; ≤ 600 events; the cursor advances; 3 + 1 statements', async () => {
    for (let i = 0; i < 500; i += 1) oldOrder(phoneOf(i % 150), i === 499 ? 'Last' : null);
    const a = admin();
    const first = await run(a, 'TestBackfillCustomers');
    expect(statements).toBe(4);
    expect(first).toMatchObject({ created: 150, linked: 200, remaining: 300 });
    expect(first.events).toBe(350);
    expect(await run(a)).toMatchObject({ created: 0, linked: 200, remaining: 100 });
    const third = await run(a);
    expect(third).toMatchObject({ created: 0, linked: 100, remaining: 0 });
    expect(third.events).toBe(101); // 100 links + one CustomerNameSet ('Last', its key's customer has no name)
    expect(await run(a)).toMatchObject({ created: 0, linked: 0, remaining: 0 });
    expect(links()).toBe(500);
    expect(db().prepare('SELECT COUNT(*) FROM customers').pluck().get()).toBe(150);
    expect(db().prepare("SELECT COUNT(*) FROM customers WHERE name = 'Last'").pluck().get()).toBe(1);
    expect(db().prepare('SELECT cursor_ms FROM customer_backfill').pluck().get()).toBeGreaterThan(0);
  }, 20_000); // ⚠️ owner D-25 (2026-12-21): it checks counts, not speed (CLAUDE.md: no timing asserts in the normal gate); the 5 s default failed once on CI

  it('a customer created at submit after the migration gets its older orders linked; a freed key causes no clash; cancelled orders are not linked', async () => {
    const older = oldOrder('03001234567', 'Rashid');
    const cancelled = oldOrder('03001234567');
    db().prepare('UPDATE orders SET cancelled_at = 1 WHERE order_id = ?').run(cancelled); // the cancel's fold, here by hand
    const freedOrder = oldOrder('03211234567');
    const id = ulid();
    ok(await h.call(h.listed('S_C_MGR'), 'CreateCustomer', { customer_id: id, phone: '03001234567' }));
    const other = ulid();
    ok(await h.call(h.listed('S_C_MGR'), 'CreateCustomer', { customer_id: other, phone: '03451234567' }));
    ok(await h.call(h.listed('S_C_MGR'), 'AddCustomerPhone', { customer_id: other, phone: '03211234567' }));
    ok(await h.call(h.listed('S_C_MGR'), 'RemoveCustomerPhone', { customer_id: other, phone: '03211234567' })); // the key is free again
    const r = await run(admin());
    expect(r).toMatchObject({ created: 1, linked: 2, remaining: 0 });
    const owner = (order_id: string) => db().prepare('SELECT customer_id FROM customer_orders WHERE order_id = ?').pluck().get(order_id);
    expect(owner(older)).toBe(id);
    expect(owner(cancelled)).toBeUndefined();
    expect(owner(freedOrder)).not.toBe(other);
    expect(db().prepare('SELECT name FROM customers WHERE customer_id = ?').pluck().get(id)).toBe('Rashid');
  });

  it('a staff session cannot run it (admin only)', async () => {
    const r = await h.call(h.listed('S_C_MGR'), 'BackfillCustomers', {});
    expect(r.status).not.toBe(200);
  });
});
