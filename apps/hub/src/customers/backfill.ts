import { phoneKey } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../commands/registry.js';
import { commandRegistry } from '../commands/route.js';
import { draft } from './commands/phone-commands.js';

// ⚠️ 13 v1.1 §6.1 #11, §6.1a, §11 task 11: link the orders placed before 13 (or while their key was free). Hub admin
// command `POST /admin/commands/backfill-customers` (`access-hub-admin`). 3 reads + 1 cursor write; ≤ 200 orders per
// call → ≤ 600 events; one command = one transaction. The cursor lives in the hub-state row `customer_backfill`.

export const BACKFILL_BATCH = 200;

interface UnlinkedOrder {
  order_id: string;
  phone: string;
  phone_key: string;
  customer_name: string | null;
  placed_at: number;
}

const UNLINKED = `o.phone_key IS NOT NULL AND o.cancelled_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM customer_orders co WHERE co.order_id = o.order_id)`;

export function backfillCustomers(ctx: CommandCtx): { events: EventDraft[]; result: { created: number; linked: number; remaining: number } } {
  const db = ctx.tx.db;
  // (1) the next unlinked orders from the cursor, oldest first
  const orders = db
    .prepare(
      `SELECT o.order_id, o.phone, o.phone_key, o.customer_name, o.placed_at FROM orders o
        WHERE ${UNLINKED} AND o.placed_at >= (SELECT cursor_ms FROM customer_backfill)
        ORDER BY o.placed_at, o.order_id LIMIT ${BACKFILL_BATCH}`,
    )
    .all() as UnlinkedOrder[];
  if (orders.length === 0) return { events: [], result: { created: 0, linked: 0, remaining: 0 } };
  // (2) the current owner of each key
  const keys = [...new Set(orders.map((o) => o.phone_key))];
  const owners = new Map(
    (db
      .prepare('SELECT p.phone_key, c.customer_id, c.name FROM customer_phones p JOIN customers c ON c.customer_id = p.customer_id WHERE p.phone_key IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(keys)) as Array<{ phone_key: string; customer_id: string; name: string | null }>).map((r) => [r.phone_key, r]),
  );
  // the newest order of each key in this batch (its typed digits), and the newest non-null name
  const newest = new Map<string, UnlinkedOrder>();
  const newestName = new Map<string, string>();
  for (const o of orders) {
    newest.set(o.phone_key, o);
    if (o.customer_name !== null) newestName.set(o.phone_key, o.customer_name);
  }
  const events: EventDraft[] = [];
  const customerOf = new Map<string, string>();
  let created = 0;
  for (const o of orders) {
    let customer_id = customerOf.get(o.phone_key);
    if (customer_id === undefined) {
      const owner = owners.get(o.phone_key);
      const name = newestName.get(o.phone_key) ?? null;
      if (owner === undefined) {
        customer_id = ctx.ids.next();
        const n = newest.get(o.phone_key)!;
        if (phoneKey(n.phone) !== o.phone_key) throw new Error('backfill: phone and key disagree'); // a bug, never data
        events.push(draft(ctx, customer_id, 'CustomerCreated', { customer_id, name, phone: n.phone, source: 'order', order_id: n.order_id }));
        created += 1;
      } else {
        customer_id = owner.customer_id;
        if (owner.name === null && name !== null) events.push(draft(ctx, customer_id, 'CustomerNameSet', { customer_id, name, source: 'order' }));
      }
      customerOf.set(o.phone_key, customer_id);
    }
    events.push(draft(ctx, customer_id, 'OrderCustomerLinked', { customer_id, order_id: o.order_id }));
  }
  const cursor = orders.at(-1)!.placed_at;
  // + 1 write: the cursor (hub state)
  db.prepare('UPDATE customer_backfill SET cursor_ms = ?').run(cursor);
  // (3) what is left from the cursor; this batch's links fold after the handler, so they are not counted
  const unlinked = db.prepare(`SELECT COUNT(*) FROM orders o WHERE ${UNLINKED} AND o.placed_at >= ?`).pluck().get(cursor) as number;
  const batchAtOrAfter = orders.filter((o) => o.placed_at >= cursor).length;
  return { events, result: { created, linked: orders.length, remaining: unlinked - batchAtOrAfter } };
}

export const backfillCustomersCommand = defineCommand({
  commandType: 'BackfillCustomers',
  payloadSchema: z.object({}).strict(),
  sessionKind: 'admin',
  permission: 'access-hub-admin',
  handle: (ctx) => backfillCustomers(ctx),
});

export function registerCustomerBackfill(app: FastifyInstance): void {
  commandRegistry(app).register(backfillCustomersCommand);
}
