import { DomainError, parsePhone, phoneKey, ULID_RE } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CommandCtx, CommandDef } from '../../commands/registry.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { requireContactVisible } from '../visibility.js';

// ⚠️ 13 v1.1 §6.1 #1 – #5, §3.2 (C-2 one to five phones, one primary; C-3 one key, one customer), §11 task 5.
// Handler statements (§6.1 convention): ≤ 2 each — the customer row and the key / phone rows (#2 needs only the
// customer row: 1; §6.1's column is read as an upper bound). Results never carry contact
// (V-4). `sessionKind: 'device'`, not queueable. Unknown customer → 404 CUSTOMER_NOT_FOUND.

export const PHONE_LIMIT = 5;
export const Ulid = z.string().regex(ULID_RE);
/** P-1: `parsePhone`; a refused phone reports its path and code only (never the value). */
export const Phone = z
  .string()
  .refine((p) => parsePhone(p) !== null, 'phone must be 10–13 digits (+, spaces and dashes allowed)')
  .transform((p) => parsePhone(p)!);
const Name = z.string().trim().min(1).max(40);

export const draft = (ctx: CommandCtx, customer_id: string, event_type: string, payload: Record<string, unknown>): EventDraft =>
  ({
    stream_type: 'customer',
    stream_id: customer_id,
    event_type,
    schema_version: 1,
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
    payload,
  }) as EventDraft;

interface CustomerRow {
  customer_id: string;
  name: string | null;
  primary_phone_key: string | null;
  archived_at: number | null;
  blacklist_open: number;
}

/** 1 statement: the customer, or 404 / 409 archived (§6.1 common rules). */
export function customerOrThrow(ctx: CommandCtx, customer_id: string): CustomerRow {
  const row = ctx.tx.db.prepare('SELECT customer_id, name, primary_phone_key, archived_at, blacklist_open FROM customers WHERE customer_id = ?').get(customer_id) as CustomerRow | undefined;
  if (row === undefined) throw new DomainError('CUSTOMER_NOT_FOUND', { customer_id });
  if (row.archived_at !== null) throw new DomainError('CUSTOMER_ARCHIVED', { customer_id });
  return row;
}

/** 1 statement: the customer's phones, oldest first (`added_at`, then key). */
function phonesOf(ctx: CommandCtx, customer_id: string): Array<{ phone_key: string; phone: string }> {
  return ctx.tx.db.prepare('SELECT phone_key, phone FROM customer_phones WHERE customer_id = ? ORDER BY added_at, phone_key').all(customer_id) as Array<{ phone_key: string; phone: string }>;
}

// #1 CreateCustomer ------------------------------------------------------------------------------------------------
const CreatePayload = z.object({ customer_id: Ulid, phone: Phone, name: Name.optional() }).strict();
export const createCustomerCommand = defineCommand({
  commandType: 'CreateCustomer',
  payloadSchema: CreatePayload,
  sessionKind: 'device',
  permission: 'edit-customer',
  hashOmit: ['name'],
  handle(ctx, p) {
    const key = phoneKey(p.phone);
    const owner = ctx.tx.db.prepare('SELECT customer_id FROM customer_phones WHERE phone_key = ?').pluck().get(key) as string | undefined;
    const exists = ctx.tx.db.prepare('SELECT 1 FROM customers WHERE customer_id = ?').pluck().get(p.customer_id) !== undefined;
    if (owner === p.customer_id) return { events: [], result: { customer_id: p.customer_id, changed: false } };
    if (owner !== undefined) throw new DomainError('CUSTOMER_PHONE_TAKEN', { customer_id: owner });
    if (exists) throw new DomainError('CUSTOMER_ALREADY_EXISTS', { customer_id: p.customer_id });
    const events = [draft(ctx, p.customer_id, 'CustomerCreated', { customer_id: p.customer_id, name: p.name ?? null, phone: p.phone, source: 'manual', order_id: null })];
    return { events, result: { customer_id: p.customer_id, changed: true } };
  },
});

// #2 SetCustomerName -----------------------------------------------------------------------------------------------
const NamePayload = z.object({ customer_id: Ulid, name: Name }).strict();
export const setCustomerNameCommand = defineCommand({
  commandType: 'SetCustomerName',
  payloadSchema: NamePayload,
  sessionKind: 'device',
  permission: 'edit-customer',
  hashOmit: ['name'],
  handle(ctx, p) {
    const c = customerOrThrow(ctx, p.customer_id);
    requireContactVisible(ctx);
    if (c.name === p.name) return { events: [], result: { changed: false } };
    return { events: [draft(ctx, p.customer_id, 'CustomerNameSet', { customer_id: p.customer_id, name: p.name, source: 'manual' })], result: { changed: true } };
  },
});

// #3 AddCustomerPhone ----------------------------------------------------------------------------------------------
const AddPhonePayload = z.object({ customer_id: Ulid, phone: Phone, make_primary: z.boolean().optional() }).strict();
export const addCustomerPhoneCommand = defineCommand({
  commandType: 'AddCustomerPhone',
  payloadSchema: AddPhonePayload,
  sessionKind: 'device',
  permission: 'edit-customer',
  handle(ctx, p) {
    const c = customerOrThrow(ctx, p.customer_id);
    const key = phoneKey(p.phone);
    const owner = ctx.tx.db
      .prepare('SELECT (SELECT customer_id FROM customer_phones WHERE phone_key = ?) AS customer_id, (SELECT COUNT(*) FROM customer_phones WHERE customer_id = ?) AS n')
      .get(key, p.customer_id) as { customer_id: string | null; n: number };
    const primarySet = draft(ctx, p.customer_id, 'CustomerPrimaryPhoneSet', { customer_id: p.customer_id, phone: p.phone });
    if (owner.customer_id === p.customer_id) {
      if (p.make_primary === true && c.primary_phone_key !== key) return { events: [primarySet], result: { changed: true } };
      return { events: [], result: { changed: false } };
    }
    if (owner.customer_id !== null) throw new DomainError('CUSTOMER_PHONE_TAKEN', { customer_id: owner.customer_id });
    if (owner.n >= PHONE_LIMIT) throw new DomainError('CUSTOMER_PHONE_LIMIT', { limit: PHONE_LIMIT });
    const events = [draft(ctx, p.customer_id, 'CustomerPhoneAdded', { customer_id: p.customer_id, phone: p.phone })];
    if (p.make_primary === true) events.push(primarySet);
    return { events, result: { changed: true } };
  },
});

// #4 RemoveCustomerPhone -------------------------------------------------------------------------------------------
const PhonePayload = z.object({ customer_id: Ulid, phone: Phone }).strict();
export const removeCustomerPhoneCommand = defineCommand({
  commandType: 'RemoveCustomerPhone',
  payloadSchema: PhonePayload,
  sessionKind: 'device',
  permission: 'edit-customer',
  handle(ctx, p) {
    const c = customerOrThrow(ctx, p.customer_id);
    requireContactVisible(ctx);
    const key = phoneKey(p.phone);
    const all = phonesOf(ctx, p.customer_id);
    const mine = all.find((x) => x.phone_key === key);
    if (mine === undefined) throw new DomainError('CUSTOMER_PHONE_NOT_FOUND', { customer_id: p.customer_id });
    if (all.length === 1) throw new DomainError('CUSTOMER_LAST_PHONE', { customer_id: p.customer_id });
    const events = [draft(ctx, p.customer_id, 'CustomerPhoneRemoved', { customer_id: p.customer_id, phone: mine.phone })];
    if (c.primary_phone_key === key) {
      const next = all.find((x) => x.phone_key !== key)!; // the oldest remaining
      events.push(draft(ctx, p.customer_id, 'CustomerPrimaryPhoneSet', { customer_id: p.customer_id, phone: next.phone }));
    }
    return { events, result: { changed: true } };
  },
});

// #5 SetPrimaryCustomerPhone ---------------------------------------------------------------------------------------
export const setPrimaryCustomerPhoneCommand = defineCommand({
  commandType: 'SetPrimaryCustomerPhone',
  payloadSchema: PhonePayload,
  sessionKind: 'device',
  permission: 'edit-customer',
  handle(ctx, p) {
    const c = customerOrThrow(ctx, p.customer_id);
    requireContactVisible(ctx);
    const key = phoneKey(p.phone);
    const owner = ctx.tx.db.prepare('SELECT customer_id, phone FROM customer_phones WHERE phone_key = ?').get(key) as { customer_id: string; phone: string } | undefined;
    if (owner?.customer_id !== p.customer_id) throw new DomainError('CUSTOMER_PHONE_NOT_FOUND', { customer_id: p.customer_id });
    if (c.primary_phone_key === key) return { events: [], result: { changed: false } };
    return { events: [draft(ctx, p.customer_id, 'CustomerPrimaryPhoneSet', { customer_id: p.customer_id, phone: owner.phone })], result: { changed: true } };
  },
});

export const customerCommands: CommandDef[] = [createCustomerCommand, setCustomerNameCommand, addCustomerPhoneCommand, removeCustomerPhoneCommand, setPrimaryCustomerPhoneCommand] as unknown as CommandDef[];

export function registerCustomerPhoneCommands(app: FastifyInstance): void {
  const registry = commandRegistry(app);
  for (const def of customerCommands) registry.register(def);
}
