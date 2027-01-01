import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx, type CommandDef } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { DOOR_PAYMENTS_DAYS, eraseCustomerDeliveryTexts, eraseCustomerDoorPhotos, orderOfArchivedCustomer } from '../../delivery/exports.js';
import { draft, Ulid } from './phone-commands.js';

// ⚠️ 13 v1.3 §3.9 L-5, §6.1 L4 (12r v0.10 §6.8, row C-1): `ArchiveCustomer`. The fold wipes the contact (projection.ts);
// what is hub state and no event is erased here, in the command's own transaction: the customer's texts, his deliveries'
// texts, his payments' numbers and pictures. Refused while someone still needs his address or owes him money.

const ArchivePayload = z.object({ customer_id: Ulid, reason: z.enum(['privacy_request', 'duplicate', 'other']) }).strict();

/** 1 statement: a delivery that is not over, or a door payment nobody finished. An order whose rider says it was paid by
 *  wallet or card, and nobody checked yet ("Check later", 12r DP-14), is a door payment to finish. So is one that was not found at
 *  the settle, for the 30 days its number and picture are the rider's only proof (12r §6.8, QA R-42). */
const BLOCKER = `
SELECT order_id, CASE WHEN open = 1 AND live = 0 THEN 'open' ELSE 'door_payment' END AS reason
  FROM (SELECT k.root_order_id AS order_id, k.promised_at,
               k.state NOT IN ('settled', 'cancelled') AS open,
               k.state = 'delivered' AND EXISTS (SELECT 1 FROM delivery_door_payments d WHERE d.bill_key = k.bill_key AND d.state = 'live') AS live,
               EXISTS (SELECT 1 FROM delivery_door_payments d WHERE d.bill_key = k.bill_key AND (d.state = 'unmatched' OR d.owed_minor > 0 OR (d.state = 'not_counted' AND d.recorded_at >= @from))) AS owed,
               EXISTS (SELECT 1 FROM door_return_requests r JOIN alerts a ON a.alert_id = r.alert_id AND a.state = 'open'
                        WHERE r.order_id = k.root_order_id OR r.door_payment_id IN (SELECT d.door_payment_id FROM delivery_door_payments d WHERE d.bill_key = k.bill_key)) AS asked
          FROM delivery_keys k WHERE k.customer_id = @id)
 WHERE open = 1 OR owed = 1 OR asked = 1
 ORDER BY reason = 'open' DESC, promised_at, order_id LIMIT 1`;

/** 1 statement: every `customer_texts` row of the customer: his own, his addresses', his entries' and their lifts'. */
const ERASE_TEXTS = `
DELETE FROM customer_texts WHERE subject_id = @id
   OR subject_id IN (SELECT address_id FROM customer_addresses WHERE customer_id = @id)
   OR subject_id IN (SELECT entry_id FROM customer_blacklist WHERE customer_id = @id)
   OR subject_id IN (SELECT lift_id FROM customer_blacklist WHERE customer_id = @id AND lift_id IS NOT NULL)`;

// L4 ArchiveCustomer. Statements: 2 reads, 4 erases.
export const archiveCustomerCommand = defineCommand({
  commandType: 'ArchiveCustomer',
  payloadSchema: ArchivePayload,
  sessionKind: 'device',
  permission: 'blacklist-customer',
  handle(ctx, p) {
    const { customer_id } = p;
    const c = ctx.tx.db.prepare('SELECT archived_at, blacklist_open FROM customers WHERE customer_id = ?').get(customer_id) as { archived_at: number | null; blacklist_open: number } | undefined;
    if (c === undefined) throw new DomainError('CUSTOMER_NOT_FOUND', { customer_id });
    if (c.archived_at !== null) return { events: [], result: { changed: false } };
    // 12-Q57: the archive frees the phone number, so an open entry would be lost with it
    if (c.blacklist_open > 0) throw new DomainError('CUSTOMER_BLACKLISTED', { open_entries: c.blacklist_open });
    const blocker = ctx.tx.db.prepare(BLOCKER).get({ id: customer_id, from: ctx.clock.branchNow() - DOOR_PAYMENTS_DAYS * 86_400_000 }) as { order_id: string; reason: 'open' | 'door_payment' } | undefined;
    if (blocker !== undefined) throw new DomainError('CUSTOMER_HAS_OPEN_DELIVERY', { ...blocker });
    ctx.tx.db.prepare(ERASE_TEXTS).run({ id: customer_id });
    eraseCustomerDeliveryTexts(ctx, customer_id);
    eraseCustomerDoorPhotos(ctx, customer_id);
    return { events: [draft(ctx, customer_id, 'CustomerArchived', { customer_id, reason: p.reason })], result: { changed: true } };
  },
});

/**
 * 12r §6.8: a rider's tap can reach the hub long after the archive (his phone was off). The payment is recorded as ever
 * (DP-7: money that was paid), its number is not: it was erased for this customer. 1 statement, only for a tap with a number.
 */
function withoutArchivedNumber(def: CommandDef): CommandDef {
  return {
    ...def,
    handle(ctx: CommandCtx, payload, cmd) {
      const p = payload as { order_id: string; reference?: string };
      if (p.reference === undefined || !orderOfArchivedCustomer(ctx.tx.db, p.order_id)) return def.handle(ctx, payload, cmd);
      return def.handle(ctx, { ...p, reference: undefined }, cmd);
    },
  };
}

/** After the delivery commands (server.ts): the late tap's guard stands around #16. */
export function registerArchiveCustomer(app: FastifyInstance): void {
  const registry = commandRegistry(app);
  registry.register(archiveCustomerCommand as unknown as CommandDef);
  const tap = registry.byPath('record-door-payment');
  if (tap === undefined) throw new Error('registerArchiveCustomer: the delivery commands are registered first');
  registry.register(withoutArchivedNumber(tap));
}
