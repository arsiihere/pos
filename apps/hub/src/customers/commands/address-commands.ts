import { DomainError } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CommandCtx, CommandDef } from '../../commands/registry.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { writeCustomerTexts, type CustomerTextWrite } from '../texts.js';
import { contactVisibleToCaller, requireContactVisible } from '../visibility.js';
import { customerOrThrow, draft, Ulid } from './phone-commands.js';

// ⚠️ 13 v1.1 §3.5 (A-1 – A-6), §6.1 #6 – #8, §3.3 exports `addressDrafts` (§11 task 6). Text and landmark live only in
// `customer_texts` (A-1); events carry `has_landmark` and the structure. #6 is `take-order` (A-5); #7 / #8 need the
// contact visible (A-6). Audit rows come from `audit-map.ts` (replace, remove, evicted).

export const ADDRESS_LIMIT = 5;
const Label = z.enum(['home', 'office', 'other']);
const AddressFields = {
  customer_id: Ulid,
  address_id: Ulid,
  label: Label.optional(),
  area_id: z.string().min(1).max(64).optional(),
  area_name: z.string().trim().min(1).max(60).optional(),
  address_text: z.string().trim().min(1).max(200),
  landmark: z.string().trim().min(1).max(100).optional(),
};
const AddressPayload = z.object(AddressFields).strict();

export interface AddressInput {
  customer_id: string;
  address_id: string;
  label: 'home' | 'office' | 'other';
  area_id: string | null;
  area_name: string | null;
  address_text: string;
  landmark: string | null;
}

const normal = (p: z.infer<typeof AddressPayload>): AddressInput => ({
  customer_id: p.customer_id,
  address_id: p.address_id,
  label: p.label ?? 'home', // A-1: the command fills the default
  area_id: p.area_id ?? null,
  area_name: p.area_name ?? null,
  address_text: p.address_text,
  landmark: p.landmark ?? null,
});

const savedDraft = (ctx: CommandCtx, a: AddressInput, mode: 'add' | 'replace'): EventDraft =>
  draft(ctx, a.customer_id, 'CustomerAddressSaved', {
    customer_id: a.customer_id,
    address_id: a.address_id,
    label: a.label,
    area_id: a.area_id,
    area_name: a.area_name,
    has_landmark: a.landmark !== null,
    mode,
  });

const addressTexts = (a: AddressInput): CustomerTextWrite[] => [
  { subject_id: a.address_id, field: 'address_text', text: a.address_text },
  a.landmark === null ? { subject_id: a.address_id, field: 'landmark', erase: true } : { subject_id: a.address_id, field: 'landmark', text: a.landmark },
];

export interface AddressDrafts {
  drafts: EventDraft[];
  texts: CustomerTextWrite[];
  evicted_address_id: string | null;
  skipped: null | 'limit';
  changed: boolean;
}

/**
 * §3.3 `addressDrafts` (add only, A-5): 2 statements. Same `address_id` on this customer → `changed: false`; on
 * another → `409 CUSTOMER_ADDRESS_EXISTS`. At 5: a contact-visible caller evicts the least recently used (A-3); a
 * masked caller gets `skipped: 'limit'` and no drafts (A-5a, no throw). The caller writes `texts` (`writeCustomerTexts`).
 */
export function addressDrafts(ctx: CommandCtx, a: AddressInput): AddressDrafts {
  const owner = ctx.tx.db.prepare('SELECT customer_id FROM customer_addresses WHERE address_id = ?').pluck().get(a.address_id) as string | undefined;
  if (owner === a.customer_id) return { drafts: [], texts: [], evicted_address_id: null, skipped: null, changed: false };
  if (owner !== undefined) throw new DomainError('CUSTOMER_ADDRESS_EXISTS', { address_id: a.address_id });
  const saved = ctx.tx.db.prepare('SELECT address_id FROM customer_addresses WHERE customer_id = ? ORDER BY last_used_at, address_id').pluck().all(a.customer_id) as string[];
  const drafts: EventDraft[] = [];
  const texts: CustomerTextWrite[] = [];
  let evicted: string | null = null;
  if (saved.length >= ADDRESS_LIMIT) {
    if (!contactVisibleToCaller(ctx)) return { drafts: [], texts: [], evicted_address_id: null, skipped: 'limit', changed: false };
    evicted = saved[0]!;
    drafts.push(draft(ctx, a.customer_id, 'CustomerAddressRemoved', { customer_id: a.customer_id, address_id: evicted, reason: 'evicted' }));
    texts.push({ subject_id: evicted, field: '*', erase: true });
  }
  drafts.unshift(savedDraft(ctx, a, 'add'));
  if (a.landmark !== null) texts.unshift({ subject_id: a.address_id, field: 'landmark', text: a.landmark });
  texts.unshift({ subject_id: a.address_id, field: 'address_text', text: a.address_text });
  return { drafts, texts, evicted_address_id: evicted, skipped: null, changed: true };
}

// #6 AddCustomerAddress -------------------------------------------------------------------------------------------
export const addCustomerAddressCommand = defineCommand({
  commandType: 'AddCustomerAddress',
  payloadSchema: AddressPayload,
  sessionKind: 'device',
  permission: 'take-order',
  hashOmit: ['address_text', 'landmark'],
  handle(ctx, p) {
    customerOrThrow(ctx, p.customer_id);
    const r = addressDrafts(ctx, normal(p));
    if (r.skipped === 'limit') throw new DomainError('CUSTOMER_ADDRESS_LIMIT', { limit: ADDRESS_LIMIT });
    writeCustomerTexts(ctx, r.texts);
    return { events: r.drafts, result: { address_id: p.address_id, changed: r.changed, evicted_address_id: r.evicted_address_id } };
  },
});

interface AddressRow {
  customer_id: string;
  label: string;
  area_id: string | null;
  area_name: string | null;
  address_text: string | null;
  landmark: string | null;
}

/** 1 statement: the address with its texts, or 404 when it is not this customer's. */
function addressOf(ctx: CommandCtx, customer_id: string, address_id: string): AddressRow {
  const row = ctx.tx.db
    .prepare(
      `SELECT a.customer_id, a.label, a.area_id, a.area_name,
              (SELECT text FROM customer_texts WHERE subject_id = a.address_id AND field = 'address_text') AS address_text,
              (SELECT text FROM customer_texts WHERE subject_id = a.address_id AND field = 'landmark') AS landmark
         FROM customer_addresses a WHERE a.address_id = ?`,
    )
    .get(address_id) as AddressRow | undefined;
  if (row?.customer_id !== customer_id) throw new DomainError('CUSTOMER_ADDRESS_NOT_FOUND', { address_id });
  return row;
}

// #7 SaveCustomerAddress (replace) --------------------------------------------------------------------------------
export const saveCustomerAddressCommand = defineCommand({
  commandType: 'SaveCustomerAddress',
  payloadSchema: AddressPayload,
  sessionKind: 'device',
  permission: 'edit-customer',
  hashOmit: ['address_text', 'landmark'],
  handle(ctx, p) {
    customerOrThrow(ctx, p.customer_id);
    requireContactVisible(ctx);
    const a = normal(p);
    const old = addressOf(ctx, a.customer_id, a.address_id);
    const same = old.label === a.label && old.area_id === a.area_id && old.area_name === a.area_name && old.address_text === a.address_text && old.landmark === a.landmark;
    if (same) return { events: [], result: { changed: false } };
    writeCustomerTexts(ctx, addressTexts(a));
    return { events: [savedDraft(ctx, a, 'replace')], result: { changed: true } };
  },
});

// #8 RemoveCustomerAddress ----------------------------------------------------------------------------------------
export const removeCustomerAddressCommand = defineCommand({
  commandType: 'RemoveCustomerAddress',
  payloadSchema: z.object({ customer_id: Ulid, address_id: Ulid }).strict(),
  sessionKind: 'device',
  permission: 'edit-customer',
  handle(ctx, p) {
    customerOrThrow(ctx, p.customer_id);
    requireContactVisible(ctx);
    addressOf(ctx, p.customer_id, p.address_id);
    writeCustomerTexts(ctx, [{ subject_id: p.address_id, field: '*', erase: true }]);
    return { events: [draft(ctx, p.customer_id, 'CustomerAddressRemoved', { customer_id: p.customer_id, address_id: p.address_id, reason: 'removed' })], result: { changed: true } };
  },
});

export const addressCommands: CommandDef[] = [addCustomerAddressCommand, saveCustomerAddressCommand, removeCustomerAddressCommand] as unknown as CommandDef[];

export function registerCustomerAddressCommands(app: FastifyInstance): void {
  const registry = commandRegistry(app);
  for (const def of addressCommands) registry.register(def);
}
